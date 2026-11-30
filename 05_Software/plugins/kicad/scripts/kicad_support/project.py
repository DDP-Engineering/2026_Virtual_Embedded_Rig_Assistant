"""The project's files: which an operation needs, their hashes, the work copy and the second hash (spec
REQ-DATA-c32834e3 §3, §4).

Reading is tolerant: a sheet that is missing, unresolved or outside the workbench is a finding and the run goes
on; a library or drawing sheet KiCad reads in place (KiCad's own variables, absolute or network paths, user
variables kicad-tool cannot resolve, other library types) is left to KiCad with a note. Only what an operation
needs is copied (schematic files, the board, libraries for ERC and DRC, the rules for DRC, drawing sheets for
plots, 3D models for 3D exports). kicad-cli writes into the folder of the files it reads (it creates or rewrites
`<name>.kicad_prl`), which is why it only ever sees the work copy.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
from dataclasses import dataclass, field
from pathlib import Path, PureWindowsPath
from typing import Any

from . import board as board_module
from . import netlist, sexpr
from .workspace import filesystem_scope, inside, relative

NEWEST_SCHEMATIC = 20260306  # The newest format versions KiCad 10.0.8 writes.
NEWEST_BOARD = 20260206
OLDEST_SCHEMATIC = 20231120  # KiCad 8.0's formats: the oldest kicad-tool reads.
OLDEST_BOARD = 20240108
HASHED_FILES = 2048  # Past this many files, library files are copied without hashing (a vendored library).
MAX_SHEET_INSTANCES = 20000
MAX_SHEET_DEPTH = 64
CHUNK = 1024 * 1024

SHEET_FILE = ("sheetfile", "sheet file")  # The names KiCad 10 takes for a sheet's file, any case (observed).
SHEET_NAME = ("sheetname", "sheet name")
_VARIABLE = re.compile(r"\$\{([^}]*)\}|\$\(([^)]*)\)|%([A-Za-z_][A-Za-z0-9_]*)%")
_KICAD_OWN = re.compile(r"^(KICAD\d*_[A-Z0-9_]+|KISYS[A-Z0-9_]*)$", re.IGNORECASE)
_KIPRJMOD = re.compile(r"^(?:\$\{KIPRJMOD\}|\$\(KIPRJMOD\)|\$KIPRJMOD|%KIPRJMOD%)(?=[\\/]|$)", re.IGNORECASE)


class ProjectError(Exception):
    """A project kicad-tool cannot run at all (exit 2, problem `project`): nothing to analyse or an unreadable file."""


class SourceChanged(Exception):
    """A source file changed or disappeared while the run went on (exit 3, problem `source`)."""


@dataclass
class Needs:
    """What an operation reads and copies."""

    schematic: bool = False  # Walk and copy the sheet tree.
    board: str = "none"  # "none", "copy" (copied, version checked) or "scan" (read for facts).
    libraries: bool = False  # Library tables and project libraries (ERC, DRC).
    rules: bool = False  # <stem>.kicad_dru (DRC).
    drawing: bool = False  # The drawing sheet (plots).
    models: bool = False  # 3D models (3D exports).
    erc: bool = False  # ERC runs: the simulation model check is turned off on the copy.
    require_schematic: bool = False
    require_board: bool = False


@dataclass
class SourceFile:
    path: Path  # Absolute, as the project names it (links not resolved).
    rel: str  # Relative to the working directory, with `/`.
    role: str
    size: int
    sha256: str | None  # None: copied without hashing (a library past HASHED_FILES).
    in_place: bool = False  # Read by KiCad where it is (named by an absolute path): not copied.
    format: int | None = None
    tree: list[Any] | None = None
    replacement: bytes | None = None  # Written to the copy instead of the file (the project file, see Needs.erc).

    def entry(self) -> dict[str, Any]:
        item: dict[str, Any] = {"path": self.rel, "role": self.role, "bytes": self.size, "sha256": self.sha256}
        if self.format is not None:
            item["format"] = self.format
        if self.in_place:
            item["inPlace"] = True
        return item


@dataclass
class SheetInstance:
    path: str  # Names, e.g. /ch1/.
    uuid_path: str  # Sheet UUIDs below the root, e.g. /<uuid>/ (the netlist's tstamps).
    kicad_path: str  # Root UUID included, e.g. /<root>/<uuid> (ERC's uuid_path).
    file: SourceFile
    name: str
    page: str = ""


@dataclass
class Project:
    cwd: Path
    folder: Path
    name: str
    files: list[SourceFile] = field(default_factory=list)
    schematic: SourceFile | None = None
    board: SourceFile | None = None
    board_facts: board_module.Board | None = None
    settings: dict[str, Any] | None = None
    sheets: list[SheetInstance] = field(default_factory=list)
    missing_sheets: list[dict[str, Any]] = field(default_factory=list)
    libraries: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    assumptions: list[str] = field(default_factory=list)
    references: dict[tuple[str, int], list[tuple[str, str]]] = field(default_factory=dict)
    units: dict[str, int] = field(default_factory=dict)  # Instance uuidPath -> unit.
    overrides: dict[str, dict[str, dict[str, Any]]] = field(default_factory=dict)  # uuidPath -> variant -> changes.
    variant_names: list[str] = field(default_factory=list)
    placed: list[dict[str, Any]] = field(default_factory=list)  # Instances as the files give them (inspect without KiCad).
    unlisted: int = 0  # Placed symbol instances without an `instances` entry for their path.
    variables: dict[str, str] = field(default_factory=dict)
    older: list[str] = field(default_factory=list)
    unhashed: int = 0
    root: Path | None = None  # The folder the work copy reproduces (the project folder or a common parent).

    @property
    def folder_rel(self) -> str:
        return relative(self.cwd, self.folder)

    def warn(self, text: str) -> None:
        if text not in self.warnings:
            self.warnings.append(text)

    def assume(self, text: str) -> None:
        if text not in self.assumptions:
            self.assumptions.append(text)

    def allowed(self, path: Path) -> bool:
        """Whether kicad-tool may read a file there: inside the working directory, anywhere in Bypass mode."""
        return filesystem_scope() or inside(self.cwd, Path(os.path.realpath(path)))

    def duplicates(self) -> list[dict[str, Any]]:
        """References that two placed symbol instances carry for the same unit (KiCad 10's ERC reports none)."""
        found = []
        for (reference, unit), places in sorted(self.references.items()):
            if len(places) > 1:
                found.append(
                    {
                        "reference": reference,
                        "unit": unit,
                        "count": len(places),
                        "sheets": [sheet for sheet, _ in places],
                        "uuidPaths": [uuid for _, uuid in places],
                    }
                )
        return found

    def add(self, named: Path, role: str, read: bool = False, in_place: bool = False) -> tuple[SourceFile, bytes | None]:
        """Records a project file and hashes it (libraries past HASHED_FILES are not hashed); returns its bytes
        when `read`."""
        path = Path(os.path.abspath(named))
        for known in self.files:
            if os.path.normcase(str(known.path)) == os.path.normcase(str(path)):
                return known, (path.read_bytes() if read else None)
        hashed = not (role == "library" and len(self.files) >= HASHED_FILES)
        try:
            if read:
                data = path.read_bytes()
                digest = hashlib.sha256(data).hexdigest()
                size = len(data)
            else:
                data = None
                size = path.stat().st_size
                digest = _hash(path) if hashed else None
        except OSError as error:
            raise ProjectError(f"'{relative(self.cwd, path)}' cannot be read: {error.strerror or error}.") from error
        if not hashed:
            self.unhashed += 1
        source = SourceFile(path, relative(self.cwd, path), role, size, digest, in_place)
        self.files.append(source)
        return source, data

    def copied(self) -> list[SourceFile]:
        return [source for source in self.files if not source.in_place]

    def _base(self, work: Path) -> Path:
        """The copy of the root folder: it keeps the root's name, so a path that climbs out with `..` and comes back
        in by that name (`../erc/x`) reaches the copy."""
        assert self.root is not None
        return work / (self.root.name or "root")

    def copy_of(self, source: SourceFile, work: Path) -> Path:
        assert self.root is not None
        return self._base(work) / Path(os.path.relpath(source.path, self.root))

    def folder_copy(self, work: Path) -> Path:
        assert self.root is not None
        return self._base(work) / Path(os.path.relpath(self.folder, self.root))

    def materialize(self, work: Path) -> None:
        """Copies the files into `work`, keeping their places relative to the project folder (or, for files named
        with `..`, to the nearest common folder)."""
        folders = [str(self.folder)] + [str(source.path.parent) for source in self.copied()]
        try:
            self.root = Path(os.path.commonpath(folders))
        except ValueError:  # Another drive (Bypass): those files are read in place.
            self.root = self.folder
        self._base(work).mkdir(parents=True, exist_ok=True)
        for source in self.copied():
            try:
                rel = os.path.relpath(source.path, self.root)
            except ValueError:
                source.in_place = True
                continue
            target = self._base(work) / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            if source.replacement is not None:
                target.write_bytes(source.replacement)
            else:
                shutil.copyfile(source.path, target)

    def verify(self) -> None:
        """Raises SourceChanged when a hashed source no longer holds the bytes the run used."""
        for source in self.files:
            if source.sha256 is None:
                continue
            try:
                same = _hash(source.path) == source.sha256
            except OSError:
                same = False
            if not same:
                raise SourceChanged(f"'{source.rel}' changed while the run went on; the results were discarded.")

    def expand(self, text: str) -> tuple[str, list[str]]:
        """Fills in KIPRJMOD, the project's text variables and the environment; returns the text and the names
        it could not fill in (KiCad's own KICAD.../KISYS... variables stay for KiCad)."""
        missing: list[str] = []

        def fill(match: re.Match[str]) -> str:
            name = next(group for group in match.groups() if group is not None)
            if name.upper() == "KIPRJMOD":
                return str(self.folder)
            if _KICAD_OWN.match(name):
                missing.append(name)
                return match.group(0)
            for source in (self.variables, os.environ):
                if name in source:
                    return str(source[name])
            missing.append(name)
            return match.group(0)

        text = _KIPRJMOD.sub(lambda _: str(self.folder), text)
        return _VARIABLE.sub(fill, text), missing


def _hash(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _text(source: SourceFile, data: bytes) -> str:
    return data.decode("utf-8-sig", errors="replace")


def _network(name: str) -> bool:
    text = name.replace("/", "\\")
    return text.startswith(("\\\\", "\\??\\"))


def _absolute(name: str) -> bool:
    return Path(name).is_absolute() or bool(PureWindowsPath(name).drive) or name.startswith(("/", "\\"))


def _check_version(project: Project, source: SourceFile, kind: str) -> None:
    newest = NEWEST_SCHEMATIC if kind == "schematic" else NEWEST_BOARD
    oldest = OLDEST_SCHEMATIC if kind == "schematic" else OLDEST_BOARD
    if source.format is None:
        project.warn(f"'{source.rel}' names no format version; KiCad decides whether it can read it.")
        return
    if source.format > newest:
        raise ProjectError(
            f"'{source.rel}' has format version {source.format}, saved by a newer KiCad than KiCad 10 (which writes "
            f"{newest}); KiCad 10 cannot read it."
        )
    if source.format < oldest:
        raise ProjectError(
            f"'{source.rel}' has format version {source.format}, saved by a KiCad older than KiCad 8 (whose format is "
            f"{oldest}); open it in KiCad 10 and save it first. kicad-tool reads files from KiCad 8 on."
        )
    if source.format < newest:
        project.older.append(f"{source.rel} ({source.format})")


def _parse_schematic(project: Project, source: SourceFile, data: bytes) -> None:
    text = _text(source, data)
    if text.lstrip()[:64].startswith("EESchema"):
        raise ProjectError(f"'{source.rel}' is in the KiCad 5 schematic format; open it in KiCad 10 and save it first.")
    try:
        tree = sexpr.parse(text)
    except sexpr.SexprError as error:
        raise ProjectError(f"'{source.rel}' is not a valid KiCad file: {error}.") from error
    if sexpr.head(tree) != "kicad_sch":
        raise ProjectError(f"'{source.rel}' is not a KiCad schematic (it starts with '{(sexpr.head(tree) or '?')[:60]}').")
    source.format = sexpr.integer(sexpr.value(tree, "version"), 0) or None
    source.tree = tree
    _check_version(project, source, "schematic")


def _field(node: list[Any], names: tuple[str, ...]) -> str | None:
    """The first property whose name is one of `names` in any ASCII letter case (KiCad takes the first)."""
    for item in sexpr.children(node, "property"):
        name = str(item[1]) if len(item) > 2 else ""
        if name.isascii() and name.lower() in names:
            return str(item[2])
    return None


def _record(project: Project, sheet_path: str, symbol_uuid_path: str, reference: str, unit: int) -> None:
    """One placed symbol unit's reference; power symbols (#) and unannotated ones (R?) are KiCad's to check."""
    if not reference or reference.startswith("#") or reference.endswith("?"):
        return
    project.references.setdefault((reference, unit), []).append((sheet_path, symbol_uuid_path))


def _last(node: list[Any], name: str) -> Any:
    """The value of the last child list `name` (KiCad reads repeated ones in turn, so the last wins)."""
    found = [item[1] for item in sexpr.children(node, name) if len(item) > 1]
    return found[-1] if found else None


def _variant(node: list[Any]) -> tuple[str, dict[str, Any]]:
    """A `(variant (name X) (dnp yes) (in_bom no) (field (name N) (value V)) ...)` of a symbol instance."""
    changes: dict[str, Any] = {}
    for key, name in (("dnp", "dnp"), ("in_bom", "inBom"), ("on_board", "onBoard")):
        flag = sexpr.flag(node, key)
        if flag is not None:
            changes[name] = flag
    fields = {}
    for item in sexpr.children(node, "field"):
        fields[str(sexpr.value(item, "name", ""))] = str(sexpr.value(item, "value", ""))
    if fields:
        changes["fields"] = fields
    return str(sexpr.value(node, "name", "")), changes


def _instances(project: Project, source: SourceFile, sheet_path: str, uuid_path: str, kicad_path: str) -> None:
    """Notes the reference, unit and variant changes of each placed symbol of `source` in this sheet instance: the
    last entry for this path in its `instances` block (KiCad 8 and later write one for every placed symbol)."""
    assert source.tree is not None
    for symbol in sexpr.children(source.tree, "symbol"):
        if sexpr.child(symbol, "lib_id") is None:
            continue
        holder = sexpr.child(symbol, "instances")
        chosen = None
        for entry in sexpr.children(holder, "project"):
            for instance in sexpr.children(entry, "path"):
                if len(instance) >= 2 and str(instance[1]) == kicad_path:
                    chosen = instance
        if chosen is None:
            project.unlisted += 1
            continue
        reference = str(_last(chosen, "reference") or "")
        unit = sexpr.integer(_last(chosen, "unit"), 1)
        full = f"{uuid_path}{sexpr.value(symbol, 'uuid', '')}"
        project.units[full] = unit
        for item in sexpr.children(chosen, "variant"):
            name, changes = _variant(item)
            if name:
                project.overrides.setdefault(full, {})[name] = changes
                if name not in project.variant_names:
                    project.variant_names.append(name)
        _record(project, sheet_path, full, reference, unit)
        if not reference.startswith("#"):
            project.placed.append(_placed(symbol, full, sheet_path, reference, unit))


def _placed(symbol: list[Any], uuid_path: str, sheet_path: str, reference: str, unit: int) -> dict[str, Any]:
    """A placed symbol instance read from the schematic file, in the shape of the netlist's instances."""
    fields = {str(item[1]): str(item[2]) for item in sexpr.children(symbol, "property") if len(item) > 2}
    own = {name: text for name, text in fields.items() if name not in ("Reference", "Value", "Footprint")}
    datasheet = fields.get("Datasheet", "").strip()
    description = fields.get("Description", "").strip()
    return {
        "uuidPath": uuid_path,
        "reference": reference or "?",
        "value": fields.get("Value", ""),
        "footprint": fields.get("Footprint", ""),
        "libId": str(sexpr.value(symbol, "lib_id", "")),
        "sheetPath": sheet_path,
        "fields": own,
        "mpn": netlist.pick(own, netlist.MPN_FIELDS),
        "manufacturer": netlist.pick(own, netlist.MANUFACTURER_FIELDS),
        "datasheet": datasheet if datasheet and datasheet != "~" else None,
        "description": description or None,
        "dnp": bool(sexpr.flag(symbol, "dnp")),
        "excludeFromBom": sexpr.flag(symbol, "in_bom") is False,
        "excludeFromBoard": sexpr.flag(symbol, "on_board") is False,
        "unit": unit,
    }


def _page(sheet: list[Any], parent: str) -> str:
    holder = sexpr.child(sheet, "instances")
    for entry in sexpr.children(holder, "project"):
        for instance in sexpr.children(entry, "path"):
            if len(instance) >= 2 and str(instance[1]) == parent:
                return str(sexpr.value(instance, "page", ""))
    return ""


def _missing(project: Project, source: SourceFile, sheet: str, file: str, reason: str) -> None:
    project.missing_sheets.append({"sheet": sheet, "file": file, "in": source.rel, "reason": reason})


def _resolve_sheet(project: Project, source: SourceFile, raw: str) -> tuple[Path | None, str, bool]:
    """(path, problem, in place) of a sheet file name."""
    text, unresolved = project.expand(raw.replace("\\", "/"))
    if unresolved:
        names = ", ".join("${" + name + "}" for name in unresolved)
        return None, f"names its file through {names}, which kicad-tool cannot resolve (KiCad may)", False
    if text.startswith("~"):
        text = os.path.expanduser(text)
    in_place = _absolute(text)
    if _network(text):
        return None, "lies on a network path, which kicad-tool does not read (KiCad may)", True
    target = Path(os.path.abspath(text if in_place else source.path.parent / text))
    if not project.allowed(target):
        return None, "lies outside the workbench; kicad-tool reads it in Bypass mode", in_place
    if not target.is_file():
        return None, f"does not exist ('{relative(project.cwd, target)}')", in_place
    return target, "", in_place


def _walk(project: Project, source: SourceFile, path: str, uuid_path: str, kicad_path: str, name: str, chain: tuple[str, ...], page: str) -> None:
    if len(project.sheets) >= MAX_SHEET_INSTANCES:
        project.warn(f"The hierarchy has more than {MAX_SHEET_INSTANCES} sheet instances; kicad-tool read the first {MAX_SHEET_INSTANCES}.")
        return
    project.sheets.append(SheetInstance(path, uuid_path, kicad_path, source, name, page))
    _instances(project, source, path, uuid_path, kicad_path)
    if len(chain) > MAX_SHEET_DEPTH:
        project.warn(f"The sheet hierarchy is deeper than {MAX_SHEET_DEPTH} levels at '{source.rel}'; kicad-tool read no deeper.")
        return
    assert source.tree is not None
    for sheet in sexpr.children(source.tree, "sheet"):
        sheet_name = _field(sheet, SHEET_NAME) or ""
        raw = _field(sheet, SHEET_FILE)
        sheet_uuid = str(sexpr.value(sheet, "uuid", ""))
        if not raw:
            _missing(project, source, sheet_name, "", "names no sheet file")
            continue
        target, problem, in_place = _resolve_sheet(project, source, raw)
        if target is None:
            _missing(project, source, sheet_name, raw, problem)
            continue
        real = os.path.normcase(os.path.realpath(target))
        if real in chain:
            _missing(project, source, sheet_name, raw, "includes itself")
            continue
        child, data = project.add(target, "sheet", read=True, in_place=in_place)
        if child.tree is None:
            assert data is not None
            _parse_schematic(project, child, data)
        _walk(project, child, f"{path}{sheet_name}/", f"{uuid_path}{sheet_uuid}/", f"{kicad_path}/{sheet_uuid}", sheet_name, (*chain, real), _page(sheet, kicad_path))


def _library_table(project: Project, name: str) -> None:
    path = project.folder / name
    if not path.is_file():
        return
    table, data = project.add(path, "library-table", read=True)
    assert data is not None
    try:
        tree = sexpr.parse(data.decode("utf-8-sig", errors="replace"), raw=True)  # KiCad 10 reads tables without escapes.
    except sexpr.SexprError as error:
        project.warn(f"'{table.rel}' could not be read ({error}); it is copied as it is and KiCad reads it.")
        return
    for lib in sexpr.children(tree, "lib"):
        kinds = [str(item) for node in sexpr.children(lib, "type") for item in node[1:]]
        uris = [str(item) for node in sexpr.children(lib, "uri") for item in node[1:]]
        kind = kinds[-1] if kinds else ""  # KiCad uses the last `type` and `uri` of an entry (observed).
        uri = uris[-1] if uris else ""
        entry = {"table": table.rel, "name": str(sexpr.value(lib, "name", "")), "type": kind, "uri": uri}
        entry["status"] = _library(project, kind, uri)
        project.libraries.append(entry)
    unresolved = [lib for lib in project.libraries if lib["table"] == table.rel and lib["status"] in ("unresolved", "outside")]
    if unresolved:
        names = ", ".join(f"{lib['name']} ({lib['status']})" for lib in unresolved[:8])
        project.warn(
            f"'{table.rel}' names libraries kicad-tool could not copy: {names}{', ...' if len(unresolved) > 8 else ''}. "
            "KiCad resolves them from its own settings where it can, else ERC and DRC report them missing."
        )
    remote = [lib["name"] for lib in project.libraries if lib["table"] == table.rel and lib["status"] == "network"]
    if remote:
        project.warn(f"'{table.rel}' names libraries on a network path ({', '.join(remote[:8])}); kicad-tool does not copy them and KiCad reads them there.")


def _library(project: Project, kind: str, uri: str) -> str:
    """Copies a project library; returns its status: copied, in-place, network, unresolved or outside."""
    if _network(uri):
        return "network"
    relative_to_project = bool(_KIPRJMOD.match(uri)) or not (_absolute(uri) or "$" in uri or "%" in uri)
    text, unresolved = project.expand(uri)
    if unresolved and not all(_KICAD_OWN.match(name) for name in unresolved):
        return "unresolved"
    if unresolved or not relative_to_project or kind not in ("KiCad", ""):
        return "in-place"  # KiCad's own folders, absolute paths and other library types: KiCad reads them.
    target = Path(os.path.abspath(project.folder / text))
    if not project.allowed(target):
        return "outside"
    if target.is_dir():
        for item in sorted(target.iterdir(), key=lambda entry: entry.name):
            # Footprints, or KiCad 10 symbol folders; a file linked from outside the workbench is left out.
            if item.suffix in (".kicad_mod", ".kicad_sym") and item.is_file() and project.allowed(item):
                project.add(item, "library")
    elif target.is_file():
        project.add(target, "library")
    return "copied"


def _project_file(project: Project, target: Path, name: str, role: str) -> None:
    """A drawing sheet or 3D model the project names: copied when it lies with the project, else read in place."""
    if not name:
        return
    if _network(name):
        project.warn(f"The project names a {role.replace('-', ' ')} on a network path ('{name[:120]}'); kicad-tool does not copy it and KiCad reads it there.")
        return
    relative_to_project = bool(_KIPRJMOD.match(name)) or not (_absolute(name) or "$" in name or "%" in name)
    text, unresolved = project.expand(name)
    if unresolved or not relative_to_project:
        return
    path = Path(os.path.abspath(target / text))
    if project.allowed(path) and path.is_file():
        project.add(path, role)


def _settings(project: Project, pro: Path, needs: Needs) -> None:
    settings, data = project.add(pro, "project", read=True)
    assert data is not None
    try:
        loaded = json.loads(data.decode("utf-8-sig", errors="replace"))
    except (ValueError, RecursionError) as error:
        project.warn(f"'{settings.rel}' is not a readable KiCad project file ({str(error)[:120]}); KiCad's defaults are used and the file is not copied.")
        settings.in_place = True
        return
    if not isinstance(loaded, dict):
        project.warn(f"'{settings.rel}' holds no JSON object; KiCad's defaults are used.")
        settings.in_place = True
        return
    project.settings = loaded
    raw = loaded.get("text_variables")
    project.variables = {str(key): value for key, value in raw.items() if isinstance(value, str)} if isinstance(raw, dict) else {}
    variants = (loaded.get("schematic") or {}).get("variants") if isinstance(loaded.get("schematic"), dict) else None
    for item in variants if isinstance(variants, list) else []:
        named = item.get("name") if isinstance(item, dict) else item if isinstance(item, str) else None
        if isinstance(named, str) and named and named not in project.variant_names:
            project.variant_names.append(named)
    if needs.erc:
        erc = loaded.get("erc")
        severities = erc.get("rule_severities") if isinstance(erc, dict) else None
        severity = severities.get("simulation_model_issue", "ignore") if isinstance(severities, dict) else "ignore"
        if severity != "ignore":
            changed = json.loads(json.dumps(loaded))
            changed.setdefault("erc", {}).setdefault("rule_severities", {})["simulation_model_issue"] = "ignore"
            settings.replacement = (json.dumps(changed, indent=2) + "\n").encode("utf-8")
            project.assume(
                f"ERC's simulation model check ({severity}) was set to ignore on the work copy: it would open every "
                "simulation model file; check models with a simulation plugin. The project keeps its setting."
            )


def resolve_named(cwd: Path, named: Path) -> tuple[Path, str | None]:
    """The project file a --project path means: a folder gives its .kicad_pro (else .kicad_sch, .kicad_pcb), a
    path without a KiCad suffix the sibling file with its stem; returns the file and a note when it chose."""
    if named.is_dir():
        for suffix in (".kicad_pro", ".kicad_sch", ".kicad_pcb"):
            found = sorted(item for item in named.glob(f"*{suffix}") if item.is_file() and not item.name.startswith("_autosave"))
            if found:
                preferred = [item for item in found if item.stem == named.name]
                chosen = (preferred or found)[0]
                note = f"--project named a folder; kicad-tool uses '{relative(cwd, chosen)}'"
                if len(found) > 1:
                    others = ", ".join(item.name for item in found if item != chosen)
                    note += f" (also there: {others[:300]})"
                return chosen, note + "."
        raise ProjectError(f"The folder '{relative(cwd, named)}' holds no .kicad_pro, .kicad_sch or .kicad_pcb file.")
    if named.suffix in (".kicad_pro", ".kicad_sch", ".kicad_pcb"):
        return named, None
    for suffix in (".kicad_pro", ".kicad_sch", ".kicad_pcb"):
        candidate = named.with_name(named.stem + suffix) if named.suffix else Path(f"{named}{suffix}")
        if candidate.is_file():
            return candidate, f"--project named '{named.name}'; kicad-tool uses '{candidate.name}'."
    raise ProjectError(f"--project takes a .kicad_pro, .kicad_sch or .kicad_pcb file or a project folder; '{relative(cwd, named)}' is none.")


def load(cwd: Path, named: Path, needs: Needs) -> Project:
    """Reads, hashes and checks what the operation needs of the project of the named file."""
    folder = named.parent
    project = Project(cwd=cwd, folder=folder, name=named.stem)
    stem = folder / named.stem
    pro = Path(f"{stem}.kicad_pro")
    schematic = named if named.suffix == ".kicad_sch" else Path(f"{stem}.kicad_sch")
    board = named if named.suffix == ".kicad_pcb" else Path(f"{stem}.kicad_pcb")
    if needs.require_schematic and not schematic.is_file():
        raise ProjectError(f"The project has no schematic ('{relative(cwd, schematic)}' does not exist).")
    if needs.require_board and not board.is_file():
        raise ProjectError(f"The project has no board ('{relative(cwd, board)}' does not exist).")
    for path in (pro, schematic, board):
        if path.is_file() and not project.allowed(path):
            raise ProjectError(
                f"'{relative(cwd, path)}' resolves outside the workbench (a link out of it); kicad-tool reads files "
                "outside the workbench only in Bypass mode."
            )
    if pro.is_file():
        _settings(project, pro, needs)
    if needs.schematic and schematic.is_file():
        project.schematic, data = project.add(schematic, "schematic", read=True)
        assert data is not None
        _parse_schematic(project, project.schematic, data)
        root_uuid = str(sexpr.value(project.schematic.tree, "uuid", ""))
        _walk(project, project.schematic, "/", "/", f"/{root_uuid}", "", (os.path.normcase(os.path.realpath(schematic)),), "1")
        if project.unlisted:
            project.warn(
                f"{project.unlisted} placed symbol instance(s) have no reference entry for their sheet path (an edited "
                "or merged schematic); kicad-tool's duplicate-reference check leaves them out."
            )
        for item in project.missing_sheets:
            project.warn(f"Sheet '{item['sheet']}' in '{item['in']}' ({item['file'] or 'no file'}) {item['reason']}; the run goes on without it.")
    if needs.board != "none" and board.is_file():
        _board(project, board, needs)
    if needs.rules and Path(f"{stem}.kicad_dru").is_file():
        project.add(Path(f"{stem}.kicad_dru"), "rules")
    if needs.libraries:
        _library_table(project, "sym-lib-table")
        _library_table(project, "fp-lib-table")
    if needs.drawing:
        for section in ("schematic", "pcbnew"):
            entry = (project.settings or {}).get(section)
            name = entry.get("page_layout_descr_file") if isinstance(entry, dict) else None
            if isinstance(name, str):
                _project_file(project, project.folder, name, "drawing-sheet")
    if needs.models and project.board_facts is not None:
        for model in sorted(set(project.board_facts.models)):
            _project_file(project, project.folder, model, "model")
    if project.older:
        shown = ", ".join(project.older[:4])
        project.warn(
            f"{len(project.older)} file(s) are in an earlier KiCad's format ({shown}{', ...' if len(project.older) > 4 else ''}); "
            "KiCad 10 converts them in memory for this run and the files stay unchanged."
        )
    if project.unhashed:
        project.warn(
            f"{project.unhashed} library file(s) past the first {HASHED_FILES} project files were copied without a hash "
            "(a vendored library); a change to them during the run is not detected."
        )
    return project


def _board(project: Project, path: Path, needs: Needs) -> None:
    if needs.board == "scan":
        project.board, data = project.add(path, "board", read=True)
        assert data is not None
        text = data.decode("utf-8-sig", errors="replace")
        del data
        if text.lstrip()[:64].startswith("PCBNEW"):
            raise ProjectError(f"'{project.board.rel}' is in a legacy KiCad board format; open it in KiCad 10 and save it first.")
        try:
            project.board_facts = board_module.scan(text)
        except sexpr.SexprError as error:
            raise ProjectError(f"'{project.board.rel}' is not a valid KiCad board: {error}.") from error
        project.board.format = project.board_facts.version
    else:
        project.board, _ = project.add(path, "board")
        with open(path, "rb") as handle:
            start = handle.read(4096).decode("utf-8", errors="replace")
        if start.lstrip()[:64].startswith("PCBNEW"):
            raise ProjectError(f"'{project.board.rel}' is in a legacy KiCad board format; open it in KiCad 10 and save it first.")
        project.board.format = sexpr.version(start)
    _check_version(project, project.board, "board")
