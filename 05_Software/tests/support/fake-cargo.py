"""A stand-in for cargo in the firmware-rust-quality tests (VERA_PROGRAM_CARGO as a JSON argv).

It appends its argv, working directory and CARGO_NET_OFFLINE to FAKE_CARGO_LOG, answers `--version` and `clippy
--version`, and for `clippy` prints cargo's JSON messages for the fixture: missing_safety_doc at line 20 and
assign_op_pattern at line 26 with a machine-applicable suggestion. FAKE_CARGO_ERROR adds a compile error and exits
101; FAKE_CARGO_SKIP names a lint to leave out; FAKE_CARGO_SLEEP delays clippy by that many seconds. Standard library only.
"""

import json
import os
import subprocess
import sys
import time
from pathlib import Path


def span(data: bytes, line: int, needle: bytes, replacement: str | None = None) -> dict:
    start = 0
    for _ in range(line - 1):
        start = data.index(b"\n", start) + 1
    byte_start = data.index(needle, start)
    column = byte_start - start + 1
    out = {"file_name": "src/lib.rs", "byte_start": byte_start, "byte_end": byte_start + len(needle), "line_start": line, "line_end": line,
           "column_start": column, "column_end": column + len(needle), "is_primary": True, "text": [], "label": None}
    if replacement is not None:
        out.update({"suggested_replacement": replacement, "suggestion_applicability": "MachineApplicable"})
    return out


def message(lint: str, level: str, text: str, primary: dict, children: list) -> str:
    return json.dumps({"reason": "compiler-message", "package_id": "path+file:///x#frame-parser@0.1.0",
                       "target": {"name": "frame_parser", "kind": ["lib"]},
                       "message": {"message": text, "code": {"code": lint, "explanation": None}, "level": level, "spans": [primary],
                                   "children": children, "rendered": text}})


def main(argv: list[str]) -> int:
    log = os.environ.get("FAKE_CARGO_LOG")
    if log:
        with open(log, "a", encoding="utf-8") as handle:
            handle.write(json.dumps({"argv": argv, "cwd": os.getcwd(), "offline": os.environ.get("CARGO_NET_OFFLINE")}) + "\n")
    if argv == ["--version"]:
        print("cargo 1.100.1 (3acc79c0c 2026-11-05)")
        return 0
    if argv[:2] == ["clippy", "--version"]:
        print("clippy 0.1.100 (20ddd01716 2026-11-25)")
        return 0
    if argv[:1] == ["rustc"] or argv[:2] == ["--", "rustc"]:
        print("rustc 1.100.1")
        return 0
    if argv[:1] == ["generate-lockfile"]:
        root = Path(argv[argv.index("--manifest-path") + 1]).parent
        (root / "Cargo.lock").write_text('version = 4\n\n[[package]]\nname = "frame-parser"\nversion = "0.1.0"\n', encoding="utf-8")
        return 0
    if argv[:1] == ["fetch"]:
        return 0
    if argv[:1] != ["clippy"]:
        print(f"fake cargo: unsupported {argv[:2]}", file=sys.stderr)
        return 2
    if os.environ.get("FAKE_CARGO_SLEEP"):
        # A child like rustc: the helper's timeout must end it too. Its pid goes to FAKE_CARGO_CHILD.
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
        Path(os.environ["FAKE_CARGO_CHILD"]).write_text(str(child.pid), encoding="utf-8")
        time.sleep(float(os.environ["FAKE_CARGO_SLEEP"]))
    manifest = Path(argv[argv.index("--manifest-path") + 1])
    root = manifest.parent
    source = root / "src" / "lib.rs"
    data = source.read_bytes()
    lines = []
    lines.append(json.dumps({"reason": "compiler-artifact", "package_id": "path+file:///x#frame-parser@0.1.0", "target": {"name": "frame_parser"}}))
    lines.append(message("clippy::missing_safety_doc", "warning", "unsafe function's docs are missing a `# Safety` section",
                         span(data, 20, b"pub unsafe fn read_reg(addr: usize) -> u32"), []))
    lines.append(message("clippy::assign_op_pattern", "warning", "manual implementation of an assign operation",
                         span(data, 26, b"out = out * factor"),
                         [{"message": "replace it with", "code": None, "level": "help", "spans": [span(data, 26, b"out = out * factor", "out *= factor")],
                           "children": [], "rendered": None}]))
    skip = os.environ.get("FAKE_CARGO_SKIP")
    if skip:
        lines = [line for line in lines if f'"clippy::{skip}"' not in line]
    code = 0
    if os.environ.get("FAKE_CARGO_ERROR"):
        lines.append(message("E0425", "error", "cannot find value `missing` in this scope", span(data, 8, b"frame[1]"), []))
        code = 101
    lines.append(json.dumps({"reason": "build-finished", "success": code == 0}))
    print("\n".join(lines))
    print("    Checking frame-parser v0.1.0", file=sys.stderr)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
