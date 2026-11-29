"""Names compared loosely: parameter and condition names, manufacturers and lifecycle states (spec §3).

The manufacturer aliases and lifecycle words match VERA's parts_search (core/src/parts/provider.ts), so a device
the search grouped stays one device here.
"""

from __future__ import annotations

import re
import unicodedata

LIFECYCLE_TIERS = {"active": 0, "unknown": 1, "nrnd": 2, "eol": 3, "obsolete": 4}
_LIFECYCLE = (
    ("obsolete", re.compile(r"obsolete|no longer manufactured|cannot be ordered|not in offer|discontinued(?! at)")),
    ("eol", re.compile(r"end of life|\beol\b|last time buy|\bltb\b|last buy|phas(e|ing) out|while stocks? last|discontinued at")),
    ("nrnd", re.compile(r"not recommended|\bnrnd\b|not for new design")),
    ("active", re.compile(r"\bactive\b|new product|\bnew\b|in production|\bproduction\b|\bstocked\b|preliminary")),
)
_CORPORATE = frozenset(
    {"inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "llc", "gmbh", "ag", "sa",
     "plc", "the", "kg", "bv", "nv", "srl", "spa", "oy", "ab", "as"}
)
# Normalised whole name or first word -> the canonical first word; the same table as provider.ts.
MANUFACTURER_ALIASES = {
    "ti": "texas", "texasinstruments": "texas",
    "st": "stmicroelectronics", "stmicro": "stmicroelectronics",
    "on": "onsemi", "onsemiconductor": "onsemi",
    "adi": "analog", "analogdevices": "analog", "maxim": "analog", "maximintegrated": "analog",
    "lineartechnology": "analog",
    "nxpsemiconductors": "nxp", "freescale": "nxp", "freescalesemiconductor": "nxp",
    "we": "wurth", "wurthelektronik": "wurth",
    "internationalrectifier": "infineon", "ir": "infineon", "cypress": "infineon", "cypresssemiconductor": "infineon",
    "atmel": "microchip", "microsemi": "microchip",
    "intersil": "renesas", "idt": "renesas", "integrateddevicetechnology": "renesas",
}


def key(name: str) -> str:
    """A parameter or condition name without case, spaces, underscores, hyphens, dots or brackets:
    RDS(on), Rds_on and RDSon are one name; VGS(th) stays another."""
    return re.sub(r"[\s_\-()\[\]{}.,:/]", "", unicodedata.normalize("NFKC", name).casefold())


def _plain(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c)).casefold()


def manufacturer_key(name: str | None) -> str:
    """Würth and Wurth, TI and Texas Instruments, ON Semiconductor and onsemi give one key."""
    if not name:
        return ""
    words = [word for word in re.findall(r"[a-z0-9]+", _plain(name.replace("&", " and "))) if word not in _CORPORATE]
    if not words:
        return ""
    whole = "".join(words)
    return MANUFACTURER_ALIASES.get(whole) or MANUFACTURER_ALIASES.get(words[0]) or words[0]


def lifecycle_status(text: str | None) -> str:
    """active, nrnd, eol, obsolete or unknown from a supplier's lifecycle text."""
    if not text:
        return "unknown"
    if text.strip().casefold() in LIFECYCLE_TIERS:
        return text.strip().casefold()
    plain = _plain(text).replace("_", " ")
    for status, pattern in _LIFECYCLE:
        if pattern.search(plain):
            return status
    return "unknown"


def worst(statuses: list[str]) -> str:
    return max(statuses, key=lambda status: LIFECYCLE_TIERS.get(status, 1)) if statuses else "unknown"


def mpn_key(mpn: str) -> str:
    return "".join(mpn.split()).casefold()
