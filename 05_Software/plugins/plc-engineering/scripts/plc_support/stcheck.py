"""Static rules over the parsed ST subset (spec REQ-DATA-24a47b35 section 5; REQ-FUNC-469cc8aa, REQ-REL-7aff021a).

Types, addressing, usage, CASE states and reset, interlocks and timers, checked within the parser's domain. Passing
is not vendor compilation and does not validate a safety function; a construct outside the subset is an `unparsed`
finding and makes the status incomplete.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from . import CHECK_STATEMENT
from .stparse import ELEMENTARY, Decl, Pou, Unit, parse, resolve_enums

FINDING_LIMIT = 2000
NUMERIC = {"INT": 1, "DINT": 2, "REAL": 3}
BITS = ("WORD", "DWORD")
TIMERS = {
    "TON": ({"IN": "BOOL", "PT": "TIME"}, {"Q": "BOOL", "ET": "TIME"}),
    "TOF": ({"IN": "BOOL", "PT": "TIME"}, {"Q": "BOOL", "ET": "TIME"}),
    "TP": ({"IN": "BOOL", "PT": "TIME"}, {"Q": "BOOL", "ET": "TIME"}),
}
# Standard function blocks without time: edge detection.
TRIGGERS = {
    "R_TRIG": ({"CLK": "BOOL"}, {"Q": "BOOL"}),
    "F_TRIG": ({"CLK": "BOOL"}, {"Q": "BOOL"}),
}
FUNCTIONS = {
    "INT_TO_REAL": (("INT",), "REAL"),
    "REAL_TO_INT": (("REAL",), "INT"),
    "INT_TO_DINT": (("INT",), "DINT"),
    "DINT_TO_REAL": (("DINT",), "REAL"),
    "DINT_TO_INT": (("DINT",), "INT"),
}
ADDRESS_TYPES = {"X": ("BOOL",), "W": ("INT", "WORD"), "D": ("DINT", "REAL", "DWORD")}
WARNINGS = {"state-unreachable", "case-no-else", "unused", "input-unread", "output-unwritten", "analog-invalid-unhandled", "exchange-stale"}


def assignable(target: str | None, source: str | None) -> bool:
    if target is None or source is None:
        return True
    target, source = target.upper(), source.upper()
    if target == source:
        return True
    if source == "ANYINT":
        return target in NUMERIC or target in BITS
    if target in NUMERIC and source in NUMERIC:
        return NUMERIC[source] <= NUMERIC[target]
    return target == "DWORD" and source == "WORD"


@dataclass
class Scope:
    pou: Pou | None
    names: dict[str, Decl]
    file: str


@dataclass
class Checker:
    units: list[Unit]
    tags: dict[str, dict[str, Any]] | None
    interlocks: dict[str, list[str]]
    findings: list[dict[str, Any]] = field(default_factory=list)
    structs: dict[str, dict[str, str]] = field(default_factory=dict)
    fbs: dict[str, tuple[dict[str, str], dict[str, str]]] = field(default_factory=dict)
    globals: dict[str, tuple[Decl, str]] = field(default_factory=dict)
    reads: set[tuple[str, str]] = field(default_factory=set)
    writes: set[tuple[str, str]] = field(default_factory=set)
    calls: dict[tuple[str, str], int] = field(default_factory=dict)
    member_reads: set[tuple[str, str, str]] = field(default_factory=set)
    reported: set[tuple[str, str, str]] = field(default_factory=set)
    enums: dict[str, dict[str, int]] = field(default_factory=dict)

    def add(self, code: str, file: str, line: int, message: str) -> None:
        if len(self.findings) < FINDING_LIMIT:
            severity = "unparsed" if code == "unparsed" else ("warning" if code in WARNINGS else "error")
            self.findings.append({"code": code, "severity": severity, "file": file, "line": line, "message": message[:500]})

    # symbol tables
    def collect(self) -> None:
        for unit in self.units:
            for line, what in unit.unparsed:
                self.add("unparsed", unit.path, line, f"Outside the parser subset, skipped: {what}.")
            for name, fields in unit.types.items():
                self.structs[name.upper()] = {f.name.upper(): f.type.upper() for f in fields}
            for pou in unit.pous:
                if pou.kind == "functionBlock":
                    inputs = {d.name.upper(): d.type.upper() for d in pou.decls if d.section == "input"}
                    outputs = {d.name.upper(): d.type.upper() for d in pou.decls if d.section == "output"}
                    self.fbs[pou.name.upper()] = (inputs, outputs)
        for name, pair in (*TIMERS.items(), *TRIGGERS.items()):
            self.fbs.setdefault(name, pair)
        addresses: dict[str, tuple[str, str]] = {}
        for unit in self.units:
            for decl in unit.globals:
                key = decl.name.upper()
                if key in self.globals:
                    self.add("address-duplicate" if decl.address else "undeclared", unit.path, decl.line, f"{decl.name} is declared twice.")
                self.globals[key] = (decl, unit.path)
                self.check_type_name(decl, unit.path)
                if decl.address:
                    self.check_address(decl, unit.path, addresses)
            for pou in unit.pous:
                for decl in pou.decls:
                    self.check_type_name(decl, unit.path)
                    if decl.address:
                        self.add("address-type", unit.path, decl.line, f"{decl.name}: AT addresses belong to VAR_GLOBAL in this subset.")

    def check_type_name(self, decl: Decl, file: str) -> None:
        kind = decl.type.upper()
        if kind not in ELEMENTARY and kind not in self.structs and kind not in self.fbs and kind not in self.enums:
            self.add("undeclared", file, decl.line, f"{decl.name} has type {decl.type}, which is neither elementary nor declared.")

    def check_address(self, decl: Decl, file: str, addresses: dict[str, tuple[str, str]]) -> None:
        address = decl.address or ""
        size = address[2] if len(address) > 2 and address[2] in "XWD" else "X"
        if decl.type.upper() not in ADDRESS_TYPES[size]:
            self.add("address-type", file, decl.line, f"{decl.name} AT {address} has type {decl.type}; {address[:3]} takes {' or '.join(ADDRESS_TYPES[size])}.")
        if address in addresses:
            self.add("address-duplicate", file, decl.line, f"{decl.name} AT {address} repeats the address of {addresses[address][0]}.")
        else:
            addresses[address] = (decl.name, file)
        if self.tags is not None:
            entry = self.tags.get(decl.name.upper())
            if entry is None or not entry.get("address"):
                self.add("address-unknown", file, decl.line, f"{decl.name} AT {address} is not an addressed tag of the tag table.")
            elif entry["address"].upper() != address:
                self.add("address-mismatch", file, decl.line, f"{decl.name} AT {address}; the tag table has {entry['address']}.")

    # scopes and names
    def lookup(self, scope: Scope, name: str) -> tuple[str, Decl] | None:
        key = name.upper()
        if key in scope.names:
            return (f"{scope.pou.name if scope.pou else ''}:", scope.names[key])
        if key in self.globals:
            return ("", self.globals[key][0])
        return None

    def undeclared(self, scope: Scope, name: str, line: int, what: str = "") -> None:
        token = (scope.file, scope.pou.name if scope.pou else "", name.upper())
        if token not in self.reported:
            self.reported.add(token)
            self.add("undeclared", scope.file, line, f"{name} is not declared{what}.")

    def ref_type(self, scope: Scope, ref: tuple[Any, ...], write: bool = False) -> str | None:
        _, parts, line = ref
        found = self.lookup(scope, parts[0])
        if found is None:
            self.undeclared(scope, parts[0], line)
            return None
        owner, decl = found
        key = (owner, decl.name.upper())
        (self.writes if write and len(parts) == 1 else self.reads).add(key)
        if write and len(parts) > 1:
            self.writes.add(key)
        kind = decl.type.upper()
        for member in parts[1:]:
            if kind in self.structs:
                kind_next = self.structs[kind].get(member.upper())
            elif kind in self.fbs:
                inputs, outputs = self.fbs[kind]
                kind_next = outputs.get(member.upper()) or inputs.get(member.upper())
                if not write:
                    self.member_reads.add((owner, decl.name.upper(), member.upper()))
            else:
                kind_next = None
            if kind_next is None:
                self.undeclared(scope, f"{'.'.join(parts)}", line, f" (no member {member} in {kind})")
                return None
            kind = kind_next
        return kind

    def expr(self, scope: Scope, node: Any) -> str | None:
        tag = node[0]
        if tag == "lit":
            return node[1]
        if tag == "name":
            return self.ref_type(scope, node)
        if tag == "call":
            _, name, args, line = node
            signature = FUNCTIONS.get(name.upper())
            kinds = [self.expr(scope, arg) for arg in args]
            if name.upper() == "ABS" and len(args) == 1:
                return kinds[0] if kinds[0] in (*NUMERIC, "ANYINT", None) else self.mismatch(scope, line, f"ABS takes a number, not {kinds[0]}")
            if signature is None:
                self.undeclared(scope, name, line, " (not a function of the subset)")
                return None
            wanted, result = signature
            if len(args) != len(wanted):
                return self.mismatch(scope, line, f"{name} takes {len(wanted)} argument(s)")
            for kind, need in zip(kinds, wanted):
                if not assignable(need, kind):
                    self.mismatch(scope, line, f"{name} takes {need}, not {kind}")
            return result
        if tag == "un":
            kind = self.expr(scope, node[2])
            if kind is None:
                return None
            if node[1] == "NOT":
                return kind if kind in ("BOOL", *BITS) else self.mismatch(scope, _line(node), f"NOT takes BOOL, not {kind}")
            return kind if kind in (*NUMERIC, "ANYINT", "TIME") else self.mismatch(scope, _line(node), f"'-' takes a number, not {kind}")
        _, operator, left, right = node
        a, b = self.expr(scope, left), self.expr(scope, right)
        if a is None or b is None:
            return "BOOL" if operator in ("=", "<>", "<", ">", "<=", ">=") else None
        line = _line(node)
        if operator in ("AND", "OR", "XOR"):
            if a == b and a in ("BOOL", *BITS):
                return a
            return self.mismatch(scope, line, f"{operator} joins {a} and {b}")
        numeric = {"ANYINT", *NUMERIC}
        if operator in ("=", "<>", "<", ">", "<=", ">="):
            if (a in numeric and b in numeric) or a == b:
                return "BOOL"
            return self.mismatch(scope, line, f"{operator} compares {a} and {b}")
        if a in numeric and b in numeric:
            if a == "ANYINT":
                return b
            if b == "ANYINT":
                return a
            return a if NUMERIC[a] >= NUMERIC[b] else b
        if a == b == "TIME" and operator in ("+", "-"):
            return "TIME"
        return self.mismatch(scope, line, f"{operator} on {a} and {b}")

    def mismatch(self, scope: Scope, line: int, message: str) -> None:
        self.add("type-mismatch", scope.file, line, message + ".")
        return None

    # statements
    def walk(self, scope: Scope, statements: list[Any], cases: list[tuple[str, list[int]]], states: dict[str, Any]) -> None:
        for statement in statements:
            kind = statement[0]
            if kind == "assign":
                _, target, value, line = statement
                target_type = self.ref_type(scope, target, write=True)
                value_type = self.expr(scope, value)
                if not assignable(target_type, value_type):
                    self.mismatch(scope, line, f"{'.'.join(target[1])} is {target_type}, assigned {value_type}")
                found = self.lookup(scope, target[1][0])
                if found and len(target[1]) == 1:
                    owner, decl = found
                    if owner == "" and (decl.address or "").startswith("%I"):
                        self.add("input-write", scope.file, line, f"{decl.name} is an input at {decl.address}; the program must not write it.")
                    if owner == "" and decl.name.upper() in self.interlocks:
                        self.interlock(scope, decl.name, value, line)
                    if value[0] == "lit" and (value[1] == "ANYINT" or value[1] in self.enums):
                        key = f"{owner}{decl.name.upper()}"
                        inside = [labels for var, labels in cases if var == key]
                        states.setdefault(key, {"assigned": [], "cases": []})["assigned"].append((value[2], inside[-1] if inside else None, line))
            elif kind == "if":
                _, branches, otherwise, line = statement
                for condition, body in branches:
                    condition_type = self.expr(scope, condition)
                    if condition_type not in ("BOOL", None):
                        self.mismatch(scope, line, f"an IF condition must be BOOL, not {condition_type}")
                    self.walk(scope, body, cases, states)
                if otherwise is not None:
                    self.walk(scope, otherwise, cases, states)
            elif kind == "case":
                _, selector, branches, otherwise, line = statement
                selector_type = self.expr(scope, selector)
                if selector_type not in ("INT", "DINT", "ANYINT", None) and selector_type not in self.enums:
                    self.mismatch(scope, line, f"a CASE selector must be an integer or an enumeration, not {selector_type}")
                for labels, _, label_line in branches:
                    for label in labels:
                        if not isinstance(label, int):
                            self.undeclared(scope, label[1], label_line, " (not a value of a declared enumeration)")
                branches = [([label for label in labels if isinstance(label, int)], body, label_line) for labels, body, label_line in branches]
                key = None
                if selector[0] == "name" and len(selector[1]) == 1:
                    found = self.lookup(scope, selector[1][0])
                    if found:
                        key = f"{found[0]}{found[1].name.upper()}"
                        initial = found[1].initial if isinstance(found[1].initial, int) and not isinstance(found[1].initial, bool) else 0
                        states.setdefault(key, {"assigned": [], "cases": []})["cases"].append(
                            {"labels": [label for labels, _, _ in branches for label in labels], "else": otherwise is not None, "line": line, "initial": initial, "name": found[1].name}
                        )
                for labels, body, _ in branches:
                    self.walk(scope, body, cases + ([(key, labels)] if key else []), states)
                if otherwise is not None:
                    self.walk(scope, otherwise, cases + ([(key, [])] if key else []), states)
            elif kind == "call":
                _, target, params, line = statement
                instance_type = self.ref_type(scope, target)
                if instance_type is None:
                    continue
                if instance_type not in self.fbs:
                    self.mismatch(scope, line, f"{'.'.join(target[1])} is {instance_type}, not a function block instance")
                    continue
                found = self.lookup(scope, target[1][0])
                if found and len(target[1]) == 1:
                    key = (found[0], found[1].name.upper())
                    self.calls[key] = self.calls.get(key, 0) + 1
                inputs, _ = self.fbs[instance_type]
                for name, value, param_line in params:
                    need = inputs.get(name.upper())
                    value_type = self.expr(scope, value)
                    if need is None:
                        self.undeclared(scope, f"{instance_type}.{name}", param_line, " (no such input)")
                    elif not assignable(need, value_type):
                        self.mismatch(scope, param_line, f"{instance_type}.{name} is {need}, given {value_type}")

    def interlock(self, scope: Scope, output: str, value: Any, line: int) -> None:
        if value == ("lit", "BOOL", False):
            return
        terms = []
        stack = [value]
        while stack:
            node = stack.pop()
            if node[0] == "bin" and node[1] == "AND":
                stack += [node[2], node[3]]
            else:
                terms.append(node)
        negated = {
            term[2][1][0].upper()
            for term in terms
            if term[0] == "un" and term[1] == "NOT" and term[2][0] == "name" and len(term[2][1]) == 1
        }
        missing = [blocker for blocker in self.interlocks[output.upper()] if blocker.upper() not in negated]
        if missing:
            self.add("interlock-missing", scope.file, line, f"{output} is assigned without AND NOT {', AND NOT '.join(missing)} (its declared interlock).")

    def run(self) -> None:
        self.collect()
        for unit in self.units:
            for pou in unit.pous:
                names = {decl.name.upper(): decl for decl in pou.decls}
                scope = Scope(pou, names, unit.path)
                states: dict[str, Any] = {}
                self.walk(scope, pou.body, [], states)
                self.sequences(unit.path, states)
                self.timers(unit.path, pou)
        self.usage()

    def sequences(self, file: str, states: dict[str, Any]) -> None:
        for entry in states.values():
            for case in entry["cases"]:
                labels = set(case["labels"])
                assigned = entry["assigned"]
                values = {value for value, _, _ in assigned}
                for value, _, line in assigned:
                    if value not in labels:
                        self.add("state-unhandled", file, line, f"{case['name']} is assigned state {value}, which its CASE (line {case['line']}) has no branch for.")
                for label in sorted(labels - values - {case["initial"]}):
                    self.add("state-unreachable", file, case["line"], f"State {label} of {case['name']} is never assigned.")
                resets = [line for value, inside, line in assigned if value == case["initial"] and (inside is None or case["initial"] not in inside)]
                if not resets:
                    self.add("no-reset", file, case["line"], f"Nothing returns {case['name']} to its initial state {case['initial']} outside that state's own branch (no reset or restart path).")
                if not case["else"]:
                    self.add("case-no-else", file, case["line"], f"The CASE on {case['name']} has no ELSE for an unknown state.")

    def timers(self, file: str, pou: Pou) -> None:
        owner = f"{pou.name}:"
        for decl in pou.decls:
            if decl.type.upper() not in TIMERS:
                continue
            key = (owner, decl.name.upper())
            count = self.calls.get(key, 0)
            if count > 1:
                self.add("timer-multiple-calls", file, decl.line, f"Timer {decl.name} is called {count} times per scan.")
            read = any(o == owner and n == decl.name.upper() for o, n, _ in self.member_reads)
            if count == 0 and read:
                self.add("timer-not-called", file, decl.line, f"Timer {decl.name} is read but never called.")

    def usage(self) -> None:
        for key, (decl, file) in self.globals.items():
            used_read = ("", key) in self.reads
            used_write = ("", key) in self.writes
            address = decl.address or ""
            if not used_read and not used_write:
                self.add("unused", file, decl.line, f"{decl.name} is declared but never used.")
            elif address.startswith("%I") and not used_read:
                self.add("input-unread", file, decl.line, f"Input {decl.name} is never read.")
            elif address.startswith("%Q") and not used_write:
                self.add("output-unwritten", file, decl.line, f"Output {decl.name} is never written.")
        for unit in self.units:
            for pou in unit.pous:
                owner = f"{pou.name}:"
                for decl in pou.decls:
                    key = (owner, decl.name.upper())
                    if decl.section == "local" and key not in self.reads and key not in self.writes and key not in self.calls:
                        self.add("unused", unit.path, decl.line, f"{decl.name} in {pou.name} is declared but never used.")
                    if decl.type.upper() == "FB_ANALOGIN" and (owner, decl.name.upper(), "INVALID") not in self.member_reads:
                        self.add("analog-invalid-unhandled", unit.path, decl.line, f"{decl.name}.Invalid is never read: an invalid measurement would go unnoticed.")


def _line(node: Any) -> int:
    while isinstance(node, tuple):
        if node[0] in ("name", "call"):
            return node[-1]
        if node[0] == "lit":
            return 0
        node = node[2] if node[0] == "un" else node[2]
    return 0


def check(
    files: list[tuple[str, str]],
    tags: list[dict[str, Any]] | None,
    interlocks: list[dict[str, Any]],
    exchange: dict[str, str] | None = None,
) -> dict[str, Any]:
    units = [parse(path, text) for path, text in files]
    enums, problems = resolve_enums(units)
    table = {tag["name"].upper(): tag for tag in tags} if tags is not None else None
    locks: dict[str, list[str]] = {}
    for interlock in interlocks:
        locks.setdefault(interlock["output"].upper(), []).extend(interlock["blockedBy"])
    checker = Checker(units, table, locks, enums=enums)
    for path, line, message in problems:
        checker.add("undeclared", path, line, message + ".")
    checker.run()
    if exchange is not None:
        for unit in units:
            for pou in unit.pous:
                body = exchange.get(pou.name)
                if body is None:
                    checker.add("exchange-stale", unit.path, pou.line, f"plcopen.xml holds no ST body for {pou.name}.")
                elif _normal(body) != _normal(unit.body_text(pou)):
                    checker.add("exchange-stale", unit.path, pou.line, f"The ST body of {pou.name} in plcopen.xml differs from {unit.path}; export again before exchanging it.")
    findings = checker.findings
    counts = {
        "errors": sum(1 for f in findings if f["severity"] == "error"),
        "warnings": sum(1 for f in findings if f["severity"] == "warning"),
        "unparsed": sum(1 for f in findings if f["severity"] == "unparsed"),
    }
    return {
        "statement": CHECK_STATEMENT,
        "status": "incomplete" if counts["unparsed"] else "completed",
        "counts": counts,
        "findings": findings,
        "units": units,
    }


def _normal(text: str) -> str:
    return "\n".join(line.rstrip() for line in text.replace("\r\n", "\n").split("\n")).strip("\n")
