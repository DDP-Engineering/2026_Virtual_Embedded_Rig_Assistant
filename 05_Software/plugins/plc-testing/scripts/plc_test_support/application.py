"""The application a plan is tested against: a plc-engineering run folder, or a folder of hand-written Structured
Text (`program/*.st` or `*.st`, no plc-tags.json): its files, hashes, tags, globals and requirements (spec
REQ-DATA-1c345177 sections 3 and 4; REQ-FUNC-2677eee0).

A hand-written application has no tag table and no design request. Its tags come from VAR_GLOBAL: an `AT %I` or
`AT %M` global, or a global without an address that no POU assigns or calls, is a stimulus; an `AT %Q` global is an
output; any other global is read only. Its requirements are the ids the plan's scenarios name."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import stparse
from .common import load_json, read_bytes, refused, sha256

FILE_LIMIT = 4 * 1024 * 1024
PROGRAM_FILES = 64
IO_FILES = ("plc-io-list.json", "plc-tags.json")


@dataclass
class Application:
    folder: Path
    name: str
    files: list[dict[str, str]]  # path, sha256, part (program | io)
    texts: dict[str, str]  # program/*.st path -> text
    tags: dict[str, dict[str, Any]]  # plc-tags.json name -> {type, class, address}
    globals: dict[str, str]  # global name (upper) -> declared type, from program/*.st VAR_GLOBAL
    names: dict[str, str]  # global name (upper) -> name as declared
    structs: dict[str, dict[str, str]]  # struct type (upper) -> {field (upper): type}
    requirements: list[dict[str, str]]
    warnings: list[dict[str, str]] = field(default_factory=list)
    handwritten: bool = False

    def digest(self, part: str) -> str:
        lines = "".join(f"{item['path']}\t{item['sha256']}\n" for item in sorted(self.files, key=lambda item: item["path"]) if item["part"] == part)
        return sha256(lines.encode("utf-8"))

    def resolve(self, tag: str) -> str | None:
        """The declared type of a global or a member of a global struct, or None."""
        parts = tag.upper().split(".")
        current = self.globals.get(parts[0])
        for member in parts[1:]:
            fields = self.structs.get((current or "").upper())
            if fields is None:
                return None
            current = fields.get(member)
        return current


def _bad(shown: str, what: str) -> Exception:
    return refused("application-format", f"{shown} {what}.")


def _sources(program: Path, shown: str) -> tuple[list[dict[str, str]], dict[str, str]]:
    """The .st files of one folder (not recursive) as (files, texts), paths relative to the application folder."""
    prefix = "program/" if program.name == "program" else ""
    sources = sorted(path for path in program.iterdir() if path.suffix.lower() == ".st" and path.is_file())
    if not sources:
        raise _bad(f"{shown}/{prefix}".rstrip("/"), "holds no .st file")
    if len(sources) > PROGRAM_FILES:
        raise _bad(f"{shown}/{prefix}".rstrip("/"), f"holds more than {PROGRAM_FILES} .st files")
    files: list[dict[str, str]] = []
    texts: dict[str, str] = {}
    for source in sources:
        relative = f"{prefix}{source.name}"
        raw = read_bytes(source, f"{shown}/{relative}", FILE_LIMIT, "application-format")
        try:
            texts[relative] = raw.decode("utf-8-sig")
        except UnicodeDecodeError as error:
            raise _bad(f"{shown}/{relative}", "is not UTF-8 text") from error
        files.append({"path": relative, "sha256": sha256(raw), "part": "program"})
    return files, texts


def _assigned(statements: list[Any], found: set[str]) -> None:
    """The upper-case root names a body assigns or calls (an FB instance it updates)."""
    for statement in statements:
        kind = statement[0]
        if kind in ("assign", "call"):
            found.add(statement[1][1][0].upper())
        elif kind == "if":
            for _, body in statement[1]:
                _assigned(body, found)
            _assigned(statement[2] or [], found)
        elif kind == "case":
            for _, body, _ in statement[2]:
                _assigned(body, found)
            _assigned(statement[3] or [], found)


def _handwritten(folder: Path, shown: str) -> Application:
    program = folder / "program"
    files, texts = _sources(program if program.is_dir() else folder, shown)
    units = [stparse.parse(relative, text) for relative, text in texts.items()]
    globals_: dict[str, str] = {}
    names: dict[str, str] = {}
    structs: dict[str, dict[str, str]] = {}
    assigned: set[str] = set()
    for unit in units:
        for type_name, fields in unit.types.items():
            structs[type_name.upper()] = {item.name.upper(): item.type.upper() for item in fields}
        for pou in unit.pous:
            local = {decl.name.upper() for decl in pou.decls}
            found: set[str] = set()
            _assigned(pou.body, found)
            assigned |= found - local
    enums = {name.upper() for unit in units for name in unit.enums}
    tags: dict[str, dict[str, Any]] = {}
    for unit in units:
        for decl in unit.globals:
            type_ = decl.type.upper()
            globals_[decl.name.upper()] = "DINT" if type_ in enums else type_
            names[decl.name.upper()] = decl.name
            address = (decl.address or "").upper()
            if address.startswith("%I"):
                klass = "AI" if address[2:3] in ("W", "D") else "DI"
            elif address.startswith("%Q"):
                klass = "AO" if address[2:3] in ("W", "D") else "DO"
            elif address.startswith("%M") or decl.name.upper() not in assigned:
                klass = "SW"
            else:
                klass = None
            tags[decl.name.upper()] = {"name": decl.name, "type": globals_[decl.name.upper()], "class": klass, "address": decl.address}
    app = Application(folder, folder.name[:128], sorted(files, key=lambda item: item["path"]), texts, tags, globals_, names, structs, [], handwritten=True)
    app.warnings.append({
        "code": "hand-written",
        "message": "No plc-tags.json: a hand-written application. Stimuli are the %I/%M globals and the globals no POU writes; requirements are the plan's own ids.",
    })
    return app


def load(folder: Path, shown: str) -> Application:
    if not (folder / "plc-tags.json").is_file() and not (folder / "plc-io-list.json").is_file():
        return _handwritten(folder, shown)
    tags_doc, tags_raw = load_json(folder / "plc-tags.json", f"{shown}/plc-tags.json", FILE_LIMIT, "application-format", "plc-tags")
    io_doc, io_raw = load_json(folder / "plc-io-list.json", f"{shown}/plc-io-list.json", FILE_LIMIT, "application-format", "plc-io-list")
    request, _ = load_json(folder / "inputs" / "design-request.json", f"{shown}/inputs/design-request.json", FILE_LIMIT, "application-format", "vera-plc-design")
    tags: dict[str, dict[str, Any]] = {}
    raw_tags = tags_doc.get("tags")
    if not isinstance(raw_tags, list) or not isinstance(io_doc.get("rows"), list):
        raise _bad(shown, "holds no tag table or io rows")
    for index, tag in enumerate(raw_tags):
        if not isinstance(tag, dict) or not isinstance(tag.get("name"), str) or not isinstance(tag.get("type"), str):
            raise _bad(f"{shown}/plc-tags.json", f"tags[{index}] is not a tag with name and type")
        address = tag.get("address")
        if address is not None and not isinstance(address, str):
            raise _bad(f"{shown}/plc-tags.json", f"tags[{index}].address is not text")
        tags[tag["name"].upper()] = {"name": tag["name"], "type": tag["type"].upper(), "class": tag.get("class") if isinstance(tag.get("class"), str) else None, "address": address}
    requirements = []
    for index, item in enumerate(request.get("requirements") or []):
        if not isinstance(item, dict) or not isinstance(item.get("id"), str):
            raise _bad(f"{shown}/inputs/design-request.json", f"requirements[{index}] has no id")
        requirements.append({"id": item["id"], "text": str(item.get("text") or "")[:500]})
    program = folder / "program"
    if not program.is_dir():
        raise _bad(shown, "has no program folder")
    sources = sorted(path for path in program.iterdir() if path.suffix.lower() == ".st" and path.is_file())
    if not sources:
        raise _bad(f"{shown}/program", "holds no .st file")
    if len(sources) > PROGRAM_FILES:
        raise _bad(f"{shown}/program", f"holds more than {PROGRAM_FILES} .st files")
    files: list[dict[str, str]] = []
    texts: dict[str, str] = {}
    for source in sources:
        relative = f"program/{source.name}"
        raw = read_bytes(source, f"{shown}/{relative}", FILE_LIMIT, "application-format")
        try:
            texts[relative] = raw.decode("utf-8")
        except UnicodeDecodeError as error:
            raise _bad(f"{shown}/{relative}", "is not UTF-8 text") from error
        files.append({"path": relative, "sha256": sha256(raw), "part": "program"})
    if (folder / "plcopen.xml").is_file():
        files.append({"path": "plcopen.xml", "sha256": sha256(read_bytes(folder / "plcopen.xml", f"{shown}/plcopen.xml", 16 * FILE_LIMIT, "application-format")), "part": "program"})
    files.append({"path": "plc-io-list.json", "sha256": sha256(io_raw), "part": "io"})
    files.append({"path": "plc-tags.json", "sha256": sha256(tags_raw), "part": "io"})
    files.sort(key=lambda item: item["path"])

    globals_: dict[str, str] = {}
    names: dict[str, str] = {}
    structs: dict[str, dict[str, str]] = {}
    for relative, text in texts.items():
        unit = stparse.parse(relative, text)
        for decl in unit.globals:
            globals_[decl.name.upper()] = decl.type.upper()
            names[decl.name.upper()] = decl.name
        for type_name, fields in unit.types.items():
            structs[type_name.upper()] = {item.name.upper(): item.type.upper() for item in fields}

    app = Application(folder, str(request.get("name") or tags_doc.get("name") or "")[:128], files, texts, tags, globals_, names, structs, requirements)
    candidate_file = folder / "candidate.json"
    if candidate_file.is_file():
        try:
            candidate, _ = load_json(candidate_file, f"{shown}/candidate.json", FILE_LIMIT, "application-format", "plc-candidate")
            recorded = {item.get("path"): item.get("sha256") for item in candidate.get("files") or [] if isinstance(item, dict)}
        except Exception:  # noqa: BLE001 - an unreadable candidate only loses the warning's basis
            recorded = {}
        changed = [item["path"] for item in files if recorded.get(item["path"]) != item["sha256"]]
        if changed:
            app.warnings.append({"code": "candidate-changed", "message": f"These files differ from plc-tool's candidate: {', '.join(changed)[:300]}. The plan is tested against the files as they are now."})
    return app
