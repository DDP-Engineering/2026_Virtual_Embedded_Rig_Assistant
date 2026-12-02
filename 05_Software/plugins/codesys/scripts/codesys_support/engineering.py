"""inspect, import, export and build on a copy of a CODESYS project (spec REQ-DATA-8443e166 sections 4 and 5).

The user's project file is copied into the run folder and only the copy is opened, so CODESYS's compile information
and lock files never land beside the user's project. A build never logs in, downloads or starts anything.
"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any

from . import engine, plcopen, workspace
from .discovery import Environment
from .lifecycle import Lifecycle
from .report import Ended, refused, sha256_file, write_json

PROJECT_LIMIT = 512 * 1024 * 1024


def project_file(cwd: Path, spelled: Path, raw: str) -> Path:
    try:
        path = workspace.regular_file(cwd, raw, "--project", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    if path.suffix.lower() != ".project":
        raise refused("project-format", "--project names a CODESYS project file ending in .project.")
    if path.stat().st_size > PROJECT_LIMIT:
        raise refused("project-format", "--project is larger than 512 MiB.")
    return path


def read_xml(cwd: Path, spelled: Path, raw: str) -> dict[str, Any]:
    """The import file's names and unmapped entries, read before anything else exists."""
    try:
        path = workspace.regular_file(cwd, raw, "--xml", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    shown = workspace.relative(cwd, path)
    if path.stat().st_size > plcopen.XML_LIMIT:
        raise refused("xml-format", f"{shown} is larger than {plcopen.XML_LIMIT} bytes.")
    raw_bytes = path.read_bytes()
    root = plcopen.parse(raw_bytes, shown)
    names, unmapped = plcopen.import_names(root, shown)
    adapted_bytes, adapted = plcopen.for_codesys(root)
    taken = set(names)
    for name in adapted["globalVars"]:
        if name in taken:
            raise refused("xml-format", f"{shown} names {name} as a global variable list and as a POU or data type.")
        names.append(name)
    return {"path": path, "shown": shown, "names": names, "unmapped": unmapped, "sha256": sha256_file(path), "bytes": adapted_bytes, "adapted": adapted}


def copy_project(cwd: Path, source: Path, folder: Path, document: dict[str, Any]) -> Path:
    copies = folder / "project"
    copies.mkdir()
    copy = copies / source.name
    shutil.copyfile(source, copy)
    document["project"] = {"path": workspace.relative(cwd, source), "sha256": sha256_file(source), "copy": workspace.relative(cwd, copy)}
    return copy


def inspect(environment: Environment, cwd: Path, folder: Path, copy: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    response = engine.run(environment, folder, {"operation": "inspect", "project": str(copy)}, args.timeout, lifecycle)
    engine.outcome(response)
    document["objects"] = response.get("objects") or []
    document["devices"] = response.get("devices") or []
    document["libraries"] = response.get("libraries") or []
    document["applications"] = response.get("applications") or []
    document["activeApplication"] = response.get("active")
    for device in document["devices"]:
        if not device.get("available"):
            document["warnings"].append(
                {"code": "device-description-missing", "message": f"The device description of {device.get('path')} ({device.get('type')}, {device.get('id')}, {device.get('version')}) is not installed; build refuses this project."}
            )


def _key(item: dict[str, Any]) -> tuple[str, str]:
    return (str(item.get("path")), str(item.get("name")))


def do_import(environment: Environment, cwd: Path, folder: Path, copy: Path, xml: dict[str, Any], args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    document["xml"] = {"path": xml["shown"], "sha256": xml["sha256"], "names": xml["names"]}
    document["unmapped"] = xml["unmapped"]
    source = folder / "import.xml"
    if xml["bytes"] is None:
        shutil.copyfile(xml["path"], source)
    else:
        # CODESYS's form of the file's configuration (plcopen.for_codesys); the run folder keeps what was sent.
        source.write_bytes(xml["bytes"])
        adapted = xml["adapted"]
        document["xml"]["adapted"] = {"sha256": sha256_file(source), **adapted}
        for task in adapted["tasks"]:
            programs = ", ".join(f"{item['name']} ({item['typeName']})" for item in task["programs"]) or "no program"
            document["warnings"].append(
                {
                    "code": "task-not-imported",
                    "message": f"CODESYS keeps tasks in the application's Task Configuration; set up task {task['name']} "
                    f"(interval {task['interval'] or 'none'}, priority {task['priority'] or 'none'}) calling {programs} there.",
                }
            )
        for item in adapted["notImported"]:
            document["warnings"].append({"code": "configuration-not-imported", "message": f"{item} of the PLCopen configuration has no CODESYS form and was not imported."})
    request = {"operation": "import", "project": str(copy), "xml": str(source), "names": xml["names"], "replace": bool(args.replace)}
    response = engine.run(environment, folder, request, args.timeout, lifecycle)
    if response.get("code") == "import-conflict":
        document["conflicts"] = response.get("conflicts") or []
    engine.outcome(response)
    before, after = response.get("before") or [], response.get("after") or []
    remaining = {_key(item) for item in after}
    lost = [f"{item.get('path')}/{item.get('name')}".lstrip("/") for item in before if _key(item) not in remaining]
    for key in ("imported", "replaced", "skipped"):
        document[key] = response.get("added" if key == "imported" else key) or []
    document["preserved"] = len(before) - len(lost)
    document["lost"] = lost
    document["objects"] = after
    document["warnings"].extend({"code": "codesys-warning", "message": str(text)[:500]} for text in response.get("warnings") or [])
    if response.get("errors"):
        document["errors"].extend({"code": "codesys-error", "message": str(text)[:500]} for text in response["errors"])
    document["projectCopySha256"] = sha256_file(copy)
    if lost:
        raise Ended("fail", "object-lost", f"These objects existed before the import and are missing afterwards: {', '.join(lost[:20])}. The user's project was not touched.")
    if response.get("errors"):
        raise Ended("fail", "import-errors", "CODESYS reported errors during the import.")


def export(environment: Environment, cwd: Path, folder: Path, copy: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    output = folder / "export.xml"
    response = engine.run(environment, folder, {"operation": "export", "project": str(copy), "output": str(output)}, args.timeout, lifecycle)
    engine.outcome(response)
    if not output.is_file():
        raise Ended("fail", "export-missing", "CODESYS reported success but wrote no export.xml.")
    shown = workspace.relative(cwd, output)
    exported = plcopen.exported_names(plcopen.parse(output.read_bytes(), shown))
    objects = response.get("objects") or []
    expected = [item for item in objects if item.get("kind") in ("pou", "dut", "gvl")]
    document["exportPath"] = shown
    document["exportSha256"] = sha256_file(output)
    document["exported"] = sorted(str(item.get("name")) for item in expected if item.get("name") in exported)
    document["notExported"] = sorted(f"{item.get('path')}/{item.get('name')}".lstrip("/") for item in expected if item.get("name") not in exported)
    if document["notExported"]:
        document["warnings"].append({"code": "not-exported", "message": f"{len(document['notExported'])} object(s) are not in export.xml; they stay in the project and are listed in notExported."})


def build(environment: Environment, cwd: Path, folder: Path, copy: Path, args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    out = folder / "build"
    out.mkdir()
    boot = out / "application.app"
    request: dict[str, Any] = {"operation": "build", "project": str(copy), "bootApplication": str(boot)}
    if args.application:
        request["application"] = args.application
    response = engine.run(environment, folder, request, args.timeout, lifecycle)
    diagnostics = response.get("diagnostics") or []
    document["diagnostics"] = diagnostics
    document["diagnosticCounts"] = {level: sum(1 for item in diagnostics if item.get("severity") == level) for level in ("error", "warning", "info")}
    document["application"] = response.get("application")
    engine.outcome(response)
    crc_file = boot.with_suffix(".crc")
    if not boot.is_file() or not crc_file.is_file():
        raise Ended("fail", "boot-application-missing", "CODESYS reported success but created no boot application with its .crc.")
    crc = {"path": workspace.relative(folder, crc_file), "sha256": sha256_file(crc_file)}
    record = {
        "format": 1,
        "kind": "codesys-build",
        "application": response.get("application"),
        "project": workspace.relative(folder, copy),
        "projectSha256": sha256_file(copy),
        "bootApplication": {"path": workspace.relative(folder, boot), "sha256": sha256_file(boot), "crc": crc},
        "environment": document["environment"],
        "diagnosticCounts": document["diagnosticCounts"],
        "statement": "Built only: not downloaded, not started, not tested, not safety-validated.",
    }
    write_json(folder / "build.json", record)
    document["buildRecord"] = workspace.relative(cwd, folder / "build.json")
    document["bootApplication"] = {"path": workspace.relative(cwd, boot), "sha256": record["bootApplication"]["sha256"]}
    document["projectCopySha256"] = record["projectSha256"]
