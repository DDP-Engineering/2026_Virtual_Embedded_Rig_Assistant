"""A scan-cycle interpreter of the Structured Text subset plc-tool generates (spec REQ-DATA-1c345177 section 5;
REQ-FUNC-9f3dd79c, REQ-REL-8cd28bdd).

The ST files are parsed by the byte-identical copy of plc-tool's `stparse.py`; this module turns its syntax tree into
Python closures once and runs the one PROGRAM once per scan on simulated time. Anything outside the subset (an
unparsed construct, a missing or second PROGRAM, an unknown type, variable, function or function block, a call form
it does not know) is refused as Unsupported before anything runs: the interpreter never guesses. ST text is data;
nothing here evaluates it as Python.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable
from typing import Any

from . import stparse

INTEGERS = {"INT": (-32768, 32767), "DINT": (-(2**31), 2**31 - 1), "WORD": (0, 65535), "DWORD": (0, 2**32 - 1)}
ELEMENTARY = ("BOOL", "REAL", "TIME", *INTEGERS)
TON_VARS = {"IN": ("BOOL", "input"), "PT": ("TIME", "input"), "Q": ("BOOL", "output"), "ET": ("TIME", "output")}
TRIG_VARS = {"CLK": ("BOOL", "input"), "Q": ("BOOL", "output")}
# The IEC standard function blocks the simulator runs: timers on simulated time and edge detection.
STANDARD = {"TON": TON_VARS, "TOF": TON_VARS, "TP": TON_VARS, "R_TRIG": TRIG_VARS, "F_TRIG": TRIG_VARS}
TIME_PART = re.compile(r"(\d+(?:\.\d+)?)(MS|D|H|M|S)", re.IGNORECASE)
POU_KEY = "\x00pou"
MAX_DEPTH = 16

Frame = dict[str, Any]
Expr = Callable[[Frame], Any]
Stmt = Callable[[Frame], None]


class Unsupported(Exception):
    """The program lies outside the simulator subset: refused as program-unsupported."""


class RunError(Exception):
    """A runtime fault of the simulated program (division by zero): the scenario ends as an error."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class _Return(Exception):
    pass


def time_ms(text: str) -> int:
    """T#5S, T#100MS, TIME#1M30S, T#1.5S as integer milliseconds."""
    body = text.split("#", 1)[1].replace("_", "").upper()
    negative = body.startswith("-")
    body = body.lstrip("-")
    total = 0.0
    position = 0
    scale = {"D": 86_400_000, "H": 3_600_000, "M": 60_000, "S": 1000, "MS": 1}
    for match in TIME_PART.finditer(body):
        if match.start() != position:
            raise Unsupported(f"time literal {text} is outside the subset")
        total += float(match.group(1)) * scale[match.group(2).upper()]
        position = match.end()
    if position != len(body) or not body:
        raise Unsupported(f"time literal {text} is outside the subset")
    return -round(total) if negative else round(total)


def wrap(type_: str, value: Any) -> Any:
    """A value stored into a variable of the type: BOOL, REAL (binary64), TIME (ms) or a wrapping integer."""
    if type_ == "BOOL":
        return bool(value)
    if type_ == "REAL":
        return float(value)
    if isinstance(value, float):
        if not math.isfinite(value):
            raise RunError("real-overflow", "A REAL value is infinite or not a number.")
        value = math.trunc(value)
    if type_ == "TIME":
        return int(value)
    low, high = INTEGERS[type_]
    span = high - low + 1
    return (int(value) - low) % span + low


def _round_away(value: float) -> int:
    if not math.isfinite(value):
        raise RunError("real-overflow", "A REAL value is infinite or not a number.")
    return int(math.floor(value + 0.5)) if value >= 0 else int(math.ceil(value - 0.5))


def _divide(left: Any, right: Any) -> Any:
    if right == 0:
        raise RunError("division-by-zero", "The program divided by zero.")
    if isinstance(left, int) and isinstance(right, int) and not isinstance(left, bool) and not isinstance(right, bool):
        quotient = abs(left) // abs(right)
        return quotient if (left >= 0) == (right >= 0) else -quotient
    return left / right


def _modulo(left: Any, right: Any) -> Any:
    if right == 0:
        raise RunError("division-by-zero", "The program took a modulo by zero.")
    return left - right * _divide(left, right)


def _logic(operator: str) -> Callable[[Any, Any], Any]:
    def apply(left: Any, right: Any) -> Any:
        if isinstance(left, bool) and isinstance(right, bool):
            return {"AND": left and right, "OR": left or right, "XOR": left != right}[operator]
        return {"AND": left & right, "OR": left | right, "XOR": left ^ right}[operator]

    return apply


BINARY: dict[str, Callable[[Any, Any], Any]] = {
    "AND": _logic("AND"),
    "OR": _logic("OR"),
    "XOR": _logic("XOR"),
    "=": lambda a, b: a == b,
    "<>": lambda a, b: a != b,
    "<": lambda a, b: a < b,
    ">": lambda a, b: a > b,
    "<=": lambda a, b: a <= b,
    ">=": lambda a, b: a >= b,
    "+": lambda a, b: a + b,
    "-": lambda a, b: a - b,
    "*": lambda a, b: a * b,
    "/": _divide,
    "MOD": _modulo,
}
FUNCTIONS: dict[str, tuple[int, Callable[..., Any]]] = {
    "INT_TO_REAL": (1, float),
    "DINT_TO_REAL": (1, float),
    "REAL_TO_INT": (1, lambda x: wrap("INT", _round_away(x))),
    "REAL_TO_DINT": (1, lambda x: wrap("DINT", _round_away(x))),
    "INT_TO_DINT": (1, int),
    "DINT_TO_INT": (1, lambda x: wrap("INT", x)),
    "BOOL_TO_INT": (1, int),
    "ABS": (1, abs),
    "MIN": (-2, min),
    "MAX": (-2, max),
    "LIMIT": (3, lambda low, value, high: min(max(value, low), high)),
    "SEL": (3, lambda gate, first, second: second if gate else first),
}


class Program:
    """One loaded application: types, function blocks, globals and the PROGRAM, compiled once."""

    def __init__(self, sources: dict[str, str], cycle: int) -> None:
        self.cycle = cycle
        self.now = 0
        self.scans = 0
        self.structs: dict[str, dict[str, tuple[str, Any]]] = {}
        self.blocks: dict[str, stparse.Pou] = {}
        global_decls: list[stparse.Decl] = []
        programs: list[stparse.Pou] = []
        units = []
        for path, text in sources.items():
            # stparse reads VAR_IN_OUT as inputs and VAR_TEMP as locals; their call semantics (by reference, reset per
            # call) differ, so they are refused instead of run with the wrong meaning.
            for token in stparse.tokenize(text):
                if token.kind == "ident" and token.upper in ("VAR_IN_OUT", "VAR_TEMP"):
                    raise Unsupported(f"{path}:{token.line}: {token.upper} is outside the simulator subset")
            unit = stparse.parse(path, text)
            if unit.unparsed:
                line, what = unit.unparsed[0]
                raise Unsupported(f"{path}:{line}: {what}")
            units.append(unit)
        # Enumeration values become integer literals; an enumeration variable holds its value's integer (DINT).
        self.enums, problems = stparse.resolve_enums(units)
        if problems:
            path, line, what = problems[0]
            raise Unsupported(f"{path}:{line}: {what}")
        for unit in units:
            for decl in [*unit.globals, *(field for fields in unit.types.values() for field in fields), *(d for pou in unit.pous for d in pou.decls)]:
                if decl.type.upper() in self.enums:
                    decl.type = "DINT"
        for unit in units:
            path = unit.path
            for name, fields in unit.types.items():
                key = name.upper()
                if key in self.structs:
                    raise Unsupported(f"{path}: type {name} is declared twice")
                self.structs[key] = {item.name.upper(): (item.type.upper(), item.initial) for item in fields}
            global_decls += unit.globals
            for pou in unit.pous:
                if pou.kind == "program":
                    programs.append(pou)
                else:
                    if pou.name.upper() in self.blocks or pou.name.upper() in STANDARD:
                        raise Unsupported(f"{path}: function block {pou.name} is declared twice")
                    self.blocks[pou.name.upper()] = pou
        if len(programs) != 1:
            raise Unsupported(f"the simulator runs exactly one PROGRAM; the application has {len(programs)} ({', '.join(p.name for p in programs)[:200]})")
        self.program = programs[0]
        self.global_types: dict[str, tuple[str, Any]] = {}
        for decl in global_decls:
            if decl.name.upper() in self.global_types:
                raise Unsupported(f"global variable {decl.name} is declared twice")
            self._check_type(decl.type.upper(), 0)
            self.global_types[decl.name.upper()] = (decl.type.upper(), decl.initial)
        self.var_types: dict[str, dict[str, tuple[str, Any, str]]] = {}
        for name, pou in [*self.blocks.items(), (self.program.name.upper(), self.program)]:
            table: dict[str, tuple[str, Any, str]] = {}
            for decl in pou.decls:
                if decl.address is not None:
                    raise Unsupported(f"{pou.name}: located variable {decl.name} inside a POU is outside the subset")
                self._check_type(decl.type.upper(), 0)
                table[decl.name.upper()] = (decl.type.upper(), decl.initial, decl.section)
            self.var_types[name] = table
        self.bodies: dict[str, list[Stmt]] = {}
        for name, pou in [*self.blocks.items(), (self.program.name.upper(), self.program)]:
            self.bodies[name] = self._block(pou.body, name)
        self.globals: Frame = {}
        self.frame: Frame = {}
        self.cold_start()

    # types and values
    def _check_type(self, type_: str, depth: int) -> None:
        if depth > MAX_DEPTH:
            raise Unsupported(f"type {type_} nests deeper than {MAX_DEPTH} levels")
        if type_ in ELEMENTARY or type_ in STANDARD:
            return
        if type_ in self.structs:
            for field_type, _ in self.structs[type_].values():
                self._check_type(field_type, depth + 1)
            return
        if type_ in self.blocks:
            for decl in self.blocks[type_].decls:
                self._check_type(decl.type.upper(), depth + 1)
            return
        raise Unsupported(f"type {type_} is outside the simulator subset")

    def _literal(self, type_: str, initial: Any) -> Any:
        if initial is None:
            return {"BOOL": False, "REAL": 0.0}.get(type_, 0)
        if isinstance(initial, str):
            if initial.upper().startswith(("T#", "TIME#")):
                return wrap(type_, time_ms(initial))
            prefix, _, text = initial.partition("#")
            if prefix.upper() == "BOOL":
                return text.upper() in ("TRUE", "1")
            try:
                return wrap(type_, float(text) if "." in text else stparse._int(text))
            except ValueError as error:
                raise Unsupported(f"literal {initial} is outside the subset") from error
        return wrap(type_, initial)

    def _instance(self, type_: str, initial: Any = None) -> Any:
        if type_ in ELEMENTARY:
            return self._literal(type_, initial)
        if type_ in STANDARD:
            state = {name: (False if var_type == "BOOL" else 0) for name, (var_type, _) in STANDARD[type_].items()}
            return {POU_KEY: type_, **state, "\x00start": 0, "\x00prev": False}
        if type_ in self.structs:
            return {name: self._instance(field_type, field_initial) for name, (field_type, field_initial) in self.structs[type_].items()}
        frame: Frame = {POU_KEY: type_}
        for name, (var_type, var_initial, _) in self.var_types[type_].items():
            frame[name] = self._instance(var_type, var_initial)
        return frame

    def cold_start(self, keep: dict[str, Any] | None = None) -> None:
        """Every variable to its initial value; `keep` (tag -> value) is written back afterwards (field inputs)."""
        self.globals = {name: self._instance(type_, initial) for name, (type_, initial) in self.global_types.items()}
        self.frame = {POU_KEY: self.program.name.upper()}
        for name, (var_type, var_initial, _) in self.var_types[self.program.name.upper()].items():
            self.frame[name] = self._instance(var_type, var_initial)
        for tag, value in (keep or {}).items():
            self.write(tag, value)

    # name resolution: (root, keys, type) where root is "local" or "global"
    def _member_type(self, type_: str, member: str, where: str) -> str:
        if type_ in self.structs and member in self.structs[type_]:
            return self.structs[type_][member][0]
        if type_ in STANDARD and member in STANDARD[type_]:
            return STANDARD[type_][member][0]
        if type_ in self.var_types and type_ != self.program.name.upper() and member in self.var_types[type_]:
            return self.var_types[type_][member][0]
        raise Unsupported(f"{where}: {type_} has no member {member}")

    def resolve(self, parts: list[str], scope: str | None, where: str) -> tuple[str, list[str], str]:
        keys = [part.upper() for part in parts]
        table = self.var_types.get(scope or "", {})
        if keys[0] in table:
            root, type_ = "local", table[keys[0]][0]
        elif keys[0] in self.global_types:
            root, type_ = "global", self.global_types[keys[0]][0]
        else:
            raise Unsupported(f"{where}: unknown variable {'.'.join(parts)}")
        for member in keys[1:]:
            type_ = self._member_type(type_, member, where)
        return root, keys, type_

    def _getter(self, root: str, keys: list[str]) -> Expr:
        program = self
        if root == "global":
            if len(keys) == 1:
                key = keys[0]
                return lambda frame: program.globals[key]
            if len(keys) == 2:
                first, second = keys
                return lambda frame: program.globals[first][second]

            def global_path(frame: Frame) -> Any:
                value: Any = program.globals
                for key in keys:
                    value = value[key]
                return value

            return global_path
        if len(keys) == 1:
            key = keys[0]
            return lambda frame: frame[key]
        if len(keys) == 2:
            first, second = keys
            return lambda frame: frame[first][second]

        def local_path(frame: Frame) -> Any:
            value: Any = frame
            for key in keys:
                value = value[key]
            return value

        return local_path

    def _container(self, root: str, keys: list[str]) -> Expr:
        """The dict holding the last key."""
        if len(keys) == 1:
            return (lambda frame: self.globals) if root == "global" else (lambda frame: frame)
        return self._getter(root, keys[:-1])

    # tags from the plan (globals and members of globals)
    def write(self, tag: str, value: Any) -> None:
        root, keys, type_ = self.resolve(tag.split("."), None, f"tag {tag}")
        self._container(root, keys)(self.frame)[keys[-1]] = wrap(type_, value)

    def read(self, tag: str) -> Any:
        root, keys, _ = self.resolve(tag.split("."), None, f"tag {tag}")
        value = self._getter(root, keys)(self.frame)
        if isinstance(value, float) and not math.isfinite(value):
            raise RunError("real-overflow", f"{tag} is infinite or not a number.")
        return value

    # compilation
    def _expr(self, node: Any, scope: str) -> Expr:
        kind = node[0]
        if kind == "lit":
            _, type_, value = node
            if type_ == "TIME":
                constant: Any = time_ms(value)
            elif type_ in ("BOOL", "ANYINT", "REAL") or type_ in self.enums:
                constant = value
            else:
                constant = self._literal(type_, value)
            return lambda frame: constant
        if kind == "name":
            _, parts, line = node
            root, keys, type_ = self.resolve(parts, scope, f"{scope} line {line}")
            if type_ not in ELEMENTARY:
                raise Unsupported(f"{scope} line {line}: {'.'.join(parts)} is a {type_}, not a value")
            return self._getter(root, keys)
        if kind == "bin":
            _, operator, left_node, right_node = node
            if operator not in BINARY:
                raise Unsupported(f"{scope}: operator {operator} is outside the subset")
            left, right, apply = self._expr(left_node, scope), self._expr(right_node, scope), BINARY[operator]
            if operator == "AND":
                return lambda frame: (lambda a: (a and right(frame)) if isinstance(a, bool) else apply(a, right(frame)))(left(frame))
            if operator == "OR":
                return lambda frame: (lambda a: (a or right(frame)) if isinstance(a, bool) else apply(a, right(frame)))(left(frame))
            return lambda frame: apply(left(frame), right(frame))
        if kind == "un":
            _, operator, operand_node = node
            operand = self._expr(operand_node, scope)
            if operator == "NOT":

                def negate(frame: Frame) -> Any:
                    value = operand(frame)
                    if not isinstance(value, bool):
                        # The width of a bit string is not known inside an expression: never guessed.
                        raise RunError("program-unsupported", "NOT of a bit string (WORD, DWORD) is outside the simulator subset.")
                    return not value

                return negate
            return lambda frame: -operand(frame)
        if kind == "call":
            _, name, arg_nodes, line = node
            entry = FUNCTIONS.get(name.upper())
            if entry is None:
                raise Unsupported(f"{scope} line {line}: function {name} is outside the simulator subset")
            arity, function = entry
            if (arity >= 0 and len(arg_nodes) != arity) or (arity < 0 and len(arg_nodes) < -arity):
                raise Unsupported(f"{scope} line {line}: {name} takes {abs(arity)} arguments")
            args = [self._expr(item, scope) for item in arg_nodes]
            return lambda frame: function(*(arg(frame) for arg in args))
        raise Unsupported(f"{scope}: expression {kind} is outside the subset")

    def _block(self, statements: list[Any], scope: str) -> list[Stmt]:
        return [self._stmt(statement, scope) for statement in statements]

    def _stmt(self, node: Any, scope: str) -> Stmt:
        kind = node[0]
        if kind == "assign":
            _, target, value_node, line = node
            root, keys, type_ = self.resolve(target[1], scope, f"{scope} line {line}")
            if type_ not in ELEMENTARY:
                raise Unsupported(f"{scope} line {line}: assigning a whole {type_} is outside the subset")
            container, key, value = self._container(root, keys), keys[-1], self._expr(value_node, scope)

            def assign(frame: Frame) -> None:
                container(frame)[key] = wrap(type_, value(frame))

            return assign
        if kind == "call":
            _, target, params, line = node
            root, keys, type_ = self.resolve(target[1], scope, f"{scope} line {line}")
            if type_ in STANDARD:
                inputs = {name: var_type for name, (var_type, section) in STANDARD[type_].items() if section == "input"}
            elif type_ in self.blocks:
                inputs = {name: var_type for name, (var_type, _, section) in self.var_types[type_].items() if section == "input"}
            else:
                raise Unsupported(f"{scope} line {line}: {'.'.join(target[1])} is a {type_}, not a function block instance")
            assignments = []
            for name, expression, param_line in params:
                if name.upper() not in inputs:
                    raise Unsupported(f"{scope} line {param_line}: {type_} has no input {name}")
                assignments.append((name.upper(), inputs[name.upper()], self._expr(expression, scope)))
            instance = self._getter(root, keys)
            program = self

            if type_ in STANDARD:
                standard = getattr(program, f"_{type_.lower()}")

                def call_standard(frame: Frame) -> None:
                    target_frame = instance(frame)
                    for key, var_type, expression in assignments:
                        target_frame[key] = wrap(var_type, expression(frame))
                    standard(target_frame)

                return call_standard
            body_name = type_

            def call_block(frame: Frame) -> None:
                target_frame = instance(frame)
                for key, var_type, expression in assignments:
                    target_frame[key] = wrap(var_type, expression(frame))
                program._run(body_name, target_frame)

            return call_block
        if kind == "if":
            _, branches, otherwise, _line = node
            compiled = [(self._expr(condition, scope), self._block(body, scope)) for condition, body in branches]
            fallback = self._block(otherwise or [], scope)

            def branch(frame: Frame) -> None:
                for condition, body in compiled:
                    if condition(frame):
                        for statement in body:
                            statement(frame)
                        return
                for statement in fallback:
                    statement(frame)

            return branch
        if kind == "case":
            _, selector_node, branches, otherwise, _line = node
            selector = self._expr(selector_node, scope)
            table: dict[int, list[Stmt]] = {}
            for labels, body, _label_line in branches:
                compiled_body = self._block(body, scope)
                for label in labels:
                    table.setdefault(label, compiled_body)
            fallback = self._block(otherwise or [], scope)

            def case(frame: Frame) -> None:
                for statement in table.get(selector(frame), fallback):
                    statement(frame)

            return case
        if kind == "return":

            def leave(frame: Frame) -> None:
                raise _Return()

            return leave
        raise Unsupported(f"{scope}: statement {kind} is outside the subset")

    # execution
    def _ton(self, frame: Frame) -> None:
        if frame["IN"]:
            if not frame["\x00prev"]:
                frame["\x00start"] = self.now
            elapsed = self.now - frame["\x00start"]
            frame["Q"] = elapsed >= frame["PT"]
            frame["ET"] = min(elapsed, frame["PT"])
        else:
            frame["Q"] = False
            frame["ET"] = 0
        frame["\x00prev"] = frame["IN"]

    def _tof(self, frame: Frame) -> None:
        """Q follows IN at once and stays TRUE for PT after IN falls."""
        if frame["IN"]:
            frame["Q"] = True
            frame["ET"] = 0
        else:
            if frame["\x00prev"]:
                frame["\x00start"] = self.now
            if frame["Q"]:
                elapsed = self.now - frame["\x00start"]
                frame["ET"] = min(elapsed, frame["PT"])
                frame["Q"] = elapsed < frame["PT"]
        frame["\x00prev"] = frame["IN"]

    def _tp(self, frame: Frame) -> None:
        """A rising IN starts a pulse of PT that IN cannot shorten or retrigger."""
        if frame["IN"] and not frame["\x00prev"] and not frame["Q"]:
            frame["\x00start"] = self.now
            frame["Q"] = True
        if frame["Q"]:
            elapsed = self.now - frame["\x00start"]
            frame["ET"] = min(elapsed, frame["PT"])
            frame["Q"] = elapsed < frame["PT"]
        elif not frame["IN"]:
            frame["ET"] = 0
        frame["\x00prev"] = frame["IN"]

    def _r_trig(self, frame: Frame) -> None:
        frame["Q"] = frame["CLK"] and not frame["\x00prev"]
        frame["\x00prev"] = frame["CLK"]

    def _f_trig(self, frame: Frame) -> None:
        frame["Q"] = not frame["CLK"] and frame["\x00prev"]
        frame["\x00prev"] = frame["CLK"]

    def _run(self, name: str, frame: Frame) -> None:
        try:
            for statement in self.bodies[name]:
                statement(frame)
        except _Return:
            pass

    def scan(self) -> None:
        """One cycle: simulated time advances by the cycle, then the PROGRAM runs once."""
        self.now += self.cycle
        self.scans += 1
        self._run(self.program.name.upper(), self.frame)
