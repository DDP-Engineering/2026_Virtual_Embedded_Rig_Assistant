"""In-process seams of kicad-tool for kicad.test.ts (states no command line can arrange reliably).

Usage: python internals.py <scripts folder> <command> [arguments]

- `locate`: prints the KiCad the helper finds ({executable, version}) or null.
- `discover <root>`: builds fake PATH, Program Files and per-user install folders under <root>, prints the search
  order of the candidates, and which KiCad the helper takes when each reports a version (the highest KiCad 10),
  also when VERA passes one as VERA_PROGRAM_KICAD_CLI.
- `version <none|X.Y.Z> <helper arguments>`: runs the helper with discovery finding nothing, or a kicad-cli
  that reports version X.Y.Z.
- `fail <exit|nooutput|truncate|nojob> <helper arguments>`: the first kicad-cli call fails with exit 3 and
  "Failed to load board", or exits 0 and writes nothing, or runs and then cuts the first Gerber file in half
  (truncate) or deletes the Gerber job file (nojob); exit and nooutput need no KiCad.
- `fail missingexe <helper arguments>`: discovery reports a kicad-cli 10 that does not exist, so it cannot start.
- `hashed <count> <helper arguments>`: runs the helper with that many hashed files before library files are
  copied without a hash (instead of 2048).
- `linkout <relative path> <outside file> <helper arguments>`: `os.path.realpath` resolves the relative path
  (from the working directory) to the outside file, as a file link would.
- `change <helper arguments>`: appends a byte to the --project file during the first kicad-cli call.
- `slow <helper arguments>`: runs the first kicad-cli call, then prints "kicad-cli started in <work copy>" to
  stderr and sleeps 60 s, so a test can stop the process tree after KiCad wrote into that work copy.
- `calls <file> <helper arguments>`: runs the helper and writes every kicad-cli argument list to <file>.
- `fit`: hands the brief printer oversized documents and prints what it printed.
"""

from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])

from kicad_support import cli, discovery, document, kicad, project  # noqa: E402

COMMAND = sys.argv[2]
REST = sys.argv[3:]
ORIGINAL = kicad.run_cli


os.environ.pop("VERA_PROGRAM_KICAD_CLI", None)


def fake_kicad(version: str) -> None:
    executable = Path(sys.argv[1]) / ("fake-kicad-cli.exe" if sys.platform == "win32" else "fake-kicad-cli")
    discovery.search = lambda: ([(executable, ())], ["fake"])  # type: ignore[assignment]
    discovery.probe_version = lambda path, prefix=(): version  # type: ignore[assignment]


def option(arguments: list[str], name: str) -> str:
    return arguments[arguments.index(name) + 1]


if COMMAND == "locate":
    try:
        found = discovery.find_kicad()
        print(json.dumps({"executable": str(found.executable), "version": found.version}))
    except discovery.KicadMissing:
        print("null")
    sys.exit(0)

if COMMAND == "discover":
    root = Path(REST[0])
    # The install folders are Windows-only; testing the Windows order explicitly gives the same answer on every host.
    windows = True
    name = "kicad-cli.exe"
    on_path = root / "path-entry"
    files = root / "Program Files" / "KiCad"
    user = root / "Local" / "Programs" / "KiCad"
    versions = {on_path: "9.0.2", files / "9.0" / "bin": "9.0.7", files / "10.0" / "bin": "10.0.8", user / "10.1" / "bin": "10.1.0"}
    for folder in versions:
        folder.mkdir(parents=True, exist_ok=True)
        (folder / name).write_bytes(b"")
        (folder / name).chmod(0o755)
    os.chdir(root)  # A relative PATH entry would name a folder of the working directory: it is skipped.
    order = discovery.candidates([str(root / "empty"), "path-entry", str(on_path)], [files, user], windows)
    discovery.search = lambda: ([(path, ()) for path in order], ["fake"])  # type: ignore[assignment]
    discovery.probe_version = lambda path, prefix=(): versions[path.parent]  # type: ignore[assignment]
    best = discovery.find_kicad()
    given = files / "10.0" / "bin" / name
    os.environ["VERA_PROGRAM_KICAD_CLI"] = str(given)
    passed = discovery.find_kicad()
    os.environ["VERA_PROGRAM_KICAD_CLI"] = str(on_path / name)  # A KiCad 9 from VERA: the search takes over.
    old = discovery.find_kicad()
    result = {"order": [str(path) for path in order], "best": str(best.executable), "bestVersion": best.version}
    result |= {"passed": str(passed.executable), "oldPassed": str(old.executable)}
    print(json.dumps(result))
    sys.exit(0)

if COMMAND == "version":
    if REST[0] == "none":
        discovery.search = lambda: ([], ["PATH", "C:/Program Files/KiCad/*/bin"])  # type: ignore[assignment]
    else:
        fake_kicad(REST[0])
    sys.exit(cli.main(REST[1:]))

if COMMAND == "fail":
    mode, arguments = REST[0], REST[1:]
    if mode in ("exit", "nooutput", "missingexe"):
        fake_kicad("10.0.8")
    if mode == "missingexe":
        sys.exit(cli.main(arguments))

    def failing(executable: str, args: list[str], cwd: Path, timeout: float) -> kicad.CliResult:
        if args[:1] == ["version"]:
            return kicad.CliResult(0, "10.0.8\n")
        if mode == "exit":
            return kicad.CliResult(3, "Loading board\nFailed to load board: Expecting ')' in 'x.kicad_pcb', line 2\n")
        if mode == "nooutput":
            return kicad.CliResult(0, "Done.\n")
        result = ORIGINAL(executable, args, cwd, timeout)
        if args[:3] == ["pcb", "export", "gerbers"]:
            output = Path(args[args.index("--output") + 1])
            if mode == "nojob":
                for path in output.glob("*.gbrjob"):
                    path.unlink()
            else:
                first = sorted(path for path in output.iterdir() if path.suffix != ".gbrjob")[0]
                data = first.read_bytes()
                first.write_bytes(data[: len(data) // 2])
        return result

    kicad.run_cli = failing  # type: ignore[assignment]
    sys.exit(cli.main(arguments))

if COMMAND == "change":
    target = Path(option(REST, "--project"))
    changed: list[bool] = []

    def changing(executable: str, args: list[str], cwd: Path, timeout: float) -> kicad.CliResult:
        if not changed and args[:1] != ["version"]:
            target.write_bytes(target.read_bytes() + b"\n")
            changed.append(True)
        return ORIGINAL(executable, args, cwd, timeout)

    kicad.run_cli = changing  # type: ignore[assignment]
    sys.exit(cli.main(REST))

if COMMAND == "slow":

    def slow(executable: str, args: list[str], cwd: Path, timeout: float) -> kicad.CliResult:
        result = ORIGINAL(executable, args, cwd, timeout)
        print(f"kicad-cli started in {cwd}", file=sys.stderr, flush=True)
        time.sleep(60)
        return result

    kicad.run_cli = slow  # type: ignore[assignment]
    sys.exit(cli.main(REST))

if COMMAND == "hashed":
    project.HASHED_FILES = int(REST[0])
    sys.exit(cli.main(REST[1:]))

if COMMAND == "linkout":
    source = os.path.normcase(os.path.abspath(REST[0]))
    outside = REST[1]
    real = os.path.realpath

    def redirected(path, *args, **kwargs):  # type: ignore[no-untyped-def]
        if os.path.normcase(os.path.abspath(path)) == source:
            return outside
        return real(path, *args, **kwargs)

    os.path.realpath = redirected  # type: ignore[assignment]
    sys.exit(cli.main(REST[2:]))

if COMMAND == "calls":
    record = Path(REST[0])
    seen: list[dict] = []

    def recording(executable: str, args: list[str], cwd: Path, timeout: float) -> kicad.CliResult:
        seen.append({"args": list(args), "cwd": str(cwd)})
        return ORIGINAL(executable, args, cwd, timeout)

    kicad.run_cli = recording  # type: ignore[assignment]
    code = cli.main(REST[1:])
    record.write_text(json.dumps(seen), encoding="utf-8")
    sys.exit(code)

if COMMAND == "fit":
    wide = "\U0001f50c"  # A character beyond the Basic Multilingual Plane: two UTF-16 units.
    big = document.base("erc", "fit-1")
    files = [{"path": f"p/lib/{n}.kicad_mod", "role": "library", "bytes": 1, "sha256": "0" * 64} for n in range(3000)]
    big["project"] = {"folder": "p", "name": "p", "files": files}
    big["summary"] = {
        "counts": {"error": 5000, "warning": 0, "exclusion": 0},
        "types": {"pin_not_connected": 5000},
        "violations": [{"type": "pin_not_connected", "severity": "error", "description": f"{wide} {'x' * 200} {n}", "items": []} for n in range(5000)],
        "libraryIssues": [],
    }
    big["warnings"] = [f"warning {n} {'w' * 500}" for n in range(40)]
    review = document.base("review-report", "fit-3")
    review["project"] = {"folder": "p", "name": "p", "files": []}
    erc = {
        "counts": {"error": 3, "warning": 1, "exclusion": 0},
        "types": {"pin_not_connected": 3, "x": 1},
        "violations": [{"type": "x", "severity": "error", "description": "d" * 300, "items": []}] * 50,
        "duplicateReferences": [{"reference": f"R{n}", "unit": 1, "count": 2} for n in range(300)],
        "duplicateCount": 300,
    }
    facts = {"powerNets": [], "singleNodeNets": [f"N{n}" for n in range(400)], "decoupling": [], "powerTree": [], "i2c": [], "debugNets": []}
    facts["withoutMpn"] = [f"R{n}" for n in range(400)]
    review["summary"] = {
        "counts": {"sheets": 1, "instances": 400, "parts": 400, "nets": 400, "footprints": 0},
        "erc": erc,
        "drc": None,
        "facts": facts,
        "hierarchy": [{"path": "/", "file": "p.kicad_sch"}],
        "instances": [{"reference": f"R{n}", "fields": {"x": "y" * 50}} for n in range(400)],
        "nets": [{"name": f"N{n}", "nodes": []} for n in range(400)],
        "board": None,
    }
    out = {}
    for name, doc in (("big", big), ("review", review)):
        text = document.printed(doc)
        parsed = json.loads(text)
        out[name] = {"units": len(text.encode("utf-16-le")) // 2, "truncated": parsed["truncated"], "summary": parsed["summary"], "sections": parsed["sections"], "keys": list(parsed)}
    print(json.dumps(out))
    sys.exit(0)

raise SystemExit(f"unknown command {COMMAND}")
