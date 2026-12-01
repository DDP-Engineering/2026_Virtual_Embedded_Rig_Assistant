"""Inputs, SBOM enrichment, reading and validation (spec REQ-DATA-fdc4b47f sections 3, 4, 5 and 7)."""

from __future__ import annotations

import json
import os
import re
import stat
from pathlib import Path
from typing import Any, Iterator

from . import espidf, workspace
from .errors import refuse

FILE_LIMIT = 200_000
SKIP_DIRS = {".git", ".vera", "node_modules"}
SBOM_BYTES = 256 * 1024 * 1024
# File names Syft reads (directory catalogers), by ecosystem; a subset that matters for firmware projects.
MANIFESTS = {
    "conan": ("conan.lock", "conanfile.txt", "conaninfo.txt"),
    "vcpkg": ("vcpkg.json",),
    "python": ("requirements.txt", "poetry.lock", "Pipfile.lock", "pyproject.toml", "setup.py", "uv.lock", "pdm.lock"),
    "javascript": ("package-lock.json", "yarn.lock", "pnpm-lock.yaml", "package.json"),
    "rust": ("Cargo.lock",),
    "go": ("go.mod",),
    "java": ("pom.xml", "gradle.lockfile"),
    "dotnet": ("packages.lock.json",),
    "ruby": ("Gemfile.lock",),
    "php": ("composer.lock",),
}
NOT_INVENTORIED = {"platformio.ini": "PlatformIO lib_deps are version ranges resolved at build time; not inventoried",
                   "west.yml": "Zephyr west manifests are not read by these catalogers; not inventoried",
                   "library.json": "PlatformIO library manifest; not inventoried",
                   "library.properties": "Arduino library manifest; not inventoried"}
ARCHIVES = (".zip", ".jar", ".tar", ".tgz", ".gz", ".whl", ".nupkg")


def _regular(path: Path) -> bool:
    """A regular file, not a link (it could leave the source) and not a FIFO (reading it would block)."""
    try:
        return stat.S_ISREG(path.lstat().st_mode)
    except OSError:
        return False


def _folders(source: Path, results: Path | None) -> Iterator[tuple[Path, list[str]]]:
    """(folder, file names) of the source, skipping .git, .vera, node_modules and the results folder."""
    if source.is_file():
        yield source.parent, [source.name]
        return
    for directory, dirs, names in os.walk(source):
        here = Path(directory)
        dirs[:] = sorted(d for d in dirs if d not in SKIP_DIRS and not (results is not None and workspace.inside(results, here / d)))
        yield here, sorted(names)


def walk(source: Path, excludes: list[str], results: Path | None) -> dict[str, Any]:
    """What the source holds, without running anything."""
    found: dict[str, list[str]] = {}
    esp: list[str] = []
    not_inv: list[dict[str, str]] = []
    archives: list[str] = []
    binaries: list[dict[str, str]] = []
    files = 0
    truncated = False
    root = source if source.is_dir() else source.parent
    for folder, names in _folders(source, results):
        for name in names:
            path = folder / name
            rel = workspace.relative(root, path)
            if any(glob(e, rel) for e in excludes) or not _regular(path):
                continue
            files += 1
            if files > FILE_LIMIT:
                truncated = True
                break
            for ecosystem, names_ in MANIFESTS.items():
                if name in names_:
                    found.setdefault(ecosystem, []).append(rel)
            if name == "dependencies.lock":
                esp.append(rel)
            if name in NOT_INVENTORIED:
                not_inv.append({"path": rel, "reason": NOT_INVENTORIED[name]})
            if name.lower().endswith(ARCHIVES):
                archives.append(rel)
            kind_ = _binary(path)
            if kind_:
                binaries.append({"path": rel, "format": kind_, "note": "no package metadata is read from firmware binaries; statically linked libraries are not inventoried"})
        if truncated:
            break
    return {"files": files, "truncated": truncated, "manifests": {k: v[:200] for k, v in found.items()}, "espIdfLocks": esp[:200],
            "notInventoried": not_inv[:200], "archives": archives[:200], "binaries": binaries[:500]}


def _binary(path: Path) -> str | None:
    try:
        with path.open("rb") as handle:
            head = handle.read(4)
    except OSError:
        return None
    if head == b"\x7fELF":
        return "elf"
    if head[:2] == b"MZ":
        return "pe"
    return None


def glob(pattern: str, path: str) -> bool:
    """A Syft-style exclude glob on a source-relative path; a leading ./ is the source folder."""
    pattern = pattern[2:] if pattern.startswith("./") else pattern
    regex = re.escape(pattern).replace(r"\*\*/", "(?:.*/)?").replace(r"\*\*", ".*").replace(r"\*", "[^/]*").replace(r"\?", "[^/]")
    return re.fullmatch(regex, path, re.I if os.name == "nt" else 0) is not None


def esp_components(source: Path, locks: list[str]) -> tuple[list[dict[str, Any]], list[str]]:
    """Components of every lock; one per (name, version), with the relations each lock declares."""
    root = source if source.is_dir() else source.parent
    by_id: dict[tuple[str, str], dict[str, Any]] = {}
    errors: list[str] = []
    for rel in locks:
        found, error = espidf.read(root / rel, rel)
        if error:
            errors.append(error)
            continue
        versions = {c["key"]: c["version"] for c in found}
        for c in found:
            # A requirement resolves to the version locked in the same file.
            depends = [(r, versions[r]) for r in c["requires"] if r in versions]
            existing = by_id.get((c["key"], c["version"]))
            if existing is None:
                by_id[(c["key"], c["version"])] = {**c, "dependsOn": depends}
            else:
                existing["dependsOn"] = sorted(set(existing["dependsOn"]) | set(depends))
    return list(by_id.values()), errors


def _ref(key_: str, version: str) -> str:
    return f"vera-esp-idf:{key_}@{version}"


def enrich_cyclonedx(document: dict[str, Any], components_: list[dict[str, Any]]) -> None:
    if not isinstance(document.get("components"), list):
        document["components"] = []
    if not isinstance(document.get("dependencies"), list):
        document["dependencies"] = []
    for c in components_:
        document["components"].append(espidf.cyclonedx(c))
        document["dependencies"].append({"ref": _ref(c["key"], c["version"]), "dependsOn": [_ref(k, v) for k, v in c["dependsOn"]]})


def enrich_spdx(document: dict[str, Any], components_: list[dict[str, Any]]) -> None:
    if not isinstance(document.get("packages"), list):
        document["packages"] = []
    if not isinstance(document.get("relationships"), list):
        document["relationships"] = []
    ids = {}
    for c in components_:
        package = espidf.spdx(c)
        ids[(c["key"], c["version"])] = package["SPDXID"]
        document["packages"].append(package)
    for c in components_:
        for target in c["dependsOn"]:
            if target in ids:
                document["relationships"].append({"spdxElementId": ids[(c["key"], c["version"])], "relationshipType": "DEPENDS_ON",
                                                  "relatedSpdxElement": ids[target]})


def load(path: Path) -> dict[str, Any]:
    try:
        if path.stat().st_size > SBOM_BYTES:
            raise refuse("sbom", f"{path.name} is larger than 256 MiB.")
        document = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refuse("sbom", f"{path.name} cannot be read as JSON: {type(error).__name__}.") from error
    if not isinstance(document, dict):
        raise refuse("sbom", f"{path.name} is not a JSON object.")
    return document


def kind(document: dict[str, Any]) -> tuple[str, str]:
    if document.get("bomFormat") == "CycloneDX":
        return "cyclonedx", str(document.get("specVersion") or "")
    if isinstance(document.get("spdxVersion"), str):
        return "spdx", document["spdxVersion"]
    return "unknown", ""


def _text(value: Any) -> str | None:
    return value if isinstance(value, str) and value else None


def _list(value: Any) -> list[Any]:
    return value if isinstance(value, list) else []


def _licenses_cdx(c: dict[str, Any]) -> list[str]:
    out = []
    for item in _list(c.get("licenses")):
        if isinstance(item, dict):
            lic = item.get("license") if isinstance(item.get("license"), dict) else {}
            value = _text(item.get("expression")) or _text(lic.get("id")) or _text(lic.get("name"))
            if value:
                out.append(value)
    return sorted(out)


def _cyclonedx_items(document: dict[str, Any]) -> Iterator[dict[str, Any]]:
    stack = list(_list(document.get("components")))
    while stack:
        c = stack.pop(0)
        if isinstance(c, dict):
            stack.extend(_list(c.get("components")))
            yield c


def components(document: dict[str, Any]) -> list[dict[str, Any]]:
    """Packages of a CycloneDX or SPDX document in one shape: name, version, type, purl, cpes, licenses, hashes."""
    form, _ = kind(document)
    out = []
    if form == "cyclonedx":
        for c in _cyclonedx_items(document):
            if c.get("type") == "file":
                continue  # a file the tool hashed, not a package
            props = {p.get("name"): p.get("value") for p in _list(c.get("properties")) if isinstance(p, dict)}
            out.append({"name": _text(c.get("name")), "version": _text(c.get("version")), "type": _text(c.get("type")), "purl": _text(c.get("purl")),
                        "cpes": [c["cpe"]] if _text(c.get("cpe")) else [], "licenses": _licenses_cdx(c),
                        "foundBy": _text(props.get("syft:package:foundBy")) or _text(props.get("vera:cataloger")),
                        "hashes": [h["content"] for h in _list(c.get("hashes")) if isinstance(h, dict) and _text(h.get("content"))]})
    elif form == "spdx":
        for p in _list(document.get("packages")):
            if not isinstance(p, dict) or p.get("primaryPackagePurpose") == "FILE":
                continue
            refs = [r for r in _list(p.get("externalRefs")) if isinstance(r, dict)]
            purl = next((_text(r.get("referenceLocator")) for r in refs if r.get("referenceType") == "purl"), None)
            cpes = [r["referenceLocator"] for r in refs if str(r.get("referenceType", "")).startswith("cpe") and _text(r.get("referenceLocator"))]
            declared = _text(p.get("licenseDeclared"))
            lic = declared if declared not in (None, "NOASSERTION", "NONE") else _text(p.get("licenseConcluded"))
            out.append({"name": _text(p.get("name")), "version": _text(p.get("versionInfo")), "type": _text(p.get("primaryPackagePurpose")), "purl": purl,
                        "cpes": cpes, "licenses": [] if lic in (None, "NOASSERTION", "NONE") else [lic], "foundBy": None,
                        "hashes": [h["checksumValue"] for h in _list(p.get("checksums")) if isinstance(h, dict) and _text(h.get("checksumValue"))]})
    return out


def validate(document: dict[str, Any]) -> dict[str, Any]:
    form, version = kind(document)
    issues: list[str] = []
    dangling: list[str] = []
    if form == "cyclonedx":
        if version not in ("1.4", "1.5", "1.6", "1.7"):
            issues.append(f"specVersion {version!r} is not 1.4-1.7")
        if "components" in document and not isinstance(document["components"], list):
            issues.append("components is not a list")
        refs = set()
        for c in _cyclonedx_items(document):
            if not _text(c.get("name")):
                issues.append("a component has no name")
            if isinstance(c.get("bom-ref"), str):
                refs.add(c["bom-ref"])
        meta = document.get("metadata") if isinstance(document.get("metadata"), dict) else {}
        top = meta.get("component") if isinstance(meta.get("component"), dict) else {}
        if isinstance(top.get("bom-ref"), str):
            refs.add(top["bom-ref"])
        for item in _list(document.get("dependencies")):
            if not isinstance(item, dict):
                issues.append("a dependencies entry is not an object")
                continue
            for d in [item.get("ref"), *_list(item.get("dependsOn"))]:
                if not isinstance(d, str):
                    issues.append("a dependency reference is not a text")
                elif d not in refs:
                    dangling.append(d)
    elif form == "spdx":
        if version not in ("SPDX-2.2", "SPDX-2.3"):
            issues.append(f"spdxVersion {version!r} is not SPDX-2.2 or SPDX-2.3")
        if "packages" in document and not isinstance(document["packages"], list):
            issues.append("packages is not a list")
        ids = {"SPDXRef-DOCUMENT"}
        for p in _list(document.get("packages")):
            if not isinstance(p, dict) or not _text(p.get("name")) or not _text(p.get("SPDXID")):
                issues.append("a package has no name or SPDXID")
            else:
                ids.add(p["SPDXID"])
        ids |= {f["SPDXID"] for f in _list(document.get("files")) if isinstance(f, dict) and _text(f.get("SPDXID"))}
        for r in _list(document.get("relationships")):
            if not isinstance(r, dict):
                issues.append("a relationship is not an object")
                continue
            for x in (r.get("spdxElementId"), r.get("relatedSpdxElement")):
                if isinstance(x, str) and x not in ids and not x.startswith(("DocumentRef-", "NOASSERTION", "NONE")):
                    dangling.append(x)
    else:
        return {"format": "unknown", "valid": False, "issues": ["neither CycloneDX (bomFormat) nor SPDX (spdxVersion)"]}
    if dangling:
        issues.append(f"{len(set(dangling))} dependency references name no component")
    items = components(document)
    purls = [c["purl"] for c in items if c["purl"]]
    duplicates = sorted({p for p in purls if purls.count(p) > 1})
    if duplicates:
        issues.append(f"{len(duplicates)} purls appear more than once")
    unique_issues = list(dict.fromkeys(issues))
    return {"format": form, "version": version, "valid": not unique_issues, "issues": unique_issues[:50],
            "counts": {"components": len(items), "withVersion": sum(1 for c in items if c["version"]), "withPurl": len(purls),
                       "withCpe": sum(1 for c in items if c["cpes"]), "withLicense": sum(1 for c in items if c["licenses"]),
                       "withHashes": sum(1 for c in items if c["hashes"]), "danglingReferences": len(set(dangling))},
            "duplicatePurls": duplicates[:50], "danglingReferences": sorted(set(dangling))[:50]}


def key(component: dict[str, Any]) -> str:
    purl = str(component.get("purl") or "")
    if purl:
        return re.split(r"[@?#]", purl, maxsplit=1)[0].lower()
    return f"{component.get('type') or 'unknown'}/{component.get('name')}".lower()


def grouped(document: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """Components by key; one key may hold several versions (nested dependency trees)."""
    out: dict[str, dict[str, Any]] = {}
    for c in components(document):
        entry = out.setdefault(key(c), {"name": c["name"], "versions": set(), "licenses": set()})
        if c["version"]:
            entry["versions"].add(c["version"])
        entry["licenses"].update(c["licenses"])
    return {k: {"name": v["name"], "versions": sorted(v["versions"]), "licenses": sorted(v["licenses"])} for k, v in out.items()}
