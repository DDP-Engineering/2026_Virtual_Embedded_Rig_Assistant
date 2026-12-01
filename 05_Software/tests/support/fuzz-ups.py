"""Mutation probe for the battery-ups-sizing helper: replaces every value of a JSON file (the project or a catalog),
one at a time, with values of the wrong type or range, runs one ups-sizing operation in-process and reports the
mutations that ended with exit 4 (an error instead of a refusal or a result).

Usage: fuzz-ups.py <scripts dir> <working dir> <file to mutate> <operation> [args...]
Prints one JSON line: {"runs": n, "crashes": [{"path", "value", "problems"}]}.
"""

from __future__ import annotations

import contextlib
import io
import json
import os
import sys
from pathlib import Path

VALUES = [None, [], {}, "x", -1, 0, True, ["x"], {"id": []}]


def paths(node, prefix=()):
    yield prefix
    if isinstance(node, dict):
        for key, value in node.items():
            yield from paths(value, (*prefix, key))
    elif isinstance(node, list):
        for index, value in enumerate(node[:3]):  # the first entries of a list stand for the rest
            yield from paths(value, (*prefix, index))


def replaced(node, path, value):
    if not path:
        return value
    copy = json.loads(json.dumps(node))
    target = copy
    for key in path[:-1]:
        target = target[key]
    target[path[-1]] = value
    return copy


def main() -> None:
    scripts, workdir, target, *operation = sys.argv[1:]
    sys.dont_write_bytecode = True
    sys.path.insert(0, scripts)
    from ups_sizing_support.cli import main as run

    os.chdir(workdir)
    os.environ["PWD"] = os.getcwd()
    file = Path(target)
    original = file.read_bytes()
    document = json.loads(original.decode("utf-8"))
    crashes, runs = [], 0
    try:
        for path in list(paths(document)):
            for value in VALUES:
                file.write_text(json.dumps(replaced(document, path, value)), encoding="utf-8", newline="\n")
                out = io.StringIO()
                runs += 1
                with contextlib.redirect_stdout(out):
                    code = run([*operation, "--run-id", f"fuzz-{runs}"] if operation[0] != "validate-profile"
                               else operation)
                if code == 4:
                    lines = out.getvalue().strip().splitlines()
                    problems = json.loads(lines[-1]).get("problems") if lines else None
                    crashes.append({"path": "/".join(map(str, path)), "value": value, "problems": problems})
    finally:
        file.write_bytes(original)
    print(json.dumps({"runs": runs, "crashes": crashes[:20]}))


if __name__ == "__main__":
    main()
