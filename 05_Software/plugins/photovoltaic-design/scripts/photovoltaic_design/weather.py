"""Weather data (spec REQ-DATA-0bd14a9e "Weather data"): EPW, PVGIS TMY JSON or CSV with UTC offsets, placed on a
regular UTC grid. Intervals without data stay gaps (NaN): nothing is interpolated. The timing checks compare the
irradiance with the sun position computed by pvlib at the interval centers."""

from __future__ import annotations

import csv
import hashlib
import math
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from .errors import Refused
from .project import Project
from .workspace import PathRefused, regular_file, relative

MAX_BYTES = 64 * 1024 * 1024
MIN_INTERVALS = 24
MAX_INTERVALS = 600_000
COLUMNS = ("ghi", "dni", "dhi", "temp_air", "wind_speed")
TYPICAL_YEAR = 2001
LOCATION_TOLERANCE = 0.5  # degrees
TIMING_LIMIT = 0.75  # hours
NIGHT_LIMIT = 2.0  # % of GHI energy
RANGE_LIMIT = 1.0  # % of intervals
NIGHT_ELEVATION = -2.0  # degrees


@dataclass
class Weather:
    path: str
    sha256: str
    format: str
    label: str
    step_minutes: int
    frame: pd.DataFrame  # index: UTC stamps of a regular grid; gap rows hold NaN
    out_of_range: int
    assumptions: list[str] = field(default_factory=list)
    scenario: str | None = None

    @property
    def gap_mask(self) -> np.ndarray:
        return self.frame[list(COLUMNS)].isna().any(axis=1).to_numpy()

    @property
    def step_hours(self) -> float:
        return self.step_minutes / 60

    def centers(self) -> pd.DatetimeIndex:
        shift = {"start": 0.5, "center": 0.0, "end": -0.5}[self.label] * self.step_minutes
        return self.frame.index + pd.Timedelta(minutes=shift)

    def gaps(self) -> list[tuple[pd.Timestamp, int]]:
        """Runs of gap intervals: (first stamp, count)."""
        runs: list[tuple[pd.Timestamp, int]] = []
        mask = self.gap_mask
        index = self.frame.index
        at = 0
        while at < len(mask):
            if mask[at]:
                end = at
                while end + 1 < len(mask) and mask[end + 1]:
                    end += 1
                runs.append((index[at], end - at + 1))
                at = end + 1
            else:
                at += 1
        return runs


def stamp(moment: pd.Timestamp) -> str:
    return moment.tz_convert("UTC").strftime("%Y-%m-%dT%H:%M:%SZ")


def zone_offsets(zone: str) -> list[float]:
    """Every UTC offset of the zone, in hours, in January and July of 2001 and of the current year, with and without
    daylight saving: an EPW header states one of them (zones with negative DST, such as Europe/Dublin, and zones that
    changed their offset, such as Pacific/Apia, have more than one candidate)."""
    tz = ZoneInfo(zone)
    offsets: set[float] = set()
    for year in (TYPICAL_YEAR, datetime.now(timezone.utc).year):
        for month in (1, 7):
            moment = datetime(year, month, 15, 12, tzinfo=tz)
            full = moment.utcoffset() or timedelta(0)
            offsets.add(full.total_seconds() / 3600)
            offsets.add((full - (moment.dst() or timedelta(0))).total_seconds() / 3600)
    return sorted(offsets)


def load(project: Project, cwd: Path, spelled: Path) -> Weather:
    spec = project.data["weather"]
    try:
        path = regular_file(cwd, spec["path"], "weather.path", spelled)
    except PathRefused as error:
        raise Refused(str(error), path="weather.path") from error
    size = path.stat().st_size
    if size > MAX_BYTES:
        raise Refused(f"The weather file {spec['path'][:120]} is larger than 64 MiB.", path="weather.path")
    data = path.read_bytes()
    site = project.data["site"]
    fmt = spec["format"]
    assumptions: list[str] = []
    if fmt == "csv":
        frame = _read_csv(data)
    elif fmt == "epw":
        frame = _read_epw(path, site)
    else:
        frame = _read_pvgis(path, site)
    if "wind_speed" not in frame or frame["wind_speed"].isna().all():
        frame["wind_speed"] = 1.0
        assumptions.append("The weather file has no wind speed: 1 m/s is used for every interval.")
    frame, step = _grid(frame)
    frame, out_of_range = _ranges(frame)
    return Weather(relative(cwd, path), hashlib.sha256(data).hexdigest(), fmt, spec.get("label", "start"), step,
                   frame, out_of_range, assumptions, spec.get("scenario"))


def _read_csv(data: bytes) -> pd.DataFrame:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise Refused("The weather CSV is not UTF-8 text.", path="weather.path") from error
    reader = csv.reader(text.splitlines())
    header = [cell.strip() for cell in next(reader, [])]
    missing = [name for name in ("time", "ghi", "dni", "dhi", "temp_air") if name not in header]
    if missing:
        raise Refused(f"The weather CSV lacks the column(s) {', '.join(missing)}; the header must be "
                      "time,ghi,dni,dhi,temp_air[,wind_speed].", path="weather.path")
    unknown = [name for name in header if name not in ("time", *COLUMNS)]
    if unknown:
        raise Refused(f"The weather CSV has unknown column(s) {', '.join(unknown[:5])}.", path="weather.path")
    columns = {name: header.index(name) for name in header}
    times: list[datetime] = []
    values: dict[str, list[float]] = {name: [] for name in COLUMNS if name in columns}
    previous: datetime | None = None
    for number, row in enumerate(reader, start=2):
        if not row or all(not cell.strip() for cell in row):
            continue
        if len(times) >= MAX_INTERVALS:
            raise Refused(f"The weather file has more than {MAX_INTERVALS} intervals.", path="weather.path")
        if len(row) != len(header):
            raise Refused(f"Weather row {number} has {len(row)} cells, the header {len(header)}.", path="weather.path")
        raw = row[columns["time"]].strip()
        try:
            moment = datetime.fromisoformat(raw)
        except ValueError as error:
            raise Refused(f"Weather row {number} has no ISO 8601 time stamp: '{raw[:40]}'.",
                          path="weather.path") from error
        if moment.tzinfo is None or moment.utcoffset() is None:
            raise Refused(f"Weather row {number} has a time stamp without a UTC offset: '{raw[:40]}'; write Z or "
                          "+hh:mm so that daylight saving time cannot shift it.", path="weather.path")
        moment = moment.astimezone(timezone.utc)
        if previous is not None and moment <= previous:
            raise Refused(f"Weather row {number} repeats or goes back before the time of row {number - 1} "
                          f"({moment.isoformat()}).", path="weather.path")
        previous = moment
        times.append(moment)
        for name in values:
            cell = row[columns[name]].strip()
            if not cell:
                values[name].append(math.nan)
                continue
            try:
                number_value = float(cell)
            except ValueError as error:
                raise Refused(f"Weather row {number}: {name} '{cell[:20]}' is not a number.",
                              path="weather.path") from error
            values[name].append(number_value if math.isfinite(number_value) else math.nan)
    index = pd.DatetimeIndex(times)
    return pd.DataFrame(values, index=index)


def _check_location(kind: str, latitude: Any, longitude: Any, site: dict[str, Any]) -> None:
    for name, value, wanted in (("latitude", latitude, site["latitude"]), ("longitude", longitude, site["longitude"])):
        try:
            number = float(value)
        except (TypeError, ValueError) as error:
            raise Refused(f"The {kind} header has no {name}.", path="weather.path") from error
        if abs(number - wanted) > LOCATION_TOLERANCE:
            raise Refused(f"The {kind} header {name} {number:g} lies more than {LOCATION_TOLERANCE} degrees from the "
                          f"site {name} {wanted:g}: the weather belongs to another place.", path="weather.path")


def _read_epw(path: Path, site: dict[str, Any]) -> pd.DataFrame:
    from pvlib.iotools import read_epw

    try:
        data, meta = read_epw(str(path), coerce_year=TYPICAL_YEAR)
    except Exception as error:  # noqa: BLE001 - any parser failure is an unreadable file
        raise Refused(f"The EPW file cannot be read: {type(error).__name__}: {str(error)[:200]}.",
                      path="weather.path") from error
    _check_location("EPW", meta.get("latitude"), meta.get("longitude"), site)
    zones = zone_offsets(site["timeZone"])
    header = float(meta.get("TZ", math.nan))
    if not any(abs(header - zone) < 1e-6 for zone in zones):
        raise Refused(f"The EPW header time zone UTC{header:+g} is none of the offsets "
                      f"({', '.join(f'UTC{zone:+g}' for zone in zones)}) of the site zone {site['timeZone']}.",
                      path="weather.path")
    frame = data[[name for name in COLUMNS if name in data]].astype(float)
    frame.index = frame.index.tz_convert("UTC")
    return frame.sort_index()


def _read_pvgis(path: Path, site: dict[str, Any]) -> pd.DataFrame:
    from pvlib.iotools import read_pvgis_tmy

    try:
        data, meta = read_pvgis_tmy(str(path), pvgis_format="json")
    except Exception as error:  # noqa: BLE001 - any parser failure is an unreadable file
        raise Refused(f"The PVGIS TMY JSON cannot be read: {type(error).__name__}: {str(error)[:200]}.",
                      path="weather.path") from error
    location = (meta.get("inputs") or {}).get("location") or {}
    _check_location("PVGIS", location.get("latitude"), location.get("longitude"), site)
    frame = data[[name for name in COLUMNS if name in data]].astype(float)
    # A typical year mixes months of several years; 29 February of a leap year has no place in 2001 and is dropped.
    frame = frame[~((frame.index.month == 2) & (frame.index.day == 29))]
    frame.index = pd.DatetimeIndex([moment.replace(year=TYPICAL_YEAR) for moment in frame.index])
    return frame.sort_index()


def _grid(frame: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    if len(frame) < MIN_INTERVALS:
        raise Refused(f"The weather file has {len(frame)} intervals; at least {MIN_INTERVALS} are needed.",
                      path="weather.path")
    if len(frame) > MAX_INTERVALS:
        raise Refused(f"The weather file has more than {MAX_INTERVALS} intervals.", path="weather.path")
    if frame.index.has_duplicates:
        raise Refused("The weather file repeats a time stamp.", path="weather.path")
    seconds = np.diff((frame.index - frame.index[0]).total_seconds().to_numpy())
    step = Counter(seconds.tolist()).most_common(1)[0][0]
    if step % 60 or not 60 <= step <= 3600:
        raise Refused(f"The weather time step of {step / 60:g} min is not a whole number of minutes from 1 to 60.",
                      path="weather.path")
    bad = np.nonzero(np.mod(seconds, step) != 0)[0]
    if len(bad):
        row = int(bad[0]) + 1
        raise Refused(f"The interval before weather interval {row + 1} lasts {seconds[bad[0]] / 60:g} min, not a "
                      f"multiple of the {step / 60:g} min time step.", path="weather.path")
    minutes = int(step // 60)
    full = pd.date_range(frame.index[0], frame.index[-1], freq=f"{minutes}min")
    if len(full) > MAX_INTERVALS:
        raise Refused(f"The weather period holds more than {MAX_INTERVALS} intervals.", path="weather.path")
    return frame.reindex(full), minutes


def _ranges(frame: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """Values out of range become gaps; small negative irradiance (sensor offset) counts as zero."""
    frame = frame.copy()
    before = frame[list(COLUMNS)].isna().any(axis=1)
    for name in ("ghi", "dni", "dhi"):
        column = frame[name]
        frame.loc[(column < 0) & (column >= -10), name] = 0.0
    ghi, dni, dhi = frame["ghi"], frame["dni"], frame["dhi"]
    bad = ((ghi < -10) | (ghi > 1500) | (dhi < -10) | (dhi > 1500) | (dni < -10) | (dni > 1400)
           | (dhi > 1.1 * ghi + 10) | (frame["temp_air"] < -60) | (frame["temp_air"] > 65)
           | (frame["wind_speed"] < 0) | (frame["wind_speed"] > 60))
    frame.loc[bad, list(COLUMNS)] = np.nan
    return frame, int((bad & ~before).sum())


def checks(weather: Weather, site: dict[str, Any]) -> list[dict[str, Any]]:
    """value-ranges, sun-timing and night-irradiance (verdict pass or fail, unknown without daylight data)."""
    from pvlib.solarposition import get_solarposition

    frame = weather.frame
    total = len(frame)
    share = 100 * weather.out_of_range / total
    result = [{"id": "value-ranges", "title": "Weather values within physical ranges",
               "verdict": "pass" if share <= RANGE_LIMIT else "fail",
               "value": round(share, 3), "limit": RANGE_LIMIT, "unit": "%",
               "note": f"{weather.out_of_range} of {total} intervals hold a value out of range and count as gaps."}]
    centers = weather.centers()
    sun = get_solarposition(centers, site["latitude"], site["longitude"], site.get("altitude"))
    elevation = sun["apparent_elevation"].to_numpy()
    cosz = np.clip(np.cos(np.radians(sun["apparent_zenith"].to_numpy())), 0, None)
    ghi = frame["ghi"].to_numpy()
    valid = ~weather.gap_mask
    # Days of local mean solar time, so that a day's daylight is never split at UTC midnight.
    solar = centers + pd.Timedelta(hours=site["longitude"] / 15)
    hours = ((solar - solar.normalize()).total_seconds() / 3600).to_numpy()
    days = solar.normalize().asi8
    rows = valid & (cosz > 0)
    _, day = np.unique(days[rows], return_inverse=True)
    weight, sun_weight, hour = ghi[rows], cosz[rows], hours[rows]
    count = np.bincount(day)
    irradiance, sun_total = np.bincount(day, weight), np.bincount(day, sun_weight)
    usable = (count >= 3) & (irradiance > 0) & (sun_total > 0)
    with np.errstate(divide="ignore", invalid="ignore"):
        differences = (np.bincount(day, hour * weight) / irradiance - np.bincount(day, hour * sun_weight) / sun_total)
    differences = differences[usable]
    if len(differences):
        offset = float(np.median(differences))
        result.append({"id": "sun-timing", "title": "Irradiance follows the sun position",
                       "verdict": "pass" if abs(offset) <= TIMING_LIMIT else "fail", "value": round(offset, 3) + 0.0,
                       "limit": TIMING_LIMIT, "unit": "h",
                       "note": "Median over days of the irradiance-weighted time minus the sun-weighted time; a "
                               "failure points at a wrong time zone, offset or interval label."})
    else:
        result.append({"id": "sun-timing", "title": "Irradiance follows the sun position", "verdict": "unknown",
                       "value": None, "limit": TIMING_LIMIT, "unit": "h", "note": "No day with irradiance data."})
    energy = np.nansum(np.where(valid, ghi, 0))
    if energy > 0:
        night = 100 * np.nansum(np.where(valid & (elevation < NIGHT_ELEVATION), ghi, 0)) / energy
        result.append({"id": "night-irradiance", "title": "No irradiance at night",
                       "verdict": "pass" if night <= NIGHT_LIMIT else "fail", "value": round(float(night), 3),
                       "limit": NIGHT_LIMIT, "unit": "%",
                       "note": f"Share of the GHI energy in intervals whose sun elevation is below {NIGHT_ELEVATION:g} "
                               "degrees."})
    else:
        result.append({"id": "night-irradiance", "title": "No irradiance at night", "verdict": "unknown",
                       "value": None, "limit": NIGHT_LIMIT, "unit": "%", "note": "The file holds no irradiance."})
    return result


def summary(weather: Weather) -> dict[str, Any]:
    index = weather.frame.index
    gaps = weather.gaps()
    return {"path": weather.path, "sha256": weather.sha256, "format": weather.format, "label": weather.label,
            "stepMinutes": weather.step_minutes, "start": stamp(index[0]), "end": stamp(index[-1]),
            "intervals": len(index), "gaps": len(gaps), "gapIntervals": int(weather.gap_mask.sum()),
            "outOfRange": weather.out_of_range, "scenario": weather.scenario}
