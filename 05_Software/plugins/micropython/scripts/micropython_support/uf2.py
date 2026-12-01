"""flash-uf2: put a UF2 firmware (MicroPython, CircuitPython, a Pico SDK program) on an RP2040/RP2350 board.

The file is checked first (512-byte UF2 blocks, magic numbers, one family the bootloader accepts). The board reaches
its BOOTSEL bootloader without its button: MicroPython through `machine.bootloader()` in the raw REPL, other firmware
(Pico SDK stdio_usb, Arduino-Pico, CircuitPython) through the 1200-baud touch; a board already in BOOTSEL is used as
it is. The bootloader's drive is found by its INFO_UF2.TXT (no host path is named by the caller), the file is copied
onto it, and the board is awaited as a serial port again. Nothing is erased beyond what the UF2 itself writes.
"""

from __future__ import annotations

import contextlib
import hashlib
import os
import struct
import time
from pathlib import Path
from typing import Any

from . import ports
from .device import Session
from .report import Ended, Refused, problem

LIMIT = 32 * 1024 * 1024
BLOCK = 512
MAGIC_START0, MAGIC_START1, MAGIC_END = 0x0A324655, 0x9E5D5157, 0x0AB16F30
FAMILY_PRESENT = 0x2000
FAMILIES = {
    0xE48BFF56: "rp2040",
    0xE48BFF57: "rp2350-absolute",
    0xE48BFF59: "rp2350-arm-s",
    0xE48BFF5A: "rp2350-riscv",
    0xE48BFF5B: "rp2350-arm-ns",
}
# What each bootloader accepts, by the Board-ID / Model of its INFO_UF2.TXT.
ACCEPTS = {"rp2040": {"rp2040"}, "rp2350": {"rp2350-absolute", "rp2350-arm-s", "rp2350-riscv", "rp2350-arm-ns"}}
MICROPYTHON_PIDS = {("2e8a", "0005")}


def check(data: bytes) -> dict[str, Any]:
    """The UF2's families, block count and target size; Refused when it is not a UF2 for an RP2 chip."""
    if not data or len(data) % BLOCK or len(data) > LIMIT:
        raise Refused([problem("uf2-invalid", f"--source is not a UF2 file ({len(data)} bytes; UF2 blocks are 512 bytes).")])
    families: set[str] = set()
    for offset in range(0, len(data), BLOCK):
        start0, start1, flags, _address, size, _number, _total, family = struct.unpack_from("<8I", data, offset)
        (end,) = struct.unpack_from("<I", data, offset + BLOCK - 4)
        if (start0, start1, end) != (MAGIC_START0, MAGIC_START1, MAGIC_END) or size > 476:
            raise Refused([problem("uf2-invalid", f"Block {offset // BLOCK} of --source is not a UF2 block.")])
        if flags & 0x1:  # "not main flash": comment blocks, ignored by the bootloader
            continue
        if not flags & FAMILY_PRESENT or family not in FAMILIES:
            raise Refused([problem("uf2-family", f"Block {offset // BLOCK} names no RP2040/RP2350 family (0x{family:08x}).")])
        families.add(FAMILIES[family])
    if not families:
        raise Refused([problem("uf2-invalid", "--source holds no block for the flash.")])
    return {"blocks": len(data) // BLOCK, "families": sorted(families)}


def _chip(info: str) -> str | None:
    text = info.casefold()
    if "rp2350" in text:
        return "rp2350"
    if "rpi-rp2" in text or "rp2040" in text or "raspberry pi rp2" in text:
        return "rp2040"
    return None


def _roots() -> list[Path]:
    """Folders that may be a mounted UF2 bootloader drive."""
    override = os.environ.get("MICROPYTHON_TOOL_UF2_ROOTS")
    if override:  # the tests' simulated drives
        return [Path(item) for item in override.split(os.pathsep) if item]
    if os.name == "nt":
        import ctypes  # noqa: PLC0415

        kernel = ctypes.windll.kernel32  # type: ignore[attr-defined]
        mask = kernel.GetLogicalDrives()
        found = []
        for index in range(26):
            if mask & (1 << index):
                root = f"{chr(65 + index)}:\\"
                if kernel.GetDriveTypeW(root) == 2:  # DRIVE_REMOVABLE: never a network or fixed disk
                    found.append(Path(root))
        return found
    found = []
    with contextlib.suppress(OSError):
        for line in Path("/proc/mounts").read_text(encoding="utf-8", errors="replace").splitlines():
            fields = line.split()
            if len(fields) > 2 and fields[2] in ("vfat", "fuseblk", "msdos"):
                found.append(Path(fields[1].replace("\\040", " ")))
    return found


def drives() -> list[dict[str, Any]]:
    """Mounted UF2 bootloader drives: their root, chip and the bootloader's own description."""
    found = []
    for root in _roots():
        with contextlib.suppress(OSError):
            info_path = root / "INFO_UF2.TXT"
            if info_path.is_file():
                info = info_path.read_text(encoding="utf-8", errors="replace")[:2000]
                found.append({"root": root, "chip": _chip(info), "info": " | ".join(line.strip() for line in info.splitlines() if line.strip())})
    return found


def _await(condition: Any, seconds: float) -> Any:
    end = time.monotonic() + seconds
    while True:
        value = condition()
        if value:
            return value
        if time.monotonic() > end:
            return None
        time.sleep(0.25)


def _touch(address: str) -> None:
    """The 1200-baud touch: Pico SDK stdio_usb, Arduino-Pico and CircuitPython restart into BOOTSEL when the port is
    opened at 1200 baud and closed. The board leaves while the port opens, so a failure there is expected."""
    import serial  # noqa: PLC0415

    port = serial.Serial()
    port.port = address
    port.baudrate = 1200
    port.dtr = False
    with contextlib.suppress(Exception):
        port.open()
        time.sleep(0.2)
    with contextlib.suppress(Exception):
        port.close()


def run(document: dict[str, Any], data: bytes, entry: dict[str, Any] | None, baud: int, timeout: int) -> None:
    document["uf2"] = {**check(data), "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    before = {item["address"] for item in ports.listing()}
    present = drives()
    if present:
        document["bootsel"] = "already"
    elif entry is None:
        raise Refused([problem("no-bootloader", "No UF2 bootloader drive is mounted; name the board's --port and "
                               "--identity so the tool can restart it into BOOTSEL, or hold its BOOTSEL button while "
                               "plugging it in.")])
    else:
        if (entry.get("vid"), entry.get("pid")) in MICROPYTHON_PIDS:
            session = Session(entry, baud, document)
            session.open()
            session.send("import machine\nmachine.bootloader()")
            session.raw = False
            session.finish()
            document["bootsel"] = "machine.bootloader"
        else:
            _touch(entry["address"])
            document["bootsel"] = "1200-baud"
        present = _await(drives, timeout)
        if not present:
            raise Ended("error", "no-bootloader", f"No UF2 bootloader drive appeared within {timeout} s; hold the "
                        "board's BOOTSEL button while plugging it in, then run flash-uf2 again without --port.")
    if len(present) > 1:
        raise Refused([problem("several-bootloaders", f"{len(present)} UF2 bootloader drives are mounted; leave one board in BOOTSEL.")])
    drive = present[0]
    document["drive"] = {"root": str(drive["root"]), "chip": drive["chip"], "info": drive["info"][:300]}
    accepted = ACCEPTS.get(drive["chip"] or "", set())
    if not accepted & set(document["uf2"]["families"]):
        raise Refused([problem("uf2-family", f"The bootloader is {drive['chip'] or 'unknown'}; --source is for "
                               f"{', '.join(document['uf2']['families'])}.")])
    # Writes start here: the bootloader flashes each block as it arrives and restarts the chip after the last one.
    document["physical"] = "unknown"
    target = Path(drive["root"]) / "VERA.UF2"
    written = 0
    try:
        with open(target, "wb") as handle:
            for offset in range(0, len(data), 64 * BLOCK):
                handle.write(data[offset : offset + 64 * BLOCK])
                written = offset + len(data[offset : offset + 64 * BLOCK])
            handle.flush()
            with contextlib.suppress(OSError):
                os.fsync(handle.fileno())
    except OSError as error:
        # The chip restarts as soon as the last block arrives: a closing error after every byte is no failure.
        if written < len(data):
            raise Ended("fail", "copy-failed", f"Copying to {drive['root']} stopped after {written} of {len(data)} "
                        f"bytes: {error.strerror or error}.") from error
    document["copied"] = written

    def back() -> dict[str, Any] | None:
        listed = ports.listing()
        if drives():
            return None
        boards = [item for item in listed if item["vid"] in ("2e8a", "239a")]
        # A port that was not there before the copy is this board; another RP2 board may be plugged in too.
        return next((item for item in boards if item["address"] not in before), None) or (boards[0] if boards else None)

    after = _await(back, timeout)
    if after is None:
        raise Ended("incomplete", "no-port", f"The firmware was copied; no RP2 serial port appeared within {timeout} s "
                    "(a firmware without USB serial shows none).")
    document["after"] = {"address": after["address"], "identity": after["identity"], "vid": after["vid"],
                         "pid": after["pid"], "description": after.get("description")}
    document["firmwareKind"] = ("micropython" if (after["vid"], after["pid"]) in MICROPYTHON_PIDS
                        else "circuitpython" if after["vid"] == "239a" else "other")
