"""decode: the addresses of a crash, turned into functions, files and lines of the build that crashed (spec
REQ-DATA-e444904d).

The addresses come from a serial log (an ESP32 panic's `PC :` and `Backtrace:`) or from --address. The build is a
passing compile run: its ELF must still have the hash the run recorded, and its toolchain's addr2line is the one the
compile recorded. Offline; nothing is written. A frame in the sketch is named by its path in the workbench, so the
answer can cite the line.
"""

from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path
from typing import Any

from . import FORMAT, KIND, workspace
from .environment import Environment, sha256_file
from .report import Refused, problem

ADDRESSES = 64
LOG_BYTES = 8 * 1024 * 1024
ADDRESS = re.compile(r"0x[0-9A-Fa-f]{1,16}")
PC = re.compile(r"\bPC\s*:\s*(0x[0-9A-Fa-f]{8})")
BACKTRACE = re.compile(r"Backtrace:((?:\s*0x[0-9A-Fa-f]{8}:0x[0-9A-Fa-f]{8})+)")
EXCVADDR = re.compile(r"\bEXCVADDR\s*:\s*(0x[0-9A-Fa-f]{8})")
REASON = re.compile(r"Guru Meditation Error: (.+)")
ELF_HASH = re.compile(r"ELF file SHA256:\s*([0-9A-Fa-f]{8,64})")
# addr2line -a -p -f -i -C: "0x400d1a25: name at file:line", then " (inlined by) name at file:line".
FRAME = re.compile(r"^(?:(?P<address>0x[0-9A-Fa-f]+): )?(?P<inlined> \(inlined by\) )?(?P<function>.+?) at (?P<file>.+?):(?P<line>\d+|\?)(?: \(discriminator \d+\))?$")


def _document(cwd: Path, spelled: Path, raw: str) -> tuple[Path, dict]:
    try:
        path = workspace.regular_file(cwd, raw, "--build", spelled)
        if path.stat().st_size > 4 * 1024 * 1024:
            raise ValueError("too large")
        document = json.loads(path.read_bytes().decode("utf-8"))
    except workspace.PathRefused as error:
        raise Refused([problem("build-invalid", str(error))]) from error
    except (OSError, ValueError) as error:
        raise Refused([problem("build-invalid", f"--build '{raw[:120]}' is not a JSON result document.")]) from error
    if not isinstance(document, dict) or document.get("format") != FORMAT or document.get("kind") != KIND or document.get("operation") != "compile":
        raise Refused([problem("build-invalid", f"--build '{raw[:120]}' is not a format 1 arduino-tool compile result.")])
    if document.get("status") != "pass":
        raise Refused([problem("build-failed", f"--build '{raw[:120]}' records a compile with status {document.get('status')}; only a passing build has a program to decode.")])
    return path, document


def _elf(cwd: Path, run: Path, document: dict) -> tuple[Path, str]:
    for item in document.get("binaries") or []:
        relative = item.get("path") if isinstance(item, dict) else None
        if isinstance(relative, str) and relative.startswith("binary/") and relative.endswith(".elf") and "/" not in relative[7:] and ".." not in relative:
            path = run / relative
            if not path.is_file() or path.is_symlink() or sha256_file(path) != item.get("sha256"):
                raise Refused([problem("conflict", f"{workspace.relative(cwd, path)} changed or disappeared after its compile.", file=relative)])
            return path, str(item["sha256"])
    raise Refused([problem("elf-missing", "This compile kept no ELF program, so its addresses cannot be named.")])


def _addr2line(environment: Environment, document: dict) -> Path:
    toolchain = document.get("toolchain")
    recorded = toolchain.get("addr2line") if isinstance(toolchain, dict) else None
    if not isinstance(recorded, str) or not recorded:
        raise Refused(
            [
                problem(
                    "decode-unavailable",
                    "This build records no addr2line (it was compiled before arduino-tool recorded it, or its core's toolchain has none). Compile the sketch again, upload that build and decode the crash it prints; a rebuilt program does not match a log of the old one.",
                )
            ]
        )
    path = Path(recorded.replace("<arduino-home>", str(environment.root)))
    if not path.is_file():
        raise Refused([problem("decode-unavailable", f"The build's addr2line is gone ({recorded[:200]}); was its core removed? Compile again.")])
    return path


def crash(text: str) -> dict[str, Any]:
    """What a panic log says: the reason, the faulting address, the PC and backtrace addresses, the ELF hash."""
    found: dict[str, Any] = {"addresses": []}
    reason = REASON.search(text)
    if reason:
        found["reason"] = reason.group(1).strip()[:200]
    excvaddr = EXCVADDR.search(text)
    if excvaddr:
        found["excvaddr"] = excvaddr.group(1).lower()
    pc = PC.search(text)
    if pc:
        found["addresses"].append(pc.group(1).lower())
    trace = BACKTRACE.search(text)
    if trace:
        found["addresses"] += [pair.split(":")[0].lower() for pair in trace.group(1).split()]
    elf = ELF_HASH.search(text)
    if elf:
        found["elfSha256"] = elf.group(1).lower()
    return found


def _sketch_file(raw: str, name: str, source: str) -> str | None:
    """The workbench path of a file of the compiled sketch copy (…/sketch/<name>/<file>), else None."""
    parts = re.split(r"[\\/]+", raw)
    for index in range(len(parts) - 2, -1, -1):
        if parts[index] == "sketch" and index + 1 < len(parts) and parts[index + 1] == name:
            rest = parts[index + 2 :]
            if rest and ".." not in rest:
                return "/".join([source.rstrip("/"), *rest])
    return None


def frames(output: str, name: str, source: str, redact) -> list[dict[str, Any]]:
    found: list[dict[str, Any]] = []
    address = None
    for line in output.replace("\r\n", "\n").split("\n"):
        if not line.strip():
            continue
        match = FRAME.match(line)
        unknown = re.match(r"^(0x[0-9A-Fa-f]+): \?\? \?\?:0$", line.strip())
        if unknown:
            found.append({"address": unknown.group(1).lower(), "function": None, "file": None, "line": None, "sketch": False})
            continue
        if not match:
            continue
        address = (match.group("address") or address or "").lower() or None
        raw = match.group("file")
        in_sketch = _sketch_file(raw, name, source)
        number = int(match.group("line")) if match.group("line") != "?" else None
        frame: dict[str, Any] = {
            "address": address,
            "function": match.group("function").strip()[:200],
            "file": in_sketch or (None if raw == "??" else redact(raw)[:300]),
            "line": number,
            "sketch": in_sketch is not None,
        }
        if match.group("inlined"):
            frame["inlinedBy"] = True
        if in_sketch and number:
            frame["ref"] = f"{in_sketch}#L{number}-L{number}"
        found.append(frame)
    return found


def run(cwd: Path, spelled: Path, environment: Environment, args: Any, document: dict) -> int:
    build_path, build = _document(cwd, spelled, args.build)
    run_folder = build_path.parent
    elf, elf_sha256 = _elf(cwd, run_folder, build)
    tool = _addr2line(environment, build)
    found: dict[str, Any] = {"addresses": []}
    if args.log:
        try:
            log = workspace.regular_file(cwd, args.log, "--log", spelled)
            if log.stat().st_size > LOG_BYTES:
                raise Refused([problem("log-too-large", "--log is larger than 8 MiB; capture the crash alone.")])
            found = crash(log.read_bytes().decode("utf-8", "replace"))
        except workspace.PathRefused as error:
            raise Refused([problem("path", str(error))]) from error
    for value in args.address or []:
        if not ADDRESS.fullmatch(value):
            raise Refused([problem("arguments", f"--address '{value[:40]}' is not a hex address such as 0x400d1a25.")])
        found["addresses"].append(value.lower())
    addresses = list(dict.fromkeys(found["addresses"]))[:ADDRESSES]
    if not addresses:
        raise Refused([problem("no-addresses", "Neither --log nor --address gave an address: pass the serial log of the crash, or the addresses.")])
    source = build["source"].get("path") if isinstance(build.get("source"), dict) else None
    name = build["source"].get("name") if isinstance(build.get("source"), dict) else None
    try:
        done = subprocess.run([str(tool), "-a", "-p", "-f", "-i", "-C", "-e", str(elf), *addresses], stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired) as error:
        raise Refused([problem("decode-failed", f"addr2line did not run: {error}")]) from error
    if done.returncode != 0:
        document["status"] = "error"
        document["errors"].append(problem("decode-failed", done.stderr.decode("utf-8", "replace").strip()[:300] or f"addr2line exited {done.returncode}."))
        return 3
    redact = environment.redact
    document["build"] = workspace.relative(cwd, build_path)
    document["elf"] = {"path": workspace.relative(cwd, elf), "sha256": elf_sha256}
    for key in ("reason", "excvaddr"):
        if key in found:
            document[key] = found[key]
    if "elfSha256" in found:
        matches = elf_sha256.startswith(found["elfSha256"])
        document["elfMatches"] = matches
        if not matches:
            document["warnings"].append(problem("elf-mismatch", "The log names another program (its ELF SHA256 differs from this build's): the lines may be wrong. Decode with the build that was on the board."))
    document["addresses"] = addresses
    document["frames"] = frames(done.stdout.decode("utf-8", "replace"), str(name or ""), str(source or ""), redact)
    return 0
