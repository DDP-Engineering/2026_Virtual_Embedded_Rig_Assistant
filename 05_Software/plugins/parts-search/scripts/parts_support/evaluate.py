"""Evidence, outcomes, identity, risks, plans and ranking of a comparison (spec REQ-DATA-6b26f2a5 §3, §4)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from . import names, packages
from .pricing import COVER_TIER, choose_currency, own_currency, plan, price_offer
from .request import Candidate, Constraint, Offer, Parameter, Request
from .units import Quantity, Range, coerce, inside, read_value, same, shown, unit_name
from .units import compare as compare_values

# operator -> the bases that can prove it: a typical value never proves a limit; a rating proves <= only for a
# negative bound (a P-channel VDS of -30 V), as it is a magnitude.
PROVES = {
    "<=": ("max", "nominal", "rating", "limit"),
    ">=": ("min", "nominal", "rating", "limit"),
    "==": ("typ", "nominal", "rating", "limit"),
}
PACKAGE_KEYS = frozenset({"package", "case", "packagecase", "casepackage", "footprint", "packagetype"})
LIFECYCLE_KEYS = frozenset({"lifecycle", "lifecyclestatus"})
_END = re.compile(r"(?:^|[\s_(\[\-,])(min|max|minimum|maximum)[)\]]?\s*$", re.IGNORECASE)
RISK_LIFECYCLE = ("nrnd", "eol", "obsolete")


@dataclass
class Device:
    candidates: list[Candidate]
    warnings: list[str] = field(default_factory=list)

    @property
    def first(self) -> Candidate:
        return self.candidates[0]

    @property
    def parameters(self) -> list[Parameter]:
        return [parameter for candidate in self.candidates for parameter in candidate.parameters]

    @property
    def offers(self) -> list[Offer]:
        return [offer for candidate in self.candidates for offer in candidate.offers]

    def stated(self, key: str) -> Any:
        return next((getattr(c, key) for c in self.candidates if getattr(c, key) is not None), None)

    @property
    def lifecycle(self) -> tuple[str, str | None]:
        stated = [row.value for row in self.parameters if names.key(row.name) in LIFECYCLE_KEYS and isinstance(row.value, str)]
        statuses = [c.lifecycle_status for c in self.candidates if c.lifecycle or c.lifecycle_status != "unknown"]
        statuses += [names.lifecycle_status(text) for text in stated]
        texts = list(dict.fromkeys([c.lifecycle for c in self.candidates if c.lifecycle] + stated))
        return names.worst(statuses), (" / ".join(texts) or None)

    @property
    def package(self) -> str | None:
        footprint = self.stated("footprint")
        for text in [footprint["value"] if footprint else None, *(c.package for c in self.candidates)]:
            found = packages.canonical(text)
            if found:
                return found
        return self.stated("package")


def identify(candidates: list[Candidate]) -> tuple[list[Device], list[str]]:
    """One device per manufacturer and MPN: supplier spellings of the manufacturer and of the package do not split it."""
    devices: list[Device] = []
    index: dict[tuple[str, str], Device] = {}
    warnings: list[str] = []
    for candidate in candidates:
        key = (names.manufacturer_key(candidate.manufacturer), names.mpn_key(candidate.mpn))
        device = index.get(key)
        if device is None:
            device = Device([candidate])
            index[key] = device
            devices.append(device)
            continue
        device.candidates.append(candidate)
        first = device.first
        warnings.append(
            f"Candidates {first.index} and {candidate.index} are the same device ({candidate.manufacturer or 'manufacturer not stated'} "
            f"{candidate.mpn}, {candidate.package or 'package not stated'}); their offers and values were merged."
        )
        if packages.same(first.package, candidate.package) is False:
            warnings.append(
                f"{candidate.mpn} is listed with the packages '{first.package}' and '{candidate.package}'; one MPN has one "
                "package, so they were merged - check the MPN."
            )
    for device in devices:
        statuses = {c.lifecycle_status for c in device.candidates if c.lifecycle}
        if len(statuses) > 1:
            warnings.append(f"{device.first.mpn}: the suppliers state different lifecycles ({device.lifecycle[1]}); the worst, {device.lifecycle[0]}, is used.")
    return devices, warnings


def _effective_basis(row: Parameter) -> tuple[str, str | None]:
    """A min or max row whose name ends in that word ("Vin max", "Topr(min)") states a limit itself."""
    if row.basis in ("min", "max"):
        end = _END.search(row.name)
        if end and end.group(1).lower()[:3] == row.basis:
            return "limit", f"{row.name} {shown(row.value)} read as a limit: its name says it is the {row.basis} end"
    return row.basis, None


def _end_of(row: Parameter) -> str | None:
    end = _END.search(row.name)
    return end.group(1).lower()[:3] if end else None


def _source(row: Parameter) -> dict[str, Any]:
    source = dict(row.source)
    if source["kind"] == "datasheet" and row.datasheet:
        source.update({key: value for key, value in row.datasheet.items() if value})
    return source


def _usable(row: Parameter, constraint: Constraint) -> tuple[str | None, list[str]]:
    """Why a row is not evidence for the constraint (None when it may be), and the notes of tolerant readings."""
    if row.status != "confirmed":
        return "proposed, not confirmed in the datasheet", []
    if row.source["kind"] != "datasheet":
        return "supplier value, not a datasheet value", []
    if not row.source.get("page") and not row.source.get("table"):
        return "no datasheet page or table given", []
    notes: list[str] = []
    for condition in constraint.conditions:
        stated = row.conditions.get(names.key(condition.name))
        if stated is None:
            return f"condition {condition.name} not stated", []
        if condition.value is None:
            return f"condition {condition.name} '{condition.given}' cannot be read", []
        holds, note = _condition(stated[1], condition.op, condition.value)
        if holds is None:
            return f"condition {condition.name} {shown(stated[1])} is not comparable with {shown(condition.value)}", []
        if not holds:
            return f"{stated[0]} {shown(stated[1])} does not meet {condition.name} {condition.op} {shown(condition.value)}", []
        if note:
            notes.append(note)
    return None, notes


def _condition(stated: Quantity | Range | str, op: str, bound: Quantity | Range) -> tuple[bool | None, str | None]:
    """A row stated over a range of a condition holds at every point of it, so the range need only reach the bound."""
    if isinstance(stated, str):
        found = read_value(stated)
        if isinstance(found, str):
            return None, None
        stated = found
    if isinstance(bound, Range):
        if isinstance(stated, Range):
            low, note = compare_values(stated.lo, "<=", bound.hi)
            high, _ = compare_values(stated.hi, ">=", bound.lo)
            return (None, None) if low is None or high is None else (low and high, note)
        return inside(stated, bound)
    if isinstance(stated, Range):
        if op == ">=":
            return compare_values(stated.hi, ">=", bound)
        if op == "<=":
            return compare_values(stated.lo, "<=", bound)
        return inside(bound, stated)
    return compare_values(stated, op, bound)


def _evidence(row: Parameter, notes: list[str], value: Quantity | Range | str | None = None) -> dict[str, Any]:
    shown_value = row.value if value is None else value
    return {
        "value": shown(shown_value),
        **({"unit": unit_name(shown_value)} if not isinstance(shown_value, str) else {}),
        "basis": row.basis,
        "conditions": {name: shown(value) for name, value in row.conditions.values()},
        "source": _source(row),
        **({"notes": notes} if notes else {}),
    }


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", names._plain(text))


def text_match(row: str, wanted: str, package: bool = False) -> tuple[bool, str | None]:
    """Whether a row's text meets a wanted text: as numbers, as packages, without spacing and case, or by
    holding the wanted words in order (AEC-Q100 in "AEC-Q100 Grade 1")."""
    left, right = read_value(row), read_value(wanted)
    if isinstance(left, Quantity) and isinstance(right, Quantity) and (left.base or right.base):
        holds, note = compare_values(left, "==", right)
        if holds is not None:
            return holds, note
    same_package = packages.same(row, wanted)
    if same_package is not None and (package or packages.canonical(wanted) is not None):
        return same_package, (f"'{row}' is the package {packages.canonical(row)}" if same_package and _squash(row) != _squash(wanted) else None)
    if _squash(row) == _squash(wanted):
        return True, None
    tokens, sought = re.findall(r"[a-z0-9]+", names._plain(row)), re.findall(r"[a-z0-9]+", names._plain(wanted))
    if sought and any(tokens[i:i + len(sought)] == sought for i in range(len(tokens) - len(sought) + 1)):
        return True, f"'{row}' read as {wanted}"
    return False, None


def check(device: Device, constraint: Constraint) -> dict[str, Any]:
    reasons: list[str] = []
    notes: list[str] = []
    evidence: list[dict[str, Any]] = []
    status, value = "unknown", None
    parameter = names.key(constraint.parameter)
    if constraint.value is None:
        reasons.append(f"the constraint cannot be read ({constraint.op} '{constraint.given}')")
    elif parameter in LIFECYCLE_KEYS and constraint.op in ("in", "=="):
        status, value = _lifecycle_check(device, constraint, evidence, reasons, notes)
    else:
        rows = [row for row in device.parameters if names.key(row.name) == parameter]
        if constraint.op in ("covers", "within"):
            rows += [row for row in device.parameters if names.key(row.name) in {parameter + end for end in ("min", "max", "minimum", "maximum")}]
        if not rows and parameter in PACKAGE_KEYS and constraint.op in ("in", "=="):
            status, value = _package_check(device, constraint, evidence, reasons, notes)
        else:
            usable: list[Parameter] = []
            for row in rows:
                why, found = _usable(row, constraint)
                if why:
                    reasons.append(f"{row.name} {shown(row.value)}: {why}")
                else:
                    usable.append(row)
                    notes.extend(found)
            if not rows:
                reasons.append(f"no value of {constraint.parameter} is given")
            handler = {"<=": _limit, ">=": _limit, "==": _equal, "within": _within, "covers": _covers, "in": _text}[constraint.op]
            if constraint.op == "==" and isinstance(constraint.value, (str, list)):
                handler = _text
            status, value = handler(usable, constraint, evidence, reasons, notes)
    return {
        "constraint": constraint.id,
        "parameter": constraint.parameter,
        "requirement": _requirement(constraint),
        "status": status,
        "value": value,
        "evidence": evidence,
        "reasons": reasons if status == "unknown" else [],
        **({"notes": list(dict.fromkeys(notes))} if notes else {}),
    }


def _limit(rows: list[Parameter], constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    bound: Quantity = constraint.value  # type: ignore[assignment]
    op = constraint.op
    decided: list[tuple[float, bool, str]] = []
    for row in rows:
        if isinstance(row.value, str):
            reasons.append(f"{row.name} {row.value}: a text where a quantity is needed")
            continue
        if isinstance(row.value, Range):
            near, far = (row.value.hi, row.value.lo) if op == "<=" else (row.value.lo, row.value.hi)
            holds, note = compare_values(near, op, bound)
            if holds is None:
                reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(bound)}")
                continue
            if not holds and compare_values(far, op, bound)[0]:
                reasons.append(
                    f"{row.name} {row.value.given}: only one end meets {op} {bound.given}; use covers for an operating "
                    "range or within for a spread"
                )
                continue
            read, _ = coerce(near, bound.base)
            decided.append((read.si, holds, near.given))  # type: ignore[union-attr]
            evidence.append(_evidence(row, [note] if note else []))
            continue
        basis, why = _effective_basis(row)
        if basis == "rating" and op == "<=" and bound.si >= 0:
            reasons.append(f"{row.name} {row.value.given}: a rating is a stress limit and proves <= only for a negative bound")
            continue
        if basis not in PROVES[op]:
            if basis == "typ":
                reasons.append(f"{row.name} {row.value.given}: typical value is not a guarantee")
            else:
                reasons.append(
                    f"{row.name} {row.value.given}: a {basis} value cannot prove {op}; for the end of an operating range "
                    "give basis limit or a range such as 4.5..36 V"
                )
            continue
        holds, note = compare_values(row.value, op, bound)
        if holds is None:
            reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(bound)}")
            continue
        read, _ = coerce(row.value, bound.base)
        decided.append((read.si, holds, row.value.given))  # type: ignore[union-attr]
        evidence.append(_evidence(row, [text for text in (why, note) if text]))
        notes.extend(text for text in (why, note) if text)
    if not decided:
        return "unknown", None
    worst = max(decided) if op == "<=" else min(decided)
    return ("pass" if all(item[1] for item in decided) else "fail"), worst[2]


def _equal(rows: list[Parameter], constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    bound: Quantity = constraint.value  # type: ignore[assignment]
    decided: list[tuple[bool, str]] = []
    for row in rows:
        if isinstance(row.value, str):
            reasons.append(f"{row.name} {row.value}: a text where a quantity is needed")
            continue
        if isinstance(row.value, Range):
            holds, note = inside(bound, row.value)
            if holds is None:
                reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(bound)}")
            elif holds:
                reasons.append(f"{row.name} {row.value.given}: a range; give the tolerance, such as == {bound.given} ± 2 %")
            else:
                decided.append((False, row.value.given))
                evidence.append(_evidence(row, []))
            continue
        basis, why = _effective_basis(row)
        if basis not in PROVES["=="]:
            reasons.append(f"{row.name} {row.value.given}: a {basis} value bounds the value; give a tolerance such as == {bound.given} ± 2 % to check it")
            continue
        holds, note = compare_values(row.value, "==", bound)
        if holds is None:
            reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(bound)}")
            continue
        decided.append((holds, row.value.given))
        evidence.append(_evidence(row, [text for text in (why, note) if text]))
        notes.extend(text for text in (why, note) if text)
    if not decided:
        return "unknown", None
    return ("pass" if all(item[0] for item in decided) else "fail"), ", ".join(item[1] for item in decided)


def _within(rows: list[Parameter], constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    window: Range = constraint.value  # type: ignore[assignment]
    sides: set[str] = set()
    decided: list[tuple[bool, str]] = []
    for row in rows:
        if isinstance(row.value, str):
            reasons.append(f"{row.name} {row.value}: a text where a quantity is needed")
            continue
        points = [row.value.lo, row.value.hi] if isinstance(row.value, Range) else [row.value]
        basis = "limit" if isinstance(row.value, Range) else _effective_basis(row)[0]
        if basis == "typ":
            reasons.append(f"{row.name} {row.value.given}: typical value is not a guarantee")
            continue
        found = [inside(point, window) for point in points]
        if any(holds is None for holds, _ in found):
            reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(window)}")
            continue
        end = _end_of(row) if basis == "limit" and not isinstance(row.value, Range) else None
        sides.update({"min": {"lower"}, "max": {"upper"}}.get(basis if basis in ("min", "max") else end or "", {"lower", "upper"}))
        decided.append((all(holds for holds, _ in found), row.value.given))
        evidence.append(_evidence(row, [note for _, note in found if note]))
    if not decided:
        return "unknown", None
    value = ", ".join(item[1] for item in decided)
    if not all(item[0] for item in decided):
        return "fail", value
    if sides != {"lower", "upper"}:
        missing = "min" if "lower" not in sides else "max"
        reasons.append(f"only one side is given; the {missing} is needed too")
        return "unknown", value
    return "pass", value


def _covers(rows: list[Parameter], constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    wanted: Range = constraint.value if isinstance(constraint.value, Range) else Range(constraint.value, constraint.value, constraint.value.given)  # type: ignore[arg-type, union-attr]
    lowers: list[Quantity] = []
    uppers: list[Quantity] = []
    for row in rows:
        if isinstance(row.value, str):
            reasons.append(f"{row.name} {row.value}: a text where a quantity is needed")
            continue
        if isinstance(row.value, Range):
            ends = [("lower", row.value.lo), ("upper", row.value.hi)]
        elif row.basis in ("typ", "rating", "nominal"):
            reasons.append(f"{row.name} {row.value.given}: a {row.basis} value is not an end of an operating range")
            continue
        else:
            side = row.basis if row.basis in ("min", "max") else _end_of(row)
            if side is None:
                reasons.append(f"{row.name} {row.value.given}: a limit without min or max in its name; give a range such as -40..125 °C")
                continue
            ends = [("lower" if side == "min" else "upper", row.value)]
        usable = True
        for side, point in ends:
            read, note = coerce(point, wanted.base)
            if read is None:
                reasons.append(f"{row.name} {row.value.given}: unit {unit_name(row.value)} is not comparable with {unit_name(wanted)}")
                usable = False
                break
            (lowers if side == "lower" else uppers).append(read)
            if note:
                notes.append(note)
        if usable:
            evidence.append(_evidence(row, []))
    low = max(lowers, key=lambda q: q.si) if lowers else None
    high = min(uppers, key=lambda q: q.si) if uppers else None
    failed = (low is not None and not (low.si < wanted.lo.si or same(low.si, wanted.lo.si))) or (
        high is not None and not (high.si > wanted.hi.si or same(high.si, wanted.hi.si))
    )
    value = f"{low.given if low else '?'} .. {high.given if high else '?'}"
    if failed:
        return "fail", value
    if low is None or high is None:
        if lowers or uppers:
            reasons.append(f"the {'lower' if low is None else 'upper'} end of the range is not given")
        return "unknown", (value if lowers or uppers else None)
    return "pass", value


def _text(rows: list[Parameter], constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    wanted = constraint.value if isinstance(constraint.value, list) else [shown(constraint.value)]  # type: ignore[arg-type]
    package = names.key(constraint.parameter) in PACKAGE_KEYS
    decided: list[tuple[bool, str]] = []
    for row in rows:
        text = shown(row.value)
        found = [text_match(text, item, package) for item in wanted]  # type: ignore[union-attr]
        holds = any(item[0] for item in found)
        note = next((item[1] for item in found if item[0] and item[1]), None)
        decided.append((holds, text))
        evidence.append(_evidence(row, [note] if note else []))
        if note:
            notes.append(note)
    if not decided:
        return "unknown", None
    return ("pass" if all(item[0] for item in decided) else "fail"), ", ".join(item[1] for item in decided)


def _package_check(device: Device, constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    footprint = device.stated("footprint")
    text, source = None, None
    if footprint and footprint.get("page"):
        text, source = footprint["value"], {"kind": "datasheet", "page": footprint["page"], **(device.stated("datasheet") or {})}
    elif device.stated("package"):
        text, source = device.stated("package"), {"kind": "candidate", "field": "package"}
    if text is None:
        reasons.append(f"no value of {constraint.parameter} is given")
        return "unknown", None
    wanted = constraint.value if isinstance(constraint.value, list) else [shown(constraint.value)]  # type: ignore[arg-type]
    found = [text_match(text, item, True) for item in wanted]  # type: ignore[union-attr]
    holds = any(item[0] for item in found)
    note = "the package is taken from the candidate's package field" if source["kind"] == "candidate" else "the package is taken from the footprint page"
    evidence.append({"value": text, "basis": "nominal", "conditions": {}, "source": source, "notes": [note]})
    notes.append(note)
    return ("pass" if holds else "fail"), text


def _lifecycle_check(device: Device, constraint: Constraint, evidence: list, reasons: list, notes: list) -> tuple[str, str | None]:
    status, text = device.lifecycle
    if status == "unknown" and not text:
        reasons.append("no lifecycle is stated")
        return "unknown", None
    wanted = constraint.value if isinstance(constraint.value, list) else [shown(constraint.value)]  # type: ignore[arg-type]
    holds = any(
        names.lifecycle_status(item) == status or (text and names._plain(item) == names._plain(text))
        for item in wanted  # type: ignore[union-attr]
    )
    evidence.append({"value": f"{status} ({text})" if text else status, "basis": "nominal", "conditions": {},
                     "source": {"kind": "supplier", "field": "lifecycle"}})
    notes.append("a lifecycle is a supplier statement; it counts as evidence for a lifecycle constraint")
    if status == "unknown":
        reasons.append(f"the lifecycle '{text}' cannot be read")
        return "unknown", text
    return ("pass" if holds else "fail"), status


def _requirement(constraint: Constraint) -> str:
    value = constraint.value
    text = ", ".join(value) if isinstance(value, list) else constraint.given if value is None else shown(value)
    condition = "; ".join(f"{c.name} {c.op} {c.given}" for c in constraint.conditions)
    return f"{constraint.parameter} {constraint.op} {text}" + (f" at {condition}" if condition else "")


def qualifying(device: Device, parameter: str, goal: str) -> list[Quantity]:
    """Values of a parameter that may rank a preference: confirmed, from a datasheet page or table, with the basis
    that would prove the matching limit (the worst end of a range). Conditions are not compared."""
    proves = PROVES["<="] if goal == "min" else PROVES[">="]
    values: list[Quantity] = []
    for row in device.parameters:
        if names.key(row.name) != names.key(parameter) or row.status != "confirmed" or row.source["kind"] != "datasheet":
            continue
        if not (row.source.get("page") or row.source.get("table")):
            continue
        if isinstance(row.value, Range):
            values.append(row.value.hi if goal == "min" else row.value.lo)
        elif isinstance(row.value, Quantity) and _effective_basis(row)[0] in proves:
            values.append(row.value)
    return values


def representative(device: Device, parameter: str, goal: str, base: str) -> Quantity | None:
    """The worst qualifying value read in `base`, or None."""
    values = [read for value in qualifying(device, parameter, goal) if (read := coerce(value, base)[0]) is not None]
    if not values:
        return None
    return max(values, key=lambda q: q.si) if goal == "min" else min(values, key=lambda q: q.si)


def drop_in(device: Device, replaces: dict[str, str] | None) -> str | None:
    if replaces is None:
        return None
    verdicts = []
    for key in ("pinout", "footprint"):
        stated = device.stated(key)
        if not replaces[key] or stated is None or not stated.get("page"):
            verdicts.append("unknown")
        elif key == "footprint" and packages.same(stated["value"], replaces[key]) is not None:
            verdicts.append("yes" if packages.same(stated["value"], replaces[key]) else "no")
        else:
            verdicts.append("yes" if " ".join(stated["value"].split()).casefold() == " ".join(replaces[key].split()).casefold() else "no")
    return "no" if "no" in verdicts else "unknown" if "unknown" in verdicts else "yes"


def risks(row: dict[str, Any], quantity: int) -> list[str]:
    found: list[str] = []
    status, text = row["lifecycle"]["status"], row["lifecycle"]["text"]
    if status in RISK_LIFECYCLE:
        found.append(f"lifecycle {status}" + (f" ({text})" if text else ""))
    offers = row["offers"]
    if not offers:
        found.append("no supplier offer")
        return found
    stocks = [offer["stock"] for offer in offers if offer["stock"] is not None]
    if stocks:
        total = sum(stocks)
        if total < quantity:
            found.append(f"stock {total} does not cover {quantity}")
        elif total < 2 * quantity:
            found.append(f"stock {total} is below twice the quantity")
    if len({offer["supplier"] for offer in offers}) == 1:
        found.append(f"one supplier only ({offers[0]['supplier']})")
    if not any(offer["stockCovers"] for offer in offers):
        times = sorted({f"{offer['leadTime']} at {offer['supplier']}" for offer in offers if offer["leadTime"]})
        if times:
            found.append("lead time " + "; ".join(times))
    return found


def compare(request: Request, started: Any) -> dict[str, Any]:
    devices, warnings = identify(request.candidates)
    if not request.constraints:
        warnings.append("No hard constraints were given: every candidate counts as eligible.")
    rows: list[dict[str, Any]] = []
    for device in devices:
        checks = [check(device, constraint) for constraint in request.constraints]
        statuses = {item["status"] for item in checks}
        outcome = "rejected" if "fail" in statuses else "eligible" if statuses <= {"pass"} else "unknown"
        offers = [price_offer(offer, request.quantity, started) for offer in device.offers]
        supplier_values = [
            {"name": row.name, "value": shown(row.value), "status": row.status, "source": row.source}
            for row in device.parameters
            if row.source["kind"] == "supplier" or row.status != "confirmed"
        ]
        status, text = device.lifecycle
        package = device.package
        row = {
            "rank": None,
            "outcome": outcome,
            "manufacturer": device.first.manufacturer,
            "mpn": device.first.mpn,
            "package": package,
            "footprint": packages.kicad(packages.canonical(package)),
            "description": device.stated("description"),
            "lifecycle": {"status": status, "text": text},
            "mergedFrom": [candidate.index for candidate in device.candidates],
            "datasheet": device.stated("datasheet"),
            "dropIn": drop_in(device, request.replaces),
            "checks": checks,
            "unconfirmedValues": supplier_values,
            "offers": offers,
            "_device": device,
        }
        row["risks"] = risks(row, request.quantity)
        rows.append(row)
    eligible = [row for row in rows if row["outcome"] == "eligible"]
    currency, currency_warnings = choose_currency(request, eligible or rows)
    warnings += currency_warnings
    for row in rows:
        row["plan"] = plan(row, request.quantity, currency, request.rates)
    bases: dict[int, str | None] = {}
    for position, preference in enumerate(request.preferences):
        if preference.get("criterion") == "price" and eligible and not any(row["plan"] for row in eligible):
            warnings.append("The price preference was skipped: no eligible device has a priced offer.")
        if "parameter" in preference:
            stated = [qualifying(row["_device"], preference["parameter"], preference["goal"]) for row in eligible]
            flat = [value for values in stated for value in values]
            base = next((value.base for value in flat if value.base and not value.base.startswith("?")), flat[0].base if flat else None)
            bases[position] = base
            others = sorted(
                {value.given for values in stated for value in values if base is not None and coerce(value, base)[0] is None}
            )
            if others:
                warnings.append(
                    f"The preference on {preference['parameter']} ranks only values in {unit_name(Quantity(0, base or '', ''))}; "
                    f"{', '.join(others)} cannot be compared with them and rank as unknown."
                )
    demoted = [row for row in eligible if row["lifecycle"]["status"] in RISK_LIFECYCLE]
    if demoted and len(demoted) < len(eligible):
        warnings.append(
            f"{', '.join(row['mpn'] for row in demoted)} rank after the other eligible devices: lifecycle "
            f"{', '.join(sorted({row['lifecycle']['status'] for row in demoted}))}."
        )
    ranked = sorted(enumerate(eligible), key=lambda pair: (_rank_key(pair[1], request, bases), pair[0]))
    for position, (_, row) in enumerate(ranked, 1):
        row["rank"] = position
        if row["plan"] is None and (currency_of := own_currency(row)) is not None:
            # Not comparable in the comparison currency: bom.csv still gets a line in the device's own currency.
            row["plan"] = plan(row, request.quantity, currency_of, {})
            if row["plan"]:
                row["plan"]["notes"].insert(0, f"in {currency_of}, not in the comparison currency")
    order = [row for _, row in ranked] + [row for row in rows if row["outcome"] == "unknown"] + [row for row in rows if row["outcome"] == "rejected"]
    for row in order:
        row.pop("_device")
        for offer in row["offers"]:
            offer.pop("_offer", None)
    proposed = order[0] if order and order[0]["outcome"] == "eligible" else None
    makers = {names.manufacturer_key(row["manufacturer"]) for row in eligible}
    if len(eligible) > 1 and len(makers) == 1:
        warnings.append(f"Every eligible device comes from {eligible[0]['manufacturer']}: there is no second source.")
    elif len(eligible) == 1:
        warnings.append(f"Only {eligible[0]['mpn']} is eligible: there is no alternate or second source.")
    stale = sum(1 for row in rows for offer in row["offers"] if offer["stale"])
    if stale:
        warnings.append(f"{stale} offer(s) were captured more than 24 hours before this run; search again for current values.")
    return {"devices": order, "proposed": proposed, "currency": currency, "warnings": warnings}


def _rank_key(row: dict[str, Any], request: Request, bases: dict[int, str | None]) -> tuple[Any, ...]:
    tier = names.LIFECYCLE_TIERS.get(row["lifecycle"]["status"], 1)
    key: list[Any] = [tier if tier >= 2 else 0]
    for position, preference in enumerate(request.preferences):
        if "parameter" in preference:
            base = bases.get(position)
            value = representative(row["_device"], preference["parameter"], preference["goal"], base) if base is not None else None
            key.append((1, 0.0) if value is None else (0, value.si if preference["goal"] == "min" else -value.si))
        elif preference["criterion"] == "price":
            found = row["plan"]
            key.append((3, 0.0) if found is None else (COVER_TIER[found["covers"]], found["total"]))
        elif preference["criterion"] == "stock":
            stocks = [offer["stock"] for offer in row["offers"] if offer["stock"] is not None]
            key.append((0, -sum(stocks)) if stocks else (1, 0.0))
        elif preference["criterion"] == "lifecycle":
            key.append(tier)
    return tuple(key)
