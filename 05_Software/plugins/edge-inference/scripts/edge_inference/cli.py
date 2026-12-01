"""edge-infer: the operations of the edge-inference plugin (spec REQ-DATA-b423f4c6 section 1)."""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

from . import VERSION
from .errors import Problem, Refused
from .result import emit, refusal
from .workspace import entered_directory

USAGE = """edge-infer <operation> [options]

  inspect-model --model <file>                         opsets, operators, inputs and outputs; writes nothing
  validate-io --model <f> --spec <f> --examples <f>    outputs on independent examples (proves the preprocessing)
  infer-dataset --model <f> --spec <f> --dataset <f> [--split tune|test|all] [--max-seconds <s>]
                                                       verdict per image, confusion matrix, false accept/reject
  benchmark --model <f> --spec <f> --dataset <f> [--split ...] [--warmup <n>] [--runs <n>] [--threads <n>]
            [--batch <n>] [--max-seconds <s>]          engine and end-to-end latency on this computer
  quantize --model <f> --spec <f> --dataset <f> [--method static|dynamic] [--max-seconds <s>]
                                                       int8 candidate: calibrates on half the tune split and
                                                       compares on the other half; never reads the test split
  compare --a <run folder> --b <run folder>            two dataset runs (recipe or model): differences
  common: [--results-dir <dir>] [--run-id <id>] for operations that write

ONNX Runtime runs on the CPU only, without custom operators; models with external data or operators of unknown domains
are refused. Offline: no camera, network or other program. Exit codes: 0 completed (validate-io: pass), 1 validate-io
fail, 2 refused, 3 incomplete, 4 error."""

OPERATIONS = ("inspect-model", "validate-io", "infer-dataset", "benchmark", "quantize", "compare")


class _Parser(argparse.ArgumentParser):
    def error(self, message: str) -> None:  # type: ignore[override]
        raise Refused("request", message)


def _parser() -> argparse.ArgumentParser:
    parser = _Parser(prog="edge-infer", allow_abbrev=False, add_help=False)
    sub = parser.add_subparsers(dest="operation", required=True, parser_class=_Parser)
    ops = {name: sub.add_parser(name, allow_abbrev=False, add_help=False) for name in OPERATIONS}
    for name in ("inspect-model", "validate-io", "infer-dataset", "benchmark", "quantize"):
        ops[name].add_argument("--model", required=True)
    for name in ("validate-io", "infer-dataset", "benchmark", "quantize"):
        ops[name].add_argument("--spec", required=True)
        ops[name].add_argument("--results-dir")
        ops[name].add_argument("--run-id")
    for name in ("infer-dataset", "benchmark", "quantize"):
        ops[name].add_argument("--dataset", required=True)
        ops[name].add_argument("--max-seconds", type=float, default=600.0)
    for name in ("infer-dataset", "benchmark"):
        ops[name].add_argument("--split", choices=["tune", "test", "all"], default="all")
    ops["validate-io"].add_argument("--examples", required=True)
    bench = ops["benchmark"]
    bench.add_argument("--warmup", type=int, default=5)
    bench.add_argument("--runs", type=int, default=50)
    bench.add_argument("--threads", type=int)
    bench.add_argument("--batch", type=int, default=1)
    ops["quantize"].add_argument("--method", choices=["static", "dynamic"], default="static")
    ops["compare"].add_argument("--a", required=True)
    ops["compare"].add_argument("--b", required=True)
    ops["compare"].add_argument("--results-dir")
    ops["compare"].add_argument("--run-id")
    return parser


def inspect_model(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    from . import model as models

    loaded = models.load(cwd, spelled, args.model)
    session = models.session(loaded)
    print(json.dumps({"format": 1, "kind": "model-check", "status": "completed", "problems": [],
                      "model": {"path": args.model, **loaded.info}, "provider": session.get_providers()[0]},
                     ensure_ascii=False), flush=True)
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    if argv in (["--version"], ["-V"]):
        print(f"edge-inference {VERSION}")
        return 0
    if not argv or argv[0] in ("--help", "-h") or (len(argv) == 2 and argv[0] in OPERATIONS and argv[1] in ("--help", "-h")):
        print(f"Usage: {USAGE}")
        return 0
    if argv[0] not in OPERATIONS:
        return refusal(Refused("request", f"{argv[0][:40]!r} is not an operation of edge-infer."))
    try:
        args = _parser().parse_args(argv)
        for name, value in vars(args).items():
            if isinstance(value, float) and not math.isfinite(value):
                raise Refused("request", f"--{name.replace('_', '-')} must be a finite number.")
        spelled = entered_directory()
        cwd = Path(spelled).resolve()
        if args.operation == "inspect-model":
            return inspect_model(args, cwd, spelled)
        if args.operation == "validate-io":
            from .validate import validate_io

            return validate_io(args, cwd, spelled)
        if args.operation == "infer-dataset":
            from .infer import infer_dataset

            return infer_dataset(args, cwd, spelled)
        if args.operation == "benchmark":
            from .benchmark import benchmark

            return benchmark(args, cwd, spelled)
        if args.operation == "quantize":
            from .quantize import quantize

            return quantize(args, cwd, spelled)
        from .compare import compare

        return compare(args, cwd, spelled)
    except Refused as error:
        return refusal(error)
    except Problem as problem:
        return _unexpected(problem.code, problem.message)
    except Exception as error:  # noqa: BLE001 - never a traceback without a result: exit 4
        return _unexpected("error", f"{type(error).__name__}: {error}")


def _unexpected(code: str, message: str) -> int:
    from . import result as results

    run = results.CURRENT
    if run is not None and not run.finished and run.folder is not None:
        run.problem(code, message, "error")
        return run.finish()
    emit({"format": 1, "kind": "inference-result", "status": "error", "problems": [{"code": code, "message": message[:400]}]})
    return 4
