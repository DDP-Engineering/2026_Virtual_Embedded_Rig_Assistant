"""The open FreeCAD window: asks the VERA Link add-on over the local pipe that it opens."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import secrets
import shutil
import socket
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from . import engine, installation, report, workspace
from .request import Problem, Refused

FORMAT = 1
ANSWER_LIMIT = 4 * 1024 * 1024
SECONDS = {"status": 5.0, "selection": 15.0, "picture": 60.0, "snapshot": 120.0}
PICTURE = (1024, 768)


def _pipes() -> list[tuple[int, str]]:
    if sys.platform == "win32":
        base, prefix = "\\\\.\\pipe\\", "vera-freecad-"
    else:
        runtime = f"/run/user/{os.getuid()}"
        base, prefix = f"{runtime if os.path.isdir(runtime) else tempfile.gettempdir()}/", f"vera-freecad-{os.getuid()}-"
    if os.environ.get("VERA_TEST") == "1" and os.environ.get("VERA_FREECAD_TEST_WINDOWS"):
        prefix = os.environ["VERA_FREECAD_TEST_WINDOWS"]
    names = [name for name in os.listdir(base) if name.startswith(prefix) and name[len(prefix):].isdigit()]
    return sorted((int(name[len(prefix):]), base + name) for name in names)


def _exchange(name: str, line: bytes) -> bytes:
    received = b""
    if sys.platform == "win32":
        with open(name, "r+b", buffering=0) as pipe:
            pipe.write(line)
            while not received.endswith(b"\n") and len(received) <= ANSWER_LIMIT:
                part = pipe.read(65536)
                if not part:
                    break
                received += part
        return received
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as pipe:
        pipe.connect(name)
        pipe.sendall(line)
        while not received.endswith(b"\n") and len(received) <= ANSWER_LIMIT:
            part = pipe.recv(65536)
            if not part:
                break
            received += part
    return received


def ask(name: str, request: str, seconds: float | None = None, **values: Any) -> dict[str, Any]:
    """One request to one window. The answer has `ok` and `result`, or `code` and `message`."""
    limit = seconds or SECONDS[request]
    line = json.dumps({"format": FORMAT, "addon": installation.digest(), "request": request, "until": time.time() + limit, **values}).encode() + b"\n"
    got: dict[str, Any] = {}

    def exchange() -> None:
        try:
            got["line"] = _exchange(name, line)
        except OSError as error:
            got["error"] = error

    thread = threading.Thread(target=exchange, daemon=True)
    thread.start()
    thread.join(limit)
    if thread.is_alive():
        return {"ok": False, "code": "busy", "message": f"FreeCAD did not answer within {limit:g} s: it is computing, or a dialog blocks it"}
    if "error" in got:
        return {"ok": False, "code": "closed", "message": f"the connection to FreeCAD ended: {got['error']}",
                "gone": isinstance(got["error"], (FileNotFoundError, ConnectionRefusedError, PermissionError))}  # closed meanwhile, or of another user
    try:
        answer = json.loads(got["line"])
        if answer["format"] != FORMAT or not isinstance(answer["ok"], bool):
            raise ValueError(answer["format"])
        return answer
    except (ValueError, KeyError, TypeError):
        return {"ok": False, "code": "closed" if not got["line"] else "message", "message": "FreeCAD gave no complete answer"}


def windows() -> list[dict[str, Any]]:
    """Every open window, when the add-on runs in at least one; a window that gave no answer has `code` and `message`."""
    out: list[dict[str, Any]] = []
    for pid, name in _pipes():
        answer = ask(name, "status")
        if answer["ok"]:
            out.append({"pid": pid, "pipe": name, **answer["result"]})
        elif answer["code"] == "addon-version":
            out.append({"pid": pid, "code": "addon-version", "message": f"This window runs another version of VERA Link. Run freecad-tool link install when the user agrees. {installation.RESTART}"})
        elif not answer.get("gone"):
            out.append({"pid": pid, "code": answer["code"], "message": answer["message"]})
    seen = {window["pid"] for window in out}
    for pid, program in installation.running().items() if out else ():
        if pid not in seen:
            why = installation.reason({pid: program})
            out.append({"pid": pid, "code": why.code, "message": why.message})
    return out


def _known_as(document: dict[str, Any], wanted: str, path: str) -> bool:
    if document["path"] and os.path.normcase(os.path.realpath(document["path"])) == path:
        return True
    return wanted in (document["name"], document["label"])


def _window(cwd: Path, wanted: str | None) -> tuple[dict[str, Any], str | None]:
    """The window that has the wanted document, or the only one, and how the add-on finds the document."""
    found = windows()
    if not found:
        raise Refused([installation.reason()])
    able = [window for window in found if "pipe" in window]
    silent = [Problem(window["code"], "", f"FreeCAD window {window['pid']}: {window['message']}") for window in found if "pipe" not in window]
    if wanted is None:
        if len(found) > 1:
            shown = [d["path"] or d["name"] for window in able for d in window["documents"]]
            raise Refused([Problem("several-windows", "--document", f"{len(found)} FreeCAD windows are open; name the document with --document: {'; '.join(shown) or 'none is open'}"), *silent])
        if silent:
            raise Refused(silent)
        return able[0], None
    path = os.path.normcase(os.path.realpath(os.path.join(cwd, wanted)))
    having = [(window, document) for window in able for document in window["documents"] if _known_as(document, wanted, path)]
    if silent and not having:
        raise Refused(silent)
    if len(having) != 1:
        raise Refused([Problem("no-document", "--document", f"{'Several documents are' if having else 'No document is'} open as '{wanted[:120]}'; live status lists them.")])
    window, document = having[0]
    return window, document["path"] or document["name"]


def _result(answer: dict[str, Any]) -> dict[str, Any]:
    if not answer["ok"]:
        raise Refused([Problem(answer["code"], "", f"FreeCAD: {answer['message']}.")])
    return answer["result"]


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _published(args: argparse.Namespace, cwd: Path, spelled: Path, head: dict[str, Any], window: dict[str, Any], document: str | None) -> dict[str, Any]:
    """Lets the add-on write into a staging folder that becomes the run folder."""
    try:
        results = workspace.results_directory(cwd, args.results_dir, spelled)
    except workspace.PathRefused as error:
        raise Refused([Problem("path", "--results-dir", str(error))]) from error
    final = results / head["runId"]
    if final.exists():
        raise Refused([Problem("output", "--run-id", f"The run folder '{workspace.relative(cwd, final)}' already exists; runs are never overwritten.")])
    staging = results / f".staging-{head['runId']}-{secrets.token_hex(3)}"
    out = staging / "run"
    out.mkdir(parents=True)
    try:
        result = {**head, "verdict": "not-evaluated", "engine": {"program": "freecad", "version": window["freecad"], "mode": "open window"}}
        if args.what == "picture":
            (out / "views").mkdir()
            size = {"width": PICTURE[0], "height": PICTURE[1]}
            found = _result(ask(window["pipe"], "picture", document=document, path=str(out / "views" / "window.png"), **size))
            result.update(document=found["document"], pictures=[{"path": "views/window.png", "shows": "what the user sees in FreeCAD"}])
            wanted = [out / "views" / "window.png"]
        else:
            found = _result(ask(window["pipe"], "snapshot", document=document, folder=str(out / "snapshot")))
            wanted = [out / "snapshot" / file["path"] for file in found["files"]]
            files = [{**file, "path": f"snapshot/{file['path']}", "sha256": _sha256(path)} for file, path in zip(found["files"], wanted) if path.is_file()]
            result.update(document=found["document"], editing=found["editing"], snapshot={"model": files[0]["path"], "files": files} if files else None)
        if any(not path.is_file() for path in wanted):
            raise engine.Failed("output", "FreeCAD answered, but did not write the file.")
        result["files"] = report.file_list(out)
        (out / "report.md").write_bytes(report.markdown(result).encode("utf-8"))
        (out / "result.json").write_bytes(report.json_bytes(result))
        os.replace(out, final)
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    shown = workspace.relative(cwd, final)
    summary = {**result, "folder": shown, "files": [file["path"] for file in result["files"]]}
    if args.what == "snapshot":
        summary["model"] = f"{shown}/{result['snapshot']['model']}"
        del summary["snapshot"]
    return summary


def main(args: argparse.Namespace, cwd: Path, spelled: Path, head: dict[str, Any]) -> int:
    try:
        if args.operation == "link":
            report.emit({**head, **(installation.install() if args.what == "install" else installation.remove())})
            return 0
        if args.what == "status":
            found = [{key: value for key, value in window.items() if key != "pipe"} for window in windows()]
            report.emit({**head, "connected": any("documents" in window for window in found),
                         **({"windows": found} if found else {"reason": installation.reason().json()})})
            return 0
        window, document = _window(cwd, args.document)
        if args.what == "selection":
            report.emit({**head, "pid": window["pid"], "units": "mm", **_result(ask(window["pipe"], "selection", document=document))})
        else:
            report.emit(_published(args, cwd, spelled, {**head, "finishedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, window, document))
        return 0
    except Refused as error:
        report.emit({**head, "status": "refused", "errors": [problem.json() for problem in error.problems[:40]]})
        return 2
    except (engine.Failed, OSError) as error:
        report.emit({**head, "status": "failed", "errors": [Problem(getattr(error, "code", "output"), "", str(error)[:600]).json()]})
        return 3
