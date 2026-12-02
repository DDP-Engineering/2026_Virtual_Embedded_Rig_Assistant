"""`kicad-tool pinmap`: the pin table of a part, and a C header for firmware (spec REQ-DATA-c32834e3 §6.8).

Every pin comes from KiCad's netlist (KiCad 8 and later list unconnected pins on `unconnected-(...)` nets), with
its number, name, electrical type and net. Without `--ref` the part with the most pins (an IC first) is taken and
the choice recorded. The header gives each signal net's GPIO as numbers (`#define LED_PORT 0`, `#define LED_PIN 5  /* PA5, pin 12 */`),
lists signal pins that are not GPIO in a comment, and leaves out power, ground and unconnected pins. The pin table is what a datasheet's pinout is compared with.
"""

from __future__ import annotations

import csv
import io
import re
from typing import Any

from .review import ground

_IC = re.compile(r"^(U|IC)\d", re.IGNORECASE)


def _natural(text: str) -> tuple:
    return tuple((1, int(part), "") if part.isdigit() else (0, 0, part) for part in re.split(r"(\d+)", text))


def pins(nets: list[dict[str, Any]], references: list[str]) -> list[dict[str, Any]]:
    wanted = {ref.casefold() for ref in references}
    found = []
    for net in nets:
        for node in net["nodes"]:
            if node["reference"].casefold() in wanted:
                unconnected = net["name"].startswith("unconnected-(")
                found.append(
                    {
                        "reference": node["reference"],
                        "pin": node["pin"],
                        "name": node.get("pinName") or "",
                        "type": node.get("pinType") or "",
                        "net": "" if unconnected else net["name"],
                        "unconnected": unconnected,
                    }
                )
    return sorted(found, key=lambda item: (_natural(item["reference"]), _natural(item["pin"])))


def choose(nets: list[dict[str, Any]]) -> str | None:
    """The part with the most pins, an IC (U, IC) before any other part."""
    count: dict[str, int] = {}
    for net in nets:
        for node in net["nodes"]:
            count[node["reference"]] = count.get(node["reference"], 0) + 1
    if not count:
        return None
    return max(count, key=lambda ref: (bool(_IC.match(ref)), count[ref], [-n for n in _natural(ref) if isinstance(n, int)]))


def _macro(net: str) -> str:
    name = re.sub(r"[^A-Za-z0-9]+", "_", net.split("/")[-1].strip()).strip("_").upper() or "NET"
    return f"N_{name}" if name[0].isdigit() else name


# A pin name's GPIO as (port, pin): nRF `P1.09`, STM32 or AVR `PA5` (port A = 0), RP2040 or ESP32 `GPIO5` / `IO5`.
_GPIO = (
    (re.compile(r"^P(\d+)\.(\d+)$"), lambda m: (int(m[1]), int(m[2]))),
    (re.compile(r"^P([A-K])(\d{1,2})$"), lambda m: (ord(m[1]) - ord("A"), int(m[2]))),
    (re.compile(r"^(?:GPIO|IO)(\d{1,3})$", re.IGNORECASE), lambda m: (0, int(m[1]))),
)


def gpio(name: str) -> tuple[int, int, str] | None:
    """The GPIO a pin name holds among its alternate functions (`P1.11/AIN4`), with the part that named it."""
    for part in re.split(r"[/,\s]+", name.replace("\\", "/")):
        for pattern, read in _GPIO:
            match = pattern.match(part.strip())
            if match:
                port, number = read(match)
                return port, number, part.strip()
    return None


def _signal(pin: dict[str, Any]) -> str:
    """The macro name: the net's label, or for an unnamed net (`Net-(U1-P1.01{slash}XL2)`) the pin's other function."""
    net = pin["net"]
    if not net.startswith("Net-("):
        return _macro(net)
    others = [part for part in re.split(r"[/,\s]+", (pin["name"] or "").replace("\\", "/")) if part and not gpio(part)]
    return _macro(others[-1] if others else (pin["name"] or pin["pin"]))


def header(reference: str, value: str, project: str, table: list[dict[str, Any]], power: set[str]) -> str:
    guard = f"PINMAP_{_macro(reference)}_H"
    lines = [
        f"/* Pin map of {reference} ({value}) in {project}, from KiCad's netlist by kicad-tool. Regenerate, do not edit.",
        "   <NAME>_PORT and <NAME>_PIN are numbers: P1.09 is port 1 pin 9, PA5 port 0 (A) pin 5, GPIO5 port 0 pin 5. */",
        f"#ifndef {guard}",
        f"#define {guard}",
        "",
    ]
    used: dict[str, int] = {}
    other: list[str] = []
    for pin in table:
        if pin["reference"] != reference or not pin["net"] or pin["net"] in power or ground(pin["net"]) or pin["type"] in ("power_in", "power_out"):
            continue
        name = (pin["name"] or pin["pin"]).replace("\\", "/").replace("*/", "* /")
        where = f'pin {pin["pin"]}, net {pin["net"].replace("*/", "* /")}'
        found = gpio(pin["name"] or "")
        if found is None:
            other.append(f"   {name}: {where}")
            continue
        macro = _signal(pin)
        used[macro] = used.get(macro, 0) + 1
        if used[macro] > 1:
            macro = f"{macro}_{used[macro]}"
        port, number, part = found
        lines.append(f"#define {macro}_PORT {port}")
        lines.append(f"#define {macro}_PIN {number}  /* {part}, {where} */")
    if other:
        lines += ["", "/* Signal pins that are not GPIO:", *other, "*/"]
    lines += ["", f"#endif /* {guard} */", ""]
    return "\n".join(lines)


def csv_text(table: list[dict[str, Any]]) -> str:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(["Reference", "Pin", "Name", "Type", "Net"])
    for pin in table:
        writer.writerow([pin["reference"], pin["pin"], pin["name"], pin["type"], pin["net"]])
    return buffer.getvalue()
