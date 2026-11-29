"""Package names and their aliases (spec REQ-DATA-6b26f2a5 §3): SOT-23 = SOT-23-3 = TO-236AB, SO-8 = SOIC-8 =
8-SOIC, 0603 = 1608 Metric, DPAK = TO-252. A canonical name is used for device identity, text constraints on a
package and drop-in footprints; a KiCad footprint is suggested where the package fixes one."""

from __future__ import annotations

import re

_ALIASES = {
    "SOT-23": ("sot23", "sot233", "to236", "to2363", "to236ab", "sc59", "sc593"),
    "SOT-23-5": ("sot235", "sot25", "sot753", "sc74a"),
    "SOT-23-6": ("sot236", "sot26", "sot457", "sc74"),
    "SOT-223": ("sot223", "sot2233", "sot2234", "to261aa", "to2614", "sc73"),
    "SOT-89": ("sot89", "sot893", "to243aa", "sc62"),
    "SOT-323": ("sot323", "sc70", "sc703"),
    "SOT-353": ("sot353", "sc705", "sc88a"),
    "SOT-363": ("sot363", "sc706", "sc88"),
    "SOD-123": ("sod123",),
    "SOD-123F": ("sod123f",),
    "SOD-323": ("sod323", "sc76", "sc90"),
    "SOD-523": ("sod523", "sc79"),
    "SMA": ("sma", "do214ac"),
    "SMB": ("smb", "do214aa"),
    "SMC": ("smc", "do214ab"),
    "DPAK": ("dpak", "to252", "to2523", "to2522", "to252aa"),
    "D2PAK": ("d2pak", "to263", "to2633", "to2632", "to263ab"),
    "TO-220": ("to220", "to2203", "to220ab"),
    "TO-247": ("to247", "to2473"),
    "TO-92": ("to92", "to923"),
}
_LOOKUP = {alias: name for name, aliases in _ALIASES.items() for alias in aliases}
KICAD = {
    "SOT-23": "Package_TO_SOT_SMD:SOT-23",
    "SOT-23-5": "Package_TO_SOT_SMD:SOT-23-5",
    "SOT-23-6": "Package_TO_SOT_SMD:SOT-23-6",
    "SOT-223": "Package_TO_SOT_SMD:SOT-223-3_TabPin2",
    "SOT-89": "Package_TO_SOT_SMD:SOT-89-3",
    "SOT-323": "Package_TO_SOT_SMD:SOT-323_SC-70",
    "SOT-353": "Package_TO_SOT_SMD:SOT-353_SC-70-5",
    "SOT-363": "Package_TO_SOT_SMD:SOT-363_SC-70-6",
    "SOD-123": "Diode_SMD:D_SOD-123",
    "SOD-123F": "Diode_SMD:D_SOD-123F",
    "SOD-323": "Diode_SMD:D_SOD-323",
    "SOD-523": "Diode_SMD:D_SOD-523",
    "SMA": "Diode_SMD:D_SMA",
    "SMB": "Diode_SMD:D_SMB",
    "SMC": "Diode_SMD:D_SMC",
    "DPAK": "Package_TO_SOT_SMD:TO-252-2",
    "D2PAK": "Package_TO_SOT_SMD:TO-263-2",
    "TO-220": "Package_TO_SOT_THT:TO-220-3_Vertical",
    "TO-247": "Package_TO_SOT_THT:TO-247-3_Vertical",
    "TO-92": "Package_TO_SOT_THT:TO-92_Inline",
    "SOIC-8": "Package_SO:SOIC-8_3.9x4.9mm_P1.27mm",
    "SOIC-14": "Package_SO:SOIC-14_3.9x8.7mm_P1.27mm",
    "SOIC-16": "Package_SO:SOIC-16_3.9x9.9mm_P1.27mm",
}
# Imperial chip sizes, and the metric code of each.
CHIPS = {"01005": "0402", "0201": "0603", "0402": "1005", "0603": "1608", "0805": "2012", "1206": "3216",
         "1210": "3225", "1812": "4532", "2010": "5025", "2512": "6332"}
_METRIC = {metric: imperial for imperial, metric in CHIPS.items()}
_FAMILIES = {"soic": "SOIC", "so": "SOIC", "tssop": "TSSOP", "ssop": "SSOP", "msop": "MSOP", "qfn": "QFN",
             "vqfn": "VQFN", "wqfn": "WQFN", "dfn": "DFN", "udfn": "UDFN", "lqfp": "LQFP", "tqfp": "TQFP",
             "qfp": "QFP", "dip": "DIP", "pdip": "DIP", "wson": "WSON", "son": "SON", "bga": "BGA", "lga": "LGA"}
_FAMILY = re.compile(rf"(\d+)?({'|'.join(sorted(_FAMILIES, key=len, reverse=True))})(\d+)?")


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.casefold())


def _one(text: str) -> str | None:
    squashed = _squash(text)
    if not squashed:
        return None
    if squashed in _LOOKUP:
        return _LOOKUP[squashed]
    metric = re.fullmatch(r"(\d{4})(?:metric|m)", squashed)
    if metric and metric.group(1) in _METRIC:
        return _METRIC[metric.group(1)]
    chip = re.fullmatch(r"[rcl]?(\d{4,5})", squashed)
    if chip and chip.group(1) in CHIPS:
        return chip.group(1)
    family = _FAMILY.fullmatch(squashed)
    if family and bool(family.group(1)) != bool(family.group(3)):
        pins = family.group(1) or family.group(3)
        return f"{_FAMILIES[family.group(2)]}-{pins}"
    return None


def canonical(text: str | None) -> str | None:
    """The canonical package of a text such as 'TO-236-3, SC-59, SOT-23-3' or '0603 (1608 Metric)', or None."""
    if not text:
        return None
    for part in re.split(r"[,;]", text):
        outer = re.sub(r"\([^)]*\)", " ", part).strip()
        found = _one(outer)
        if found:
            return found
        for inner in re.findall(r"\(([^)]*)\)", part):
            found = _one(inner)
            if found:
                return found
    return None


def from_kicad(footprint: str | None) -> str | None:
    """The package of a KiCad footprint such as Resistor_SMD:R_0603_1608Metric or Package_SO:SOIC-8_3.9x4.9mm."""
    if not footprint:
        return None
    name = footprint.split(":")[-1]
    chip = re.search(r"_(\d{4,5})_(\d{4})Metric", name)
    if chip and chip.group(1) in CHIPS:
        return chip.group(1)
    for size in (name, name.split("_")[0], "_".join(name.split("_")[:2])):
        found = canonical(size)
        if found:
            return found
    return canonical(name.split("_", 1)[-1].split("_")[0])


def kicad(package: str | None) -> str | None:
    return KICAD.get(package or "")


def same(a: str | None, b: str | None) -> bool | None:
    """Whether two package texts name one package: None when either is not a known package."""
    left, right = canonical(a), canonical(b)
    if left is None or right is None:
        return None
    return left == right
