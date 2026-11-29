"""Reading a comparison request tolerantly (spec REQ-DATA-6b26f2a5 §2).

Missing, misspelled or out-of-range data never stops a run: each field takes a default or a tolerant reading, and
every such reading is recorded as a note that the comparison lists with its warnings. A `parts_search` device or
offer can be pasted as it is. Only text that is not a JSON object is refused.
"""

from __future__ import annotations

import json
import math
import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from . import names
from .units import Quantity, Range, read_value

TEXT_LIMIT = 500
PRICE_LIMIT = 1_000_000_000  # a unit price; with order quantities up to 1e12 the extended price stays finite
CURRENCY = re.compile(r"[A-Za-z]{3}")
BASES = ("min", "typ", "max", "nominal", "rating", "limit")
_CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f  ]")
_STAMP = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?")
OPERATORS = {
    "<=": "<=", "<": "<=", "≤": "<=", "=<": "<=", "max": "<=", "atmost": "<=",
    ">=": ">=", ">": ">=", "≥": ">=", "=>": ">=", "min": ">=", "atleast": ">=",
    "==": "==", "=": "==", "eq": "==", "is": "==", "equals": "==",
    "in": "in", "oneof": "in", "any": "in",
    "covers": "covers", "contains": "covers", "includes": "covers", "spans": "covers",
    "within": "within", "between": "within", "inside": "within",
}
_BASIS = {
    "min": "min", "minimum": "min", "max": "max", "maximum": "max", "typ": "typ", "typical": "typ",
    "nom": "nominal", "nominal": "nominal", "rating": "rating", "absmax": "rating", "absolutemaximum": "rating",
    "absolutemax": "rating", "limit": "limit", "range": "limit", "bound": "limit",
}
_GOALS = {"min": "min", "minimum": "min", "minimise": "min", "minimize": "min", "lower": "min", "low": "min",
          "max": "max", "maximum": "max", "maximise": "max", "maximize": "max", "higher": "max", "high": "max"}
CRITERIA = ("price", "stock", "lifecycle")


class Refused(Exception):
    def __init__(self, problems: list[Problem]) -> None:
        super().__init__(problems[0].message if problems else "refused")
        self.problems = problems


@dataclass
class Problem:
    code: str
    path: str
    message: str

    def json(self) -> dict[str, str]:
        return {"code": self.code, "path": self.path[:200], "message": self.message[:600]}


@dataclass
class Condition:
    name: str
    op: str  # <=, >=, ==, within
    value: Quantity | Range | None  # None: the value could not be read
    given: str


@dataclass
class Constraint:
    id: str
    parameter: str
    op: str  # <=, >=, ==, in, covers, within
    value: Quantity | Range | str | list[str] | None  # None: unreadable, every device stays unknown
    conditions: list[Condition]
    given: str = ""


@dataclass
class Parameter:
    name: str
    value: Quantity | Range | str
    basis: str
    conditions: dict[str, tuple[str, Quantity | Range | str]]  # key -> (name as written, value)
    source: dict[str, Any]
    status: str
    index: int
    datasheet: dict[str, str] | None = None


@dataclass
class Offer:
    supplier: str
    sku: str
    retrieved_at: datetime
    retrieved_text: str
    price_breaks: list[tuple[int, float | None]]
    packaging: str | None = None
    stock: int | None = None
    moq: int | None = None
    multiple: int | None = None
    currency: str | None = None
    region: str | None = None
    url: str | None = None
    lead_time: str | None = None


@dataclass
class Candidate:
    index: int
    manufacturer: str
    mpn: str
    package: str | None
    datasheet: dict[str, str] | None
    pinout: dict[str, Any] | None
    footprint: dict[str, Any] | None
    parameters: list[Parameter] = field(default_factory=list)
    offers: list[Offer] = field(default_factory=list)
    lifecycle: str | None = None
    lifecycle_status: str = "unknown"
    description: str | None = None


@dataclass
class Request:
    title: str
    quantity: int
    currency: str | None
    constraints: list[Constraint]
    preferences: list[dict[str, str]]
    replaces: dict[str, str] | None
    candidates: list[Candidate]
    notes: list[str] = field(default_factory=list)
    rates: dict[str, float] = field(default_factory=dict)
    references: str | None = None
    value: str | None = None
    per_board: int | None = None
    boards: int | None = None
    attrition: float | None = None


def fold(text: str) -> str:
    """Identities compare without letter case and with runs of spaces as one."""
    return " ".join(text.split()).casefold()


def load_json(text: str, notes: list[str] | None = None) -> dict[str, Any]:
    """One JSON object; a key given twice keeps its last value (with a note) and non-finite numbers are refused."""
    sink = notes if notes is not None else []

    def pairs(items: list[tuple[str, Any]]) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in items:
            if key in result:
                sink.append(f"The key '{key[:60]}' appears twice in one object; its last value is used.")
            result[key] = value
        return result

    def constant(name: str) -> Any:
        raise Refused([Problem("json", "", f"{name} is not a finite number.")])

    def number(literal: str) -> float:
        value = float(literal)
        if not math.isfinite(value):
            raise Refused([Problem("json", "", f"The number {literal[:40]} is not finite.")])
        return value

    try:
        data = json.loads(text, object_pairs_hook=pairs, parse_constant=constant, parse_float=number)
        json.dumps(data, ensure_ascii=False).encode("utf-8")
    except json.JSONDecodeError as error:
        raise Refused([Problem("json", "", f"The request is not valid JSON: {error.msg} at line {error.lineno}, column {error.colno}.")]) from error
    except RecursionError as error:
        raise Refused([Problem("json", "", "The request is nested too deeply.")]) from error
    except UnicodeEncodeError as error:
        raise Refused([Problem("json", "", "The request holds a lone surrogate, which is not valid Unicode text.")]) from error
    except ValueError as error:
        raise Refused([Problem("json", "", "The request holds a number that is too long to read.")]) from error
    if not isinstance(data, dict):
        raise Refused([Problem("json", "", "The request must be one JSON object.")])
    return data


def _key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.casefold())


def price_text(value: Any) -> float | None:
    """A unit price from a number or a supplier's price text ("0,42 €", "$1,234.56"), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value) if math.isfinite(value) else None
    if not isinstance(value, str):
        return None
    digits = re.sub(r"[^\d.,]", "", value)
    if not re.search(r"\d", digits):
        return None
    commas, points = digits.count(","), digits.count(".")
    if commas and points:
        decimal = "," if digits.rfind(",") > digits.rfind(".") else "."
        if digits.count(decimal) != 1:
            return None
        digits = digits.replace("." if decimal == "," else ",", "").replace(",", ".")
    elif commas + points > 1:
        return None
    else:
        whole, _, fraction = digits.replace(",", ".").partition(".")
        thousands = commas == 1 and len(fraction) == 3 and whole not in ("", "0") and re.search(r"[$£]", value)
        digits = whole + fraction if thousands else digits.replace(",", ".")
    try:
        return float(digits)
    except ValueError:
        return None


class _Reader:
    def __init__(self, started: datetime, notes: list[str]) -> None:
        self.started = started
        self.notes = notes

    def note(self, path: str, message: str) -> None:
        self.notes.append(f"{path}: {message}" if path else message)

    def fields(self, node: Any, path: str, known: tuple[str, ...], synonyms: dict[str, str] | None = None,
               quiet: tuple[str, ...] = ()) -> dict[str, Any]:
        """The node's fields under their canonical names: letter case, `_` and `-` are ignored, a synonym maps to
        its field and an unknown field is ignored with a note."""
        if not isinstance(node, dict):
            if node is not None:
                self.note(path, "this is not a JSON object and was ignored")
            return {}
        lookup = {_key(name): name for name in known}
        lookup.update({_key(name): target for name, target in (synonyms or {}).items()})
        result: dict[str, Any] = {}
        for raw, value in node.items():
            name = lookup.get(_key(str(raw)))
            if name is None:
                if _key(str(raw)) not in {_key(item) for item in quiet}:
                    self.note(f"{path}.{raw}".lstrip("."), "unknown field, ignored")
                continue
            if name not in result or result[name] is None:
                result[name] = value
        return result

    def text(self, value: Any, path: str, limit: int = TEXT_LIMIT) -> str | None:
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, (str, int, float)):
            self.note(path, "this is not a text and was ignored")
            return None
        cleaned = " ".join(_CONTROL.sub(" ", str(value)).split())
        if not cleaned:
            return None
        if len(cleaned) > limit:
            self.note(path, f"cut to {limit} characters")
            cleaned = cleaned[:limit]
        return cleaned

    def integer(self, value: Any, path: str, low: int = 0, high: int = 10**15) -> int | None:
        if value is None:
            return None
        number: float | None = None
        if isinstance(value, bool):
            number = None
        elif isinstance(value, (int, float)):
            number = float(value)
        elif isinstance(value, str) and re.fullmatch(r"\s*[+-]?\d{1,3}(?:[\s.,']\d{3})+\s*", value):
            number = float(re.sub(r"[\s.,']", "", value))  # "1,000" and "1.000" are thousands
        elif isinstance(value, str) and re.fullmatch(r"\s*[+-]?\d+(?:[.,]\d+)?\s*", value):
            number = float(value.strip().replace(",", "."))
        if number is None or not math.isfinite(number):
            self.note(path, f"'{str(value)[:40]}' is not a whole number and was ignored")
            return None
        whole = math.ceil(number)
        if whole != number:
            self.note(path, f"{number:g} rounded up to {whole}")
        if whole < low or whole > high:
            clamped = min(max(whole, low), high)
            self.note(path, f"{whole} is outside {low}..{high}; {clamped} is used")
            return clamped
        return whole

    def stamp(self, value: Any, path: str) -> tuple[datetime, str]:
        text = value if isinstance(value, str) else None
        match = _STAMP.fullmatch(text.strip()) if text else None
        moment = None
        if match:
            spelled = text.strip().replace(" ", "T").replace("Z", "+00:00")  # type: ignore[union-attr]
            if not match.group(1):
                spelled += "+00:00"
                self.note(path, "no time zone; read as UTC")
            try:
                moment = datetime.fromisoformat(spelled)
            except ValueError:
                moment = None
        if moment is None:
            self.note(path, "no readable capture time; the run time is used, so the offer counts as fresh")
            return self.started, self.started.strftime("%Y-%m-%dT%H:%M:%SZ")
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=timezone.utc)
        if moment > self.started:
            self.note(path, "the capture time lies after the run start; the run time is used")
            return self.started, text.strip()  # type: ignore[union-attr]
        return moment, text.strip()  # type: ignore[union-attr]

    def value(self, raw: Any, path: str) -> Quantity | Range | str | None:
        if raw is None:
            return None
        if isinstance(raw, dict) and set(raw) != {"value", "unit"}:
            self.note(path, "a value is a text such as '40 mΩ' or {value, unit}; ignored")
            return None
        found = read_value(raw)
        note = getattr(found, "note", None)
        if note:
            self.note(path, note)
        return found


def read(document: dict[str, Any], started: datetime, notes: list[str] | None = None) -> Request:
    notes = notes if notes is not None else []
    r = _Reader(started, notes)
    top = r.fields(
        document, "",
        ("title", "quantity", "currency", "constraints", "preferences", "replaces", "candidates", "rates",
         "references", "value", "perBoard", "boards", "attrition"),
        {"qty": "quantity", "parts": "candidates", "devices": "candidates", "reference": "references",
         "refs": "references", "quantityPerBoard": "perBoard"},
    )
    title = r.text(top.get("title"), "title", TEXT_LIMIT) or "Component comparison"
    if top.get("title") is None:
        r.note("title", "missing; 'Component comparison' is used")
    per_board = r.integer(top.get("perBoard"), "perBoard", 1, 1_000_000)
    boards = r.integer(top.get("boards"), "boards", 1, 1_000_000_000)
    attrition = _attrition(r, top.get("attrition"))
    amount = r.integer(top.get("quantity"), "quantity", 1, 1_000_000_000)
    planned = None
    if per_board or boards:
        planned = math.ceil((per_board or 1) * (boards or 1) * (1 + (attrition or 0)) - 1e-9)
    if amount is None:
        amount = planned or 1
        if planned:
            r.note("quantity", f"{per_board or 1} per board x {boards or 1} boards"
                   + (f" + {attrition * 100:g} % attrition" if attrition else "") + f" = {planned}")
        else:
            r.note("quantity", "missing; 1 is used")
    elif planned and planned != amount:
        r.note("quantity", f"{amount} is used; perBoard, boards and attrition would give {planned}")
    currency = _currency(r, top.get("currency"), "currency")
    rates = _rates(r, top.get("rates"), currency)
    constraints = _constraints(r, top.get("constraints"))
    preferences = _preferences(r, top.get("preferences"))
    replaces = _replaces(r, top.get("replaces"))
    raw_candidates = top.get("candidates")
    if isinstance(raw_candidates, dict) and isinstance(raw_candidates.get("devices"), list):
        raw_candidates = raw_candidates["devices"]  # a whole parts_search result
    if not isinstance(raw_candidates, list):
        if raw_candidates is not None:
            r.note("candidates", "this is not a list and was ignored")
        else:
            r.note("candidates", "missing; nothing is compared")
        raw_candidates = []
    if len(raw_candidates) > 64:
        r.note("candidates", f"{len(raw_candidates)} given; the first 64 are compared")
        raw_candidates = raw_candidates[:64]
    candidates = [
        candidate
        for index, node in enumerate(raw_candidates)
        if (candidate := _candidate(r, node, index)) is not None
    ]
    return Request(
        title, amount, currency, constraints, preferences, replaces, candidates, notes, rates,
        r.text(top.get("references"), "references", TEXT_LIMIT) if not isinstance(top.get("references"), list)
        else ", ".join(str(item) for item in top["references"])[:TEXT_LIMIT],
        r.text(top.get("value"), "value", 120), per_board, boards, attrition,
    )


def _attrition(r: _Reader, raw: Any) -> float | None:
    if raw is None:
        return None
    found = read_value(raw)
    if isinstance(found, Quantity) and found.base in ("", "%") and found.si >= 0:
        share = found.si / 100 if found.base == "%" or found.si > 1 else found.si
        if found.base == "" and found.si > 1:
            r.note("attrition", f"{found.si:g} read as {found.si:g} %")
        return share
    r.note("attrition", f"'{str(raw)[:40]}' is not a share such as 5 % or 0.05; none is used")
    return None


def _currency(r: _Reader, raw: Any, path: str) -> str | None:
    if raw is None:
        return None
    if isinstance(raw, str) and CURRENCY.fullmatch(raw.strip()):
        return raw.strip().upper()
    r.note(path, f"'{str(raw)[:20]}' is not a currency code such as EUR; ignored")
    return None


def _rates(r: _Reader, raw: Any, currency: str | None) -> dict[str, float]:
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        r.note("rates", "use {\"USD\": 0.92} - units of the request currency per unit; ignored")
        return {}
    if currency is None:
        r.note("rates", "exchange rates need the request currency; ignored")
        return {}
    rates: dict[str, float] = {}
    for code, factor in raw.items():
        name = _currency(r, code, f"rates.{code}")
        if name and isinstance(factor, (int, float)) and not isinstance(factor, bool) and factor > 0 and math.isfinite(factor):
            rates[name] = float(factor)
        elif name:
            r.note(f"rates.{code}", "a rate is a positive number; ignored")
    rates[currency] = 1.0
    return rates


def _operator(raw: Any) -> str | None:
    return OPERATORS.get(re.sub(r"[\s_-]", "", str(raw).casefold())) if isinstance(raw, str) else None


def _conditions(r: _Reader, raw: Any, path: str) -> list[Condition]:
    result: list[Condition] = []
    if raw is None:
        return result
    if not isinstance(raw, dict):
        r.note(path, "use an object of conditions, name -> {op, value} or name -> value; ignored")
        return result
    for name, condition in raw.items():
        where = f"{path}.{name}"
        op, value = "==", condition
        if isinstance(condition, dict):
            body = r.fields(condition, where, ("op", "value"), {"operator": "op"})
            op = _operator(body.get("op")) or "=="
            if body.get("op") is not None and _operator(body.get("op")) is None:
                r.note(f"{where}.op", f"'{body.get('op')}' is not an operator; == is used")
            value = body.get("value")
        elif isinstance(condition, str):
            prefix = re.match(r"\s*(<=|>=|=<|=>|≤|≥|==|<|>|=)\s*(.*)", condition)
            if prefix:
                op, value = _operator(prefix.group(1)) or "==", prefix.group(2)
        found = r.value(value, f"{where}.value")
        if isinstance(found, Range):
            op = "within"
        elif not isinstance(found, Quantity):
            r.note(where, f"'{str(value)[:40]}' is not a quantity; rows cannot meet this condition")
            found = None
        if op in ("in", "covers"):
            op = "within" if isinstance(found, Range) else "=="
        result.append(Condition(str(name)[:40], op, found, str(value)[:60]))
    return result


def _constraints(r: _Reader, raw: Any) -> list[Constraint]:
    if raw is None:
        r.note("constraints", "none given; every candidate counts as eligible")
        return []
    if not isinstance(raw, list):
        r.note("constraints", "this is not a list and was ignored; every candidate counts as eligible")
        return []
    result: list[Constraint] = []
    seen: set[str] = set()
    for index, node in enumerate(raw[:64]):
        path = f"constraints.{index}"
        body = r.fields(node, path, ("id", "parameter", "op", "value", "conditions"),
                        {"name": "parameter", "operator": "op"})
        if not body:
            continue
        ident = re.sub(r"[^a-z0-9-]+", "-", str(body.get("id") or "").casefold()).strip("-")[:64] or f"c{index + 1}"
        if ident in seen:
            fresh = next(f"{ident}-{n}" for n in range(2, 100) if f"{ident}-{n}" not in seen)
            r.note(f"{path}.id", f"'{ident}' is used twice; this one is '{fresh}'")
            ident = fresh
        seen.add(ident)
        parameter = r.text(body.get("parameter"), f"{path}.parameter", 80)
        if parameter is None:
            r.note(f"{path}.parameter", "missing; no row can meet this constraint")
            parameter = "(no parameter)"
        op = _operator(body.get("op"))
        raw_value = body.get("value")
        value: Quantity | Range | str | list[str] | None = None
        if op is None:
            r.note(f"{path}.op", f"'{body.get('op')}' is not <=, >=, ==, in, covers or within; every device stays unknown on it")
        elif op == "in":
            items = raw_value if isinstance(raw_value, list) else [raw_value] if raw_value is not None else []
            value = [text for item in items[:32] if (text := r.text(item, f"{path}.value", 120))] or None
        else:
            found = r.value(raw_value, f"{path}.value")
            if op in ("<=", ">=") and isinstance(found, Range):
                end = found.hi if op == "<=" else found.lo
                r.note(f"{path}.value", f"a range for {op}; its {'upper' if op == '<=' else 'lower'} end {end.given} is used")
                found = end
            if op == "==" and isinstance(found, Range):
                op = "within"
            if op == "within" and isinstance(found, Quantity):
                found = Range(found, found, found.given)
            if op in ("<=", ">=", "covers", "within") and isinstance(found, str):
                r.note(f"{path}.value", f"'{found[:40]}' is not a quantity; every device stays unknown on it")
                found = None
            value = found
        conditions = _conditions(r, body.get("conditions"), f"{path}.conditions")
        given = str(raw_value)[:120] if not isinstance(raw_value, list) else ", ".join(map(str, raw_value))[:120]
        result.append(Constraint(ident, parameter, op or "==", value, conditions[:8], given))
    if len(raw) > 64:
        r.note("constraints", f"{len(raw)} given; the first 64 are used")
    return result


def _preferences(r: _Reader, raw: Any) -> list[dict[str, str]]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raw = [raw]
    result: list[dict[str, str]] = []
    for index, node in enumerate(raw[:16]):
        path = f"preferences.{index}"
        if isinstance(node, str):
            node = {"criterion": node}
        body = r.fields(node, path, ("parameter", "goal", "criterion"), {"name": "parameter"})
        if body.get("criterion") is not None:
            criterion = str(body["criterion"]).strip().casefold()
            criterion = {"cost": "price", "cheapest": "price", "availability": "stock", "status": "lifecycle"}.get(criterion, criterion)
            if criterion in CRITERIA:
                result.append({"criterion": criterion})
            else:
                r.note(path, f"'{body['criterion']}' is not price, stock or lifecycle; ignored")
            continue
        parameter = r.text(body.get("parameter"), f"{path}.parameter", 80)
        goal = _GOALS.get(str(body.get("goal", "")).strip().casefold())
        if parameter is None:
            r.note(path, "neither a parameter nor a criterion; ignored")
            continue
        if goal is None:
            r.note(f"{path}.goal", f"'{body.get('goal')}' is not min or max; min is used")
            goal = "min"
        result.append({"parameter": parameter, "goal": goal})
    return result


def _replaces(r: _Reader, raw: Any) -> dict[str, str] | None:
    if raw is None:
        return None
    body = r.fields(raw, "replaces", ("manufacturer", "mpn", "pinout", "footprint"), {"package": "footprint"})
    replaces = {key: r.text(body.get(key), f"replaces.{key}") or "" for key in ("manufacturer", "mpn", "pinout", "footprint")}
    missing = [key for key in ("pinout", "footprint") if not replaces[key]]
    if missing:
        r.note("replaces", f"no {' or '.join(missing)} given; drop-in stays unknown unless another value differs")
    return replaces


def _page_value(r: _Reader, node: Any, path: str) -> dict[str, Any] | None:
    if node is None:
        return None
    if isinstance(node, (str, int, float)) and not isinstance(node, bool):
        return {"value": str(node), "page": None}
    body = r.fields(node, path, ("value", "page"))
    value = r.text(body.get("value"), f"{path}.value", 200)
    page = r.integer(body.get("page"), f"{path}.page", 1, 100_000)
    return None if value is None else {"value": value, "page": page}


def _candidate(r: _Reader, node: Any, index: int) -> Candidate | None:
    path = f"candidates.{index}"
    body = r.fields(
        node, path,
        ("manufacturer", "mpn", "package", "datasheet", "pinout", "footprint", "parameters", "offers", "lifecycle",
         "lifecycleStatus", "description", "datasheetUrl"),
        {"manufacturerPartNumber": "mpn", "partNumber": "mpn", "mfr": "manufacturer", "case": "package"},
    )
    if not body:
        return None
    mpn = r.text(body.get("mpn"), f"{path}.mpn", 64)
    if mpn is None:
        r.note(path, "no mpn; this candidate is left out")
        return None
    manufacturer = r.text(body.get("manufacturer"), f"{path}.manufacturer", 120)
    if manufacturer is None:
        r.note(f"{path}.manufacturer", "not stated")
        manufacturer = ""
    package = r.text(body.get("package"), f"{path}.package", 120)
    datasheet = None
    if isinstance(body.get("datasheet"), str):
        datasheet = {"url": body["datasheet"].strip()[:2048]}
    elif body.get("datasheet") is not None:
        sheet = r.fields(body["datasheet"], f"{path}.datasheet", ("url", "revision", "document"),
                         {"path": "document", "file": "document"})
        datasheet = {key: text for key in ("url", "revision", "document") if (text := r.text(sheet.get(key), f"{path}.datasheet.{key}", 2048))}
    if not datasheet and isinstance(body.get("datasheetUrl"), str):
        datasheet = {"url": body["datasheetUrl"].strip()[:2048]}
    datasheet = datasheet or None
    pinout = _page_value(r, body.get("pinout"), f"{path}.pinout")
    footprint = _page_value(r, body.get("footprint"), f"{path}.footprint")
    raw_parameters = body.get("parameters") if isinstance(body.get("parameters"), list) else []
    supplier_rows: list[int] = []
    parameters = [
        parameter
        for i, item in enumerate(raw_parameters[:128])
        if (parameter := _parameter(r, item, f"{path}.parameters.{i}", i, supplier_rows)) is not None
    ]
    if supplier_rows:
        r.note(path, f"{len(supplier_rows)} supplier parameter(s) read as proposed values, never as evidence")
    raw_offers = body.get("offers") if isinstance(body.get("offers"), list) else []
    offers = [
        offer
        for i, item in enumerate(raw_offers[:32])
        if (offer := _offer(r, item, f"{path}.offers.{i}")) is not None
    ]
    for parameter in parameters:
        parameter.datasheet = datasheet
    lifecycle = r.text(body.get("lifecycle"), f"{path}.lifecycle", 120)
    stated = str(body.get("lifecycleStatus") or "").strip().casefold()
    status = stated if stated in names.LIFECYCLE_TIERS else names.lifecycle_status(lifecycle)
    return Candidate(index, manufacturer, mpn, package, datasheet, pinout, footprint, parameters, offers,
                     lifecycle, status, r.text(body.get("description"), f"{path}.description", 300))


def _parameter(r: _Reader, node: Any, path: str, index: int, supplier_rows: list[int]) -> Parameter | None:
    body = r.fields(node, path, ("name", "value", "basis", "source", "status", "conditions", "supplier", "page"),
                    {"parameter": "name"})
    name = r.text(body.get("name"), f"{path}.name", 80)
    value = r.value(body.get("value"), f"{path}.value")
    if name is None or value is None:
        r.note(path, "a parameter needs a name and a value; left out")
        return None
    source: dict[str, Any] | None = None
    raw_source = body.get("source")
    if isinstance(raw_source, dict):
        kind = str(raw_source.get("kind", "")).strip().casefold()
        if kind == "supplier" or (not kind and raw_source.get("supplier")):
            fields = r.fields(raw_source, f"{path}.source", ("kind", "supplier", "sku"))
            source = {"kind": "supplier", "supplier": r.text(fields.get("supplier"), f"{path}.source.supplier", 40) or "unknown",
                      **({"sku": sku} if (sku := r.text(fields.get("sku"), f"{path}.source.sku", 64)) else {})}
        else:
            if kind not in ("", "datasheet"):
                r.note(f"{path}.source.kind", f"'{kind}' read as datasheet")
            fields = r.fields(raw_source, f"{path}.source", ("kind", "page", "table", "figure", "document"),
                              {"path": "document", "file": "document"})
            source = {"kind": "datasheet"}
            page = r.integer(fields.get("page"), f"{path}.source.page", 1, 100_000)
            if page:
                source["page"] = page
            for key in ("table", "figure", "document"):
                if text := r.text(fields.get(key), f"{path}.source.{key}", 240):
                    source[key] = text
    elif body.get("supplier") is not None:
        source = {"kind": "supplier", "supplier": r.text(body.get("supplier"), f"{path}.supplier", 40) or "unknown"}
    elif body.get("page") is not None:
        source = {"kind": "datasheet", "page": r.integer(body.get("page"), f"{path}.page", 1, 100_000)}
    supplier_shape = source is not None and source["kind"] == "supplier" and body.get("status") is None
    if source is None:
        source = {"kind": "datasheet"}
        r.note(path, "no source; read as a datasheet value without a page, which is not evidence")
    status = str(body.get("status", "")).strip().casefold()
    status = {"checked": "confirmed", "verified": "confirmed", "confirmed": "confirmed"}.get(status, "proposed" if status in ("", "proposed", "unconfirmed") else status)
    if status not in ("confirmed", "proposed"):
        r.note(f"{path}.status", f"'{body.get('status')}' read as proposed")
        status = "proposed"
    elif body.get("status") is None and not supplier_shape:
        r.note(f"{path}.status", "missing; read as proposed (not checked in the datasheet)")
    basis = _BASIS.get(re.sub(r"[^a-z]", "", str(body.get("basis", "")).casefold()))
    if basis is None:
        basis = "limit" if isinstance(value, Range) else "typ"
        if not supplier_shape:
            r.note(f"{path}.basis", f"'{body.get('basis', '')}' read as {basis}")
    if supplier_shape:
        supplier_rows.append(index)
    conditions: dict[str, tuple[str, Quantity | Range | str]] = {}
    raw_conditions = body.get("conditions")
    if isinstance(raw_conditions, dict):
        for name_, item in list(raw_conditions.items())[:8]:
            found = r.value(item.get("value") if isinstance(item, dict) else item, f"{path}.conditions.{name_}")
            if found is not None:
                conditions[names.key(str(name_))] = (str(name_)[:40], found)
    elif raw_conditions is not None:
        r.note(f"{path}.conditions", "use an object of conditions, name -> value; ignored")
    return Parameter(name, value, basis, conditions, source, status, index)


def _offer(r: _Reader, node: Any, path: str) -> Offer | None:
    body = r.fields(
        node, path,
        ("supplier", "sku", "retrievedAt", "priceBreaks", "packaging", "stock", "moq", "multiple", "currency",
         "region", "url", "leadTime"),
        {"productUrl": "url", "minimumOrderQuantity": "moq", "min": "moq", "mult": "multiple", "prices": "priceBreaks",
         "capturedAt": "retrievedAt"},
        quiet=("pricing", "lifecycle"),
    )
    if not body:
        return None
    supplier = r.text(body.get("supplier"), f"{path}.supplier", 40) or "unknown"
    sku = r.text(body.get("sku"), f"{path}.sku", 64)
    if sku is None:
        r.note(f"{path}.sku", "missing")
        sku = ""
    moment, text = r.stamp(body.get("retrievedAt"), f"{path}.retrievedAt")
    breaks: list[tuple[int, float | None]] = []
    raw_breaks = body.get("priceBreaks") if isinstance(body.get("priceBreaks"), list) else []
    for i, item in enumerate(raw_breaks[:32]):
        where = f"{path}.priceBreaks.{i}"
        entry = r.fields(item, where, ("quantity", "unitPrice"), {"price": "unitPrice", "qty": "quantity"}, quiet=("text",))
        amount = r.integer(entry.get("quantity"), f"{where}.quantity", 1, 1_000_000_000_000)
        price = price_text(entry.get("unitPrice"))
        if entry.get("unitPrice") is not None and price is None:
            r.note(f"{where}.unitPrice", f"'{str(entry.get('unitPrice'))[:30]}' is not a price; unknown")
        if price is not None and not 0 <= price <= PRICE_LIMIT:
            r.note(f"{where}.unitPrice", f"{price:g} is outside 0..{PRICE_LIMIT}; unknown")
            price = None
        if amount is None:
            continue
        known = next((position for position, (q, _) in enumerate(breaks) if q == amount), None)
        if known is not None:
            if breaks[known][1] is None and price is not None:
                breaks[known] = (amount, price)
            r.note(f"{where}.quantity", f"the break {amount} appears twice; the first priced one is used")
            continue
        breaks.append((amount, price))
    multiple = r.integer(body.get("multiple"), f"{path}.multiple")
    return Offer(
        supplier,
        sku,
        moment,
        text,
        sorted(breaks, key=lambda entry: entry[0]),
        packaging=r.text(body.get("packaging"), f"{path}.packaging", 80),
        stock=r.integer(body.get("stock"), f"{path}.stock"),
        moq=r.integer(body.get("moq"), f"{path}.moq"),
        multiple=multiple or None,
        currency=_currency(r, body.get("currency"), f"{path}.currency"),
        region=r.text(body.get("region"), f"{path}.region", 64),
        url=r.text(body.get("url"), f"{path}.url", 2048),
        lead_time=r.text(body.get("leadTime"), f"{path}.leadTime", 80),
    )
