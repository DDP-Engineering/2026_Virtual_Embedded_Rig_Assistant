"""benchmark: engine and end-to-end latency of a model on this computer (spec section 4).

Engine time is `session.run` alone; end-to-end adds decoding the image and the preprocessing. The numbers describe
the host they ran on - its CPU, threads and load - and say nothing about a target device.
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import numpy as np

from . import host, images as imageset, report, spec as specs
from .errors import Refused
from .infer import engines, load_set, method_sha, prepare
from .result import Result


def _stats(seconds: list[float]) -> dict[str, float]:
    values = np.asarray(seconds) * 1000
    return {"mean": round(float(values.mean()), 4), "p50": round(float(np.percentile(values, 50)), 4),
            "p90": round(float(np.percentile(values, 90)), 4), "p99": round(float(np.percentile(values, 99)), 4),
            "min": round(float(values.min()), 4), "max": round(float(values.max()), 4)}


def benchmark(args: argparse.Namespace, cwd: Path, spelled: Path) -> int:
    if not (1 <= args.runs <= 10000 and 0 <= args.warmup <= 1000 and 1 <= args.batch <= 64
            and (args.threads is None or 1 <= args.threads <= 64) and args.max_seconds > 0):
        raise Refused("request", "--runs 1-10000, --warmup 0-1000, --batch 1-64, --threads 1-64, --max-seconds > 0.")
    model, spec, session = prepare(args, cwd, spelled, args.threads)
    if spec.batch is not None and args.batch != spec.batch:
        raise Refused("batch-fixed", f"The model's batch dimension is fixed at {spec.batch}; --batch {args.batch} "
                                     "cannot run on it.")
    specs.check_elements(spec, args.batch)
    chosen, digest = load_set(cwd, spelled, args.dataset, args.split, spec)
    result = Result("benchmark", args.run_id)
    result.create_folder(cwd, spelled, args.results_dir)
    engines(result, session)
    result["inputs"] = {"model": {"path": args.model, "sha256": model.sha256}, "spec": {"path": args.spec,
                        "sha256": spec.sha256}, "dataset": {"path": args.dataset, "sha256": digest},
                        "split": args.split, "methodSha256": method_sha(model, spec)}
    result["settings"] = {"warmup": args.warmup, "runs": args.runs, "threads": args.threads or "runtime default",
                          "batch": args.batch, "provider": session.get_providers()[0], "images": len(chosen)}
    engine: list[float] = []
    end_to_end: list[float] = []
    deadline = time.monotonic() + args.max_seconds
    feed_name, output_name = spec.input["name"], spec.output["name"]
    position = 0
    for run in range(args.warmup + args.runs):
        if time.monotonic() > deadline:
            result.problem("time-limit", f"--max-seconds {args.max_seconds:g} ended the benchmark after "
                                         f"{len(engine)} of {args.runs} measured runs.", "incomplete")
            break
        start = time.perf_counter()
        batch = []
        for _ in range(args.batch):
            image = imageset.decode(chosen[position % len(chosen)]["_item"])
            assert image is not None
            batch.append(specs.tensor(spec, image))
            position += 1
        feed = np.concatenate(batch, axis=0)
        ready = time.perf_counter()
        session.run([output_name], {feed_name: feed})
        done = time.perf_counter()
        if run >= args.warmup:
            engine.append(done - ready)
            end_to_end.append(done - start)
    if engine:
        result["latency"] = {"engine": _stats(engine), "endToEnd": _stats(end_to_end)}
        result["throughput"] = round(args.batch * len(end_to_end) / sum(end_to_end), 3)
    else:
        result.problem("no-runs", "No measured run completed.", "incomplete")
    result["peakMemoryMb"] = host.peak_memory_mb()
    result.note("host-only", f"Measured on {result['host']['cpu']} ({result['host']['logicalCores']} logical cores) "
                             "with the CPU execution provider: this computer's numbers, not a target device's. Peak "
                             "memory is the whole helper process.")
    return result.finish(report.benchmark)
