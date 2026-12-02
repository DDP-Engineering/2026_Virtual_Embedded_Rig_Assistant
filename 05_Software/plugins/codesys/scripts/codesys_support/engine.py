"""One CODESYS launch with the fixed adapter script (spec REQ-DATA-8443e166 sections 3 and 8).

The packaged script must have the pinned SHA-256; its copy and the JSON request go into `<run>/.work/`. CODESYS starts
once with `--profile`, `--noUI` and `--runscript` only, stdin closed and its output in `codesys.log`. A stop request
or the deadline kills the whole process tree; nothing is ever started again in the same call.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import signal
import subprocess
import time
from pathlib import Path
from typing import Any

from . import SCRIPT, SCRIPT_SHA256
from .discovery import Environment, folder_environment
from .lifecycle import Lifecycle
from .report import Ended, refused

POLL = 0.1
LOG_LIMIT = 64 * 1024
RESPONSE_LIMIT = 16 * 1024 * 1024
KILL_WAIT = 20


class Interrupted(BaseException):
    """SIGTERM on Linux: the engine kills CODESYS, then the run ends incomplete."""


def script_path() -> Path:
    return Path(__file__).resolve().parent.parent / "codesys_scripts" / SCRIPT


def script_sha256() -> str:
    return hashlib.sha256(script_path().read_bytes()).hexdigest()


def check_script() -> str:
    """The script's SHA-256 when it is the shipped one; refused script-modified otherwise (before any process)."""
    try:
        digest = script_sha256()
    except OSError as error:
        raise refused("script-modified", f"The adapter script cannot be read: {error.strerror or error}.") from error
    if digest != SCRIPT_SHA256:
        raise refused("script-modified", "The adapter script differs from the one this plugin version ships; reinstall the plugin.")
    return digest


def _kill_tree(process: subprocess.Popen[Any]) -> None:
    if process.poll() is not None:
        return
    if os.name == "nt":
        root = os.environ.get("SystemRoot", r"C:\Windows")
        try:
            subprocess.run(
                [os.path.join(root, "System32", "taskkill.exe"), "/T", "/F", "/PID", str(process.pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=KILL_WAIT,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
        except (OSError, subprocess.SubprocessError):
            process.kill()
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except OSError:
            process.kill()
    try:
        process.wait(timeout=KILL_WAIT)
    except subprocess.TimeoutExpired:
        pass


def _trim_log(path: Path) -> None:
    try:
        size = path.stat().st_size
        if size > LOG_LIMIT:
            with path.open("rb") as handle:
                handle.seek(size - LOG_LIMIT)
                tail = handle.read()
            path.write_bytes(b"[codesys-tool: earlier output cut]\n" + tail)
    except OSError:
        pass


INCOMPLETE = ("incomplete deferred plug-in installations", "is required by the current version profile, but has not been installed")


def _incomplete(log: Path) -> bool:
    """Whether CODESYS refused to start because its installation is unfinished (wording of CODESYS 3.5.22.50)."""
    try:
        text = log.read_bytes()[-LOG_LIMIT:].decode("utf-8", "replace").lower()
    except OSError:
        return False
    return any(marker.lower() in text for marker in INCOMPLETE)


def run(environment: Environment, folder: Path, request: dict[str, Any], timeout: float, lifecycle: Lifecycle, secrets: dict[str, str] | None = None) -> dict[str, Any]:
    """Runs the operation in `request` once and returns the script's response document."""
    work = folder / ".work"
    work.mkdir()
    try:
        return _launch(environment, folder, work, request, timeout, lifecycle, secrets or {})
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _launch(environment: Environment, folder: Path, work: Path, request: dict[str, Any], timeout: float, lifecycle: Lifecycle, secrets: dict[str, str]) -> dict[str, Any]:
    script = work / SCRIPT
    shutil.copyfile(script_path(), script)
    if hashlib.sha256(script.read_bytes()).hexdigest() != SCRIPT_SHA256:
        raise refused("script-modified", "The copy of the adapter script differs from the shipped one.")
    response = work / "response.json"
    request_path = work / "request.json"
    request_path.write_text(
        json.dumps({"format": 1, "kind": "vera-codesys-request", **request, "response": str(response)}, indent=1),
        encoding="utf-8",
        newline="\n",
    )
    argv = [str(environment.install.executable), f"--profile={environment.profile}", "--noUI", f"--runscript={script}"]
    # CODESYS reads its own command line and takes a quoted value after the equals sign (--profile="<name>"), not a
    # whole argument in quotes; profile names and Windows paths hold no quotation mark.
    command: str | list[str] = argv
    if os.name == "nt":
        command = f'"{argv[0]}" --profile="{environment.profile}" --noUI --runscript="{script}"'
    # VERA's runner passes a reduced environment; CODESYS finds its device and library repositories through the
    # Windows folder variables, so those absent are restored from the known folders.
    env = {**os.environ}
    present = {name.upper() for name in env}
    env.update({name: value for name, value in folder_environment().items() if name.upper() not in present})
    for name in [name for name in env if name.upper() in ("VERA_CODESYS_DEVICE_USER", "VERA_CODESYS_DEVICE_PASSWORD")]:
        del env[name]
    env["VERA_CODESYS_REQUEST"] = str(request_path)
    # The device user reaches CODESYS only in this child's environment: never in the request file, argv, log or result.
    env.update(secrets)
    log = folder / "codesys.log"
    ended: Ended | None = None
    with log.open("wb") as output:
        options: dict[str, Any] = {"creationflags": getattr(subprocess, "CREATE_NO_WINDOW", 0)} if os.name == "nt" else {"start_new_session": True}
        try:
            process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT, cwd=str(work), env=env, **options)
        except OSError as error:
            raise Ended("error", "codesys-start", f"CODESYS could not be started: {error.strerror or error}.") from error
        deadline = time.monotonic() + timeout
        try:
            while process.poll() is None:
                if lifecycle.stop_requested():
                    _kill_tree(process)
                    ended = Ended("incomplete", "stopped", "VERA asked to stop; CODESYS and its child processes were ended. Nothing is started again.")
                    break
                if time.monotonic() >= deadline:
                    _kill_tree(process)
                    hint = " A first connection to a runtime waits on its certificate and device user: connect once in the CODESYS GUI, trust the certificate and create the device user." if request["operation"] in ("login", "download", "start", "stop", "test") else ""
                    ended = Ended("incomplete", "timeout", f"CODESYS did not finish within {int(timeout)} s; it and its child processes were ended. Nothing is started again.{hint}")
                    break
                time.sleep(POLL)
        except BaseException:
            _kill_tree(process)
            raise
    _trim_log(log)
    if ended is not None:
        raise ended
    try:
        if response.stat().st_size > RESPONSE_LIMIT:
            raise Ended("error", "script-no-response", "The adapter script's response is larger than 16 MiB.")
        document = json.loads(response.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        if _incomplete(log):
            raise refused(
                "installation-incomplete",
                "CODESYS did not start the script: its installation is incomplete (deferred plug-in installations, or plug-ins the profile requires are missing). Start CODESYS once as administrator, or repair it with the CODESYS Installer; see codesys.log.",
            ) from error
        raise Ended("error", "script-no-response", f"CODESYS exited with code {process.returncode} without a response from the adapter script; see codesys.log.") from error
    if not isinstance(document, dict) or document.get("kind") != "vera-codesys-response" or document.get("operation") != request["operation"]:
        raise Ended("error", "script-no-response", "The adapter script's response is not a vera-codesys-response for this operation.")
    return document


def outcome(response: dict[str, Any]) -> None:
    """Raises the refusal or end a response reports; returns for `ok`."""
    status = response.get("status")
    code = str(response.get("code") or "script-error")[:64]
    message = str(response.get("message") or "")[:1000]
    if status == "ok":
        return
    if status == "refused":
        raise refused(code, message)
    if code == "runtime-unavailable":
        raise Ended("incomplete", code, message)
    if code == "script-error":
        raise Ended("error", code, message)
    raise Ended("fail", code, message)
