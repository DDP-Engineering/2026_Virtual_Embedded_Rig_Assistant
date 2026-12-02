"""A parser for the Structured Text subset plc-tool generates and checks (spec REQ-DATA-24a47b35 section 5;
REQ-REL-7aff021a).

Subset: comments, TYPE ... STRUCT and enumerations (`TYPE E : (A, B := 5); END_TYPE`), VAR_GLOBAL, FUNCTION_BLOCK and
PROGRAM with VAR_INPUT, VAR_OUTPUT, VAR_IN_OUT, VAR, VAR_TEMP sections, several names in one declaration (`a, b :
BOOL;`); assignments, IF/ELSIF/ELSE, CASE with integer or enumeration labels, FB calls, RETURN; the usual operators,
literals (also `E#A`) and member access. `resolve_enums` turns enumeration values into integer literals of their type. Anything else becomes an Unparsed entry with its line: the statement (or the whole POU
when its header is not understood) is skipped, never guessed. ST text is data: nothing here executes it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

TOKEN = re.compile(
    r"""
    (?P<space>[ \t\r\f\v]+)
  | (?P<newline>\n)
  | (?P<block>\(\*.*?\*\))
  | (?P<line>//[^\n]*)
  | (?P<time>(?:T|TIME)\#[0-9A-Za-z_.]+)
  | (?P<typed>(?:BOOL|INT|DINT|REAL|WORD|DWORD)\#[0-9A-Za-z_.+-]+)
  | (?P<enumlit>[A-Za-z_][A-Za-z0-9_]*\#[A-Za-z_][A-Za-z0-9_]*)
  | (?P<direct>%[IQM][XWD]?[0-9]+(?:\.[0-9]+)?)
  | (?P<real>[0-9][0-9_]*\.[0-9][0-9_]*(?:[eE][+-]?[0-9]+)?)
  | (?P<int>(?:2\#[01_]+|8\#[0-7_]+|16\#[0-9A-Fa-f_]+|[0-9][0-9_]*))
  | (?P<ident>[A-Za-z_][A-Za-z0-9_]*)
  | (?P<string>'[^'\n]*')
  | (?P<op>:=|=>|<=|>=|<>|\*\*|[-+*/=<>(),;:.&\[\]^])
    """,
    re.VERBOSE | re.DOTALL | re.IGNORECASE,
)
ELEMENTARY = ("BOOL", "INT", "DINT", "REAL", "TIME", "WORD", "DWORD")
UNSUPPORTED_STATEMENTS = {"WHILE": "END_WHILE", "FOR": "END_FOR", "REPEAT": "END_REPEAT"}
SECTIONS = {"VAR_INPUT": "input", "VAR_OUTPUT": "output", "VAR_IN_OUT": "input", "VAR": "local", "VAR_TEMP": "local"}


@dataclass
class Tok:
    kind: str
    text: str
    line: int

    @property
    def upper(self) -> str:
        return self.text.upper()


class Unsupported(Exception):
    def __init__(self, line: int, what: str) -> None:
        super().__init__(what)
        self.line = line
        self.what = what


@dataclass
class Decl:
    name: str
    type: str
    address: str | None
    initial: Any
    line: int
    section: str


@dataclass
class Pou:
    name: str
    kind: str  # program | functionBlock
    line: int
    decls: list[Decl] = field(default_factory=list)
    body: list[Any] = field(default_factory=list)
    body_lines: tuple[int, int] = (0, 0)


@dataclass
class Unit:
    """One parsed ST file."""

    path: str
    types: dict[str, list[Decl]] = field(default_factory=dict)
    enums: dict[str, dict[str, int]] = field(default_factory=dict)  # enumeration type -> value name -> integer
    globals: list[Decl] = field(default_factory=list)
    pous: list[Pou] = field(default_factory=list)
    unparsed: list[tuple[int, str]] = field(default_factory=list)
    lines: list[str] = field(default_factory=list)

    def body_text(self, pou: Pou) -> str:
        start, end = pou.body_lines
        return "\n".join(line.rstrip() for line in self.lines[start - 1 : end]).strip("\n")


def tokenize(text: str) -> list[Tok]:
    tokens: list[Tok] = []
    line = 1
    position = 0
    while position < len(text):
        match = TOKEN.match(text, position)
        if match is None:
            tokens.append(Tok("bad", text[position], line))
            position += 1
            continue
        kind = match.lastgroup or "bad"
        value = match.group()
        if kind not in ("space", "newline", "block", "line"):
            tokens.append(Tok(kind, value, line))
        line += value.count("\n")
        position = match.end()
    tokens.append(Tok("eof", "", line))
    return tokens


class Parser:
    def __init__(self, path: str, text: str) -> None:
        self.unit = Unit(path, lines=text.split("\n"))
        self.tokens = tokenize(text)
        self.index = 0

    # token helpers
    def peek(self, offset: int = 0) -> Tok:
        return self.tokens[min(self.index + offset, len(self.tokens) - 1)]

    def next(self) -> Tok:
        token = self.peek()
        self.index = min(self.index + 1, len(self.tokens) - 1)
        return token

    def at(self, *words: str) -> bool:
        token = self.peek()
        return token.kind in ("ident", "op") and token.upper in words

    def expect(self, word: str) -> Tok:
        token = self.next()
        if token.upper != word:
            raise Unsupported(token.line, f"expected {word}, found '{token.text or 'end of file'}'")
        return token

    def ident(self) -> Tok:
        token = self.next()
        if token.kind != "ident":
            raise Unsupported(token.line, f"expected a name, found '{token.text or 'end of file'}'")
        return token

    def skip_to(self, *words: str) -> None:
        while self.peek().kind != "eof" and not self.at(*words):
            self.next()

    # file level
    def parse(self) -> Unit:
        while self.peek().kind != "eof":
            token = self.peek()
            try:
                if self.at("TYPE"):
                    self.type_block()
                elif self.at("VAR_GLOBAL"):
                    self.next()
                    self.qualifiers()
                    self.unit.globals += self.decls("global")
                elif self.at("FUNCTION_BLOCK", "PROGRAM"):
                    self.pou()
                else:
                    raise Unsupported(token.line, f"'{token.text}' at file level")
            except Unsupported as error:
                self.unit.unparsed.append((error.line, error.what))
                end = {"TYPE": "END_TYPE", "VAR_GLOBAL": "END_VAR", "FUNCTION_BLOCK": "END_FUNCTION_BLOCK", "PROGRAM": "END_PROGRAM"}.get(token.upper)
                if end is None and token.kind == "ident" and token.upper in ("FUNCTION", "METHOD", "ACTION", "INTERFACE", "CONFIGURATION"):
                    end = f"END_{token.upper}"
                if end:
                    self.skip_to(end)
                    self.next()
                    if self.at(";"):
                        self.next()
                else:
                    self.next()
        return self.unit

    def qualifiers(self) -> None:
        while self.at("RETAIN", "CONSTANT", "PERSISTENT", "NON_RETAIN"):
            self.next()

    def type_block(self) -> None:
        self.expect("TYPE")
        while not self.at("END_TYPE"):
            name = self.ident()
            self.expect(":")
            if self.at("("):
                self.unit.enums[name.text] = self.enum_values()
                if self.at(";"):
                    self.next()
                continue
            self.expect("STRUCT")
            fields = self.decls("field", end="END_STRUCT")
            if self.at(";"):
                self.next()
            self.unit.types[name.text] = fields
        self.expect("END_TYPE")

    def enum_values(self) -> dict[str, int]:
        """`(A, B := 5, C)`, optionally followed by a base type (`INT`) and an initial value; values count up from the
        previous one."""
        self.expect("(")
        values: dict[str, int] = {}
        current = -1
        while True:
            value = self.ident()
            if self.at(":="):
                self.next()
                negative = self.at("-")
                if negative:
                    self.next()
                number = self.next()
                if number.kind != "int":
                    raise Unsupported(number.line, f"enumeration value '{number.text}' is outside the subset")
                current = -_int(number.text) if negative else _int(number.text)
            else:
                current += 1
            if value.upper in {key.upper() for key in values}:
                raise Unsupported(value.line, f"enumeration value {value.text} is declared twice")
            values[value.text] = current
            if self.at(","):
                self.next()
                continue
            break
        self.expect(")")
        if self.peek().kind == "ident" and self.peek().upper in ELEMENTARY:
            self.next()
        if self.at(":="):
            self.next()
            self.ident()
        return values

    def decls(self, section: str, end: str = "END_VAR") -> list[Decl]:
        found: list[Decl] = []
        while not self.at(end):
            if self.peek().kind == "eof":
                raise Unsupported(self.peek().line, f"missing {end}")
            name = self.ident()
            names = [name]
            while self.at(","):
                self.next()
                names.append(self.ident())
            address = None
            if self.at("AT"):
                if len(names) > 1:
                    raise Unsupported(name.line, "an AT address for several names is outside the subset")
                self.next()
                direct = self.next()
                if direct.kind != "direct":
                    raise Unsupported(direct.line, f"'{direct.text}' is not a direct address")
                address = direct.text.upper()
            self.expect(":")
            kind = self.ident()
            if self.at("[", "("):
                raise Unsupported(kind.line, f"type '{kind.text}' with dimensions or length is outside the subset")
            initial = None
            if self.at(":="):
                self.next()
                initial = self.literal()
            self.expect(";")
            found += [Decl(item.text, kind.text, address, initial, item.line, section) for item in names]
        self.expect(end)
        return found

    def literal(self) -> Any:
        negative = False
        if self.at("-"):
            self.next()
            negative = True
        token = self.next()
        if token.kind == "int":
            value = _int(token.text)
            return -value if negative else value
        if token.kind == "real":
            value = float(token.text.replace("_", ""))
            return -value if negative else value
        if token.upper in ("TRUE", "FALSE"):
            return token.upper == "TRUE"
        if token.kind in ("time", "typed"):
            return token.text
        if not negative and token.kind in ("ident", "enumlit") and token.upper not in ("TRUE", "FALSE"):
            return ("enum", token.text.split("#")[-1], token.line)
        raise Unsupported(token.line, f"initial value '{token.text}' is outside the subset")

    def pou(self) -> None:
        keyword = self.next()
        name = self.ident()
        pou = Pou(name.text, "program" if keyword.upper == "PROGRAM" else "functionBlock", keyword.line)
        end = f"END_{keyword.upper}"
        last = name.line
        while self.at(*SECTIONS):
            section = SECTIONS[self.next().upper]
            self.qualifiers()
            pou.decls += self.decls(section)
            last = self.tokens[self.index - 1].line
        start = last + 1
        pou.body = self.statements((end,))
        end_token = self.expect(end)
        pou.body_lines = (start, end_token.line - 1)
        self.unit.pous.append(pou)

    # statements
    def statements(self, ends: tuple[str, ...]) -> list[Any]:
        found: list[Any] = []
        while not self.at(*ends) and self.peek().kind != "eof":
            start = self.index
            try:
                statement = self.statement()
                if statement is not None:
                    found.append(statement)
            except Unsupported as error:
                self.unit.unparsed.append((error.line, error.what))
                token = self.tokens[start]
                if token.kind == "ident" and token.upper in UNSUPPORTED_STATEMENTS:
                    self.index = start
                    self.skip_to(UNSUPPORTED_STATEMENTS[token.upper])
                    self.next()
                    if self.at(";"):
                        self.next()
                    continue
                self.skip_to(";", *ends)
                if self.at(";"):
                    self.next()
        return found

    def statement(self) -> Any:
        token = self.peek()
        if self.at(";"):
            self.next()
            return None
        if token.kind == "ident" and token.upper in UNSUPPORTED_STATEMENTS:
            raise Unsupported(token.line, f"{token.upper} loops are outside the parser subset")
        if self.at("IF"):
            return self.if_statement()
        if self.at("CASE"):
            return self.case_statement()
        if self.at("RETURN"):
            self.next()
            self.expect(";")
            return ("return", token.line)
        if token.kind == "ident" and token.upper in ("EXIT", "CONTINUE", "JMP"):
            raise Unsupported(token.line, f"{token.upper} is outside the parser subset")
        target = self.reference()
        if self.at("("):
            self.next()
            params: list[tuple[str, Any, int]] = []
            while not self.at(")"):
                param = self.ident()
                if self.at("=>"):
                    raise Unsupported(param.line, "output assignment '=>' is outside the parser subset")
                self.expect(":=")
                params.append((param.text, self.expression(), param.line))
                if self.at(","):
                    self.next()
                    if self.at(")"):
                        raise Unsupported(self.peek().line, "a trailing ',' before ')' is outside the subset")
                elif not self.at(")"):
                    raise Unsupported(self.peek().line, f"expected ',' or ')' in the call of {'.'.join(target[1])}, found '{self.peek().text}'")
            self.expect(")")
            self.expect(";")
            return ("call", target, params, token.line)
        self.expect(":=")
        value = self.expression()
        self.expect(";")
        return ("assign", target, value, token.line)

    def reference(self) -> tuple[Any, ...]:
        first = self.ident()
        parts = [first.text]
        while self.at("."):
            self.next()
            parts.append(self.ident().text)
        if self.at("[", "^"):
            raise Unsupported(self.peek().line, f"'{self.peek().text}' (arrays, pointers) is outside the parser subset")
        return ("name", parts, first.line)

    def if_statement(self) -> Any:
        line = self.expect("IF").line
        branches = []
        condition = self.expression()
        self.expect("THEN")
        branches.append((condition, self.statements(("ELSIF", "ELSE", "END_IF"))))
        otherwise: list[Any] | None = None
        while self.at("ELSIF"):
            self.next()
            condition = self.expression()
            self.expect("THEN")
            branches.append((condition, self.statements(("ELSIF", "ELSE", "END_IF"))))
        if self.at("ELSE"):
            self.next()
            otherwise = self.statements(("END_IF",))
        self.expect("END_IF")
        if self.at(";"):
            self.next()
        return ("if", branches, otherwise, line)

    def case_statement(self) -> Any:
        line = self.expect("CASE").line
        selector = self.expression()
        self.expect("OF")
        branches = []
        otherwise: list[Any] | None = None
        while not self.at("ELSE", "END_CASE"):
            labels = [self.case_label()]
            label_line = self.peek().line
            while self.at(","):
                self.next()
                labels.append(self.case_label())
            self.expect(":")
            body = self.case_body()
            branches.append((labels, body, label_line))
        if self.at("ELSE"):
            self.next()
            otherwise = self.statements(("END_CASE",))
        self.expect("END_CASE")
        if self.at(";"):
            self.next()
        return ("case", selector, branches, otherwise, line)

    def case_label(self) -> Any:
        if self.peek().kind in ("ident", "enumlit"):
            token = self.next()
            return ("enum", token.text.split("#")[-1], token.line)
        negative = False
        if self.at("-"):
            self.next()
            negative = True
        token = self.next()
        if token.kind != "int":
            raise Unsupported(token.line, f"CASE label '{token.text}' is outside the subset (integer or enumeration labels only)")
        if self.at(".") and self.peek(1).text == ".":
            raise Unsupported(token.line, "CASE label ranges are outside the subset")
        value = _int(token.text)
        return -value if negative else value

    def case_body(self) -> list[Any]:
        """Statements up to the next label (`<int> :`, `<name> :` or the same with `,`), ELSE or END_CASE."""
        found: list[Any] = []
        while not self.at("ELSE", "END_CASE") and self.peek().kind != "eof":
            token = self.peek()
            label = token.kind in ("int", "ident", "enumlit") or (token.text == "-" and self.peek(1).kind == "int")
            if label:
                ahead = self.peek(2 if token.text == "-" else 1)
                if ahead.text in (":", ","):
                    break
            found += self.statements_once()
        return found

    def statements_once(self) -> list[Any]:
        start = self.index
        try:
            statement = self.statement()
            return [] if statement is None else [statement]
        except Unsupported as error:
            self.unit.unparsed.append((error.line, error.what))
            token = self.tokens[start]
            if token.kind == "ident" and token.upper in UNSUPPORTED_STATEMENTS:
                self.index = start
                self.skip_to(UNSUPPORTED_STATEMENTS[token.upper])
                self.next()
            else:
                self.skip_to(";", "ELSE", "END_CASE")
            if self.at(";"):
                self.next()
            return []

    # expressions, lowest precedence first
    def expression(self) -> Any:
        return self.binary(0)

    LEVELS = (("OR",), ("XOR",), ("AND", "&"), ("=", "<>"), ("<", ">", "<=", ">="), ("+", "-"), ("*", "/", "MOD"))

    def binary(self, level: int) -> Any:
        if level == len(self.LEVELS):
            return self.unary()
        left = self.binary(level + 1)
        while self.at(*self.LEVELS[level]):
            operator = self.next().upper
            if operator == "&":
                operator = "AND"
            right = self.binary(level + 1)
            left = ("bin", operator, left, right)
        return left

    def unary(self) -> Any:
        if self.at("NOT"):
            self.next()
            return ("un", "NOT", self.unary())
        if self.at("-"):
            self.next()
            return ("un", "-", self.unary())
        if self.at("+"):
            self.next()
            return self.unary()
        return self.primary()

    def primary(self) -> Any:
        token = self.peek()
        if self.at("("):
            self.next()
            inner = self.expression()
            self.expect(")")
            return inner
        if token.kind == "int":
            self.next()
            return ("lit", "ANYINT", _int(token.text))
        if token.kind == "real":
            self.next()
            return ("lit", "REAL", float(token.text.replace("_", "")))
        if token.kind == "time":
            self.next()
            return ("lit", "TIME", token.text)
        if token.kind == "typed":
            self.next()
            return ("lit", token.text.split("#")[0].upper(), token.text)
        if token.kind == "enumlit":
            self.next()
            return ("enum", token.text.split("#")[-1], token.line)
        if token.kind == "ident" and token.upper in ("TRUE", "FALSE"):
            self.next()
            return ("lit", "BOOL", token.upper == "TRUE")
        if token.kind == "ident":
            if self.peek(1).text == "(":
                name = self.next()
                self.next()
                args = []
                while not self.at(")"):
                    if self.peek().kind == "ident" and self.peek(1).text == ":=":
                        raise Unsupported(token.line, "named function arguments are outside the subset")
                    args.append(self.expression())
                    if self.at(","):
                        self.next()
                        if self.at(")"):
                            raise Unsupported(self.peek().line, "a trailing ',' before ')' is outside the subset")
                    elif not self.at(")"):
                        raise Unsupported(self.peek().line, f"expected ',' or ')' in the call of {name.text}, found '{self.peek().text}'")
                self.expect(")")
                return ("call", name.text, args, name.line)
            return self.reference()
        raise Unsupported(token.line, f"'{token.text or 'end of file'}' is outside the parser subset")


def _int(text: str) -> int:
    text = text.replace("_", "")
    if "#" in text:
        base, digits = text.split("#", 1)
        return int(digits, int(base))
    return int(text)


def parse(path: str, text: str) -> Unit:
    return Parser(path, text).parse()


def resolve_enums(units: list[Unit]) -> tuple[dict[str, dict[str, int]], list[tuple[str, int, str]]]:
    """Every enumeration value of the units as a `("lit", <TYPE>, <int>)` literal of its upper-case type name: in
    bodies, CASE labels (as integers) and initial values; a plain name counts as a value only where no variable of
    that name is declared. Returns the enumerations (type -> value -> integer) and the names that are values of two
    enumerations or unknown after `E#` (file, line, message); those stay unresolved."""
    enums: dict[str, dict[str, int]] = {}
    for unit in units:
        for name, values in unit.enums.items():
            enums[name.upper()] = {key.upper(): value for key, value in values.items()}
    owners: dict[str, list[str]] = {}
    for type_name, values in enums.items():
        for value in values:
            owners.setdefault(value, []).append(type_name)
    problems: list[tuple[str, int, str]] = []
    variables = {decl.name.upper() for unit in units for decl in unit.globals}

    def value_of(name: str, line: int, path: str, local: set[str], plain: bool) -> Any:
        key = name.upper()
        if plain and (key in local or key in variables):
            return None
        found = owners.get(key, [])
        if len(found) == 1:
            return ("lit", found[0], enums[found[0]][key])
        if len(found) > 1:
            problems.append((path, line, f"{name} is a value of {', '.join(found)}; write <type>#{name}"))
        elif not plain:
            problems.append((path, line, f"{name} is not a value of a declared enumeration"))
        return None

    def expr(node: Any, path: str, local: set[str]) -> Any:
        if not isinstance(node, tuple) or not node:
            return node
        if node[0] == "enum":
            return value_of(node[1], node[2], path, local, False) or ("name", [node[1]], node[2])
        if node[0] == "name" and len(node[1]) == 1:
            return value_of(node[1][0], node[2], path, local, True) or node
        if node[0] == "bin":
            return ("bin", node[1], expr(node[2], path, local), expr(node[3], path, local))
        if node[0] == "un":
            return ("un", node[1], expr(node[2], path, local))
        if node[0] == "call":
            return ("call", node[1], [expr(arg, path, local) for arg in node[2]], node[3])
        return node

    def label(item: Any, path: str, local: set[str]) -> Any:
        if isinstance(item, tuple):
            literal = value_of(item[1], item[2], path, local, False)
            return literal[2] if literal else item
        return item

    def block(statements: list[Any], path: str, local: set[str]) -> list[Any]:
        result = []
        for statement in statements:
            kind = statement[0]
            if kind == "assign":
                result.append(("assign", statement[1], expr(statement[2], path, local), statement[3]))
            elif kind == "call":
                result.append(("call", statement[1], [(name, expr(value, path, local), line) for name, value, line in statement[2]], statement[3]))
            elif kind == "if":
                branches = [(expr(condition, path, local), block(body, path, local)) for condition, body in statement[1]]
                result.append(("if", branches, None if statement[2] is None else block(statement[2], path, local), statement[3]))
            elif kind == "case":
                branches = [([label(item, path, local) for item in labels], block(body, path, local), line) for labels, body, line in statement[2]]
                result.append(("case", expr(statement[1], path, local), branches, None if statement[3] is None else block(statement[3], path, local), statement[4]))
            else:
                result.append(statement)
        return result

    def initial(decl: Decl, path: str) -> None:
        if isinstance(decl.initial, tuple) and decl.initial[0] == "enum":
            literal = value_of(decl.initial[1], decl.initial[2], path, set(), False)
            if literal is not None:
                decl.initial = literal[2]

    for unit in units:
        for decl in unit.globals:
            initial(decl, unit.path)
        for fields in unit.types.values():
            for decl in fields:
                initial(decl, unit.path)
        for pou in unit.pous:
            local = {decl.name.upper() for decl in pou.decls}
            for decl in pou.decls:
                initial(decl, unit.path)
            pou.body = block(pou.body, unit.path, local)
    return enums, problems
