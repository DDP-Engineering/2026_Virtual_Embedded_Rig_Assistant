"""Observations of any backend checked against the prepared plan and judged from their samples alone (spec
REQ-DATA-1c345177 sections 6 and 7; REQ-FUNC-8e1fe64d, REQ-FUNC-3e8e5324, REQ-FUNC-ec001af1).

A scenario is passed only when every prepared step was executed and every expect is satisfied by the samples; the
first unsatisfied expect fails it; a skipped scenario is skipped; everything else (aborted, not started, missing
steps, a step error, samples too short for a hold) is incomplete. A backend's own outcome is never taken as a verdict.
"""

from __future__ import annotations

import math
from typing import Any

from . import TIME_MODELS, values
from .common import refused

OBSERVATION_LIMIT = 4 * 1024 * 1024
RUN_STATUSES = ("completed", "stopped", "timeout", "error")
SCENARIO_STATUSES = ("executed", "aborted", "not-started", "skipped")
SAMPLES = 4096


def _bad(what: str) -> Exception:
    return refused("observations-format", f"observations {what}.")


def _number(value: Any, nullable: bool = False) -> bool:
    if value is None:
        return nullable
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)


def check(observations: dict[str, Any], prepared: dict[str, Any], prepared_sha: str) -> None:
    """Shape and correspondence with the prepared plan; refused observations-mismatch or observations-format."""
    shown = observations.get("prepared") if isinstance(observations.get("prepared"), dict) else {}
    if shown.get("sha256") != prepared_sha:
        raise refused("observations-mismatch", f"The observations belong to prepared plan {str(shown.get('sha256'))[:64]}, not to this one ({prepared_sha}); evaluate them with the prepared run they were made from.")
    backend = observations.get("backend")
    if not isinstance(backend, dict) or not isinstance(backend.get("name"), str) or not 1 <= len(backend["name"]) <= 64:
        raise _bad("name no backend")
    if backend.get("timeModel") not in TIME_MODELS:
        raise _bad(f"give timeModel {str(backend.get('timeModel'))[:40]}, not one of {', '.join(TIME_MODELS)}")
    if not isinstance(backend.get("statement", ""), str):
        raise _bad("give a backend statement that is not text")
    if observations.get("status") not in RUN_STATUSES:
        raise _bad(f"give status {str(observations.get('status'))[:40]}, not one of {', '.join(RUN_STATUSES)}")
    scenarios = observations.get("scenarios")
    if not isinstance(scenarios, list) or len(scenarios) > 64:
        raise _bad("hold no list of at most 64 scenarios")
    planned = {item["id"]: item for item in prepared["scenarios"]}
    seen: set[str] = set()
    for position, scenario in enumerate(scenarios):
        where = f"scenarios[{position}]"
        if not isinstance(scenario, dict) or scenario.get("id") not in planned:
            raise _bad(f"{where} names scenario {str((scenario or {}).get('id') if isinstance(scenario, dict) else scenario)[:64]}, which the prepared plan does not hold")
        if scenario["id"] in seen:
            raise _bad(f"{where} repeats scenario {scenario['id']}")
        seen.add(scenario["id"])
        if scenario.get("status") not in SCENARIO_STATUSES:
            raise _bad(f"{where}.status is not one of {', '.join(SCENARIO_STATUSES)}")
        steps = scenario.get("steps", [])
        expected_steps = planned[scenario["id"]]["steps"]
        if not isinstance(steps, list) or len(steps) > len(expected_steps):
            raise _bad(f"{where}.steps is not a list of at most {len(expected_steps)} steps")
        for index, step in enumerate(steps):
            at = f"{where}.steps[{index}]"
            if not isinstance(step, dict) or step.get("index") != index or step.get("kind") != expected_steps[index]["kind"]:
                raise _bad(f"{at} is not step {index} ({expected_steps[index]['kind']}) of scenario {scenario['id']}")
            if step.get("outcome") not in ("done", "error"):
                raise _bad(f"{at}.outcome is not done or error")
            if not _number(step.get("runtimeMs"), nullable=True) or not _number(step.get("simulatedMs"), nullable=True):
                raise _bad(f"{at} has a runtimeMs or simulatedMs that is not a finite number")
            samples = step.get("samples", [])
            if not isinstance(samples, list) or len(samples) > SAMPLES:
                raise _bad(f"{at}.samples is not a list of at most {SAMPLES} samples")
            for number, item in enumerate(samples):
                if (
                    not isinstance(item, dict)
                    or not _number(item.get("measuredMs"))
                    or not _number(item.get("simulatedMs"), nullable=True)
                    or not _number(item.get("scans"), nullable=True)
                    or not isinstance(item.get("values"), dict)
                ):
                    raise _bad(f"{at}.samples[{number}] needs measuredMs, optional simulatedMs and scans, and values")


def _time(sample: dict[str, Any], model: str) -> float:
    if model == "simulated-scan" and sample.get("simulatedMs") is not None:
        return float(sample["simulatedMs"])
    return float(sample["measuredMs"])


def _failure(step: dict[str, Any], sample: dict[str, Any], tag: str, message: str) -> dict[str, Any]:
    return {
        "step": step["index"],
        "tag": tag,
        "expected": step["values"][tag],
        "observed": sample["values"].get(tag),
        "simulatedMs": sample.get("simulatedMs"),
        "measuredMs": sample.get("measuredMs"),
        "message": message,
    }


def judge(step: dict[str, Any], samples: list[dict[str, Any]], model: str) -> tuple[str, dict[str, Any] | None, str | None]:
    """passed, failed (with the failure) or incomplete (with the reason) for one expect step."""
    expectations = step["values"]
    if not samples:
        return "incomplete", None, "the backend recorded no sample for this expect"
    first = _time(samples[0], model)
    if "within" in step:
        window = [item for item in samples if _time(item, model) - first <= step["within"]]
        for item in window:
            if values.mismatch(expectations, item["values"]) is None:
                return "passed", None, None
        last = window[-1]
        tag = values.mismatch(expectations, last["values"]) or next(iter(expectations))
        return "failed", _failure(step, last, tag, f"{tag} did not reach the expected value within {step['within']} ms"), None
    if "hold" in step:
        for item in samples:
            tag = values.mismatch(expectations, item["values"])
            if tag is not None:
                return "failed", _failure(step, item, tag, f"{tag} left the expected value {_time(item, model) - first:g} ms into a hold of {step['hold']} ms"), None
        span = _time(samples[-1], model) - first
        if span < step["hold"]:
            return "incomplete", None, f"the samples span {span:g} ms, less than the hold of {step['hold']} ms"
        return "passed", None, None
    tag = values.mismatch(expectations, samples[0]["values"])
    if tag is not None:
        return "failed", _failure(step, samples[0], tag, f"{tag} does not have the expected value"), None
    return "passed", None, None


def evaluate(observations: dict[str, Any], prepared: dict[str, Any]) -> dict[str, Any]:
    """Verdicts per scenario and step, counts, the overall status and the requirement trace."""
    model = observations["backend"]["timeModel"]
    observed = {item["id"]: item for item in observations["scenarios"]}
    verdicts = []
    for scenario in prepared["scenarios"]:
        record = observed.get(scenario["id"]) or {"status": "not-started", "steps": []}
        steps_out = [{"index": step["index"], "kind": step["kind"], "verdict": "not-run"} for step in scenario["steps"]]
        entry: dict[str, Any] = {"id": scenario["id"], "title": scenario["title"], "requirements": scenario["requirements"], "steps": steps_out}
        verdict = None
        reason = None
        last_time: dict[str, Any] = {"measuredMs": 0.0, "simulatedMs": None}
        if record["status"] == "skipped":
            verdict, reason = "skipped", str(record.get("reason") or "the backend skipped the scenario")[:300]
        elif record["status"] == "not-started":
            verdict, reason = "incomplete", "the scenario was not started"
        else:
            for step, seen in zip(scenario["steps"], record["steps"]):
                samples = seen.get("samples") or []
                if samples:
                    last_time = {"measuredMs": samples[-1]["measuredMs"], "simulatedMs": samples[-1].get("simulatedMs")}
                if seen["outcome"] == "error":
                    steps_out[step["index"]]["verdict"] = "error"
                    verdict = "incomplete"
                    error = seen.get("error") if isinstance(seen.get("error"), dict) else {}
                    reason = f"step {step['index']} ended with {str(error.get('code') or 'an error')[:60]}: {str(error.get('message') or '')[:200]}".rstrip(": ")
                    break
                if step["kind"] != "expect":
                    steps_out[step["index"]]["verdict"] = "passed"
                    continue
                outcome, failure, why = judge(step, samples, model)
                steps_out[step["index"]]["verdict"] = outcome
                if outcome == "failed":
                    verdict, entry["failure"] = "failed", failure
                    break
                if outcome == "incomplete":
                    verdict, reason = "incomplete", f"step {step['index']}: {why}"
                    break
            if verdict is None:
                if len(record["steps"]) < len(scenario["steps"]):
                    error = record.get("error") if isinstance(record.get("error"), dict) else {}
                    reason = f"steps {len(record['steps'])}-{len(scenario['steps']) - 1} did not run" + (f" ({str(error.get('code'))[:60]})" if error.get("code") else "")
                    verdict = "incomplete"
                elif record["status"] == "aborted":
                    verdict, reason = "incomplete", "the backend aborted the scenario"
                else:
                    verdict = "passed"
        entry["verdict"] = verdict
        if reason:
            entry["reason"] = reason
        if record.get("error"):
            entry["error"] = record["error"]
        entry["measuredMs"] = last_time["measuredMs"]
        entry["simulatedMs"] = last_time["simulatedMs"]
        verdicts.append(entry)
    counts = {key: sum(1 for item in verdicts if item["verdict"] == key) for key in ("passed", "failed", "skipped", "incomplete")}
    if counts["failed"]:
        status = "fail"
    elif counts["passed"] == len(verdicts) and verdicts:
        status = "pass"
    else:
        status = "incomplete"
    trace = []
    for requirement in prepared["requirements"]:
        covering = [item for item in verdicts if requirement["id"] in item["requirements"]]
        if not covering:
            verdict = "not-tested"
        elif any(item["verdict"] == "failed" for item in covering):
            verdict = "failed"
        elif all(item["verdict"] == "passed" for item in covering):
            verdict = "passed"
        else:
            verdict = "incomplete"
        trace.append({"requirement": requirement["id"], "text": requirement["text"], "scenarios": [item["id"] for item in covering], "verdict": verdict})
    return {"status": status, "counts": counts, "scenarios": verdicts, "traceability": trace, "untested": [item["requirement"] for item in trace if item["verdict"] == "not-tested"]}
