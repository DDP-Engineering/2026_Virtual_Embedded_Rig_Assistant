"""login, download, start and stop on a declared codesys-runtime lab target (spec REQ-DATA-8443e166 section 7).

Each is its own call, rule and approval. All four name a passing build (`--build DIR`): its saved project copy and boot
application must still have the SHA-256 build.json recorded; the copy is copied again into this run folder and only
that copy is opened. The script checks the device name before logging in; start needs the runtime to hold exactly the
build's application and never downloads.
"""

from __future__ import annotations

import json
import os
import re
import shutil
from pathlib import Path
from typing import Any

from . import engine, workspace
from .discovery import Environment
from .lifecycle import Lifecycle
from .registry import Target
from .report import Ended, Refused, refused, sha256_file

ACTING = ("download", "start", "stop")
HEX = set("0123456789abcdef")


def build_record(cwd: Path, spelled: Path, raw: str) -> dict[str, Any]:
    """The build folder's record with absolute paths, or refused build-invalid / build-changed."""
    try:
        folder = workspace.confined(cwd, raw, "--build", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    record_path = folder / "build.json"
    try:
        if not folder.is_dir() or not record_path.is_file() or record_path.stat().st_size > 1024 * 1024:
            raise refused("build-invalid", f"--build {raw[:120]} is not a passing codesys-tool build folder (no build.json).")
        record = json.loads(record_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as error:
        raise refused("build-invalid", f"{raw[:120]}/build.json cannot be read.") from error
    boot = record.get("bootApplication") if isinstance(record, dict) else None
    if (
        not isinstance(record, dict)
        or record.get("format") != 1
        or record.get("kind") != "codesys-build"
        or not isinstance(record.get("project"), str)
        or not isinstance(boot, dict)
        or not isinstance(boot.get("path"), str)
        or not all(isinstance(value, str) and len(value) == 64 and set(value) <= HEX for value in (record.get("projectSha256"), boot.get("sha256")))
    ):
        raise refused("build-invalid", f"{raw[:120]}/build.json is not a codesys-build record.")
    paths = {}
    for key, relative in (("project", record["project"]), ("boot", boot["path"])):
        candidate = Path(os.path.realpath(folder / relative))
        if not workspace.inside(folder, candidate) or not candidate.is_file():
            raise refused("build-invalid", f"build.json names {relative[:120]}, which is not a file inside the build folder.")
        paths[key] = candidate
    if sha256_file(paths["project"]) != record["projectSha256"] or sha256_file(paths["boot"]) != boot["sha256"]:
        raise refused("build-changed", "The built project copy or boot application changed after the build; build again before going online.")
    return {"folder": folder, "record": record, "project": paths["project"], "identity": boot["sha256"]}


def run(environment: Environment, cwd: Path, folder: Path, target: Target, registry_sha: str, built: dict[str, Any], args: Any, document: dict[str, Any], lifecycle: Lifecycle) -> None:
    operation = args.operation
    copies = folder / "project"
    copies.mkdir()
    copy = copies / built["project"].name
    shutil.copyfile(built["project"], copy)
    document["target"] = target.summary(registry_sha)
    document["build"] = {
        "path": workspace.relative(cwd, built["folder"]),
        "application": built["record"].get("application"),
        "projectSha256": built["record"]["projectSha256"],
        "bootApplicationSha256": built["identity"],
    }
    request = {"operation": operation, "project": str(copy), "target": target.request(), "expectedIdentity": built["identity"]}
    application = built["record"].get("application")
    if application is not None:
        if not isinstance(application, str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", application):
            raise refused("build-invalid", "build.json names an application that is not an IEC identifier.")
        request["application"] = application
    acting = operation in ACTING
    lifecycle.report("acting", "pending" if acting else None)
    try:
        response = engine.run(environment, folder, request, args.timeout, lifecycle)
    except Refused:
        # Refused before the script ran (installation-incomplete, a changed script copy): nothing reached the runtime.
        lifecycle.physical = "unchanged"
        raise
    except BaseException:
        if acting:
            lifecycle.physical = "unknown"
        raise
    if isinstance(response.get("runtime"), dict):
        document["runtime"] = response["runtime"]
    if response.get("deviceName") is not None:
        document["reportedDeviceName"] = response["deviceName"]
    status = response.get("status")
    if status == "refused":
        # The script refuses before any effect on the runtime.
        lifecycle.physical = "unchanged"
    elif status != "ok" and acting:
        lifecycle.physical = "unknown"
    engine.outcome(response)
    runtime = document.get("runtime") or {}
    if operation == "download" and runtime.get("applicationIdentity") != built["identity"]:
        lifecycle.physical = "unknown"
        raise Ended("fail", "identity-mismatch", "After the download the runtime does not report the build's application identity.")
    if acting:
        lifecycle.report("acting", "confirmed")
