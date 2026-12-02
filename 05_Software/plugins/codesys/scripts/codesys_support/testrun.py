"""test: a plc-testing prepared plan on a declared lab soft PLC (spec REQ-DATA-1c345177 section 9; REQ-FUNC-a8c1275d,
REQ-SEC-a1374c9c, REQ-REL-c7ef9db7).

Before CODESYS starts, the prepared plan is read and checked again on its own (codesys-tool does not trust it): the
application files it names must still have their recorded SHA-256 (else plan-stale), every set must name a stimulus
tag whose class and address come from the application's own plc-tags.json (not DO/AO, no %Q address, %I or %M) with a
value of its type, and the target's registry entry must declare `injection: simulated-io`. codesys-tool cannot prove
that the build was made from this application: the observations name the build that ran. The fixed adapter script then logs in like login does and runs
the scenarios: cold reset and start per scenario, write prepared values (never force), sleep, poll read_value. It
appends each finished step to `<run>/progress.jsonl`; after a stop request or the deadline the observations are built
from that file. The verdict is plc-test-tool evaluate's: this operation records what it observed.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
from pathlib import Path
from typing import Any

from . import VERSION, runtime, workspace
from .discovery import Environment
from .lifecycle import Lifecycle
from .registry import Target
from .report import Ended, refused

DEFAULT_GVL = "GVL_Resource"
PREPARED_LIMIT = 8 * 1024 * 1024
PROGRESS_LIMIT = 16 * 1024 * 1024
APPLICATION_FILE_LIMIT = 64 * 1024 * 1024
TAG = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,63}(?:\.[A-Za-z_][A-Za-z0-9_]{0,63}){0,3}")
RANGES = {"INT": (-32768, 32767), "DINT": (-(2**31), 2**31 - 1), "WORD": (0, 65535), "DWORD": (0, 2**32 - 1)}
TYPES = ("BOOL", "REAL", *RANGES)
STATEMENT = "Runtime backend on a lab soft PLC without field I/O; runtime time is the adapter host's clock, not the PLC task clock; not a CPU timing test. The build that ran is named; that it was made from the prepared application is not checked."
OFFERS = ["set", "wait", "expect", "restart"]


def _bad(what: str) -> Exception:
    return refused("prepared-format", f"The prepared plan {what}.")


def _fits(type_: str, value: Any) -> bool:
    if type_ == "BOOL":
        return isinstance(value, bool)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    if type_ == "REAL":
        return math.isfinite(value)
    low, high = RANGES[type_]
    return isinstance(value, int) and low <= value <= high


def _literal(type_: str, value: Any) -> str:
    if type_ == "BOOL":
        return "TRUE" if value else "FALSE"
    if type_ == "REAL":
        return repr(float(value))
    return str(int(value))


def _duration(step: dict[str, Any], key: str) -> int:
    value = step.get(key)
    if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 3_600_000:
        raise _bad(f"has a step whose {key} is not 1-3600000 ms")
    return value


def _application_tags(cwd: Path, spelled: Path, prepared: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """plc-tags.json of the application the prepared plan names, after every recorded application file is checked."""
    application = prepared.get("application")
    files = application.get("files") if isinstance(application, dict) else None
    if not isinstance(application, dict) or not isinstance(application.get("path"), str) or not isinstance(files, list) or not files:
        raise _bad("names no application folder and files")
    try:
        folder = workspace.confined(cwd, application["path"], "application.path", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    changed = []
    for item in files:
        relative = item.get("path") if isinstance(item, dict) else None
        if not isinstance(relative, str) or not isinstance(item.get("sha256"), str):
            raise _bad("lists an application file without path and SHA-256")
        candidate = Path(os.path.realpath(folder / relative))
        try:
            same = workspace.inside(folder, candidate) and candidate.is_file() and candidate.stat().st_size <= APPLICATION_FILE_LIMIT and hashlib.sha256(candidate.read_bytes()).hexdigest() == item["sha256"]
        except OSError:
            same = False
        if not same:
            changed.append(relative)
    if changed:
        raise refused("plan-stale", f"The application changed after the plan was prepared ({', '.join(changed)[:200]}); prepare it again with plc-test-tool before testing.")
    try:
        document = json.loads((folder / "plc-tags.json").read_text(encoding="utf-8"))
        tags = {str(tag["name"]).upper(): {"class": tag.get("class"), "address": tag.get("address")} for tag in document["tags"]}
    except (OSError, UnicodeDecodeError, ValueError, KeyError, TypeError) as error:
        raise _bad("names an application whose plc-tags.json cannot be read") from error
    return tags


def load(cwd: Path, spelled: Path, raw: str, target: Target, gvl: str) -> dict[str, Any]:
    """The adapter's plan: expressions, types, field inputs and checked steps; refused before any process."""
    try:
        folder = workspace.confined(cwd, raw, "--plan", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    file = folder / "prepared-plan.json"
    try:
        if not file.is_file() or file.stat().st_size > PREPARED_LIMIT:
            raise _bad(f"{raw[:120]}/prepared-plan.json is missing or larger than 8 MiB")
        data = file.read_bytes()
        prepared = json.loads(data.decode("utf-8"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise _bad(f"{raw[:120]}/prepared-plan.json cannot be read as JSON") from error
    if not isinstance(prepared, dict) or prepared.get("format") != 1 or prepared.get("kind") != "plc-test-prepared":
        raise _bad("is not a plc-test-prepared document of format 1")
    cycle = prepared.get("cycle")
    tags = prepared.get("tags")
    scenarios = prepared.get("scenarios")
    if isinstance(cycle, bool) or not isinstance(cycle, int) or not 1 <= cycle <= 1000 or not isinstance(tags, dict) or not isinstance(scenarios, list) or not 1 <= len(scenarios) <= 64:
        raise _bad("needs cycle 1-1000, tags and 1-64 scenarios")
    for tag, info in tags.items():
        if not TAG.fullmatch(tag) or not isinstance(info, dict) or info.get("type") not in TYPES:
            raise _bad(f"has a tag entry {str(tag)[:64]} that is not a name with one of the types {', '.join(TYPES)}")
    declared = _application_tags(cwd, spelled, prepared)
    steps_out: list[dict[str, Any]] = []
    plan_scenarios = []
    for scenario in scenarios:
        if not isinstance(scenario, dict) or not isinstance(scenario.get("id"), str) or not isinstance(scenario.get("steps"), list) or not 1 <= len(scenario["steps"]) <= 256:
            raise _bad("has a scenario without id or with other than 1-256 steps")
        steps_out = []
        for index, step in enumerate(scenario["steps"]):
            if not isinstance(step, dict) or step.get("index") != index:
                raise _bad(f"scenario {scenario['id'][:64]} has a step out of order")
            kind = step.get("kind")
            if kind == "set":
                values = step.get("values")
                if not isinstance(values, dict) or not values:
                    raise _bad(f"scenario {scenario['id'][:64]} has a set step without values")
                literal = {}
                for tag, value in values.items():
                    info = tags.get(tag)
                    if not isinstance(info, dict):
                        raise _bad(f"sets {str(tag)[:64]}, which its tag list does not hold")
                    # Class and address come from the application's plc-tags.json, never from the prepared plan's labels.
                    actual = declared.get(str(tag).upper()) or {}
                    address = str(actual.get("address") or "")
                    klass = actual.get("class")
                    if klass not in ("DI", "AI", "SW") or address.upper().startswith("%Q") or info.get("stimulus") is not True or not address.upper().startswith(("%I", "%M")):
                        raise refused("output-write", f"The prepared plan sets {tag}, which is not a stimulus input in the application ({klass}, {address or 'no address'}); codesys-tool writes only inputs and software commands and never forces outputs.")
                    if not _fits(info["type"], value):
                        raise _bad(f"sets {tag} to a value that is not a {info['type']}")
                    literal[tag] = _literal(info["type"], value)
                steps_out.append({"index": index, "kind": "set", "set": literal})
            elif kind == "wait":
                steps_out.append({"index": index, "kind": "wait", "ms": _duration(step, "ms")})
            elif kind == "restart":
                steps_out.append({"index": index, "kind": "restart"})
            elif kind == "expect":
                values = step.get("values")
                if not isinstance(values, dict) or not values or not all(tag in tags and isinstance(expected, dict) for tag, expected in values.items()):
                    raise _bad(f"scenario {scenario['id'][:64]} has an expect step whose tags are not in its tag list")
                entry: dict[str, Any] = {"index": index, "kind": "expect", "expect": values}
                for key in ("within", "hold"):
                    if key in step:
                        entry[key] = _duration(step, key)
                steps_out.append(entry)
            else:
                raise _bad(f"scenario {scenario['id'][:64]} has a step of kind {str(kind)[:20]}")
        plan_scenarios.append({"id": scenario["id"], "steps": steps_out})
    if target.injection != "simulated-io":
        raise refused("injection-not-reserved", f"The target {target.alias} is not declared for test injection; codesys-tool test writes inputs only on a soft PLC without field I/O whose lab/resources.json entry has \"injection\": \"simulated-io\".")
    return {
        "sha256": hashlib.sha256(data).hexdigest(),
        "name": str(prepared.get("name") or "")[:128],
        "folder": folder,
        "tags": tags,
        "request": {
            "cycle": cycle,
            "expressions": {tag: f"{gvl}.{tag}" for tag in tags},
            "types": {tag: info["type"] for tag, info in tags.items()},
            "fieldInputs": sorted(tag for tag in tags if str((declared.get(tag.upper()) or {}).get("address") or "").upper().startswith("%I")),
            "scenarios": plan_scenarios,
        },
    }


def _typed(raw: Any, type_: str) -> Any:
    if not isinstance(raw, str):
        return None
    text = raw.strip().replace("_", "")
    head, mark, rest = text.partition("#")
    if mark and head.isalpha():
        text = rest  # a type prefix such as WORD#
    try:
        if type_ == "BOOL":
            return {"TRUE": True, "FALSE": False}[text.upper()]
        if type_ == "REAL":
            value = float(text)
            return value if math.isfinite(value) else None
        base, mark, digits = text.partition("#")
        return int(digits, int(base)) if mark else int(text)
    except (KeyError, ValueError):
        return None


def _observed(scenarios: list[dict[str, Any]], plan: dict[str, Any]) -> list[dict[str, Any]]:
    """Read values typed by the prepared tag types; an unreadable value makes its step an error."""
    types = plan["request"]["types"]
    for scenario in scenarios:
        for step in scenario.get("steps", []):
            for sample in step.get("samples", []):
                values = sample.get("values") or {}
                typed = {tag: _typed(raw, types.get(tag, "")) for tag, raw in values.items()}
                bad = sorted(tag for tag, value in typed.items() if value is None)
                sample["values"] = typed
                if bad and step.get("outcome") == "done":
                    step["outcome"] = "error"
                    step["error"] = {"code": "read-format", "message": f"read_value gave no {types.get(bad[0])} value for {bad[0]}: {str(values.get(bad[0]))[:60]}"}
                    scenario["status"] = "aborted"
                    scenario["error"] = step["error"]
    return scenarios


def _from_progress(folder: Path, plan: dict[str, Any], code: str) -> list[dict[str, Any]]:
    """The scenarios as the adapter recorded them before the stop or deadline; the running one aborted."""
    records: dict[str, dict[str, Any]] = {}
    progress = folder / "progress.jsonl"
    try:
        lines = progress.read_text(encoding="utf-8").splitlines() if progress.is_file() and progress.stat().st_size <= PROGRESS_LIMIT else []
    except (OSError, UnicodeDecodeError):
        lines = []
    for line in lines:
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        name = entry.get("scenario") if isinstance(entry, dict) else None
        if not isinstance(name, str):
            continue
        record = records.setdefault(name, {"id": name, "status": "aborted", "steps": []})
        if entry.get("event") == "end" and entry.get("status") in ("executed", "aborted"):
            record["status"] = entry["status"]
            if isinstance(entry.get("error"), dict):
                record["error"] = entry["error"]
        elif isinstance(entry.get("step"), dict):
            record["steps"].append(entry["step"])
    out = []
    for scenario in plan["request"]["scenarios"]:
        record = records.get(scenario["id"])
        if record is None:
            out.append({"id": scenario["id"], "status": "not-started", "steps": []})
            continue
        if record["status"] == "aborted" and "error" not in record:
            record["error"] = {"code": code, "message": "VERA's stop request ended the run." if code == "stopped" else "The run passed its --timeout."}
        out.append(record)
    return out


def observations(plan: dict[str, Any], target: Target, status: str, scenarios: list[dict[str, Any]], build: dict[str, Any] | None) -> dict[str, Any]:
    backend = {"name": "codesys", "version": VERSION, "timeModel": "runtime-wall-clock", "statement": STATEMENT, "offers": OFFERS, "target": target.alias, "deviceName": target.device_name}
    if build:
        # The build that ran; nothing proves it was made from the prepared application (spec REQ-DATA-1c345177 section 9).
        backend["build"] = {key: build.get(key) for key in ("path", "application", "projectSha256", "bootApplicationSha256")}
    return {
        "format": 1,
        "kind": "plc-test-observations",
        "backend": backend,
        "prepared": {"sha256": plan["sha256"], "name": plan["name"]},
        "status": status,
        "scenarios": _observed(scenarios, plan),
    }


def _write(folder: Path, document: dict[str, Any]) -> None:
    temporary = folder / "observations.json.tmp"
    temporary.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    temporary.replace(folder / "observations.json")


def run(environment: Environment, cwd: Path, folder: Path, target: Target, registry_sha: str, built: dict[str, Any], plan: dict[str, Any], args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    document["plan"] = {"path": workspace.relative(cwd, plan["folder"]), "preparedSha256": plan["sha256"], "scenarios": len(plan["request"]["scenarios"]), "gvl": args.gvl}
    document["observations"] = workspace.relative(cwd, folder / "observations.json")
    document["statement"] = STATEMENT + " The verdict is plc-test-tool evaluate's."
    extra = {"plan": plan["request"], "progress": str(folder / "progress.jsonl")}
    try:
        response = runtime.run(environment, cwd, folder, target, registry_sha, built, args, document, lifecycle, extra)
    except Ended as end:
        code = end.problem.get("code") if isinstance(getattr(end, "problem", None), dict) else None
        if code in ("stopped", "timeout"):
            _write(folder, observations(plan, target, code, _from_progress(folder, plan, code), document.get("build")))
        raise
    observed = response.get("observations") if isinstance(response.get("observations"), dict) else {}
    status = observed.get("status") if observed.get("status") in ("completed", "error") else "error"
    scenarios = observed.get("scenarios") if isinstance(observed.get("scenarios"), list) else []
    _write(folder, observations(plan, target, status, scenarios, document.get("build")))
    document["observationsStatus"] = status
    document["status"] = "executed"
    if status != "completed":
        raise Ended("incomplete", "runtime-error", "A runtime call failed during the test; the run ended there and nothing was retried. See observations.json.")
