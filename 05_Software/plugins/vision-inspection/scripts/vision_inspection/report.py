"""report.md of each run; result.json stays the record."""

from __future__ import annotations

from typing import Any


def _head(document: dict[str, Any], title: str) -> list[str]:
    tool = document["tool"]
    engines = ", ".join(f"{key} {value}" for key, value in tool.items() if key not in ("name", "version"))
    lines = [f"# {title}", "", f"- Run: `{document['runId']}`, {document['started']} - {document['ended']}",
             f"- Status: **{document['status']}**, verdict: **{document['verdict']}**",
             f"- Tool: vision-inspection {tool['version']}" + (f" ({engines})" if engines else "")]
    recipe = document.get("recipe")
    if recipe:
        lines.append(f"- Recipe: `{recipe['name']}` ({recipe['units']}, measured in {recipe['space'].get('type')})"
                     f", SHA-256 `{document['inputs']['recipe']['sha256'][:16]}...`")
    return lines


def _tail(document: dict[str, Any]) -> list[str]:
    lines: list[str] = []
    if document["problems"]:
        lines += ["", "## Problems", ""] + [f"- **{p['code']}**: {p['message']}" for p in document["problems"]]
    if document["notes"]:
        lines += ["", "## Notes", ""] + [f"- {n['code']}: {n['message']}" for n in document["notes"]]
    return lines + [""]


def _value(row: dict[str, Any]) -> str:
    value = row["value"]
    if value is None:
        return f"- ({row.get('reason')})"
    if isinstance(value, list):
        return "(" + ", ".join(f"{v:.3f}" for v in value) + ")"
    return f"{value:.4g}" if isinstance(value, float) else str(value)


def _rule(rule: dict[str, Any]) -> str:
    if "equals" in rule:
        return f"= {rule['equals']}"
    if "nominal" in rule:
        return f"{rule['nominal']} +/- {rule['tolerance']}"
    return " and ".join(f"{'>=' if k == 'min' else '<='} {v}" for k, v in rule.items())


def evaluate_image(document: dict[str, Any]) -> str:
    image = document.get("image", {})
    lines = _head(document, "Image inspection") + [
        f"- Image: `{image.get('path')}` (SHA-256 `{str(image.get('sha256'))[:16]}...`), quality "
        + ", ".join(f"{k} {v}" for k, v in image.get("quality", {}).items()),
        "", "| Criterion | ROI | Measure | Value | Unit | Rule | Verdict |", "|---|---|---|---|---|---|---|"]
    for row in document.get("criteria", []):
        lines.append(f"| {row['id']} | {row['roi']}{' -> ' + row['to'] if row.get('to') else ''} | {row['measure']} | "
                     f"{_value(row)} | {row['unit'] or ''} | {_rule(row['rule'])} | {row['verdict']} |")
    lines += ["", "Files: `input.png` (the image as read), `overlay.png` (ROIs, objects and verdicts)."]
    return "\n".join(lines + _tail(document))


def _metrics(split: str, metrics: dict[str, Any]) -> list[str]:
    c = metrics["confusion"]

    def rate(entry: dict[str, Any]) -> str:
        if entry["rate"] is None:
            return "-"
        low, high = entry["ci95"]
        return f"{entry['count']}/{entry['of']} = {entry['rate']:.1%} (95 % {low:.1%}-{high:.1%})"

    return ["", f"## Split {split} ({metrics['n']} images)", "", "| Label | pass | fail | unknown |", "|---|---|---|---|",
            f"| good | {c['good']['pass']} | {c['good']['fail']} | {c['good']['unknown']} |",
            f"| defect | {c['defect']['pass']} | {c['defect']['fail']} | {c['defect']['unknown']} |", "",
            f"- False accept (defect judged pass): {rate(metrics['falseAccept'])}",
            f"- False reject (good judged fail): {rate(metrics['falseReject'])}",
            f"- Unknown: good {rate(metrics['unknownRate']['good'])}, defect {rate(metrics['unknownRate']['defect'])}"]


def evaluate_dataset(document: dict[str, Any]) -> str:
    lines = _head(document, "Dataset inspection") + [
        f"- Dataset: `{document['inputs']['dataset']['path']}`, split {document['inputs']['split']}"]
    for split, metrics in document.get("metrics", {}).items():
        lines += _metrics(split, metrics)
    counts = document.get("criteriaCounts", {})
    if counts:
        lines += ["", "## Criteria", "", "| Criterion | fail | unknown |", "|---|---|---|"]
        lines += [f"| {cid} | {c['fail']} | {c['unknown']} |" for cid, c in counts.items()]
    wrong = [row for row in document.get("images", []) if "overlay" in row]
    if wrong:
        lines += ["", "## Not judged as labelled", "", "| Image | Label | Split | Verdict | Failed | Unknown |",
                  "|---|---|---|---|---|---|"]
        lines += [f"| [{row['file']}]({row['overlay']}) | {row['label']}{' ' + row['defect'] if row.get('defect') else ''}"
                  f" | {row['split']} | {row['verdict']} | {', '.join(row['failed'])} | {', '.join(row['unknown'])} |"
                  for row in wrong]
    return "\n".join(lines + _tail(document))


def compare(document: dict[str, Any]) -> str:
    lines = _head(document, "Dataset run comparison") + [
        f"- A: `{document['inputs']['a']['runId']}`, B: `{document['inputs']['b']['runId']}`; {document['common']} "
        "images in common"]
    for split, delta in document.get("deltas", {}).items():
        lines += ["", f"## Split {split} ({delta['n']} images)", "",
                  f"- False accept: {delta['a']['falseAccept']['rate']} -> {delta['b']['falseAccept']['rate']}",
                  f"- False reject: {delta['a']['falseReject']['rate']} -> {delta['b']['falseReject']['rate']}"]
    if document.get("disagreements"):
        lines += ["", "## Verdicts that differ", "", "| Image | Label | Split | A | B |", "|---|---|---|---|---|"]
        lines += [f"| {d['file']} | {d['label']} | {d['split']} | {d['a']} | {d['b']} |" for d in document["disagreements"]]
    return "\n".join(lines + _tail(document))
