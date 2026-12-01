"""Unit checks of the firmware-rust-quality support package on recorded inputs; prints one JSON document.

Argument: the plugin's scripts folder. Covers cargo's JSON messages (both package id forms, a build-script artifact, a
deny-level lint, the `aborting due to` summary, spans relative to the workspace root), effective lint levels, fix
offsets in a CRLF file with multi-byte text, and libFuzzer endings with Rust panics. Standard library only.
"""

import json
import sys
import tempfile
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])

from rust_quality_support import clippy, findings, fuzzing

FIXTURE = Path(__file__).resolve().parent.parent / "fixtures" / "rust" / "frame-parser"


def message(package_id: str, level: str, code: str | None, text: str, file: str, line: int) -> str:
    span = {"file_name": file, "byte_start": 0, "byte_end": 1, "line_start": line, "line_end": line, "column_start": 5, "column_end": 9, "is_primary": True}
    return json.dumps({"reason": "compiler-message", "package_id": package_id,
                       "message": {"message": text, "code": {"code": code} if code else None, "level": level, "spans": [span], "children": []}})


def reader_case() -> dict:
    old = "path+file:///work/frame-parser#0.1.0"
    lines = [
        json.dumps({"reason": "compiler-artifact", "package_id": "path+file:///work/b#0.2.0", "target": {"name": "build-script-build", "kind": ["custom-build"]}}),
        message(old, "error", "clippy::unwrap_used", "used `unwrap()` on an `Option` value", "src/lib.rs", 17),
        message(old, "error", None, "aborting due to 1 previous error", "src/lib.rs", 17),
        message(old, "warning", None, "1 warning emitted", "src/lib.rs", 17),
        message("registry+https://github.com/rust-lang/crates.io-index#dep@1.0.0", "warning", "unused_variables", "unused", "/elsewhere/lib.rs", 1),
        json.dumps({"reason": "build-finished", "success": False}),
    ]
    with tempfile.TemporaryDirectory() as folder:
        jsonl = Path(folder) / "clippy.jsonl"
        jsonl.write_text("\n".join(lines) + "\nnot json\n", encoding="utf-8")
        result = clippy.Reader(FIXTURE, FIXTURE).read(jsonl)
    return {"units": clippy.units(["frame-parser", "b"], result), "findings": [(f["check"], f["file"], f["line"], f["severity"]) for f in result.findings],
            "errors": result.errors, "unreadable": result.unreadable, "names": [clippy.package_name(x) for x in (
                old, "path+file:///work#frame-parser@0.1.0", "frame-parser 0.1.0 (path+file:///work/frame-parser)")]}


def candidate_case() -> list:
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        source = root / "lib.rs"
        data = "// äö Grüße\r\nfn f(out: u32, k: u32) -> u32 {\r\n    let mut out = out;\r\n    out = out * k;\r\n    out\r\n}".encode()
        source.write_bytes(data)
        start = data.index(b"out = out * k")
        end_of_file = len(data)
        listed = findings.ordered([{"check": "clippy::assign_op_pattern", "file": "lib.rs", "line": 4, "column": 5, "message": "m", "units": ["p"],
                                    "notes": [], "_line_text": "out = out * k;", "_replacements": [
                                        {"path": source, "offset": start, "length": len(b"out = out * k"), "text": "out *= k"}]},
                                   {"check": "clippy::eof", "file": "lib.rs", "line": 6, "column": 2, "message": "n", "units": ["p"], "notes": [],
                                    "_line_text": "}", "_replacements": [{"path": source, "offset": end_of_file, "length": 0, "text": "\r\n"}]}])
        return [c["edits"] for c in findings.candidates(listed, root, findings.Sources(), lambda _path: True)]


PANIC_NEW = """INFO: Seed: 1
thread '<unnamed>' panicked at {lib}:11:31:
index out of bounds: the len is 2 but the index is 2
note: run with `RUST_BACKTRACE=1` environment variable to display a backtrace
==7== ERROR: libFuzzer: deadly signal
artifact_prefix='/r/artifacts/'; Test unit written to /r/artifacts/crash-0a1b
stat::number_of_executed_units: 4211
stat::peak_rss_mb: 41
"""
PANIC_OLD = "thread '<unnamed>' panicked at 'boom', fuzz_targets/checksum.rs:4:5\n==7== ERROR: libFuzzer: deadly signal\n"
PANIC_STD = "thread '<unnamed>' panicked at /rustc/abc/library/core/src/str/mod.rs:68:5:\nbyte index 3 is out of bounds\n==7== ERROR: libFuzzer: deadly signal\n"
TIMEOUT = "==9== ERROR: libFuzzer: timeout after 10 seconds\nTest unit written to /r/artifacts/timeout-1\n"
OOM = "==9== ERROR: libFuzzer: out-of-memory (malloc(4294967296))\n"
ASAN = "==9==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x1\n"
CLEAN = "Done 5000 runs in 5 second(s)\nstat::number_of_executed_units: 5000\n"


def fuzz_case() -> dict:
    fuzz_dir = FIXTURE / "fuzz"
    logs = {"new": PANIC_NEW.format(lib=(FIXTURE / "src" / "lib.rs").as_posix()), "old": PANIC_OLD, "std": PANIC_STD, "timeout": TIMEOUT, "oom": OOM,
            "asan": ASAN, "clean": CLEAN}
    return {name: fuzzing.parse(log, FIXTURE, fuzz_dir) for name, log in logs.items()}


W, D, A = "-W", "-D", "-A"
embedded = [W, "clippy::all", W, "clippy::unwrap_used"]
print(json.dumps({
    "reader": reader_case(),
    "candidates": candidate_case(),
    "kept": {"same": findings.lints_kept(embedded, embedded), "denied": findings.lints_kept(embedded, [*embedded, D, "clippy::unwrap_used"]),
             "allowed": findings.lints_kept(embedded, [*embedded, A, "clippy::unwrap_used"]), "removed": findings.lints_kept(embedded, embedded[:2]),
             "baseAllowed": findings.lints_kept([*embedded, A, "clippy::panic"], [*embedded, A, "clippy::panic"])},
    "fuzz": fuzz_case(),
}))
