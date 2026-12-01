"""ESP-IDF component manager locks (spec REQ-DATA-fdc4b47f section 4).

Syft does not read `dependencies.lock`; the helper does. Each locked entry becomes a component with its exact version,
source, component hash and dependency relations; `idf` also gets the ESP-IDF CPE so a scan can match it. Nothing is
derived from a version range.
"""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from . import exportyaml

CATALOGER = "vera-esp-idf-dependencies-lock"
_NAME = re.compile(r"(?:[a-z0-9_.-]+/)?[a-z0-9_.-]+", re.I)
_VERSION = re.compile(r"[0-9A-Za-z][0-9A-Za-z.+~_-]{0,63}")
_HASH = re.compile(r"[0-9a-f]{64}")


def read(path: Path, shown: str) -> tuple[list[dict[str, Any]], str | None]:
    """Components of one lock, or ([], error text) when the lock does not have the expected structure."""
    try:
        document = exportyaml.load(path.read_text(encoding="utf-8-sig"))
    except (OSError, UnicodeDecodeError, ValueError) as error:
        return [], f"{shown}: not a readable lock ({error})"
    if not isinstance(document, dict) or not isinstance(document.get("dependencies"), dict):
        return [], f"{shown}: no 'dependencies' mapping"
    components = []
    for name, entry in document["dependencies"].items():
        if not isinstance(entry, dict) or not _NAME.fullmatch(str(name)):
            return [], f"{shown}: entry '{str(name)[:60]}' is not a component"
        version = str(entry.get("version") or "")
        if not _VERSION.fullmatch(version):
            return [], f"{shown}: '{name}' has no exact version"
        raw_source = entry.get("source")
        source: dict[str, Any] = raw_source if isinstance(raw_source, dict) else {}
        requires = []
        for item in entry.get("dependencies") or []:
            if isinstance(item, dict) and isinstance(item.get("name"), str):
                requires.append(item["name"])
        if name == "idf":
            purl = f"pkg:generic/espressif/esp-idf@{version}"
            cpe = f"cpe:2.3:a:espressif:esp-idf:{version}:*:*:*:*:*:*:*"
            shown_name, namespace = "esp-idf", "espressif"
        else:
            namespace, _, short = str(name).rpartition("/")
            purl = f"pkg:generic/{namespace + '/' if namespace else ''}{short}@{version}"
            cpe = None
            shown_name = str(name)
        digest = str(entry.get("component_hash") or "")
        components.append({
            "key": str(name), "name": shown_name, "version": version, "purl": purl, "cpe": cpe, "namespace": namespace,
            "sha256": digest if _HASH.fullmatch(digest) else None, "sourceType": str(source.get("type") or ""),
            "registry": source.get("registry_url") if isinstance(source.get("registry_url"), str) else None,
            "git": source.get("git") if isinstance(source.get("git"), str) else None,
            "gitPath": source.get("path") if isinstance(source.get("path"), str) else None,
            "requires": requires, "location": shown,
        })
    return components, None


def cyclonedx(component: dict[str, Any]) -> dict[str, Any]:
    out: dict[str, Any] = {"bom-ref": f"vera-esp-idf:{component['key']}@{component['version']}", "type": "framework" if component["key"] == "idf" else "library",
                           "name": component["name"], "version": component["version"], "purl": component["purl"]}
    if component["namespace"]:
        out["group"] = component["namespace"]
    if component["cpe"]:
        out["cpe"] = component["cpe"]
    if component["sha256"]:
        out["hashes"] = [{"alg": "SHA-256", "content": component["sha256"]}]
    refs = []
    if component["registry"]:
        refs.append({"type": "distribution", "url": component["registry"]})
    if component["git"]:
        refs.append({"type": "vcs", "url": component["git"], **({"comment": f"path {component['gitPath']}"} if component["gitPath"] else {})})
    if refs:
        out["externalReferences"] = refs
    out["properties"] = [{"name": "vera:cataloger", "value": CATALOGER}, {"name": "vera:location", "value": component["location"]},
                         {"name": "vera:esp-idf:source-type", "value": component["sourceType"]}]
    if component["gitPath"]:
        out["properties"].append({"name": "vera:esp-idf:git-path", "value": component["gitPath"]})
    return out


def spdx(component: dict[str, Any]) -> dict[str, Any]:
    ident = re.sub(r"[^A-Za-z0-9.-]", "-", f"SPDXRef-Package-vera-esp-idf-{component['key']}-{component['version']}")
    refs = [{"referenceCategory": "PACKAGE-MANAGER", "referenceType": "purl", "referenceLocator": component["purl"]}]
    if component["cpe"]:
        refs.append({"referenceCategory": "SECURITY", "referenceType": "cpe23Type", "referenceLocator": component["cpe"]})
    location = component["registry"] or (f"git+{component['git']}" if component["git"] else "NOASSERTION")
    out: dict[str, Any] = {"SPDXID": ident, "name": component["name"], "versionInfo": component["version"],
                           "downloadLocation": location, "filesAnalyzed": False,
                           "licenseConcluded": "NOASSERTION", "licenseDeclared": "NOASSERTION", "copyrightText": "NOASSERTION",
                           "externalRefs": refs,
                           "comment": f"{CATALOGER}: {component['location']}" + (f"; git path {component['gitPath']}" if component["gitPath"] else "")}
    if component["sha256"]:
        out["checksums"] = [{"algorithm": "SHA256", "checksumValue": component["sha256"]}]
    return out
