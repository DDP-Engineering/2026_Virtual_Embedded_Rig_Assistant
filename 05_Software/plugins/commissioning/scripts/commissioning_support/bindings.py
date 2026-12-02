"""How an automatic step binds to the io list and a sibling profile, and the command it hands out (spec
REQ-DATA-dbe88ed7 section 2.3; REQ-SEC-6e1681f1, REQ-SEC-c658699b).

A stimulus writes only a software tag (signal SW: a command or setpoint the PLC program or drive acts on): writing a
DI, DO, AI or AO directly would be forcing, which commissioning never asks for. The command is the sibling helper's
own argument list; it never carries --acknowledge-effect, which the agent adds only after telling the user the
declared effect, so the sibling's device-write rule and approval decide.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any

from . import inputs
from .jsonfile import refused

if TYPE_CHECKING:
    from .plan import Context

PROGRAMS = {"modbus": ("modbus-tool", "--device"), "opcua": ("opcua-tool", "--server")}


def check(context: Context, step: dict[str, Any]) -> None:
    action = step.get("action")
    expect = step.get("expect") or {}
    io = context.io.io.get(step.get("io", ""))
    if io is not None and expect.get("unit") and io.get("unit") and expect["unit"] != io["unit"]:
        raise refused("unit-mismatch", f"Step {step['id']} expects {expect['unit']}, io {io['tag']} is in {io['unit']}.")
    if not action:
        return
    plan = context.plan
    ident = step["id"]
    kind = inputs.TOOL_KINDS[action["tool"]]
    if plan.resources.get(action["resource"]) != kind:
        raise refused("unknown-resource", f"Step {ident} uses resource {action['resource']}, which the plan does not declare as {kind}.")
    profile = context.profiles.get(action["profile"])
    if profile is None:
        raise refused("unknown-point", f"Step {ident} uses profile {action['profile']}, which the plan does not name.")
    point = profile.points.get(action["point"])
    if point is None:
        raise refused("unknown-point", f"Step {ident}: profile {profile.loaded.path} declares no point {action['point']}.")
    assert io is not None
    if point.get("tag") != io["tag"]:
        raise refused(
            "io-mismatch",
            f"Step {ident} tests io {io['tag']}, but point {action['point']} of {profile.loaded.path} carries tag {point.get('tag') or 'none'}.",
        )
    unit = point.get("unit")
    if unit and io.get("unit") and unit != io["unit"]:
        raise refused("unit-mismatch", f"Step {ident}: point {action['point']} is in {unit}, io {io['tag']} in {io['unit']}.")
    if action["operation"] != "write":
        return
    if io["signal"] != "SW":
        raise refused(
            "forcing-refused",
            f"Step {ident} would write io {io['tag']} of signal {io['signal']}; commissioning writes only software tags (SW) and never forces an input or output.",
        )
    if point.get("writable") is not True:
        raise refused("not-writable", f"Step {ident}: point {action['point']} is not declared writable in {profile.loaded.path}.")
    value = action["value"]
    if isinstance(value, bool) != (point.get("type") in ("bool", "Boolean")):
        raise refused("plan-field", f"Step {ident}: a boolean value goes only to a bool point, and a bool point takes only true or false.")
    bounds = io.get("range")
    if bounds and isinstance(value, (int, float)) and not isinstance(value, bool) and not bounds[0] <= value <= bounds[1]:
        raise refused("stimulus-out-of-range", f"Step {ident} writes {value}, outside the range {bounds[0]}..{bounds[1]} of io {io['tag']}.")


def text(value: Any) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def command(step: dict[str, Any], profile_path: str, point: dict[str, Any], timeout_ms: int) -> dict[str, Any]:
    action = step["action"]
    program, option = PROGRAMS[action["tool"]]
    args = [action["operation"], option, action["resource"], "--profile", profile_path, "--point", action["point"]]
    if action["operation"] == "write":
        args += ["--value", text(action["value"])]
    if action["operation"] in ("capture", "subscribe"):
        args += ["--duration", str(action["durationS"]), "--interval", str(action["intervalMs"])]
    args += ["--timeout", str(timeout_ms)]
    write = action["operation"] == "write"
    shown: dict[str, Any] = {
        "tool": action["tool"],
        "program": program,
        "args": args,
        "risk": "device-write" if write else "device-read",
        "acknowledge": bool(write and point.get("effect")),
    }
    if write and point.get("effect"):
        shown["effect"] = point["effect"]
    return shown
