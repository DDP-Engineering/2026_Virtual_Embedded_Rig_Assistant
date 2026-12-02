"""Binding a plan to one application, and the staleness check before every run (spec REQ-DATA-1c345177 sections 3
and 4; REQ-FUNC-7076c09d, REQ-SEC-8b1b06a1, REQ-FUNC-2677eee0, REQ-REL-e5841024)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from . import FORMAT, PREPARED_STATEMENT, application, plan, values, workspace
from .common import Refused, confined_file, confined_folder, dumps, load_json, parse_json, read_bytes, refused, sha256

STIMULUS_CLASSES = ("DI", "AI", "SW")
OUTPUT_CLASSES = ("DO", "AO")
PREPARED_LIMIT = 8 * 1024 * 1024


def _tag_info(app: application.Application, tag: str, writes: bool, where: str) -> dict[str, Any]:
    """The prepared plan's record of one named tag; refuses unknown tags, outputs and other non-stimulus writes."""
    declared = app.tags.get(tag.upper())
    type_ = app.resolve(tag)
    root = tag.split(".")[0]
    spelled = (declared or {}).get("name") if declared else app.names.get(root.upper())
    if spelled is not None and spelled.split(".")[0] != root:
        raise refused("plan-field", f"plan{where} names {tag}; write it as declared: {spelled}.")
    if declared is None and type_ is None:
        raise refused("unknown-tag", f"plan{where} names {tag}, which is neither a tag of plc-tags.json nor a global variable of the program.")
    if writes:
        address = (declared or {}).get("address") or ""
        klass = (declared or {}).get("class")
        if declared is not None and (klass in OUTPUT_CLASSES or address.upper().startswith("%Q")):
            raise refused("output-write", f"plan{where} sets {tag}, an output ({klass}, {address or 'no address'}); a test writes only inputs and software commands and never forces outputs.")
        if app.handwritten and (declared is None or klass is None):
            raise refused("not-stimulus", f"plan{where} sets {tag}, which the program writes (or a member of a global); a test sets only the %I/%M globals and the globals no POU writes.")
        if not app.handwritten and (declared is None or klass not in STIMULUS_CLASSES or not address.upper().startswith(("%I", "%M"))):
            raise refused("not-stimulus", f"plan{where} sets {tag}, which is not a stimulus: only plc-tags.json tags of class DI, AI or SW with an %I or %M address are written.")
        if type_ is None:
            raise refused("application-format", f"{tag} is in plc-tags.json but not declared in the program's VAR_GLOBAL.")
    if type_ is None:
        type_ = declared["type"] if declared else None
    if type_ not in values.TYPES:
        raise refused("value-type", f"plan{where} names {tag} of type {type_}; plans set and expect only {', '.join(values.TYPES)}.")
    if declared is not None and declared["type"] != type_:
        raise refused("application-format", f"{tag} is {declared['type']} in plc-tags.json but {type_} in the program.")
    address = declared["address"] if declared else None
    klass = declared["class"] if declared else None
    stimulus = bool(declared and klass in STIMULUS_CLASSES and (app.handwritten or (address or "").upper().startswith(("%I", "%M"))))
    return {"type": type_, "class": klass, "address": address, "stimulus": stimulus}


def derive(cwd: Path, plan_data: dict[str, Any], plan_raw: bytes, plan_shown: str, app_folder: Path) -> tuple[dict[str, Any], list[dict[str, str]]]:
    """The prepared plan of a plan for an application: deterministic, so a later re-derivation compares equal."""
    parsed = plan.parse(plan_data)
    app_shown = workspace.relative(cwd, app_folder)
    app = application.load(app_folder, app_shown)
    if app.handwritten:
        # No design request: the plan's own requirement ids, in order of first use.
        ids = dict.fromkeys(requirement for scenario in parsed.scenarios for requirement in scenario["requirements"])
        app.requirements = [{"id": requirement, "text": ""} for requirement in ids]
    known = {item["id"] for item in app.requirements}
    tags: dict[str, dict[str, Any]] = {}
    for position, scenario in enumerate(parsed.scenarios):
        for requirement in scenario["requirements"]:
            if requirement not in known:
                raise refused("unknown-requirement", f"plan.scenarios[{position}].requirements names {requirement[:64]}, which the application's design request does not hold ({', '.join(sorted(known))[:200]}).")
        for step in scenario["steps"]:
            where = f".scenarios[{position}].steps[{step['index']}]"
            if step["kind"] not in ("set", "expect"):
                continue
            writes = step["kind"] == "set"
            normalised: dict[str, Any] = {}
            for tag, raw in step["values"].items():
                info = _tag_info(app, tag, writes, f"{where}.{step['kind']}")
                tags[tag] = info
                if writes:
                    if not values.fits(info["type"], raw):
                        raise refused("value-type", f"plan{where}.set gives {tag} ({info['type']}) the value {str(raw)[:40]}, which is not a {info['type']} value.")
                    normalised[tag] = raw
                else:
                    expected = values.expectation(info["type"], raw)
                    if expected is None:
                        raise refused("value-type", f"plan{where}.expect gives {tag} ({info['type']}) {str(raw)[:60]}: expect a {info['type']} value" + ("" if info["type"] == "BOOL" else " or {min, max}") + ".")
                    normalised[tag] = expected
            step["values"] = normalised
    prepared = {
        "format": FORMAT,
        "kind": "plc-test-prepared",
        "name": parsed.name,
        "cycle": parsed.cycle,
        "plan": {"path": plan_shown, "sha256": sha256(plan_raw)},
        "application": {"path": app_shown, "name": app.name, "sha256": app.digest("program"), "ioSha256": app.digest("io"), "files": app.files},
        "tags": dict(sorted(tags.items())),
        "requirements": app.requirements,
        "scenarios": parsed.scenarios,
        "statement": PREPARED_STATEMENT,
    }
    return prepared, app.warnings


def load_plan(cwd: Path, spelled: Path, raw_path: str) -> tuple[dict[str, Any], bytes, str]:
    file = confined_file(cwd, spelled, raw_path, "--plan")
    shown = workspace.relative(cwd, file)
    data, raw = load_json(file, shown, plan.PLAN_LIMIT, "plan-format", "vera-plc-test-plan")
    return data, raw, shown


def _parts(recorded: dict[str, Any], current: dict[str, Any] | None) -> list[str]:
    if current is None:
        return []
    old = {item["path"]: item for item in (recorded.get("application") or {}).get("files") or [] if isinstance(item, dict) and "path" in item}
    new = {item["path"]: item for item in current["application"]["files"]}
    parts = []
    for part in ("program", "io"):
        names = sorted(
            path for path in set(old) | set(new)
            if ((old.get(path) or new.get(path) or {}).get("part") == part) and (old.get(path) or {}).get("sha256") != (new.get(path) or {}).get("sha256")
        )
        if names:
            parts.append(f"{part} ({', '.join(names)[:200]})")
    if (recorded.get("plan") or {}).get("sha256") != current["plan"]["sha256"]:
        parts.append("plan copy (inputs/test-plan.json)")
    if recorded.get("requirements") != current["requirements"]:
        parts.append("requirements (inputs/design-request.json)")
    if not parts:
        parts.append("prepared plan (prepared-plan.json was edited)")
    return parts


def fresh(cwd: Path, spelled: Path, raw_path: str) -> tuple[Path, dict[str, Any], bytes]:
    """The prepared run folder, its prepared plan and bytes; refused plan-stale unless re-deriving it from the plan
    copy and the application now gives exactly the same document."""
    folder = confined_folder(cwd, spelled, raw_path, "--prepared", "prepared-format")
    shown = workspace.relative(cwd, folder)
    recorded, raw = load_json(folder / "prepared-plan.json", f"{shown}/prepared-plan.json", PREPARED_LIMIT, "prepared-format", "plc-test-prepared")
    plan_raw = read_bytes(folder / "inputs" / "test-plan.json", f"{shown}/inputs/test-plan.json", plan.PLAN_LIMIT, "prepared-format")
    app_path = (recorded.get("application") or {}).get("path")
    plan_path = (recorded.get("plan") or {}).get("path")
    if not isinstance(app_path, str) or not isinstance(plan_path, str):
        raise refused("prepared-format", f"{shown}/prepared-plan.json names no application or plan.")
    current: dict[str, Any] | None = None
    reason = ""
    try:
        app_folder = confined_folder(cwd, spelled, app_path, "application.path", "plan-stale")
        plan_data = parse_json(plan_raw, f"{shown}/inputs/test-plan.json", "plan-stale")
        if not isinstance(plan_data, dict):
            raise refused("plan-stale", "the plan copy is not an object")
        current, _ = derive(cwd, plan_data, plan_raw, plan_path, app_folder)
    except Refused as refusal:
        reason = refusal.problems[0]["message"]
    # Compared byte for byte: JSON true and 1 are different values even where Python's == calls them equal.
    if current is not None and dumps(current) == raw:
        return folder, recorded, raw
    changed = _parts(recorded, current) if current is not None else [f"the application or plan no longer prepares: {reason[:300]}"]
    raise refused("plan-stale", f"The prepared plan {shown} is stale: {'; '.join(changed)}. Prepare the plan again to test the current application.")
