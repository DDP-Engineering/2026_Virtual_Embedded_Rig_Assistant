from __future__ import annotations

import subprocess
import time
from dataclasses import dataclass
from pathlib import Path

from .discovery import Kicad

TIMEOUT = 1500.0
BUDGET = 1700.0
TAIL = 2000
_STARTED = time.monotonic()


@dataclass(frozen=True)
class CliResult:
    code: int
    output: str
    failure: str | None = None


class RunFailure(Exception):
    pass


def run_cli(executable: str, args: list[str], cwd: Path, timeout: float) -> CliResult:
    try:
        done = subprocess.run(
            [executable, *args],
            cwd=cwd,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            timeout=timeout,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except subprocess.TimeoutExpired as error:
        output = error.output.decode("utf-8", "replace") if isinstance(error.output, bytes) else ""
        return CliResult(-1, output + f"\n[kicad-tool] kicad-cli did not finish within {timeout:.0f} s and was stopped.", "timeout")
    except OSError as error:
        return CliResult(-1, f"[kicad-tool] {error.strerror or error}", "start")
    return CliResult(done.returncode, done.stdout.decode("utf-8", "replace"))


def remaining() -> float:
    return max(30.0, min(TIMEOUT, BUDGET - (time.monotonic() - _STARTED)))


def execute(kicad: Kicad, args: list[str], cwd: Path, expected: list[Path], allowed_codes: tuple[int, ...] = (0,)) -> str:
    result = run_cli(str(kicad.executable), [*kicad.prefix, *args], cwd, remaining())
    command = " ".join(args[:3] if args[1:2] == ["export"] else args[:2])
    if result.failure is not None or result.code not in allowed_codes:
        reason = {"timeout": "timed out", "start": "could not start"}.get(result.failure or "", f"exited with code {result.code}")
        raise RunFailure(f"kicad-cli {command} {reason}: {result.output.strip()[-TAIL:]}")
    for path in expected:
        try:
            if not path.exists() or (path.is_file() and path.stat().st_size == 0) or (path.is_dir() and not any(path.iterdir())):
                raise RunFailure(f"kicad-cli {command} wrote no {path.name}: {result.output.strip()[-TAIL:]}")
        except OSError as error:
            raise RunFailure(f"kicad-cli {command} output cannot be read: {error}") from error
    return result.output


def _variant(variant: str | None) -> list[str]:
    return ["--variant", variant] if variant else []


def _layers(layers: list[str]) -> str:
    return ",".join(layers)


def erc(schematic: Path, output: Path) -> list[str]:
    return ["sch", "erc", "--format", "json", "--severity-all", "--units", "mm", "--output", str(output), str(schematic)]


def drc(board: Path, output: Path, parity: bool, refill: bool) -> list[str]:
    args = ["pcb", "drc", "--format", "json", "--severity-all", "--units", "mm"]
    if parity:
        args.append("--schematic-parity")
    if refill:
        args.append("--refill-zones")
    return [*args, "--output", str(output), str(board)]


def netlist(schematic: Path, output: Path, variant: str | None = None) -> list[str]:
    return ["sch", "export", "netlist", "--format", "kicadsexpr", *_variant(variant), "--output", str(output), str(schematic)]


def stats(board: Path, output: Path) -> list[str]:
    return ["pcb", "export", "stats", "--format", "json", "--units", "mm", "--output", str(output), str(board)]


def sch_pdf(schematic: Path, output: Path, variant: str | None = None, page: str | None = None) -> list[str]:
    pages = ["--pages", page] if page else []
    return ["sch", "export", "pdf", *_variant(variant), *pages, "--output", str(output), str(schematic)]


def sch_svg(schematic: Path, folder: Path, variant: str | None = None) -> list[str]:
    return ["sch", "export", "svg", *_variant(variant), "--output", str(folder), str(schematic)]


def pcb_pdf(board: Path, layers: list[str], common: list[str], output: Path, variant: str | None = None) -> list[str]:
    shared = ["--common-layers", _layers(common)] if common else []
    return ["pcb", "export", "pdf", "--layers", _layers(layers), *shared, "--mode-multipage", *_variant(variant), "--output", str(output), str(board)]


def pcb_svg(board: Path, layers: list[str], common: list[str], folder: Path, variant: str | None = None) -> list[str]:
    shared = ["--common-layers", _layers(common)] if common else []
    return ["pcb", "export", "svg", "--layers", _layers(layers), *shared, "--mode-multi", *_variant(variant), "--output", str(folder), str(board)]


GERBER_OPTIONS = {"x2": True, "netlistAttributes": True, "precision": 6, "protelExtensions": True}


def gerbers(board: Path, layers: list[str], folder: Path, variant: str | None = None) -> list[str]:
    return ["pcb", "export", "gerbers", "--layers", _layers(layers), "--precision", "6", *_variant(variant), "--output", str(folder), str(board)]


DRILL_OPTIONS = {"format": "excellon", "units": "mm", "zeros": "decimal", "origin": "absolute", "separatePlated": True, "report": True}


def drill(board: Path, folder: Path) -> list[str]:
    return [
        "pcb", "export", "drill", "--format", "excellon", "--excellon-units", "mm", "--excellon-separate-th",
        "--generate-report", "--report-path", str(folder / "drill-report.txt"), "--output", str(folder), str(board),
    ]  # fmt: skip


def pos_options(include_dnp: bool) -> dict[str, object]:
    return {"format": "csv", "units": "mm", "side": "both", "dnp": "included" if include_dnp else "excluded"}


def pos(board: Path, output: Path, include_dnp: bool = False, variant: str | None = None) -> list[str]:
    dnp = [] if include_dnp else ["--exclude-dnp"]
    return ["pcb", "export", "pos", "--format", "csv", "--units", "mm", "--side", "both", *dnp, *_variant(variant), "--output", str(output), str(board)]


def step(board: Path, output: Path, kind: str, variant: str | None = None) -> list[str]:
    return ["pcb", "export", kind, "--force", "--include-tracks", "--include-pads", "--include-zones", "--subst-models", *_variant(variant), "--output", str(output), str(board)]


def ipc2581(board: Path, output: Path, variant: str | None = None) -> list[str]:
    return ["pcb", "export", "ipc2581", "--units", "mm", *_variant(variant), "--output", str(output), str(board)]


def odb(board: Path, output: Path, variant: str | None = None) -> list[str]:
    return ["pcb", "export", "odb", "--units", "mm", "--compression", "zip", *_variant(variant), "--output", str(output), str(board)]


def dxf(board: Path, layers: list[str], folder: Path) -> list[str]:
    return ["pcb", "export", "dxf", "--layers", _layers(layers), "--output-units", "mm", "--mode-multi", "--output", str(folder), str(board)]


def jobset(file: Path, project: Path, only: str | None = None) -> list[str]:
    output = ["--output", only] if only else []
    return ["jobset", "run", "--file", str(file), *output, str(project)]
