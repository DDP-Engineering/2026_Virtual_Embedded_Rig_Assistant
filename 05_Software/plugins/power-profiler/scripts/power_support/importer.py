"""import: a power export file as a normalized capture folder (spec REQ-DATA-dd3e4fe1 sections 2 and 6,
REQ-FUNC-f22a86bb). The file is read as other instruments write it: the delimiter, a decimal comma, lines before the
header, a units row, unit suffixes in cells and date-time stamps are detected and recorded. An empty cell stays a
missing sample; the meter identity is recorded as declared, never as measured."""

from __future__ import annotations

import csv
import hashlib
import math
import re
import statistics
from datetime import datetime, time as clock_time
from pathlib import Path
from typing import Any

from . import capfile
from .errors import Refused
from .workspace import PathRefused, regular_file, relative

CSV_LIMIT = 256 * 1024 * 1024
ROW_LIMIT = 5_000_000  # rows read from the file
SAMPLE_LIMIT = 1_000_000  # samples a capture keeps: the budget of every analysis and of lab-validate
PEEK = 200  # lines searched for the header
TIME_UNITS = {"s": 1.0, "ms": 1e-3, "us": 1e-6, "ns": 1e-9}
CURRENT_UNITS = {"A": 1.0, "mA": 1e-3, "uA": 1e-6, "nA": 1e-9}
VOLTAGE_UNITS = {"V": 1.0, "mV": 1e-3}
POWER_UNITS = {"W": 1.0, "mW": 1e-3, "uW": 1e-6}
DELIMITERS = {",": ",", ";": ";", "tab": "\t"}
NUMBER = re.compile(r"([+-]?(?:\d[\d.,]*|[.,]\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z\u00b5\u03bc]*)")
STAMP_FORMATS = ("%d.%m.%Y %H:%M:%S.%f", "%d.%m.%Y %H:%M:%S", "%Y/%m/%d %H:%M:%S.%f", "%Y/%m/%d %H:%M:%S")
RATE_HINT = "give --rate <Hz> instead of --time-column when the file's time stamps cannot be used"


def significant(value: float, digits: int = 7) -> float:
    """A rate to 1e-6 relative: two imports of one instrument never differ by the noise of their time stamps."""
    return float(f"{value:.{digits}g}")


def _unit_name(text: str, units: dict[str, float]) -> str | None:
    """`mA` from `mA`, `ma`, `(mA)` or `[µA]`; None when it is no unit of the table."""
    name = text.strip().strip("()[]").strip().replace("\u00b5", "u").replace("\u03bc", "u")
    if name in units:
        return name
    folded = [known for known in units if known.casefold() == name.casefold()]
    return folded[0] if len(folded) == 1 else None


def _unit(value: str | None, units: dict[str, float], option: str) -> float | None:
    if value is None:
        return None
    name = _unit_name(value, units)
    if name is None:
        raise Refused("request", f"{option} is one of {', '.join(units)}.")
    return units[name]


class _Column:
    """One quantity column: its position, the unit of plain numbers and what its cells showed."""

    def __init__(self, index: int, name: str, units: dict[str, float], factor: float | None, option: str) -> None:
        self.index, self.name, self.units, self.factor, self.option = index, name, units, factor, option
        self.comma = False
        self.suffix = False
        self.hint = ""  # what to do instead, for the time column

    def value(self, text: str, line: int) -> float | None:
        cell = text.strip()
        try:
            number = float(cell)  # the usual cell; everything below is for other instruments' spellings
        except ValueError:
            if cell == "":
                return None
            number, factor = self._spelled(cell, line)
        else:
            factor = self.factor
        if number != number:
            return None
        if factor is None:
            raise Refused("request", f"{self.option} is needed: column '{self.name[:40]}' holds plain numbers. One of "
                          f"{', '.join(self.units)}.")
        if not math.isfinite(number) or abs(number) > 1e30:
            raise Refused("source", f"row {line}, column {self.name}: '{cell[:30]}' is not a finite number.")
        return number * factor

    def _spelled(self, cell: str, line: int) -> tuple[float, float | None]:
        if cell.lower() in ("nan", "-nan", "+nan"):
            return math.nan, 1.0
        found = NUMBER.fullmatch(cell)
        if not found:
            raise Refused("source", f"row {line}, column {self.name}: '{cell[:30]}' is not a number{self.hint}.")
        digits, suffix = found.group(1), found.group(2)
        if "," in digits:
            self.comma = True
            # The last separator is the decimal one; several commas alone are thousands.
            if "." in digits:
                digits = (digits.replace(".", "").replace(",", ".") if digits.rfind(",") > digits.rfind(".")
                          else digits.replace(",", ""))
            else:
                digits = digits.replace(",", ".") if digits.count(",") == 1 else digits.replace(",", "")
        try:
            number = float(digits)
        except ValueError as error:
            raise Refused("source", f"row {line}, column {self.name}: '{cell[:30]}' is not a number.") from error
        if not suffix:
            return number, self.factor
        name = _unit_name(suffix, self.units)
        if name is None:
            raise Refused("source", f"row {line}, column {self.name}: '{cell[:30]}' does not end in one of "
                          f"{', '.join(self.units)}.")
        self.suffix = True
        return number, self.units[name]


def _stamp(cell: str) -> tuple[str, Any] | None:
    """A date-time or a time of day, or None."""
    text = cell.strip()
    if re.fullmatch(r".*\d:\d\d,\d+", text):
        text = text.replace(",", ".")  # 10:00:01,250
    try:
        return "date-time", datetime.fromisoformat(text)
    except ValueError:
        pass
    try:
        moment = clock_time.fromisoformat(text)
        return "time of day", moment.hour * 3600 + moment.minute * 60 + moment.second + moment.microsecond / 1e6
    except ValueError:
        pass
    for pattern in STAMP_FORMATS:
        try:
            return "date-time", datetime.strptime(text, pattern)
        except ValueError:
            continue
    return None


def _split(line: str, delimiter: str) -> list[str]:
    return [cell.strip() for cell in next(csv.reader([line], delimiter=delimiter), [])]


def _position(header: list[str], name: str) -> int | None:
    """A column by its name as written, or by the one name that differs only in letter case."""
    if header.count(name) == 1:
        return header.index(name)
    folded = [k for k, cell in enumerate(header) if cell.casefold() == name.casefold()]
    return folded[0] if name not in header and len(folded) == 1 else None


def _header(lines: list[str], wanted: list[tuple[str, str]], delimiter: str | None) -> tuple[str, int, list[str]]:
    """The delimiter and the line that holds every named column; a refusal shows the header that was found."""
    choices = [DELIMITERS[delimiter]] if delimiter else list(DELIMITERS.values())
    for choice in choices:
        for number, line in enumerate(lines):
            cells = _split(line, choice)
            if all(_position(cells, name) is not None for _option, name in wanted):
                return choice, number, cells
    shown, at = [], 0
    for choice in choices:
        for number, line in enumerate(lines):
            cells = _split(line, choice)
            if len(cells) >= 2:
                if len(cells) > len(shown):
                    shown, at = cells, number
                break
    missing = [f"{option} '{name[:40]}'" for option, name in wanted if _position(shown, name) is None]
    twice = [name for _option, name in wanted if shown.count(name) > 1]
    found = (f"Header found (line {at + 1}): {', '.join(cell[:30] for cell in shown[:24])}." if shown
             else f"No line of the first {PEEK} holds two or more cells.")
    reason = (f"the header has more than one column '{twice[0][:40]}'" if twice and not missing
              else f"no header row holds {' and '.join(missing) or 'the named columns'}")
    hint = f" Or {RATE_HINT}." if any(option == "--time-column" for option, name in wanted
                                      if _position(shown, name) is None) else ""
    raise Refused("request", f"{reason[0].upper()}{reason[1:]}. {found} Name the columns as they are written there.{hint}")


def _markers(items: list[str] | None) -> dict[int, tuple[str, int | None]]:
    """`<n>=<column>` or `<n>=<column>:<position>` (one character of a bit string such as the PPK2's D0-D7)."""
    found: dict[int, tuple[str, int | None]] = {}
    for item in items or []:
        number, sep, name = item.partition("=")
        if not sep or not number.isdigit() or not 0 <= int(number) <= 3 or int(number) in found or not name:
            raise Refused("request", f"--marker {item[:40]!r} is <0..3>=<column>[:<position>], each input once.")
        column, colon, position = name.rpartition(":")
        if colon and column and position.isdigit():
            found[int(number)] = (column, int(position))
        else:
            found[int(number)] = (name, None)
    return found


def _level(text: str, position: int | None, line: int, column: str) -> int | None:
    cell = text.strip()
    if cell == "" or cell.lower() == "nan":
        return None
    if position is not None:
        if position < len(cell) and set(cell) <= {"0", "1"}:
            return int(cell[position])
        raise Refused("source", f"row {line}, column {column}: '{cell[:30]}' has no 0 or 1 at position {position}.")
    try:
        level = float(cell)
    except ValueError:
        level = math.nan
    if level not in (0.0, 1.0):
        raise Refused("source", f"row {line}, column {column}: a marker level is 0 or 1. For a bit string such as "
                      "00000010 name the character: --marker <n>=<column>:<position from the left, 0 first>.")
    return int(level)


def _scan(path: Path) -> tuple[str, int, int]:
    """SHA-256, size and line count without holding the file in memory."""
    digest = hashlib.sha256()
    size = lines = 0
    last = b"\n"
    with open(path, "rb") as handle:
        while chunk := handle.read(1 << 20):
            digest.update(chunk)
            size += len(chunk)
            lines += chunk.count(b"\n")
            last = chunk[-1:]
    return digest.hexdigest(), size, lines + (last != b"\n")


def read(cwd: Path, spelled: Path, args: Any) -> dict[str, Any]:
    try:
        path = regular_file(cwd, args.csv, "--csv", spelled)
    except PathRefused as error:
        raise Refused("path", str(error)) from error
    if path.stat().st_size > CSV_LIMIT:
        raise Refused("limit", f"--csv is larger than {CSV_LIMIT // (1024 * 1024)} MiB; export a shorter span.")
    if args.delimiter is not None and args.delimiter not in DELIMITERS:
        raise Refused("request", "--delimiter is ',', ';' or tab.")
    if args.time_column is not None and args.rate is not None:
        raise Refused("request", "Give --time-column or --rate, not both.")
    if args.time_column is None and args.rate is None:
        raise Refused("request", "Give --time-column (the file's own time stamps) or --rate <Hz> (evenly spaced rows).")
    if args.rate is not None and not (math.isfinite(args.rate) and args.rate > 0):
        raise Refused("request", "--rate is a positive sample rate in Hz.")
    if args.decimate is not None and args.decimate < 1:
        raise Refused("request", "--decimate is a whole number of rows per stored sample, 1 or more.")
    if args.voltage is not None and not (math.isfinite(args.voltage) and 0 < abs(args.voltage) <= 1e6):
        raise Refused("request", "--voltage is the constant rail voltage in V.")
    factors = {"time": _unit(args.time_unit, TIME_UNITS, "--time-unit"),
               "current": _unit(args.current_unit, CURRENT_UNITS, "--current-unit"),
               "voltage": _unit(args.voltage_unit, VOLTAGE_UNITS, "--voltage-unit"),
               "power": _unit(args.power_unit, POWER_UNITS, "--power-unit")}
    markers = _markers(args.marker)
    wanted = [(option, name) for option, name in (("--time-column", args.time_column), ("--current-column", args.current_column),
                                                  ("--voltage-column", args.voltage_column), ("--power-column", args.power_column),
                                                  *(("--marker", name) for name, _position_ in markers.values()))
              if name is not None]
    digest, size, line_count = _scan(path)
    try:
        with open(path, encoding="utf-8-sig", newline="") as handle:
            peek = [line for _number, line in zip(range(PEEK), handle)]
    except UnicodeDecodeError as error:
        raise Refused("source", "--csv is not UTF-8 text.") from error
    delimiter, header_at, header = _header(peek, wanted, args.delimiter)
    notes: list[tuple[str, str]] = []

    def column(kind: str, name: str | None, units: dict[str, float], option: str) -> _Column | None:
        if name is None:
            return None
        index = _position(header, name)
        assert index is not None
        return _Column(index, header[index], units, factors[kind], option)

    t_column = column("time", args.time_column, TIME_UNITS, "--time-unit")
    i_column = column("current", args.current_column, CURRENT_UNITS, "--current-unit")
    v_column = column("voltage", args.voltage_column, VOLTAGE_UNITS, "--voltage-unit")
    p_column = column("power", args.power_column, POWER_UNITS, "--power-unit")
    assert i_column is not None
    if t_column is not None:
        t_column.hint = f"; {RATE_HINT}"
    gpi_columns = {number: (_position(header, name), position) for number, (name, position) in sorted(markers.items())}
    needed = max([c.index for c in (t_column, i_column, v_column, p_column) if c is not None]
                 + [index for index, _position_ in gpi_columns.values() if index is not None])
    # Rows per stored sample: asked for, or as many as keep the capture inside its budget.
    estimate = max(line_count - header_at - 1, 0)
    asked = args.decimate or 1
    bin_rows = max(asked, math.ceil(estimate / SAMPLE_LIMIT))

    t: list[float] = []
    current: list[float | None] = []
    voltage: list[float | None] = []
    power: list[float | None] = []
    gpi: dict[int, list[int | None]] = {number: [] for number in gpi_columns}
    counts: list[int] = []
    sums = [0.0, 0.0, 0.0, 0.0]  # time, current, voltage, power of the open bin
    lacks = [False, False, False]  # a missing current, voltage or power cell in the open bin
    levels: dict[int, int | None] = {}
    filled = 0
    rows = repeats = 0
    units_row = False
    time_format = "number" if t_column is not None else None
    first_stamp: Any = None
    first_text: str | None = None
    first_time = last_time = 0.0
    days = 0.0

    def close_bin() -> None:
        nonlocal filled
        t.append(sums[0] / filled)
        current.append(None if lacks[0] else sums[1] / filled)
        voltage.append(None if lacks[1] else sums[2] / filled)
        power.append(None if lacks[2] else sums[3] / filled)
        for number in gpi:
            gpi[number].append(levels.get(number, 0))
        counts.append(filled)
        sums[:] = [0.0, 0.0, 0.0, 0.0]
        lacks[:] = [False, False, False]
        levels.clear()
        filled = 0

    try:
        with open(path, encoding="utf-8-sig", newline="") as handle:
            reader = csv.reader(handle, delimiter=delimiter)
            for row in reader:
                line = reader.line_num
                if line <= header_at + 1 or not any(cell.strip() for cell in row):
                    continue
                if len(row) <= needed:
                    raise Refused("source", f"row {line} holds {len(row)} cells, fewer than the header's columns need.")
                first = row[i_column.index].strip()
                if rows == 0 and not units_row and first and first.lower() != "nan" and not any(ch.isdigit() for ch in first):
                    # A units row under the header: skipped, and its units stand in for an option not given.
                    units_row = True
                    for item in (t_column, i_column, v_column, p_column):
                        name = _unit_name(row[item.index], item.units) if item is not None else None
                        if item is not None and item.factor is None and name is not None:
                            item.factor = item.units[name]
                    continue
                rows += 1
                if rows > ROW_LIMIT:
                    raise Refused("limit", f"--csv holds more than {ROW_LIMIT} rows; export a shorter span or a lower rate.")
                if t_column is None:
                    moment = (rows - 1) / args.rate
                else:
                    cell = row[t_column.index]
                    stamp = _stamp(cell) if (rows == 1 or time_format != "number") else None
                    if rows == 1 and stamp is not None and NUMBER.fullmatch(cell.strip()) is None:
                        time_format, first_stamp, first_text = stamp[0], stamp[1], cell.strip()
                    if time_format == "number":
                        value = t_column.value(cell, line)
                        if value is None:
                            raise Refused("source", f"row {line} has no time; {RATE_HINT}.")
                        moment = value
                    else:
                        if stamp is None or stamp[0] != time_format:
                            raise Refused("source", f"row {line}, column {t_column.name}: '{cell.strip()[:30]}' is not a "
                                          f"{time_format} like the first row's; {RATE_HINT}.")
                        try:
                            moment = ((stamp[1] - first_stamp).total_seconds() if time_format == "date-time"
                                      else stamp[1] - first_stamp + days)
                        except TypeError as error:
                            raise Refused("source", f"row {line}: time stamps with and without a time zone are mixed; "
                                          f"{RATE_HINT}.") from error
                        if time_format == "time of day" and moment < last_time - 43200:
                            days += 86400.0  # past midnight
                            moment += 86400.0
                    if rows > 1 and moment < last_time:
                        raise Refused("source", f"row {line}: the time goes back ({moment:g} s after {last_time:g} s); "
                                      f"{RATE_HINT}.")
                    if rows > 1 and moment == last_time:
                        repeats += 1
                if rows == 1:
                    first_time = moment
                last_time = moment
                sums[0] += moment
                for slot, item in enumerate((i_column, v_column, p_column)):
                    if item is None:
                        continue
                    value = item.value(row[item.index], line)
                    if value is None:
                        lacks[slot] = True
                    else:
                        sums[slot + 1] += value
                for number, (index, position) in gpi_columns.items():
                    assert index is not None
                    level = _level(row[index], position, line, header[index])
                    # High when any row of the bin is high; missing when any is missing.
                    if number in levels and levels[number] is None:
                        continue
                    levels[number] = None if level is None else max(level, levels.get(number) or 0)
                filled += 1
                if filled == bin_rows:
                    close_bin()
    except UnicodeDecodeError as error:
        raise Refused("source", "--csv is not UTF-8 text.") from error
    except csv.Error as error:
        raise Refused("source", f"--csv cannot be read as CSV: {error}.") from error
    if filled:
        close_bin()
    if len(t) < 2:
        if rows >= 2:
            raise Refused("request", f"--decimate {bin_rows} leaves fewer than two samples of {rows} rows; lower it.")
        raise Refused("source", "--csv needs a header and at least two rows.")
    rebuilt = None
    if t_column is None or repeats:
        # Evenly spaced rows: by the declared rate, or over the file's span when its stamps repeat.
        if t_column is None:
            raw_rate, start = float(args.rate), 0.0
        else:
            if not last_time > first_time:
                raise Refused("source", f"Every row carries the same time; {RATE_HINT}.")
            raw_rate, start = (rows - 1) / (last_time - first_time), first_time
            rebuilt = {"repeatedRows": repeats, "from": first_time, "to": last_time, "rate": significant(raw_rate)}
            notes.append(("repeated-timestamps", f"{repeats} of {rows} rows repeat the previous time stamp (its resolution "
                          f"is coarser than the sampling). Every sample is kept and spaced evenly over the file's span "
                          f"{first_time:g}...{last_time:g} s, which gives {raw_rate:.6g} Hz; pass --rate when the true rate is known."))
        done = 0
        for k, count in enumerate(counts):
            t[k] = start + (done + (count - 1) / 2) / raw_rate
            done += count
    steps = [t[k + 1] - t[k] for k in range(len(t) - 1)]
    rate = significant(1.0 / statistics.median(steps))
    if args.uniform is not None:
        uniform = args.uniform == "true"
    else:
        uniform = t_column is None or rebuilt is not None
        if not uniform:
            notes.append(("uniform-default", "The samples keep the file's own time steps (--uniform false, the default with a "
                          "time column): a long step counts as data, not as a gap. Pass --uniform true for a meter that "
                          "drops samples."))
    if bin_rows > 1:
        why = ("" if bin_rows == asked else f" Chosen automatically: the file holds about {estimate} rows and a capture keeps "
               f"at most {SAMPLE_LIMIT} samples.")
        notes.append(("decimated", f"--decimate {bin_rows}: each stored sample is the mean of {bin_rows} rows, which keeps the "
                      f"charge; peaks shorter than {bin_rows} rows are averaged down and a marker is high when any of its "
                      f"rows is.{why}"))
    constant = None
    if v_column is None and args.voltage is not None:
        constant = float(args.voltage)
        voltage = [constant] * len(t)
        notes.append(("voltage-declared", f"The rail voltage is the declared constant {constant:g} V, not a measurement: power "
                      "and energy are that voltage times the measured current."))
    elif v_column is None:
        notes.append(("no-voltage", "The file has no voltage column and no --voltage was given: current and charge are "
                      "reported, power and energy are null. Import with --voltage <V> for a constant rail."))
    elif args.voltage is not None:
        notes.append(("voltage-column-used", "--voltage is not used: the file's voltage column is."))
    quantity = [item for item in (t_column, i_column, v_column, p_column) if item is not None]
    detected = {"delimiter": {",": ",", ";": ";", "\t": "tab"}[delimiter], "headerLine": header_at + 1,
                "linesBeforeHeader": sum(1 for line in peek[:header_at] if line.strip()), "unitsRow": units_row,
                "decimalComma": any(item.comma for item in quantity), "unitsInCells": any(item.suffix for item in quantity),
                "time": time_format, "firstStamp": first_text}
    unusual = [text for text, on in ((f"delimiter {detected['delimiter']}", delimiter != "," and args.delimiter is None),
                                     ("decimal comma", detected["decimalComma"]),
                                     (f"header on line {header_at + 1}", header_at > 0),
                                     ("units row skipped", units_row), ("units read from the cells", detected["unitsInCells"]),
                                     (f"time as {time_format}, seconds from the first row", time_format not in (None, "number")))
               if on]
    if unusual:
        notes.insert(0, ("format-detected", "The file was read as: " + "; ".join(unusual) + "."))
    has_voltage = v_column is not None or constant is not None
    return {"t": t, "current": current, "voltage": voltage if has_voltage else None,
            "power": power if p_column is not None else None, "gpi": gpi, "rate": rate, "uniform": uniform,
            "rows": rows, "decimate": bin_rows, "rebuilt": rebuilt, "voltageConstant": constant, "notes": notes,
            "voltageSource": "file" if v_column is not None else "declared constant" if constant is not None else None,
            "csv": {"path": relative(cwd, path), "bytes": size, "sha256": digest},
            "columns": {"time": t_column.name if t_column else None, "timeUnit": args.time_unit, "rate": args.rate,
                        "current": i_column.name, "currentUnit": args.current_unit,
                        "voltage": v_column.name if v_column else None, "voltageUnit": args.voltage_unit,
                        "voltageConstant": constant,
                        "power": p_column.name if p_column else None, "powerUnit": args.power_unit if p_column else None,
                        "markers": {str(number): header[index] if position is None else f"{header[index]}:{position}"
                                    for number, (index, position) in gpi_columns.items() if index is not None}},
            "detected": detected}


def write(folder: Path, imported: dict[str, Any]) -> Path:
    n = len(imported["t"])
    voltage = imported["voltage"]
    columns: list[tuple[str, Any]] = [("current_A", imported["current"])]
    if voltage is not None:
        columns.append(("voltage_V", voltage))
    if imported["power"] is not None:
        columns.append(("power_W", imported["power"]))
    columns += [(f"gpi{number}", values) for number, values in imported["gpi"].items()]
    flags = ["m" if imported["current"][k] is None or (voltage is not None and voltage[k] is None) else "" for k in range(n)]
    path = folder / "samples.csv"
    capfile.write_samples(path, imported["t"], columns, flags)
    return path


def gaps(imported: dict[str, Any], uniform: bool) -> list[dict[str, Any]]:
    """Missing current samples, and on a uniform import the steps longer than 1.5 x the median step."""
    t, current = imported["t"], imported["current"]
    found: list[dict[str, Any]] = []
    k = 0
    while k < len(t):
        if current[k] is None:
            start = k
            while k < len(t) and current[k] is None:
                k += 1
            found.append({"from": start, "samples": k - start, "seconds": (t[k] if k < len(t) else t[-1]) - t[max(start - 1, 0)],
                          "cause": "empty"})
            continue
        k += 1
    if uniform:
        steps = [t[k + 1] - t[k] for k in range(len(t) - 1)]
        median = statistics.median(steps)
        for k, step in enumerate(steps):
            if step > 1.5 * median and current[k] is not None and current[k + 1] is not None:
                found.append({"from": k, "samples": 0, "seconds": step, "cause": "step"})
    return found
