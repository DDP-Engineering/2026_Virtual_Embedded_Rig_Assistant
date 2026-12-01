"""IEC 61131-3 Structured Text candidates in the declared dialect iec-61131-3 (spec REQ-DATA-24a47b35 section 4;
REQ-FUNC-faac1a6b, REQ-FUNC-076f5347).

The generator keeps a structured view (data types, POUs with interfaces and bodies, global variables) that the
PLCopen exporter writes as XML, and renders the same view as ST files. Each section names the requirements it
serves in a `// REQ:` comment.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from . import STATEMENT, TOOL, VERSION

Var = tuple[str, str, str | None]  # name, type, initial value literal


@dataclass
class Pou:
    name: str
    kind: str  # program | functionBlock
    file: str
    requirements: list[str]
    inputs: list[Var] = field(default_factory=list)
    outputs: list[Var] = field(default_factory=list)
    locals: list[Var] = field(default_factory=list)
    body: str = ""


@dataclass
class Program:
    data_types: list[tuple[str, list[Var]]]
    pous: list[Pou]
    globals: list[dict[str, Any]]  # name, type, address, comment
    files: dict[str, str]


def real(number: float) -> str:
    text = repr(float(number))
    if "e" in text or "E" in text:
        mantissa, exponent = text.lower().split("e")
        if "." not in mantissa:
            mantissa += ".0"
        return f"{mantissa}E{int(exponent)}"
    return text


def duration(seconds: float) -> str:
    milliseconds = round(seconds * 1000)
    return f"T#{milliseconds // 1000}S" if milliseconds % 1000 == 0 else f"T#{milliseconds}MS"


def _req(ids: list[str]) -> str:
    unique = list(dict.fromkeys(ids))
    return f"// REQ: {', '.join(unique)}" if unique else ""


FB_ANALOG_IN = Pou(
    "FB_AnalogIn", "functionBlock", "program/fb_analog_in.st", [],
    inputs=[("Raw", "INT", None), ("RawMin", "INT", None), ("RawMax", "INT", None), ("UnderRange", "INT", None), ("OverRange", "INT", None),
            ("EngMin", "REAL", None), ("EngMax", "REAL", None), ("UseSubstitute", "BOOL", None), ("Substitute", "REAL", None)],
    outputs=[("Value", "REAL", None), ("Invalid", "BOOL", None)],
    locals=[("Scaled", "REAL", None)],
    body="""(* Below UnderRange or above OverRange the raw value is invalid: Value keeps its last valid value,
   or takes Substitute when UseSubstitute is TRUE. *)
IF Raw < UnderRange OR Raw > OverRange THEN
    Invalid := TRUE;
    IF UseSubstitute THEN
        Value := Substitute;
    END_IF;
ELSE
    Invalid := FALSE;
    Scaled := EngMin + (INT_TO_REAL(Raw) - INT_TO_REAL(RawMin)) * (EngMax - EngMin) / (INT_TO_REAL(RawMax) - INT_TO_REAL(RawMin));
    IF Scaled < EngMin THEN
        Scaled := EngMin;
    ELSIF Scaled > EngMax THEN
        Scaled := EngMax;
    END_IF;
    Value := Scaled;
END_IF;
""",
)

FB_MOTOR = Pou(
    "FB_Motor", "functionBlock", "program/fb_motor.st", [],
    inputs=[("Start", "BOOL", None), ("Feedback", "BOOL", None), ("Fault", "BOOL", None), ("FeedbackTime", "TIME", None), ("Reset", "BOOL", None)],
    outputs=[("Run", "BOOL", None), ("Running", "BOOL", None), ("Failed", "BOOL", None)],
    locals=[("tFeedback", "TON", None)],
    body="""(* A run command without feedback for FeedbackTime, or a fault, latches Failed until Reset without a fault. *)
tFeedback(IN := Run AND NOT Feedback, PT := FeedbackTime);
IF tFeedback.Q OR Fault THEN
    Failed := TRUE;
END_IF;
IF Reset AND NOT Fault THEN
    Failed := FALSE;
END_IF;
Run := Start AND NOT Failed;
Running := Run AND Feedback;
""",
)

FB_DUTY_STANDBY = Pou(
    "FB_DutyStandby", "functionBlock", "program/fb_duty_standby.st", [],
    inputs=[("Auto", "BOOL", None), ("Level", "REAL", None), ("LevelInvalid", "BOOL", None), ("StartLevel", "REAL", None), ("StopLevel", "REAL", None),
            ("Running1", "BOOL", None), ("Running2", "BOOL", None), ("Failed1", "BOOL", None), ("Failed2", "BOOL", None), ("Reset", "BOOL", None)],
    outputs=[("Run1", "BOOL", None), ("Run2", "BOOL", None), ("Duty", "INT", "1"), ("Fault", "BOOL", None), ("State", "INT", "0")],
    body="""(* States: 0 idle, 10 start the duty pump, 20 running, 30 switch over to the standby pump, 90 fault. *)
IF NOT Auto THEN
    State := 0; (* leaving automatic mode restarts the sequence from idle *)
END_IF;
CASE State OF
    0:
        Run1 := FALSE;
        Run2 := FALSE;
        Fault := FALSE;
        IF Auto AND LevelInvalid THEN
            State := 90;
        ELSIF Auto AND Level >= StartLevel THEN
            State := 10;
        END_IF;
    10:
        Run1 := Duty = 1;
        Run2 := Duty = 2;
        IF LevelInvalid THEN
            State := 90;
        ELSIF (Duty = 1 AND Failed1) OR (Duty = 2 AND Failed2) THEN
            State := 30;
        ELSIF (Duty = 1 AND Running1) OR (Duty = 2 AND Running2) THEN
            State := 20;
        END_IF;
    20:
        IF LevelInvalid THEN
            State := 90;
        ELSIF (Duty = 1 AND Failed1) OR (Duty = 2 AND Failed2) THEN
            State := 30;
        ELSIF Level <= StopLevel THEN
            Run1 := FALSE;
            Run2 := FALSE;
            IF Duty = 1 THEN
                Duty := 2; (* alternate the duty pump at each stop *)
            ELSE
                Duty := 1;
            END_IF;
            State := 0;
        END_IF;
    30:
        Run1 := FALSE;
        Run2 := FALSE;
        IF Duty = 1 AND NOT Failed2 THEN
            Duty := 2;
            State := 10;
        ELSIF Duty = 2 AND NOT Failed1 THEN
            Duty := 1;
            State := 10;
        ELSE
            State := 90;
        END_IF;
    90:
        Run1 := FALSE;
        Run2 := FALSE;
        Fault := TRUE;
        IF Reset AND NOT LevelInvalid THEN
            State := 0;
        END_IF;
ELSE
    State := 90;
END_CASE;
""",
)

FB_ALARM_HIGH = Pou(
    "FB_AlarmHigh", "functionBlock", "program/fb_alarm_high.st", [],
    inputs=[("Value", "REAL", None), ("Invalid", "BOOL", None), ("Limit", "REAL", None), ("Hysteresis", "REAL", None)],
    outputs=[("Alarm", "BOOL", None)],
    body="""(* An invalid measurement raises the alarm; the alarm clears below Limit - Hysteresis. *)
IF Invalid THEN
    Alarm := TRUE;
ELSIF Value >= Limit THEN
    Alarm := TRUE;
ELSIF Value <= Limit - Hysteresis THEN
    Alarm := FALSE;
END_IF;
""",
)


def _vars(section: str, items: list[Var]) -> list[str]:
    if not items:
        return []
    lines = [section]
    for name, kind, initial in items:
        lines.append(f"    {name} : {kind}" + (f" := {initial}" if initial is not None else "") + ";")
    lines.append("END_VAR")
    return lines


def render_pou(pou: Pou, header: str) -> str:
    keyword = "PROGRAM" if pou.kind == "program" else "FUNCTION_BLOCK"
    lines = [header]
    if pou.requirements:
        lines.append(_req(pou.requirements))
    lines.append(f"{keyword} {pou.name}")
    lines += _vars("VAR_INPUT", pou.inputs) + _vars("VAR_OUTPUT", pou.outputs) + _vars("VAR", pou.locals)
    lines.append(pou.body.rstrip("\n"))
    lines.append(f"END_{keyword}")
    return "\n".join(lines) + "\n"


def generate(request: Any, rows: list[dict[str, Any]], software: list[dict[str, Any]]) -> Program:
    header = f"// Generated by {TOOL} {VERSION} for {request.name}. {STATEMENT}"
    signals = {sig["tag"]: sig for sig in request.signals}
    motors = [f for f in request.functions if f["kind"] == "motor"]
    duties = [f for f in request.functions if f["kind"] == "duty-standby"]
    alarms = [f for f in request.functions if f["kind"] == "analog-alarm"]
    analog_in = [sig for sig in request.signals if sig["class"] == "AI"]
    analog_out = [sig for sig in request.signals if sig["class"] == "AO"]

    data_types: list[tuple[str, list[Var]]] = []
    if motors:
        data_types.append(("ST_Motor", [("Run", "BOOL", None), ("Running", "BOOL", None), ("Failed", "BOOL", None)]))
    if analog_in:
        data_types.append(("ST_Analog", [("Value", "REAL", None), ("Invalid", "BOOL", None)]))

    globals_: list[dict[str, Any]] = []
    for row in rows:
        sig = signals[row["tag"]]
        note = " ".join(part for part in (sig["description"], f"(REQ: {', '.join(sig['requirements'])})") if part)
        if row["class"] in ("AI", "AO"):
            globals_.append({"name": row["rawTag"], "type": "INT", "address": row["address"], "comment": f"raw counts of {row['tag']}"})
            globals_.append({"name": row["tag"], "type": "REAL", "address": None, "comment": f"{note}, {sig['engineering']['unit']}"})
        else:
            globals_.append({"name": row["tag"], "type": "BOOL", "address": row["address"], "comment": note})
    for tag in software:
        comment = " ".join(part for part in (tag["description"], f"(REQ: {', '.join(tag['requirements'])})") if part)
        globals_.append({"name": tag["tag"], "type": tag["type"], "address": tag["address"], "comment": comment})
    for function in motors:
        globals_.append({"name": f"{function['id']}_Status", "type": "ST_Motor", "address": None, "comment": f"status of motor {function['id']}"})
    for sig in analog_in:
        globals_.append({"name": f"{sig['tag']}_Status", "type": "ST_Analog", "address": None, "comment": f"status of {sig['tag']}"})

    pous: list[Pou] = []
    if analog_in:
        pous.append(Pou(**{**FB_ANALOG_IN.__dict__, "requirements": [r for sig in analog_in for r in sig["requirements"]]}))
    if motors:
        pous.append(Pou(**{**FB_MOTOR.__dict__, "requirements": [r for f in motors for r in f["requirements"]]}))
    if duties:
        pous.append(Pou(**{**FB_DUTY_STANDBY.__dict__, "requirements": [r for f in duties for r in f["requirements"]]}))
    if alarms:
        pous.append(Pou(**{**FB_ALARM_HIGH.__dict__, "requirements": [r for f in alarms for r in f["requirements"]]}))

    main_locals: list[Var] = []
    body: list[str] = []
    for sig in analog_in:
        instance = f"fb{sig['tag']}"
        main_locals.append((instance, "FB_AnalogIn", None))
        substitute = sig["substitute"]
        use = "FALSE" if substitute == "hold" else "TRUE"
        value = "0.0" if substitute == "hold" else real(substitute)
        body += [
            f"{_req(sig['requirements'])} (analog input {sig['tag']}, {sig['range']})",
            f"{instance}(Raw := {sig['tag']}_Raw, RawMin := {sig['raw']['min']}, RawMax := {sig['raw']['max']}, "
            f"UnderRange := {sig['underRange']}, OverRange := {sig['overRange']}, EngMin := {real(sig['engineering']['min'])}, "
            f"EngMax := {real(sig['engineering']['max'])}, UseSubstitute := {use}, Substitute := {value});",
            f"{sig['tag']} := {instance}.Value;",
            f"{sig['tag']}_Status.Value := {instance}.Value;",
            f"{sig['tag']}_Status.Invalid := {instance}.Invalid;",
            "",
        ]
    duty_of: dict[str, tuple[str, int, str]] = {}
    for function in duties:
        instance = f"fb{function['id']}"
        main_locals.append((instance, "FB_DutyStandby", None))
        first, second = function["motors"]
        duty_of[first] = (instance, 1, function["auto"])
        duty_of[second] = (instance, 2, function["auto"])
        level = f"fb{function['level']}"
        body += [
            f"{_req(function['requirements'])} (duty-standby {function['id']})",
            f"{instance}(Auto := {function['auto']}, Level := {level}.Value, LevelInvalid := {level}.Invalid, "
            f"StartLevel := {real(function['startLevel'])}, StopLevel := {real(function['stopLevel'])}, "
            f"Running1 := fb{first}.Running, Running2 := fb{second}.Running, Failed1 := fb{first}.Failed, Failed2 := fb{second}.Failed, "
            f"Reset := {function['reset']});",
            "",
        ]
    drivers: dict[str, tuple[str, list[str]]] = {}  # output tag -> (expression, requirements)
    for function in motors:
        instance = f"fb{function['id']}"
        main_locals.append((instance, "FB_Motor", None))
        sources = []
        if function["id"] in duty_of:
            duty, index, auto = duty_of[function["id"]]
            sources.append(f"{duty}.Run{index}")
            if "manual" in function:
                sources.append(f"(NOT {auto} AND {function['manual']})")
        elif "manual" in function:
            sources.append(function["manual"])
        start = " OR ".join(sources) if sources else "FALSE"
        # The motor's own start carries its output's interlocks too: a blocked contactor must not wait for feedback
        # and latch Failed.
        gates = [blocker for interlock in request.interlocks if interlock["output"].upper() == function["run"].upper() for blocker in interlock["blockedBy"]]
        if gates and start != "FALSE":
            start = (f"({start})" if " OR " in start else start) + "".join(f" AND NOT {gate}" for gate in gates)
        feedback = function.get("feedback", "TRUE")
        time = duration(function["feedbackTime"]) if "feedbackTime" in function else "T#0S"
        body += [
            f"{_req(function['requirements'])} (motor {function['id']})",
            f"{instance}(Start := {start}, Feedback := {feedback}, Fault := {function.get('fault', 'FALSE')}, "
            f"FeedbackTime := {time}, Reset := {function.get('reset', 'FALSE')});",
            f"{function['id']}_Status.Run := {instance}.Run;",
            f"{function['id']}_Status.Running := {instance}.Running;",
            f"{function['id']}_Status.Failed := {instance}.Failed;",
            "",
        ]
        drivers[function["run"]] = (f"{instance}.Run", function["requirements"])
    for function in alarms:
        instance = f"fb{function['id']}"
        main_locals.append((instance, "FB_AlarmHigh", None))
        source = f"fb{function['input']}"
        body += [
            f"{_req(function['requirements'])} (analog-alarm {function['id']})",
            f"{instance}(Value := {source}.Value, Invalid := {source}.Invalid, Limit := {real(function['high'])}, Hysteresis := {real(function['hysteresis'])});",
            "",
        ]
        drivers[function["output"]] = (f"{instance}.Alarm", function["requirements"])
    for sig in analog_out:
        low, high = sig["raw"]["min"], sig["raw"]["max"]
        eng_min, eng_max = real(sig["engineering"]["min"]), real(sig["engineering"]["max"])
        body += [
            f"{_req(sig['requirements'])} (analog output {sig['tag']}, {sig['range']})",
            f"IF {sig['tag']} < {eng_min} THEN",
            f"    {sig['tag']}_Raw := {low};",
            f"ELSIF {sig['tag']} > {eng_max} THEN",
            f"    {sig['tag']}_Raw := {high};",
            "ELSE",
            f"    {sig['tag']}_Raw := REAL_TO_INT({real(low)} + ({sig['tag']} - {eng_min}) * {real(high - low)} / ({eng_max} - {eng_min}));",
            "END_IF;",
            "",
        ]
    blockers: dict[str, list[tuple[str, list[str], str]]] = {}
    for interlock in request.interlocks:
        for blocker in interlock["blockedBy"]:
            blockers.setdefault(interlock["output"], []).append((blocker, interlock["requirements"], interlock["id"]))
    outputs = [sig["tag"] for sig in request.signals if sig["class"] == "DO"] + [tag for tag in drivers if tag not in signals]
    outputs += [tag for tag in blockers if tag not in outputs]
    if outputs:
        body.append("// Outputs, each with its interlocks")
    for tag in outputs:
        expression, reqs = drivers.get(tag, ("FALSE", []))
        reqs = list(reqs) + (signals[tag]["requirements"] if tag in signals else [])
        ids = []
        terms = [expression]
        for blocker, blocker_reqs, interlock_id in blockers.get(tag, []):
            reqs += blocker_reqs
            ids.append(interlock_id)
            if expression != "FALSE":
                terms.append(f"NOT {blocker}")
        note = f" (interlock {', '.join(dict.fromkeys(ids))})" if ids else (" (no function drives this output)" if expression == "FALSE" else "")
        body.append(f"{_req(reqs)}{note}")
        body.append(f"{tag} := {' AND '.join(terms)};")
    main = Pou("PRG_Main", "program", "program/prg_main.st", sorted({r for r in request.requirements}), locals=main_locals, body="\n".join(body).rstrip() + "\n")
    main.requirements = list(request.requirements)
    pous.append(main)

    files: dict[str, str] = {}
    if data_types:
        lines = [header, "TYPE"]
        for name, fields in data_types:
            lines.append(f"    {name} : STRUCT")
            lines += [f"        {field_name} : {kind};" for field_name, kind, _ in fields]
            lines.append("    END_STRUCT;")
        lines.append("END_TYPE")
        files["program/types.st"] = "\n".join(lines) + "\n"
    lines = [header, _req(list(request.requirements)), "VAR_GLOBAL"]
    for entry in globals_:
        at = f" AT {entry['address']}" if entry["address"] else ""
        lines.append(f"    {entry['name']}{at} : {entry['type']}; // {entry['comment']}")
    lines.append("END_VAR")
    files["program/gvl.st"] = "\n".join(lines) + "\n"
    for pou in pous:
        files[pou.file] = render_pou(pou, header)
    return Program(data_types, pous, globals_, files)
