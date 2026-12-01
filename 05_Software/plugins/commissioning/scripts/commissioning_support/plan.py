"""The commissioning plan, its references and the loaded inputs it pins (spec REQ-DATA-dbe88ed7 sections 2.1-2.4;
REQ-FUNC-ec62b68c, REQ-SEC-65ee5b7e)."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import bindings, inputs
from .jsonfile import Fields, Loaded, load, problem, refused

PLAN_LIMIT = 1024 * 1024
STAGES = ("inspection", "automatic", "measurement", "operator")
LISTS = (("preconditions", 0, 16), ("steps", 1, 256), ("cleanup", 0, 16))
OPERATIONS = {"modbus": ("read", "write", "capture"), "opcua": ("read", "write", "subscribe")}
STEP_KEYS = ("id", "title", "stage", "requirements", "objects", "io", "dependsOn", "instruction", "action", "expect", "confirm")
LIMITS = {"planBytes": PLAN_LIMIT, "requirements": 256, "steps": 256, "preconditions": 16, "cleanup": 16, "maxAttempts": [1, 5], "timeoutMs": [100, 10000]}


@dataclass
class Plan:
    loaded: Loaded
    name: str
    phase: str
    paths: dict[str, str]
    pins: dict[str, Any]
    requirements: dict[str, dict[str, str]]
    resources: dict[str, str]
    profiles: dict[str, str]
    setup: list[str]
    limits: dict[str, int]
    steps: list[dict[str, Any]]

    def step(self, ident: str) -> dict[str, Any] | None:
        return next((step for step in self.steps if step["id"] == ident), None)


@dataclass
class Context:
    """A plan with everything it names, loaded and checked."""

    plan: Plan
    io: inputs.IoList
    application: inputs.Identity
    hmi: inputs.Identity | None
    profiles: dict[str, inputs.Profile]
    registry: dict[str, str]
    warnings: list[dict[str, Any]] = field(default_factory=list)

    def versions(self) -> dict[str, Any]:
        shown: dict[str, Any] = {
            "application": self.application.summary(),
            "documentation": {"path": self.io.loaded.path, "sha256": self.io.loaded.sha256, "document": self.io.document, "revision": self.io.revision, "source": self.io.plugin},
        }
        if self.hmi is not None:
            shown["hmi"] = self.hmi.summary()
        return shown

    def trace(self, step: dict[str, Any]) -> dict[str, Any]:
        shown: dict[str, Any] = {
            "id": step["id"],
            "list": step["list"],
            "title": step["title"],
            "stage": step["stage"],
            "requirements": step["requirements"],
            "objects": step["objects"],
        }
        if step.get("io"):
            entry = dict(self.io.io[step["io"]])
            if self.hmi is not None and step["io"] in self.hmi.tags:
                entry["hmiTag"] = self.hmi.tags[step["io"]]
            shown["io"] = entry
        action = step.get("action")
        if action:
            shown["point"] = {key: action[key] for key in ("tool", "resource", "profile", "point", "operation")}
        return shown


def _expect(raw: Any, where: str) -> dict[str, Any]:
    item = Fields(raw, where, "plan-field", ("equals", "tolerance", "min", "max", "unit"))
    expect: dict[str, Any] = {}
    if item.has("equals"):
        value = raw["equals"]
        if not isinstance(value, (bool, int, float, str)):
            raise refused("plan-field", f"{where}.equals must be a boolean, number or text.")
        expect["equals"] = value
    for key in ("min", "max"):
        if item.has(key):
            expect[key] = item.number(key)
    if item.has("tolerance"):
        expect["tolerance"] = item.number("tolerance", 0)
    if item.has("unit"):
        expect["unit"] = item.text("unit", 1, 16)
    if "min" in expect and "max" in expect and expect["min"] > expect["max"]:
        raise refused("plan-field", f"{where}: min is above max.")
    return expect


def _action(raw: Any, where: str) -> dict[str, Any]:
    item = Fields(raw, where, "plan-field", ("tool", "resource", "profile", "operation", "point", "value", "durationS", "intervalMs"))
    tool = item.choice("tool", tuple(OPERATIONS))
    action: dict[str, Any] = {
        "tool": tool,
        "resource": item.ident("resource"),
        "profile": item.ident("profile"),
        "operation": item.choice("operation", OPERATIONS[tool]),
        "point": item.text("point", 1, 64),
    }
    if action["operation"] == "write":
        value = raw.get("value")
        if not isinstance(value, (bool, int, float, str)) or (isinstance(value, str) and not 1 <= len(value) <= 200):
            raise refused("plan-field", f"{where}.value must be a boolean, number or text for a write.")
        action["value"] = value
    elif item.has("value"):
        raise refused("plan-field", f"{where}.value is only for a write.")
    if action["operation"] in ("capture", "subscribe"):
        action["durationS"] = int(item.number("durationS", 1, 3500))
        action["intervalMs"] = int(item.number("intervalMs", 100, 60000))
    return action


def _step(raw: Any, where: str, listed: str, requirements: dict[str, Any]) -> dict[str, Any]:
    item = Fields(raw, where, "plan-field", STEP_KEYS)
    stage = item.choice("stage", STAGES)
    step: dict[str, Any] = {
        "id": item.ident("id"),
        "list": listed,
        "title": item.text("title", 1, 200),
        "stage": stage,
        "requirements": item.texts("requirements", 0 if listed == "cleanup" else 1, 16, 32),
        "objects": item.texts("objects", 0, 16, 32),
        "dependsOn": item.texts("dependsOn", 0, 8, 32),
        "instruction": item.text("instruction", 0, 500, ""),
        "confirm": item.boolean("confirm"),
    }
    for requirement in step["requirements"]:
        if requirement not in requirements:
            raise refused("unknown-requirement", f"{where} names requirement {requirement}, which the plan does not declare.")
    if item.has("io"):
        step["io"] = item.text("io", 1, 64)
    if stage == "automatic":
        if "io" not in step:
            raise refused("plan-field", f"{where}: an automatic step names its io tag.")
        step["action"] = _action(raw.get("action"), f"{where}.action")
    elif item.has("action") or step["confirm"]:
        raise refused("plan-field", f"{where}: only an automatic step has an action or confirm.")
    operation = step.get("action", {}).get("operation")
    if item.has("expect"):
        if operation == "write" or stage in ("inspection", "operator"):
            raise refused("plan-field", f"{where}: a write, inspection or operator step has no expect.")
        step["expect"] = _expect(raw["expect"], f"{where}.expect")
    if operation in ("capture", "subscribe") and ("equals" in step.get("expect", {}) or "tolerance" in step.get("expect", {})):
        raise refused("plan-field", f"{where}: a capture or subscribe step is judged on min and max only.")
    if (operation in ("read", "capture", "subscribe") or stage == "measurement") and not (
        {"equals", "min", "max"} & set(step.get("expect", {}))
    ):
        raise refused("expect-missing", f"{where} needs expect with equals, min or max.")
    if stage == "measurement" and isinstance(step["expect"].get("equals"), (bool, str)):
        raise refused("plan-field", f"{where}: a measurement expects numbers.")
    return step


def load_plan(file: Path, shown: str) -> Plan:
    loaded = load(file, shown, PLAN_LIMIT, "plan-format", "commissioning-plan")
    top = Fields(loaded.data, shown, "plan-field", (
        "format", "kind", "name", "phase", "inputs", "pins", "requirements", "resources", "profiles", "setup", "limits",
        "preconditions", "steps", "cleanup",
    ))
    paths_field = top.child("inputs", ("ioList", "application", "hmi"))
    assert paths_field is not None
    paths = {"ioList": paths_field.text("ioList", 1, 1024), "application": paths_field.text("application", 1, 1024)}
    if paths_field.has("hmi"):
        paths["hmi"] = paths_field.text("hmi", 1, 1024)
    pins_field = top.child("pins", ("documentRevision", "application", "hmi"))
    assert pins_field is not None
    pins: dict[str, Any] = {"documentRevision": pins_field.text("documentRevision", 1, 32)}
    for key in ("application", "hmi"):
        child = pins_field.child(key, ("version", "sha256"), required=key == "application")
        if child is not None:
            pins[key] = {"version": child.text("version", 1, 64), "sha256": child.sha("sha256")}
    if ("hmi" in paths) != ("hmi" in pins):
        raise refused("plan-field", f"{shown}: inputs.hmi and pins.hmi come together or not at all.")
    requirements: dict[str, dict[str, str]] = {}
    for index, raw in enumerate(top.items("requirements", 1, 256)):
        item = Fields(raw, f"{shown}.requirements[{index}]", "plan-field", ("id", "text", "source"))
        ident = item.ident("id")
        if ident in requirements:
            raise refused("plan-field", f"{shown} declares requirement {ident} twice.")
        requirements[ident] = {"id": ident, "text": item.text("text", 1, 500), "source": item.text("source", 0, 200, "")}
    resources: dict[str, str] = {}
    for index, raw in enumerate(top.items("resources", 0, 16, required=False)):
        item = Fields(raw, f"{shown}.resources[{index}]", "plan-field", ("alias", "kind"))
        resources[item.ident("alias")] = item.choice("kind", tuple(inputs.TOOL_KINDS.values()))
    profiles: dict[str, str] = {}
    profile_field = top.child("profiles", required=False)
    if profile_field is not None:
        if len(profile_field.data) > 16:
            raise refused("plan-field", f"{shown}.profiles names at most 16 profiles.")
        for name in profile_field.data:
            if not isinstance(name, str) or not inputs.workspace.RUN_ID.fullmatch(name) or len(name) > 32:
                raise refused("plan-field", f"{shown}.profiles has an invalid profile name.")
            profiles[name] = profile_field.text(name, 1, 1024)
    limits_field = top.child("limits", ("maxAttempts", "timeoutMs"), required=False)
    limits = {"maxAttempts": 3, "timeoutMs": 1000}
    if limits_field is not None:
        limits["maxAttempts"] = int(limits_field.number("maxAttempts", 1, 5, 3))
        limits["timeoutMs"] = int(limits_field.number("timeoutMs", 100, 10000, 1000))
    steps: list[dict[str, Any]] = []
    for key, low, high in LISTS:
        for index, raw in enumerate(top.items(key, low, high, required=low > 0)):
            step = _step(raw, f"{shown}.{key}[{index}]", key, requirements)
            if any(other["id"] == step["id"] for other in steps):
                raise refused("plan-field", f"{shown} declares step {step['id']} twice.")
            for dependency in step["dependsOn"]:
                if not any(other["id"] == dependency for other in steps):
                    raise refused("unknown-step", f"Step {step['id']} depends on {dependency}, which is not an earlier step of the plan.")
            steps.append(step)
    return Plan(
        loaded,
        top.text("name", 1, 120),
        top.choice("phase", ("FAT", "SAT")),
        paths,
        pins,
        requirements,
        resources,
        profiles,
        top.texts("setup", 0, 32, 500),
        limits,
        steps,
    )


def pinned(plan: Plan, io: inputs.IoList, application: inputs.Identity, hmi: inputs.Identity | None) -> None:
    """The inputs on disk carry the versions the plan pins (REQ-SEC-65ee5b7e)."""
    pin = plan.pins["application"]
    if application.version != pin["version"] or application.sha256 != pin["sha256"]:
        raise refused(
            "application-changed",
            f"The application is {application.name} {application.version} ({application.sha256[:12]}), the plan pins {pin['version']} ({pin['sha256'][:12]}).",
        )
    if io.revision != plan.pins["documentRevision"]:
        raise refused("documentation-changed", f"The io list is {io.document} revision {io.revision}, the plan pins revision {plan.pins['documentRevision']}.")
    if hmi is not None:
        pin = plan.pins["hmi"]
        if hmi.version != pin["version"] or hmi.sha256 != pin["sha256"]:
            raise refused("hmi-changed", f"The HMI is {hmi.name} {hmi.version} ({hmi.sha256[:12]}), the plan pins {pin['version']} ({pin['sha256'][:12]}).")


def context(cwd: Path, spelled: Path, raw_plan: str) -> Context:
    """Loads and checks the plan and everything it names; refuses before anything is written."""
    file, shown = inputs.resolve(cwd, spelled, raw_plan, "--plan")
    plan = load_plan(file, shown)
    io_file, io_shown = inputs.resolve(cwd, spelled, plan.paths["ioList"], "inputs.ioList")
    io = inputs.io_list(io_file, io_shown)
    app_file, app_shown = inputs.resolve(cwd, spelled, plan.paths["application"], "inputs.application")
    application = inputs.application(app_file, app_shown)
    hmi = None
    if "hmi" in plan.paths:
        hmi_file, hmi_shown = inputs.resolve(cwd, spelled, plan.paths["hmi"], "inputs.hmi")
        hmi = inputs.hmi(hmi_file, hmi_shown, io)
    for step in plan.steps:
        for ref in step["objects"]:
            if ref not in io.objects:
                raise refused("unknown-object", f"Step {step['id']} names object {ref}, which the io list does not declare.")
        if step.get("io") and step["io"] not in io.io:
            raise refused("unknown-io", f"Step {step['id']} names io tag {step['io']}, which the io list does not declare.")
    pinned(plan, io, application, hmi)
    profiles: dict[str, inputs.Profile] = {}
    for name, raw in plan.profiles.items():
        profile_file, profile_shown = inputs.resolve(cwd, spelled, raw, f"profiles.{name}")
        profiles[name] = inputs.profile(profile_file, profile_shown)
    registry = inputs.registry(cwd) if plan.resources else {}
    for alias, kind in plan.resources.items():
        if registry.get(alias) != kind:
            raise refused("resource-missing", f"Resource {alias} is not declared as {kind} in lab/resources.json.")
    found = Context(plan, io, application, hmi, profiles, registry)
    for step in plan.steps:
        bindings.check(found, step)
    covered = {requirement for step in plan.steps for requirement in step["requirements"]}
    for ident in plan.requirements:
        if ident not in covered:
            found.warnings.append(problem("requirement-uncovered", f"No step tests requirement {ident}."))
    if application.tests != "pass":
        found.warnings.append(problem("application-untested", f"The application contract reports its tests as {application.tests}; a compiled program is not a tested one."))
    return found
