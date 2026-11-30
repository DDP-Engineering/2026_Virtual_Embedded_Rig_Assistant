"""A stand-in for Syft and Grype in the firmware-supply-chain tests (VERA_PROGRAM_SYFT / VERA_PROGRAM_GRYPE as a JSON
argv: [python, -I, this file, syft|grype]).

It appends its argv, working directory and the relevant environment to FAKE_TOOL_LOG (one JSON line per run).
syft: `version`; `scan <dir:|file:path> ... -o <format>=<file>` writes syft-json, cyclonedx-json and spdx-json with zlib
1.2.11 for a conan.lock and PyYAML 5.3 for a requirements.txt; a source holding `slow.marker` sleeps for a minute after
writing its PID to <source>/slow.pid; FAKE_SYFT_FAIL makes it exit 1.
grype: `version`; `db status -o json` reads `status.json` in GRYPE_DB_CACHE_DIR (exit 1 without it); `db update` and
`db import <file>` write it (import copies the archive's JSON); `sbom:<file> -o json --file <out>` matches PyYAML 5.3 by
package, zlib 1.2.11 and esp-idf 4.4.0 by CPE; FAKE_GRYPE_GARBAGE writes truncated JSON. Standard library only.
"""

import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

KEYS = ("SYFT_CHECK_FOR_APP_UPDATE", "SYFT_GOLANG_USE_PACKAGES_LIB", "SYFT_JAVA_USE_NETWORK", "SYFT_PYTHON_SEARCH_REMOTE_LICENSES",
        "SYFT_GOLANG_SEARCH_REMOTE_LICENSES", "SYFT_JAVASCRIPT_SEARCH_REMOTE_LICENSES", "SYFT_CPP_VCPKG_ALLOW_GIT_CLONE",
        "SYFT_JAVA_RESOLVE_TRANSITIVE_DEPENDENCIES", "SYFT_ENRICH", "GRYPE_DB_AUTO_UPDATE", "GRYPE_CHECK_FOR_APP_UPDATE", "GRYPE_DB_VALIDATE_AGE",
        "GRYPE_DB_REQUIRE_UPDATE_CHECK", "GRYPE_EXTERNAL_SOURCES_ENABLE", "GRYPE_DB_CACHE_DIR", "GRYPE_DB_UPDATE_URL")


def log(tool: str, argv: list[str]) -> None:
    target = os.environ.get("FAKE_TOOL_LOG")
    if target:
        with open(target, "a", encoding="utf-8") as handle:
            handle.write(json.dumps({"tool": tool, "argv": argv, "cwd": os.getcwd(), "env": {k: os.environ.get(k) for k in KEYS}}) + "\n")


def packages(source: Path) -> list[dict]:
    root = source if source.is_dir() else source.parent
    found = []
    for path in sorted(root.rglob("*")):
        if path.name == "conan.lock":
            found.append(("zlib", "1.2.11", "conan", "pkg:conan/zlib@1.2.11", "cpe:2.3:a:zlib:zlib:1.2.11:*:*:*:*:*:*:*", "conan-cataloger", "Zlib"))
        if path.name == "requirements.txt" and "PyYAML==5.3" in path.read_text(encoding="utf-8"):
            found.append(("pyyaml", "5.3", "python", "pkg:pypi/pyyaml@5.3", "cpe:2.3:a:pyyaml:pyyaml:5.3:*:*:*:*:*:*:*", "python-package-cataloger", "MIT"))
    return [{"name": n, "version": v, "type": t, "purl": p, "cpe": c, "foundBy": f, "license": lic, "location": "/x"} for n, v, t, p, c, f, lic in found]


def syft(argv: list[str]) -> int:
    if argv[:1] == ["version"]:
        print("Application:   syft\nVersion:       1.57.2")
        return 0
    if os.environ.get("FAKE_SYFT_FAIL"):
        print("[0000] ERROR fake syft failure", file=sys.stderr)
        return 1
    source = Path(argv[1].split(":", 1)[1])
    if (source if source.is_dir() else source.parent).joinpath("slow.marker").exists():
        (source / "slow.pid").write_text(str(os.getpid()), encoding="utf-8")
        time.sleep(60)
    items = packages(source)
    outputs = {argv[i + 1].split("=", 1)[0]: argv[i + 1].split("=", 1)[1] for i, a in enumerate(argv) if a == "-o"}
    documents = {
        "syft-json": {"artifacts": [{"name": i["name"], "version": i["version"], "type": i["type"], "purl": i["purl"], "cpes": [{"cpe": i["cpe"]}],
                                     "licenses": [{"value": i["license"]}], "foundBy": i["foundBy"], "locations": [{"path": i["location"]}]} for i in items],
                      "descriptor": {"name": "syft", "version": "1.57.2", "configuration": {"catalogers": {"used": ["conan-cataloger", "python-package-cataloger"]}}}},
        "cyclonedx-json": {"bomFormat": "CycloneDX", "specVersion": "1.7", "version": 1, "components": [
            {"bom-ref": i["purl"], "type": "library", "name": i["name"], "version": i["version"], "purl": i["purl"], "cpe": i["cpe"],
             "licenses": [{"license": {"id": i["license"]}}], "properties": [{"name": "syft:package:foundBy", "value": i["foundBy"]}]} for i in items]},
        "spdx-json": {"spdxVersion": "SPDX-2.3", "SPDXID": "SPDXRef-DOCUMENT", "name": "fake", "packages": [
            {"SPDXID": f"SPDXRef-Package-{i['name']}", "name": i["name"], "versionInfo": i["version"], "licenseDeclared": i["license"],
             "externalRefs": [{"referenceCategory": "PACKAGE-MANAGER", "referenceType": "purl", "referenceLocator": i["purl"]},
                              {"referenceCategory": "SECURITY", "referenceType": "cpe23Type", "referenceLocator": i["cpe"]}]} for i in items],
            "relationships": []},
    }
    for form, target in outputs.items():
        Path(target).write_text(json.dumps(documents[form]), encoding="utf-8")
    print("[0000]  WARN fake syft warning", file=sys.stderr)
    return 0


def grype(argv: list[str]) -> int:
    home = Path(os.environ.get("GRYPE_DB_CACHE_DIR", "."))
    status = home / "status.json"
    if argv[:1] == ["version"]:
        print("Application:         grype\nVersion:             0.122.1")
        return 0
    if argv[:2] == ["db", "status"]:
        if not status.is_file():
            print("no database", file=sys.stderr)
            return 1
        print(status.read_text(encoding="utf-8"))
        return 0
    if argv[:2] == ["db", "update"]:
        home.mkdir(parents=True, exist_ok=True)
        built = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        status.write_text(json.dumps({"schemaVersion": "v6.1.10", "built": built, "valid": True, "path": str(home / "6" / "vulnerability.db"),
                                      "from": "https://example.invalid/db.tar.zst?checksum=sha256%3Aabc"}), encoding="utf-8")
        return 0
    if argv[:2] == ["db", "import"]:
        home.mkdir(parents=True, exist_ok=True)
        status.write_text(Path(argv[2]).read_text(encoding="utf-8"), encoding="utf-8")
        return 0
    sbom = Path(argv[0].split(":", 1)[1])
    out = Path(argv[argv.index("--file") + 1])
    if os.environ.get("FAKE_GRYPE_GARBAGE"):
        out.write_text('{"matches": [{"vulnerability": "not an object", "artifact": 5}', encoding="utf-8")
        return 0
    document = json.loads(sbom.read_text(encoding="utf-8"))
    names = {(c.get("name"), c.get("version")) for c in document.get("components") or []}
    names |= {(p.get("name"), p.get("versionInfo")) for p in document.get("packages") or []}
    matches = []
    table = {("pyyaml", "5.3"): ("GHSA-8q59-q68h-6hv4", "Critical", "exact-direct-match", "CVE-2020-14343"),
             ("zlib", "1.2.11"): ("CVE-2018-25032", "High", "cpe-match", None),
             ("esp-idf", "4.4.0"): ("CVE-2021-28139", "Medium", "cpe-match", None)}
    for (name, version), (vid, severity, kind, related) in table.items():
        if (name, version) in names:
            matches.append({"vulnerability": {"id": vid, "severity": severity, "urls": [f"https://example.invalid/{vid}"], "fix": {"state": "fixed", "versions": ["9.9"]},
                                              "dataSource": "fake", "namespace": "fake", "cvss": []},
                            "relatedVulnerabilities": [{"id": related, "urls": []}] if related else [],
                            "matchDetails": [{"type": kind, "searchedBy": {"package": name}}],
                            "artifact": {"name": name, "version": version, "type": "library", "purl": None, "cpes": []}})
    out.write_text(json.dumps({"matches": matches}), encoding="utf-8")
    return 0


def main(argv: list[str]) -> int:
    tool, rest = argv[0], argv[1:]
    log(tool, rest)
    return syft(rest) if tool == "syft" else grype(rest)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
