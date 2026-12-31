"""The model files of a run: the documents they link, and their copies in the staging folder."""
from __future__ import annotations

import os
import shutil
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path, PurePath, PurePosixPath, PureWindowsPath
from typing import Any

from . import document, workspace
from .request import Problem, Refused

MAX_LINKED = 64
MODEL_LIMIT = 256 * 1024 * 1024
READING = ("inspect", "export", "compare", "clearance")
WINDOWS_PATH = 259  # characters; FreeCAD opens no file with a longer path there


@dataclass
class File:
    path: Path
    shown: str
    place: str  # where the links expect it, which differs from `path` when a folder on the way is a link
    scan: document.Scan | None = None


@dataclass
class Model:
    files: list[File]  # the model itself first, then every document that it links
    copies: list[Path] = field(default_factory=list)
    folders: set[str] = field(default_factory=set)  # every folder that a link passes through, also one that it leaves again with ".."
    old: list[tuple[File, str]] = field(default_factory=list)  # a file and its object that FreeCAD has to recompute, for itself or because a linked file is newer
    missing: list[tuple[File, document.Link, str]] = field(default_factory=list)  # a file, its link to an object that is not there, and the linked file

    @property
    def copy(self) -> Path:
        return self.copies[0]

    @property
    def main(self) -> File:
        return self.files[0]

    def links(self, text: str) -> bool:
        """Whether a link of the main document, however it is spelled, leads to one of the checked files."""
        return not _full(text) and os.path.normcase(_way(os.path.dirname(self.main.place), text)[-1]) in {os.path.normcase(file.place) for file in self.files}

    def diagnostics(self) -> list[dict[str, Any]]:
        out = []
        for file in self.files:
            seen = {value.object: value for value in file.scan.foreign} if file.scan else {}
            out += [{"code": "add-on-object", "severity": "warning", "object": name,
                     "message": f"{name} in {file.shown} belongs to {'the add-on ' + value.module if value.module else 'an add-on'}, whose code was not run. Its saved shape is used; "
                                "it is older than the parameters if the document was saved without a recompute."} for name, value in seen.items()]
        return out


def _full(text: str) -> bool:
    return PurePosixPath(text).is_absolute() or bool(PureWindowsPath(text).drive)


def _way(folder: str, text: str) -> list[str]:
    """The places that a relative link passes through, from the folder of its document to the file."""
    out = [folder]
    for part in PurePath(text).parts:
        out.append(os.path.normpath(os.path.join(out[-1], part)))
    return out


def gather(cwd: Path, spelled: Path, path: Path, shown: str, modules: frozenset[str], operation: str) -> Model:
    """Finds and checks the model with every document that it links, directly or through another one."""
    model = Model([File(path, shown, os.path.abspath(os.path.join(cwd, shown)))])
    if not document.is_fcstd(str(path)):
        return model
    problems: list[Problem] = []
    known = {os.path.normcase(model.main.place): model.main}
    model.folders.add(os.path.dirname(model.main.place))
    for file in model.files:
        file.scan = document.scan(file.path, file.shown, modules)
        if operation not in READING:
            problems += [value.problem(f" {operation} would recompute it without that code, which gives a wrong shape; inspect, export, compare and clearance read its saved shape.")
                         for value in file.scan.foreign]
        owners: dict[str, str] = {}
        for link in file.scan.links:
            owners.setdefault(link.file, link.object)
        for text, owner in owners.items():
            if _full(text):
                problems.append(Problem("external-link", owner, f"Object {owner} in {file.shown} links '{text[:120]}' by its full path; only files that are linked relative to the document can be read."))
                continue
            *folders, place = _way(os.path.dirname(file.place), text)
            model.folders.update(folders)
            if os.path.normcase(place) in known:
                continue
            try:
                linked = workspace.regular_file(cwd, place, f"The file that {owner} in {file.shown} links,", spelled)
            except workspace.PathRefused as error:
                problems.append(Problem("external-link", owner, str(error)))
                continue
            if not document.is_fcstd(place) or linked.stat().st_size > MODEL_LIMIT:
                problems.append(Problem("external-link", owner, f"The file '{text[:120]}' that {owner} in {file.shown} links is not an .FCStd document of at most 256 MiB."))
                continue
            known[os.path.normcase(place)] = File(linked, workspace.relative(cwd, linked), place)
            model.files.append(known[os.path.normcase(place)])
        if len(model.files) > MAX_LINKED + 1:
            raise Refused([Problem("external-link", shown, f"{shown} links more than {MAX_LINKED} files: {', '.join(f.shown for f in model.files[1:20])} ...")])
    if problems:
        raise Refused(problems[:40])
    for file in model.files:
        model.old += [(file, name) for name in sorted(file.scan.waiting)] if file.scan else []
        for link in file.scan.links if file.scan else []:
            linked = known[os.path.normcase(_way(os.path.dirname(file.place), link.file)[-1])]
            if link.stamp and linked.scan and linked.scan.saved != link.stamp:
                model.old.append((file, link.object))
            if link.target and linked.scan and link.target not in linked.scan.objects:
                model.missing.append((file, link, linked.shown))
    return model


def stage(model: Model, folder: Path, name: str, modules: frozenset[str], sha256: Callable[[Path], str]) -> list[dict[str, Any]]:
    """Copies the files so that their relative links stay valid, and returns the entries of `sources`."""
    common = os.path.commonpath(model.folders) if model.folders else ""
    copies = [folder / f"{name}{file.path.suffix}" if len(model.files) == 1 else folder / name / os.path.relpath(file.place, common) for file in model.files]
    for file, copy in zip(model.files, copies):
        if os.name == "nt" and len(str(copy)) > WINDOWS_PATH:
            raise Refused([Problem("path-length", file.shown, f"The copy of {file.shown} in the run folder would have a path of {len(str(copy))} characters; FreeCAD opens at most {WINDOWS_PATH}. "
                                   "Move the project to a folder with a shorter path, or name a short --results-dir.")])
    sources = []
    for place in model.folders if len(model.files) > 1 else ():
        (folder / name / os.path.relpath(place, common)).mkdir(parents=True, exist_ok=True)
    for file, copy in zip(model.files, copies):
        copy.parent.mkdir(parents=True, exist_ok=True)
        digest = sha256(file.path)
        shutil.copyfile(file.path, copy)
        if sha256(copy) != digest:
            raise OSError(f"{file.shown} changed while it was copied.")
        sources.append({"path": file.shown, "role": "model" if file is model.main else "linked", "sha256": digest, "bytes": file.path.stat().st_size})
        model.copies.append(copy)
        if file.scan:
            if file.scan.foreign:
                document.strip(copy, modules)
            document.check(copy, file.shown, modules, {link.file for link in file.scan.links}.__contains__)
    return sources
