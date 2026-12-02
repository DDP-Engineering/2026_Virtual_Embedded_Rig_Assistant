"""report.md of each run; result.json stays the record."""

from __future__ import annotations

from typing import Any


def _head(document: dict[str, Any], title: str) -> list[str]:
    tool = document["tool"]
    engines = ", ".join(f"{key} {value}" for key, value in tool.items() if key not in ("name", "version"))
    lines = [f"# {title}", "", f"- Run: `{document['runId']}`, {document['started']} - {document['ended']}",
             f"- Status: **{document['status']}**, verdict: **{document['verdict']}**",
             f"- Tool: {tool['name']} {tool['version']}" + (f" ({engines})" if engines else "")]
    host = document.get("host", {})
    if host.get("cpu"):
        lines.append(f"- Host: {host['platform']}, {host['cpu']}, {host.get('logicalCores')} logical cores")
    model = (document.get("inputs") or {}).get("model")
    if model:
        lines.append(f"- Model: `{model['path']}` (SHA-256 `{model['sha256'][:16]}...`)")
    return lines


def _tail(document: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    if document["problems"]:
        lines += ["", "## Problems", ""] + [f"- **{p['code']}**: {p['message']}" for p in document["problems"]]
    if document["notes"]:
        lines += ["", "## Notes", ""] + [f"- {n['code']}: {n['message']}" for n in document["notes"]]
    return lines + [""]


def _rate(entry: dict[str, Any]) -> str:
    if entry["rate"] is None:
        return "-"
    low, high = entry["ci95"]
    return f"{entry['count']}/{entry['of']} = {entry['rate']:.1%} (95 % {low:.1%}-{high:.1%})"


def _metrics(title: str, metrics: dict[str, Any]) -> list[str]:
    c = metrics["confusion"]
    return ["", f"## {title} ({metrics['n']} images)", "", "| Label | pass | fail | unknown |", "|---|---|---|---|",
            f"| good | {c['good']['pass']} | {c['good']['fail']} | {c['good']['unknown']} |",
            f"| defect | {c['defect']['pass']} | {c['defect']['fail']} | {c['defect']['unknown']} |", "",
            f"- False accept (defect judged pass): {_rate(metrics['falseAccept'])}",
            f"- False reject (good judged fail): {_rate(metrics['falseReject'])}",
            f"- Unknown: good {_rate(metrics['unknownRate']['good'])}, defect {_rate(metrics['unknownRate']['defect'])}"]


def infer_dataset(document: dict[str, Any]) -> str:
    lines = _head(document, "Model inference on a labelled set")
    model = document.get("model", {})
    lines.append(f"- Decision: pass {model.get('pass')}, minimum confidence {model.get('minConfidence')}; engine mean "
                 f"{document.get('engineMeanMs')} ms per image")
    for split, metrics in document.get("metrics", {}).items():
        lines += _metrics(f"Split {split}", metrics)
    wrong = [row for row in document.get("images", []) if (row["label"] == "good") != (row["verdict"] == "pass")
             or row["verdict"] == "unknown"]
    if wrong:
        lines += ["", "## Not judged as labelled", "", "| Image | Label | Split | Class | Confidence | Verdict |",
                  "|---|---|---|---|---|---|"]
        lines += [f"| {row['file']} | {row['label']} | {row['split']} | {row['class'] or '-'} | "
                  f"{'-' if row['confidence'] is None else format(row['confidence'], '.3f')} | {row['verdict']}"
                  f"{' (' + row['reason'] + ')' if row.get('reason') else ''} |" for row in wrong]
    return "\n".join(lines + _tail(document))


def validate_io(document: dict[str, Any]) -> str:
    lines = _head(document, "Model output on independent examples") + [
        "", "| Example | Max error | Tolerance | Pass |", "|---|---|---|---|"]
    for row in document.get("examples", []):
        error = "size differs" if row["maxError"] is None else f"{row['maxError']:.3g}"
        lines.append(f"| {row['file']} | {error} | {row.get('tolerance', '')} | {'yes' if row['pass'] else 'no'} |")
    return "\n".join(lines + _tail(document))


def benchmark(document: dict[str, Any]) -> str:
    settings = document.get("settings", {})
    lines = _head(document, "Model benchmark on this computer") + [
        f"- Settings: warm-up {settings.get('warmup')}, runs {settings.get('runs')}, threads {settings.get('threads')}, "
        f"batch {settings.get('batch')}, provider {settings.get('provider')}",
        f"- Throughput: {document.get('throughput')} images/s; peak memory {document.get('peakMemoryMb')} MB"]
    latency = document.get("latency")
    if latency:
        lines += ["", "| Latency (ms) | mean | p50 | p90 | p99 | min | max |", "|---|---|---|---|---|---|---|"]
        for name, label in (("engine", "Engine (session.run)"), ("endToEnd", "End-to-end (decode + preprocess + run)")):
            s = latency[name]
            lines.append(f"| {label} | {s['mean']} | {s['p50']} | {s['p90']} | {s['p99']} | {s['min']} | {s['max']} |")
    return "\n".join(lines + _tail(document))


def quantize(document: dict[str, Any]) -> str:
    comparison = document.get("comparison", {})
    base, cand = document.get("baseline", {}), document.get("candidate", {})
    lines = _head(document, f"Quantized candidate ({document.get('method')})") + [
        f"- Candidate: `{cand.get('file')}`, {cand.get('bytes')} bytes (baseline {base.get('bytes')} bytes)",
        f"- Compared on {len(comparison.get('images', []))} tune images not used for calibration (the test split is "
        f"untouched): verdict agreement {comparison.get('agreement')}, engine mean "
        f"{comparison.get('baseline', {}).get('engineMeanMs')} ms -> {comparison.get('candidate', {}).get('engineMeanMs')} ms"]
    if document.get("calibration"):
        lines.append(f"- Calibration: {len(document['calibration']['images'])} tune images")
    for name in ("baseline", "candidate"):
        if comparison.get(name):
            lines += _metrics(f"Tune comparison, {name}", comparison[name]["metrics"])
    if comparison.get("differing"):
        lines += ["", "Verdicts that differ: " + ", ".join(comparison["differing"][:20])]
    return "\n".join(lines + _tail(document))


def compare(document: dict[str, Any]) -> str:
    lines = _head(document, "Dataset run comparison") + [
        f"- A: `{document['inputs']['a']['runId']}` ({document['inputs']['a'].get('methodKind')}), B: "
        f"`{document['inputs']['b']['runId']}` ({document['inputs']['b'].get('methodKind')}); {document['common']} "
        "images in common"]
    for split, delta in document.get("deltas", {}).items():
        lines += ["", f"## Split {split} ({delta['n']} images)", "",
                  f"- False accept: {delta['a']['falseAccept']['rate']} -> {delta['b']['falseAccept']['rate']}",
                  f"- False reject: {delta['a']['falseReject']['rate']} -> {delta['b']['falseReject']['rate']}"]
    if document.get("disagreements"):
        lines += ["", "## Verdicts that differ", "", "| Image | Label | Split | A | B |", "|---|---|---|---|---|"]
        lines += [f"| {d['file']} | {d['label']} | {d['split']} | {d['a']} | {d['b']} |" for d in document["disagreements"]]
    return "\n".join(lines + _tail(document))
