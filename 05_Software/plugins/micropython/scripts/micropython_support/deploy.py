"""deploy-file and deploy-files: a verified temporary copy that replaces each target (spec REQ-DATA-cb0ccbea).

REQ-FUNC-9dc200c3 (temporary copy, device hash, probed replace), REQ-REL-af9aefa3 (expected or concurrent change),
REQ-REL-1499a74b (space), REQ-REL-8d35cfbd (incomplete result while writing; loss reported by the session).
"""

from __future__ import annotations

import copy
import hashlib
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable

from . import remote, report
from .device import CHUNK_WRITE, BoardError, BoardOSError, Session
from .report import Ended, Refused, problem


def _incomplete(folder: Path, document: dict[str, Any], phase: str, target: str) -> None:
    """The document a killed helper leaves behind: how far the deploy came and what the target holds."""
    document["phase"] = phase
    snapshot = copy.deepcopy(document)
    snapshot.update({"status": "incomplete", "target": target})
    report.write(folder, snapshot)


def _remove(session: Session, path: str) -> None:
    try:
        session.run("import os\nos.remove(%r)" % path)
    except (BoardOSError, BoardError):
        pass


def _hash(session: Session, path: str, data: bytes | None = None) -> tuple[str, bool]:
    """The file's SHA-256 and whether the board computed it (else the helper hashes a read-back copy)."""
    device = session.sha256(path)
    if device is not None:
        return device, True
    return hashlib.sha256(session.read(path) if data is None else data).hexdigest(), False


def run(
    session: Session,
    folder: Path,
    document: dict[str, Any],
    data: bytes,
    target: str,
    args: Any,
    snapshot: Callable[[str, str], None] | None = None,
) -> None:
    def incomplete(phase: str, state: str) -> None:
        if snapshot is None:
            _incomplete(folder, document, phase, state)
        else:
            document["phase"] = phase
            snapshot(phase, state)

    part = target + remote.PART
    wanted = hashlib.sha256(data).hexdigest()
    parent = remote.parent(target)
    # Every refusal comes before the first write (exit 2 means the file system was not touched).
    # 1. The parent folder: missing levels are refused, or created later with --mkdir.
    missing: list[str] = []
    existing = "/"
    walked = ""
    for segment in [piece for piece in parent.split("/") if piece]:
        walked += "/" + segment
        found = None if missing else session.stat(walked)
        if found is None:
            if not args.mkdir:
                raise Refused([problem("remote-missing", f"The folder {walked} does not exist on the board; add --mkdir to create it.")])
            missing.append(walked)
        elif not found[0]:
            raise Refused([problem("remote-path", f"{walked} is a file on the board, not a folder.")])
        else:
            existing = walked
    # 2. The current target and the caller's expectation.
    current = None if missing else session.stat(target)
    if current is not None and current[0]:
        raise Refused([problem("not-a-file", f"{target} is a folder on the board.")])
    before: dict[str, Any] = {"exists": current is not None}
    if current is not None:
        before["size"] = current[1]
        before["sha256"] = _hash(session, target)[0]
    document["before"] = before
    if args.expect_sha256 and before.get("sha256") != args.expect_sha256.lower():
        raise Refused([problem("conflict", f"{target} does not hold the expected bytes (expected sha256 {args.expect_sha256}).")])
    if args.expect_absent and before["exists"]:
        raise Refused([problem("conflict", f"{target} exists on the board; --expect-absent refused it.")])
    # 3. Space for the copy beside the target.
    space = session.statvfs(existing)
    if space is not None and space["free"] < len(data) + space["blockSize"]:
        raise Refused([problem("no-space", f"The board has {space['free']} bytes free; the copy needs {len(data)} plus one block.")], filesystem=space)
    # Writes start here: missing folders, then a part file left by an earlier deploy.
    for folder_path in missing:
        session.run("import os\nos.mkdir(%r)" % folder_path)
    if missing:
        document["created"] = missing
    if not missing and session.stat(part) is not None:
        _remove(session, part)
        document["warnings"].append(problem("stale-part-removed", f"Removed {part}, left by an earlier deploy that did not finish."))
    # 4. The transfer, with an incomplete result on disk while it runs.
    incomplete("transfer", "unchanged")
    try:
        session.run("f=open(%r,'wb')\nw=f.write" % part)
        for offset in range(0, len(data), CHUNK_WRITE):
            session.run("w(" + repr(data[offset : offset + CHUNK_WRITE]) + ")")
        session.run("f.close()")
    except BoardOSError as error:
        session.run("try:\n f.close()\nexcept Exception:\n pass")
        _remove(session, part)
        if error.errno == 28:
            raise Ended("fail", "no-space", f"The board ran out of space while {part} was written; the target is unchanged.") from error
        raise Ended("fail", "write-failed", f"The board refused the write: {str(error).strip().splitlines()[-1][:200]}") from error
    # 5. The board's hash of what arrived.
    written, on_board = _hash(session, part, None)
    document["deviceHash"] = on_board
    if written != wanted:
        _remove(session, part)
        raise Ended("fail", "hash-mismatch", f"{part} arrived with sha256 {written}, not {wanted}; the target is unchanged.")
    # 6. The target must still be what it was.
    now = session.stat(target)
    changed = (now is None) != (not before["exists"]) or (now is not None and _hash(session, target)[0] != before.get("sha256"))
    if changed:
        _remove(session, part)
        raise Ended("fail", "conflict", f"{target} changed on the board during the transfer; it was left as it is now.")
    # 7. Replace: rename, or remove then rename where the file system refuses to rename over a file.
    incomplete("replace", "unknown")
    try:
        session.run("import os\nos.rename(%r,%r)" % (part, target))
        document["mechanism"] = "rename"
    except BoardOSError as error:
        # Only EEXIST means the file system will not rename over a file; any other error leaves the target alone.
        if not before["exists"] or error.errno != 17:
            _remove(session, part)
            document.pop("phase", None)
            raise Ended("fail", "write-failed", f"The board refused to rename {part}: {str(error).strip().splitlines()[-1][:200]}; the target is unchanged.") from error
        session.run("import os\nos.remove(%r)" % target)
        session.run("import os\nos.rename(%r,%r)" % (part, target))
        document["mechanism"] = "remove-then-rename"
    document.pop("phase", None)
    # 8. Verify the target.
    final, _ = _hash(session, target)
    document["after"] = {"size": len(data), "sha256": final}
    document["verified"] = final == wanted
    if final != wanted:
        raise Ended("fail", "verify-failed", f"{target} holds sha256 {final} after the replace, not {wanted}.")


def board_hash(session: Session, target: str) -> str | None:
    """The SHA-256 of a board file, or None when it does not exist or is a folder."""
    found = session.stat(target)
    if found is None or found[0]:
        return None
    return _hash(session, target)[0]


def run_many(session: Session, folder: Path, document: dict[str, Any], items: list[dict[str, Any]]) -> None:
    """Writes several files, each through its own verified temporary copy; a file the board already holds with the
    same bytes is left alone. Every refusal comes before the first write; after it a refusal is a failure that
    names what was written (exit 2 keeps meaning the board was not touched)."""
    entries: list[dict[str, Any]] = []
    document["files"] = entries
    for item in items:
        entry = {"source": item["source"], "remote": item["remote"], "size": len(item["data"]), "sha256": hashlib.sha256(item["data"]).hexdigest()}
        current = board_hash(session, item["remote"])
        entry["action"] = "unchanged" if current == entry["sha256"] else "write"
        entries.append(entry)
    pending = [entry for entry in entries if entry["action"] == "write"]
    needed = sum(entry["size"] for entry in pending)
    space = session.statvfs("/")
    if space is not None and pending and space["free"] < needed + space["blockSize"] * (len(pending) + 1):
        raise Refused([problem("no-space", f"The board has {space['free']} bytes free; the files need {needed} plus one block each.")], filesystem=space)
    data = {item["remote"]: item["data"] for item in items}
    written = 0
    for entry in pending:
        sub: dict[str, Any] = {"warnings": document["warnings"]}

        def snapshot(phase: str, state: str, entry: dict[str, Any] = entry) -> None:
            entry["phase"] = phase
            view = copy.deepcopy(document)
            view.update({"status": "incomplete", "target": state, "current": entry["remote"]})
            report.write(folder, view)

        try:
            run(session, folder, sub, data[entry["remote"]], entry["remote"], SimpleNamespace(mkdir=True, expect_sha256=None, expect_absent=False), snapshot)
        except Refused as refusal:
            if written == 0:
                raise
            entry["action"] = "failed"
            raise Ended("fail", refusal.problems[0]["code"], f"{entry['remote']}: {refusal.problems[0]['message']} ({written} of {len(pending)} files were written).") from refusal
        except Ended:
            entry["action"] = "failed"
            entry.update({key: sub[key] for key in ("before", "mechanism", "phase") if key in sub})
            raise
        entry.pop("phase", None)
        entry.update({"action": "written", "before": sub.get("before"), "mechanism": sub.get("mechanism"), "verified": sub.get("verified")})
        if sub.get("created"):
            entry["created"] = sub["created"]
        written += 1
    document["written"] = written
    document["unchanged"] = len(entries) - len(pending)
