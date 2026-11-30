# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""idf-decode: the functions and source lines of an ESP32 panic, from a serial log and the build's ELF.

Reads the panic of an ESP-IDF app in a serial log (Xtensa `PC :` and `Backtrace:`, RISC-V `MEPC :` and `RA :`),
picks the toolchain's addr2line by the ELF's architecture (VERA passes VERA_PROGRAM_XTENSA_ADDR2LINE and
VERA_PROGRAM_RISCV_ADDR2LINE), checks the panic's `ELF file SHA256` against the ELF and prints one JSON document:
the reason, the faulting address, the frames with file, line and a line reference for files of the working
directory. Offline; nothing is written. Exit 0 decoded, 2 refused, 3 addr2line failed.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

VERSION = "0.2.0"
ADDRESSES = 64
LOG_BYTES = 8 * 1024 * 1024
ARCH = {94: "xtensa", 243: "riscv"}
TOOLS = {"xtensa": "VERA_PROGRAM_XTENSA_ADDR2LINE", "riscv": "VERA_PROGRAM_RISCV_ADDR2LINE"}
ADDRESS = re.compile(r"0x[0-9A-Fa-f]{1,16}")
PC = re.compile(r"\b(?:PC|MEPC)\s*:\s*(0x[0-9A-Fa-f]{8})")
RA = re.compile(r"\bRA\s*:\s*(0x[0-9A-Fa-f]{8})")
BACKTRACE = re.compile(r"Backtrace:((?:\s*0x[0-9A-Fa-f]{8}:0x[0-9A-Fa-f]{8})+)")
EXCVADDR = re.compile(r"\b(?:EXCVADDR|MTVAL)\s*:\s*(0x[0-9A-Fa-f]{8})")
REASON = re.compile(r"Guru Meditation Error: (.+)")
ELF_HASH = re.compile(r"ELF file SHA256:\s*([0-9A-Fa-f]{8,64})")
FRAME = re.compile(r"^(?:(?P<address>0x[0-9A-Fa-f]+): )?(?P<inlined> \(inlined by\) )?(?P<function>.+?) at (?P<file>.+?):(?P<line>\d+|\?)(?: \(discriminator \d+\))?$")
UNKNOWN = re.compile(r"^(0x[0-9A-Fa-f]+): \?\? \?\?:0$")


class Refused(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def inside(cwd: Path, raw: str, option: str) -> Path:
    path = Path(os.path.realpath(cwd / raw))
    try:
        path.relative_to(cwd)
    except ValueError as error:
        raise Refused("path", f"{option} {raw[:120]} lies outside the working directory.") from error
    if not path.is_file():
        raise Refused("path", f"{option} {raw[:120]} is not an existing file.")
    return path


def architecture(elf: Path) -> str:
    """The ELF's machine: xtensa (ESP32, S2, S3) or riscv (C2, C3, C5, C6, H2, P4)."""
    head = elf.read_bytes()[:20]
    if head[:4] != b"\x7fELF":
        raise Refused("elf-invalid", "--elf is not an ELF file.")
    machine = int.from_bytes(head[18:20], "little" if head[5] == 1 else "big")
    if machine not in ARCH:
        raise Refused("elf-invalid", f"The ELF's machine {machine} is neither Xtensa nor RISC-V.")
    return ARCH[machine]


def panic(text: str) -> dict:
    """What a panic log says: the reason, the faulting address, the instruction addresses and the ELF hash."""
    found: dict = {"addresses": []}
    reason = REASON.search(text)
    if reason:
        found["reason"] = reason.group(1).strip()[:200]
    fault = EXCVADDR.search(text)
    if fault:
        found["faultAddress"] = fault.group(1).lower()
    pc = PC.search(text)
    if pc:
        found["addresses"].append(pc.group(1).lower())
    trace = BACKTRACE.search(text)
    if trace:
        found["addresses"] += [pair.split(":")[0].lower() for pair in trace.group(1).split()]
    elif pc:
        # RISC-V prints no backtrace; the return address names the caller.
        ra = RA.search(text)
        if ra:
            found["addresses"].append(ra.group(1).lower())
    elf = ELF_HASH.search(text)
    if elf:
        found["elfSha256"] = elf.group(1).lower()
    return found


def frames(output: str, cwd: Path) -> list[dict]:
    found: list[dict] = []
    address = None
    for line in output.replace("\r\n", "\n").split("\n"):
        if not line.strip():
            continue
        unknown = UNKNOWN.match(line.strip())
        if unknown:
            found.append({"address": unknown.group(1).lower(), "function": None, "file": None, "line": None, "project": False})
            continue
        match = FRAME.match(line)
        if not match:
            continue
        address = (match.group("address") or address or "").lower() or None
        raw = match.group("file")
        number = int(match.group("line")) if match.group("line") != "?" else None
        relative = None
        if raw != "??":
            try:
                relative = Path(os.path.realpath(raw)).relative_to(cwd).as_posix()
            except ValueError:
                relative = None
        frame: dict = {
            "address": address,
            "function": match.group("function").strip()[:200],
            "file": relative or (None if raw == "??" else raw[:300]),
            "line": number,
            "project": relative is not None,
        }
        if match.group("inlined"):
            frame["inlinedBy"] = True
        if relative and number:
            frame["ref"] = f"{relative}#L{number}-L{number}"
        found.append(frame)
    return found


def run(argv: list[str]) -> tuple[int, dict]:
    parser = argparse.ArgumentParser(prog="idf-decode", description="Decode an ESP32 panic with the build's ELF.")
    parser.add_argument("--version", action="version", version=f"idf-decode {VERSION}")
    parser.add_argument("--elf", required=True, help="the ELF of the build that was flashed (build/<app>.elf)")
    parser.add_argument("--log", help="a serial log with the panic")
    parser.add_argument("--address", action="append", default=[], help="an address to name (repeatable)")
    args = parser.parse_args(argv)
    cwd = Path(os.path.realpath(os.getcwd()))
    document: dict = {"format": 1, "kind": "idf-decode-result", "tool": f"idf-decode {VERSION}", "warnings": []}
    elf = inside(cwd, args.elf, "--elf")
    arch = architecture(elf)
    elf_sha256 = hashlib.sha256(elf.read_bytes()).hexdigest()
    found: dict = {"addresses": []}
    if args.log:
        log = inside(cwd, args.log, "--log")
        if log.stat().st_size > LOG_BYTES:
            raise Refused("log-too-large", "--log is larger than 8 MiB; capture the panic alone.")
        found = panic(log.read_bytes().decode("utf-8", "replace"))
    for value in args.address:
        if not ADDRESS.fullmatch(value):
            raise Refused("arguments", f"--address {value[:40]} is not a hex address such as 0x400d1a25.")
        found["addresses"].append(value.lower())
    addresses = list(dict.fromkeys(found["addresses"]))[:ADDRESSES]
    if not addresses:
        raise Refused("no-addresses", "Neither --log nor --address gave an address: pass the serial log of the panic, or the addresses.")
    tool = os.environ.get(TOOLS[arch])
    if not tool:
        raise Refused("addr2line-missing", f"The ELF is {arch}, and VERA found no {arch} addr2line; install that toolchain with EIM.")
    try:
        done = subprocess.run([tool, "-a", "-p", "-f", "-i", "-C", "-e", str(elf), *addresses], stdin=subprocess.DEVNULL, capture_output=True, timeout=60, check=False)
    except (OSError, subprocess.TimeoutExpired) as error:
        document["status"] = "error"
        document["errors"] = [{"code": "decode-failed", "message": f"addr2line did not run: {error}"}]
        return 3, document
    if done.returncode != 0:
        document["status"] = "error"
        document["errors"] = [{"code": "decode-failed", "message": done.stderr.decode("utf-8", "replace").strip()[:300] or f"addr2line exited {done.returncode}."}]
        return 3, document
    document.update({"status": "pass", "errors": [], "arch": arch, "elf": {"path": elf.relative_to(cwd).as_posix(), "sha256": elf_sha256}})
    for key in ("reason", "faultAddress"):
        if key in found:
            document[key] = found[key]
    if "elfSha256" in found:
        document["elfMatches"] = elf_sha256.startswith(found["elfSha256"])
        if not document["elfMatches"]:
            document["warnings"].append({"code": "elf-mismatch", "message": "The log names another program (its ELF SHA256 differs from this ELF): the lines may be wrong. Decode with the build that was flashed."})
    document["addresses"] = addresses
    document["frames"] = frames(done.stdout.decode("utf-8", "replace"), cwd)
    return 0, document


def main(argv: list[str]) -> int:
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")  # type: ignore[union-attr]
    try:
        code, document = run(argv)
    except Refused as refusal:
        code, document = 2, {"format": 1, "kind": "idf-decode-result", "tool": f"idf-decode {VERSION}", "status": "blocked", "errors": [{"code": refusal.code, "message": str(refusal)}], "warnings": []}
    except SystemExit as exit_:
        return int(exit_.code or 0)
    print(json.dumps(document, indent=2, ensure_ascii=False))
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
