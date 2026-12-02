"""login, download, start and stop on a declared codesys-runtime lab target (spec REQ-DATA-8443e166 section 7).

Each is its own call, rule and approval. All four name a passing build (`--build DIR`): its saved project copy, boot
application and boot application CRC must still have the SHA-256 build.json recorded; the copy is copied again into
this run folder and only that copy is opened. The script finds the target through the named gateway, checks the
scanned device name and type, and compares the runtime's boot application CRC with the build's; start needs them to
match and never downloads. A device user comes from VERA's credential store on stdin (`--credential REF`) and reaches
CODESYS only in its environment.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import sys
from pathlib import Path
from typing import Any

from . import engine, workspace
from .discovery import Environment
from .lifecycle import Lifecycle
from .registry import Target
from .report import Ended, Refused, refused, sha256_file

ACTING = ("download", "start", "stop", "test")
LINE_LIMIT = 64 * 1024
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
        or not isinstance(boot.get("crc"), dict)
        or not isinstance(boot["crc"].get("path"), str)
        or not all(isinstance(value, str) and len(value) == 64 and set(value) <= HEX for value in (record.get("projectSha256"), boot.get("sha256"), boot["crc"].get("sha256")))
    ):
        raise refused("build-invalid", f"{raw[:120]}/build.json is not a codesys-build record.")
    paths = {}
    for key, relative in (("project", record["project"]), ("boot", boot["path"]), ("crc", boot["crc"]["path"])):
        candidate = Path(os.path.realpath(folder / relative))
        if not workspace.inside(folder, candidate) or not candidate.is_file():
            raise refused("build-invalid", f"build.json names {relative[:120]}, which is not a file inside the build folder.")
        paths[key] = candidate
    if sha256_file(paths["project"]) != record["projectSha256"] or sha256_file(paths["boot"]) != boot["sha256"] or sha256_file(paths["crc"]) != boot["crc"]["sha256"]:
        raise refused("build-changed", "The built project copy or boot application changed after the build; build again before going online.")
    return {"folder": folder, "record": record, "project": paths["project"], "identity": boot["sha256"], "crc": paths["crc"].read_bytes().hex()}


def credential(ref: str | None) -> dict[str, str]:
    """The device user VERA hands an approved run on stdin for `--credential REF` (spec REQ-DATA-96d18686 section 1)."""
    if ref is None:
        return {}
    missing = refused("credential-missing", f"No stored device user {ref} reached codesys-tool: VERA hands it only to an approved run, from the codesys plugin's Configuration on the Plugins page or VERA_CODESYS_USERNAME_<REF>/VERA_CODESYS_PASSWORD_<REF> for the CLI.")
    try:
        raw = sys.stdin.buffer.readline(LINE_LIMIT + 1) if sys.stdin is not None else b""
    except (OSError, ValueError):
        raw = b""
    if not raw or len(raw) > LINE_LIMIT:
        raise missing
    try:
        document = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise missing from None
    if isinstance(document, dict) and document.get("scope") == "codesys" and document.get("ref") != ref:
        raise refused("credential-mismatch", f"The device user on stdin is not {ref}.")
    if (
        not isinstance(document, dict)
        or document.get("format") != 1
        or document.get("scope") != "codesys"
        or not isinstance(document.get("username"), str)
        or not document["username"]
        or not isinstance(document.get("password"), str)
        or not document["password"]
    ):
        raise missing
    return {"VERA_CODESYS_DEVICE_USER": document["username"], "VERA_CODESYS_DEVICE_PASSWORD": document["password"]}


def run(environment: Environment, cwd: Path, folder: Path, target: Target, registry_sha: str, built: dict[str, Any], args: Any, document: dict[str, Any], lifecycle: Lifecycle, extra: dict[str, Any] | None = None) -> dict[str, Any]:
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
        "bootCrc": built["crc"],
    }
    if args.credential:
        document["credential"] = {"ref": args.credential}
    request = {"operation": operation, "project": str(copy), "target": target.request(), "expectedCrc": built["crc"], "crcFile": str(folder / ".work" / "runtime.crc"), **(extra or {})}
    application = built["record"].get("application")
    if application is not None:
        if not isinstance(application, str) or not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,63}", application):
            raise refused("build-invalid", "build.json names an application that is not an IEC identifier.")
        request["application"] = application
    secrets = credential(args.credential)
    acting = operation in ACTING
    lifecycle.report("acting", "pending" if acting else None)
    try:
        response = engine.run(environment, folder, request, args.timeout, lifecycle, secrets)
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
        # The script reports whether it got as far as connecting; before that the runtime was not touched.
        lifecycle.physical = "unchanged" if response.get("reachedRuntime") is False else "unknown"
    engine.outcome(response)
    runtime = document.get("runtime") or {}
    if operation == "download" and not runtime.get("matchesBuild"):
        lifecycle.physical = "unknown"
        raise Ended("fail", "identity-mismatch", "After the download the runtime's boot application CRC does not match the build's.")
    if acting:
        lifecycle.report("acting", "confirmed")
    return response
