"""The run folder and its state machine: start, gate, attempts, evidence, confirmations, holds, nonconformities, stop,
report and sign-off (spec REQ-DATA-dbe88ed7 sections 2.4-2.10).

All state lives in run.json, rewritten atomically while run.lock is held. Nothing here opens a connection or starts a
process: device commands are only printed (REQ-SEC-3a045171).
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Generator, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from . import bindings, evidence, inputs, report, workspace
from .jsonfile import load, refused
from .plan import Context, Plan, load_plan

RUN_FILE = "run.json"
LOCK = "run.lock"
WORST = ("fail", "blocked", "awaiting-confirmation", "not-run", "not-evaluated", "pass")
INPUT_CODES = {"ioList": "documentation-changed", "application": "application-changed", "hmi": "hmi-changed"}


def _sha(path: Path) -> str | None:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except OSError:
        return None


def _open_runs(results: Path) -> Iterator[dict[str, Any]]:
    try:
        children = list(results.iterdir())
    except OSError:
        return
    for child in children:
        file = child / RUN_FILE
        try:
            data = json.loads(file.read_text(encoding="utf-8")) if file.is_file() else None
        except (OSError, ValueError):
            continue
        if isinstance(data, dict) and data.get("kind") == "commissioning-run" and data.get("state") == "open" and not _finished(data):
            yield data


def _finished(data: dict[str, Any]) -> bool:
    """An open run that holds its resources no longer: every step and precondition has a verdict other than
    awaiting-confirmation, no attempt is prepared without evidence and no point is held (REQ-REL-f828ff0e)."""
    try:
        if data.get("holds"):
            return False
        for state in data["steps"].values():
            attempts = state["attempts"]
            if attempts and attempts[-1].get("verdict") is None:
                return False
            if state["list"] != "cleanup" and (not attempts or attempts[-1]["verdict"] in ("awaiting-confirmation", "not-run")):
                return False
    except (KeyError, TypeError, AttributeError):
        return False
    return True


def start(found: Context, cwd: Path, spelled: Path, results_dir: str, run_id: str | None) -> Run:
    plan = found.plan
    try:
        results = workspace.results_directory(cwd, results_dir, spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    for other in _open_runs(results):
        shared = sorted(set(other.get("resources") or []) & set(plan.resources))
        if shared:
            raise refused("resource-busy", f"Run {str(other.get('runId'))[:64]} is open on {', '.join(shared)}; stop it or wait for it to finish.")
    run_id = run_id or report.new_run_id(plan.phase)
    folder = results / run_id
    if folder.exists():
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} exists already; choose another --run-id.")
    results.mkdir(parents=True, exist_ok=True)
    try:
        folder.mkdir()
    except FileExistsError as error:
        raise refused("run-exists", f"The run folder {workspace.relative(cwd, folder)} exists already.") from error
    if not workspace.allowed_output(cwd, folder):
        folder.rmdir()
        raise refused("path", "--results-dir resolves outside the working directory or into .vera.")
    (folder / "inputs" / "profiles").mkdir(parents=True)
    (folder / "evidence").mkdir()

    def freeze(name: str, loaded: Any) -> dict[str, Any]:
        copy = folder / "inputs" / name
        copy.write_bytes(loaded.raw)
        return {"path": loaded.path, "sha256": loaded.sha256, "copy": workspace.relative(cwd, copy)}

    frozen: dict[str, Any] = {
        "plan": freeze("plan.json", plan.loaded),
        "ioList": {**freeze("io-list.json", found.io.loaded), "document": found.io.document, "revision": found.io.revision},
        "application": {**freeze("application.json", found.application.loaded), "name": found.application.name, "version": found.application.version, "build": found.application.sha256, "tests": found.application.tests},
        "profiles": {name: freeze(f"profiles/{name}.json", profile.loaded) for name, profile in found.profiles.items()},
    }
    if found.hmi is not None:
        frozen["hmi"] = {**freeze("hmi.json", found.hmi.loaded), "name": found.hmi.name, "version": found.hmi.version, "build": found.hmi.sha256}
    data = {
        "format": 1,
        "kind": "commissioning-run",
        "runId": run_id,
        "state": "open",
        "revision": 1,
        "startedAt": report.stamp(),
        "plan": {"name": plan.name, "phase": plan.phase, "path": plan.loaded.path, "sha256": plan.loaded.sha256},
        "inputs": frozen,
        "resources": sorted(plan.resources),
        "limits": plan.limits,
        "steps": {step["id"]: {"list": step["list"], "attempts": []} for step in plan.steps},
        "holds": [],
        "nonconformities": [],
        "signoffs": [],
    }
    run = Run(cwd, spelled, folder, data)
    run.save()
    return run


class Run:
    def __init__(self, cwd: Path, spelled: Path, folder: Path, data: dict[str, Any]) -> None:
        self.cwd = cwd
        self.spelled = spelled
        self.folder = folder
        self.data = data
        self._plan: Plan | None = None

    @staticmethod
    def open(cwd: Path, spelled: Path, raw: str) -> Run:
        try:
            folder = workspace.confined(cwd, raw, "--run", spelled)
        except workspace.PathRefused as error:
            raise refused("path", str(error)) from error
        file = folder / RUN_FILE
        if not file.is_file():
            raise refused("run-unknown", f"{raw[:120]} holds no commissioning run.json.")
        loaded = load(file, workspace.relative(cwd, file), 64 * 1024 * 1024, "run-unknown", "commissioning-run")
        return Run(cwd, spelled, folder, loaded.data)

    # -- files ----------------------------------------------------------------------------------------------------

    def save(self) -> None:
        report.write_json(self.folder / RUN_FILE, self.data)

    @contextmanager
    def locked(self) -> Generator[None]:
        path = self.folder / LOCK
        try:
            handle = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError as error:
            raise refused(
                "run-busy",
                f"Another call is changing run {self.data['runId']} ({LOCK} exists); if no other call runs, a stopped helper left it and it may be deleted.",
            ) from error
        os.close(handle)
        try:
            # Read again under the lock: another call may have changed the run since this one opened it.
            self.data = load(self.folder / RUN_FILE, self.relative(self.folder / RUN_FILE), 64 * 1024 * 1024, "run-unknown", "commissioning-run").data
            yield
        finally:
            try:
                path.unlink()
            except OSError:
                pass

    def relative(self, path: Path) -> str:
        return workspace.relative(self.cwd, path)

    @property
    def plan(self) -> Plan:
        if self._plan is None:
            copy = self.folder / "inputs" / "plan.json"
            self._plan = load_plan(copy, self.relative(copy))
        return self._plan

    def definition(self, ident: str) -> dict[str, Any]:
        step = self.plan.step(ident)
        if step is None:
            raise refused("unknown-step", f"The plan has no step {ident[:40]}.")
        return step

    def state(self, ident: str) -> dict[str, Any]:
        return self.data["steps"][ident]

    def verdict(self, ident: str) -> str:
        attempts = self.state(ident)["attempts"]
        if not attempts or attempts[-1].get("verdict") is None:
            return "not-run"
        return attempts[-1]["verdict"]

    def touch(self) -> None:
        self.data["revision"] += 1

    # -- gate (2.5) -----------------------------------------------------------------------------------------------

    def gate(self, step: dict[str, Any]) -> None:
        if self.data["state"] != "open" and step["list"] != "cleanup":
            raise refused("run-closed", f"Run {self.data['runId']} is {self.data['state']}; only its cleanup steps remain.")
        if step["list"] == "steps":
            waiting = [other["id"] for other in self.plan.steps if other["list"] == "preconditions" and self.verdict(other["id"]) != "pass"]
            if waiting:
                raise refused("precondition-open", f"Step {step['id']} waits for precondition(s) {', '.join(waiting)} to pass.")
        waiting = [ident for ident in step["dependsOn"] if self.verdict(ident) != "pass"]
        if waiting:
            raise refused("dependency-open", f"Step {step['id']} waits for {', '.join(waiting)} to pass.")
        action = step.get("action") or {}
        if action.get("operation") == "write" and step["list"] != "cleanup":
            # Cleanup writes bring the plant to its declared safe state and are always handed out.
            if self.data["holds"]:
                points = ", ".join(f"{hold['resource']}/{hold['point']}" for hold in self.data["holds"])
                raise refused(
                    "physical-unknown",
                    f"The state of {points} is unknown after an interrupted write; read it (or run the cleanup steps) before any other write.",
                )
            pending = [other for other in self.pending_writes() if other["id"] != step["id"]]
            if pending:
                raise refused(
                    "physical-unknown",
                    f"The write of step {pending[0]['id']} was prepared and its result is not recorded; record it before another write.",
                )

    def attempt(self, step: dict[str, Any], retest: bool) -> dict[str, Any]:
        """The step's pending attempt, or a new one when the step has none or a failed or blocked one is retested."""
        attempts = self.state(step["id"])["attempts"]
        if attempts and attempts[-1].get("verdict") is None:
            return attempts[-1]
        if attempts:
            last = attempts[-1]["verdict"]
            if not (retest and last in ("fail", "blocked")):
                raise refused("step-concluded", f"Step {step['id']} is {last}; " + ("a retest is possible with --retest." if last in ("fail", "blocked") else "it takes no further attempt."))
        if len(attempts) >= self.data["limits"]["maxAttempts"]:
            raise refused("attempts-exhausted", f"Step {step['id']} had {len(attempts)} attempts, the plan's limit.")
        entry: dict[str, Any] = {"n": len(attempts) + 1, "verdict": None}
        attempts.append(entry)
        return entry

    def pending_writes(self) -> list[dict[str, Any]]:
        """Steps whose write was handed out and whose result is not recorded: the device may have acted."""
        out = []
        for step in self.plan.steps:
            attempts = self.state(step["id"])["attempts"]
            action = step.get("action") or {}
            if action.get("operation") == "write" and attempts and attempts[-1].get("verdict") is None and "preparedAt" in attempts[-1]:
                out.append(step)
        return out

    def hold_pending(self, step: dict[str, Any], attempt: dict[str, Any], reason: str) -> None:
        """A handed-out write closed without its result: its point's state is unknown (REQ-REL-8446497e)."""
        action = step["action"]
        self.data["holds"].append(
            {"step": step["id"], "attempt": attempt["n"], "resource": action["resource"], "point": action["point"], "reason": reason, "physical": "unknown"}
        )

    def fresh(self, step: dict[str, Any]) -> None:
        """The inputs on disk are still the frozen ones (REQ-SEC-65ee5b7e)."""
        frozen = self.data["inputs"]
        for key, code in INPUT_CODES.items():
            if key in frozen and _sha(self.cwd / frozen[key]["path"]) != frozen[key]["sha256"]:
                raise refused(code, f"{frozen[key]['path']} changed after the run started; start a new run for the new version.")
        action = step.get("action")
        if action:
            profile = frozen["profiles"][action["profile"]]
            if _sha(self.cwd / profile["path"]) != profile["sha256"]:
                raise refused("profile-changed", f"{profile['path']} changed after the run started; start a new run for the new profile.")

    # -- operations -----------------------------------------------------------------------------------------------

    def prepare(self, ident: str, retest: bool) -> dict[str, Any]:
        with self.locked():
            step = self.definition(ident)
            if step["stage"] != "automatic":
                raise refused("wrong-stage", f"Step {ident} is a {step['stage']} step; record it with confirm.")
            self.gate(step)
            self.fresh(step)
            attempt = self.attempt(step, retest)
            action = step["action"]
            profile = self.data["inputs"]["profiles"][action["profile"]]
            points = inputs.profile(self.cwd / profile["copy"], profile["copy"]).points
            command = bindings.command(step, profile["path"], points[action["point"]], self.data["limits"]["timeoutMs"])
            if "preparedAt" not in attempt:
                attempt["preparedAt"] = report.stamp()
                self.touch()
            attempt["command"] = command
            self.save()
            return command

    def record(self, ident: str, raw: str) -> None:
        with self.locked():
            step = self.definition(ident)
            if step["stage"] != "automatic":
                raise refused("wrong-stage", f"Step {ident} is a {step['stage']} step; record it with confirm.")
            if self.data["state"] != "open" and step["list"] != "cleanup":
                raise refused("run-closed", f"Run {self.data['runId']} is {self.data['state']}; only its cleanup steps remain.")
            attempts = self.state(ident)["attempts"]
            if not attempts or attempts[-1].get("verdict") is not None or "preparedAt" not in attempts[-1]:
                raise refused("not-prepared", f"Step {ident} has no prepared attempt; run prepare first and then the command it prints.")
            attempt = attempts[-1]
            file, shown = inputs.resolve(self.cwd, self.spelled, raw, "--evidence")
            loaded = load(file, shown, evidence.EVIDENCE_LIMIT, "evidence-mismatch")
            used = {
                item["evidence"]["sha256"]
                for state in self.data["steps"].values()
                for item in state["attempts"]
                if item.get("evidence")
            }
            action = step["action"]
            evidence.bind(loaded, step, attempt["preparedAt"], self.data["inputs"]["profiles"][action["profile"]]["sha256"], used)
            outcome = evidence.evaluate(loaded.data, step)
            copy = self.folder / "evidence" / f"{ident}-{attempt['n']}.json"
            copy.write_bytes(loaded.raw)
            document = loaded.data
            attempt["evidence"] = {
                "file": shown,
                "copy": self.relative(copy),
                "sha256": loaded.sha256,
                "kind": document.get("kind"),
                "runId": document.get("runId"),
                "startedAt": document.get("startedAt"),
                "status": document.get("status"),
                "physical": outcome.physical,
            }
            if outcome.value is not None:
                attempt["value"] = outcome.value
            verdict = "awaiting-confirmation" if outcome.verdict == "pass" and step["confirm"] else outcome.verdict
            self.conclude(step, attempt, verdict, outcome.reason)
            if outcome.clears:
                self.data["holds"] = [
                    hold for hold in self.data["holds"] if not (hold["resource"] == action["resource"] and hold["point"] == action["point"])
                ]
            if outcome.hold:
                self.data["holds"].append(
                    {"step": ident, "attempt": attempt["n"], "resource": action["resource"], "point": action["point"], "reason": outcome.reason, "physical": outcome.physical}
                )
            self.touch()
            self.save()

    def confirm(self, ident: str, outcome: str | None, measured: float | None, unit: str | None, by: str, note: str | None, retest: bool) -> None:
        with self.locked():
            step = self.definition(ident)
            confirmation: dict[str, Any] = {"by": by, "at": report.stamp(), "source": "user-statement"}
            if note:
                confirmation["note"] = note
            if step["stage"] == "automatic":
                if self.data["state"] != "open" and step["list"] != "cleanup":
                    raise refused("run-closed", f"Run {self.data['runId']} is {self.data['state']}; only its cleanup steps remain.")
                attempts = self.state(ident)["attempts"]
                if not attempts or attempts[-1].get("verdict") != "awaiting-confirmation":
                    raise refused("wrong-stage", f"Step {ident} is an automatic step that does not await a confirmation.")
                if outcome is None or measured is not None:
                    raise refused("arguments", "An automatic step is confirmed with --outcome pass or fail.")
                attempt = attempts[-1]
                attempt["confirmation"] = {"outcome": outcome, **confirmation}
                self.conclude(step, attempt, outcome, "confirmed" if outcome == "pass" else "confirmation-failed")
            else:
                if step["stage"] == "measurement":
                    if measured is None or outcome is not None:
                        raise refused("arguments", f"Step {ident} is a measurement: give --measured (and --unit), not --outcome.")
                    expected_unit = step["expect"].get("unit")
                    if expected_unit and unit != expected_unit:
                        raise refused("unit-mismatch", f"Step {ident} expects {expected_unit}, the measurement is in {unit or 'no unit'}.")
                elif outcome is None or measured is not None:
                    raise refused("arguments", f"Step {ident} is an {step['stage']} step: give --outcome pass or fail.")
                self.gate(step)
                attempt = self.attempt(step, retest)
                if measured is not None:
                    confirmation.update({"measured": measured, **({"unit": unit} if unit else {})})
                    met = evidence.meets(measured, step["expect"])
                    attempt["confirmation"] = confirmation
                    self.conclude(step, attempt, "pass" if met else "fail", "expectation-met" if met else "expectation-not-met")
                else:
                    attempt["confirmation"] = {"outcome": outcome, **confirmation}
                    self.conclude(step, attempt, outcome, "confirmed" if outcome == "pass" else "confirmation-failed")
            self.touch()
            self.save()

    def skip(self, ident: str, reason: str) -> None:
        with self.locked():
            step = self.definition(ident)
            if self.data["state"] != "open":
                raise refused("run-closed", f"Run {self.data['runId']} is {self.data['state']}; nothing is skipped after a stop.")
            attempts = self.state(ident)["attempts"]
            if attempts and attempts[-1].get("verdict") is not None:
                raise refused("step-concluded", f"Step {ident} is {attempts[-1]['verdict']} already.")
            attempt: dict[str, Any] = attempts[-1] if attempts else {"n": 1}
            if not attempts:
                attempts.append(attempt)
            if step in self.pending_writes():
                self.hold_pending(step, attempt, "skipped")
            attempt.update({"verdict": "skipped", "reason": reason, "at": report.stamp(), "source": "user-statement"})
            self.touch()
            self.save()

    def stop(self, reason: str) -> None:
        with self.locked():
            if self.data["state"] != "open":
                raise refused("run-closed", f"Run {self.data['runId']} is {self.data['state']} already.")
            self.data["state"] = "stopped"
            self.data["stop"] = {"reason": reason, "at": report.stamp()}
            pending = self.pending_writes()
            for step in self.plan.steps:
                attempts = self.state(step["id"])["attempts"]
                if attempts and attempts[-1].get("verdict") is None and step["list"] != "cleanup":
                    if step in pending:
                        self.hold_pending(step, attempts[-1], "stopped")
                    attempts[-1].update({"verdict": "not-run", "reason": "stopped"})
            self.touch()
            self.save()

    def signoff(self, role: str, name: str, decision: str, note: str | None) -> dict[str, Any]:
        with self.locked():
            file = self.folder / "report.json"
            try:
                current = json.loads(file.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                current = None
            if not isinstance(current, dict) or current.get("runRevision") != self.data["revision"]:
                raise refused("report-stale", "Write the report of the run's current state first (report); a sign-off refers to it.")
            open_ncs = [nc["id"] for nc in self.data["nonconformities"] if nc["status"] == "open"]
            unfinished = [step["id"] for step in self.plan.steps if step["list"] != "cleanup" and self.verdict(step["id"]) != "pass"]
            if decision == "accepted" and (open_ncs or unfinished):
                items = ", ".join([*open_ncs, *unfinished][:20])
                raise refused("open-items", f"Not everything passed ({items}); record accepted-with-reservations or rejected instead.")
            entry: dict[str, Any] = {
                "role": role,
                "name": name,
                "decision": decision,
                "at": report.stamp(),
                "reportSha256": hashlib.sha256(file.read_bytes()).hexdigest(),
                "openNonconformities": open_ncs,
                "notPassed": unfinished,
                "source": "user-statement",
            }
            if note:
                entry["note"] = note
            self.data["signoffs"].append(entry)
            self.save()
            return entry

    # -- verdicts and nonconformities (2.8) -----------------------------------------------------------------------

    def conclude(self, step: dict[str, Any], attempt: dict[str, Any], verdict: str, reason: str) -> None:
        attempt["verdict"] = verdict
        attempt["reason"] = reason
        attempt.setdefault("at", report.stamp())
        ncs = self.data["nonconformities"]
        current = next((nc for nc in ncs if nc["step"] == step["id"] and nc["status"] == "open"), None)
        if verdict == "fail":
            if current is None:
                current = {
                    "id": f"NC-{len(ncs) + 1:03d}",
                    "status": "open",
                    "step": step["id"],
                    "requirements": step["requirements"],
                    "objects": step["objects"],
                    "attempts": [],
                    "description": f"{step['title']}: {reason}",
                    "openedAt": attempt["at"],
                }
                ncs.append(current)
            current["attempts"].append(attempt["n"])
            if attempt.get("evidence"):
                current["evidence"] = attempt["evidence"]["sha256"]
        elif verdict == "pass" and current is not None:
            current["status"] = "closed"
            current["closedBy"] = {"step": step["id"], "attempt": attempt["n"]}
            current["closedAt"] = attempt["at"]

    # -- views ----------------------------------------------------------------------------------------------------

    def step_view(self, ident: str) -> dict[str, Any]:
        step = self.definition(ident)
        attempts = self.state(ident)["attempts"]
        shown: dict[str, Any] = {
            "id": ident,
            "list": step["list"],
            "stage": step["stage"],
            "title": step["title"],
            "verdict": self.verdict(ident),
            "requirements": step["requirements"],
            "objects": step["objects"],
            "attempts": attempts,
        }
        if step.get("io"):
            shown["io"] = step["io"]
        if attempts and attempts[-1].get("reason"):
            shown["reason"] = attempts[-1]["reason"]
        if attempts and attempts[-1].get("verdict") is None:
            shown["pending"] = True
        return shown

    def summary_steps(self) -> list[dict[str, Any]]:
        out = []
        for step in self.plan.steps:
            attempts = self.state(step["id"])["attempts"]
            entry = {"id": step["id"], "list": step["list"], "stage": step["stage"], "verdict": self.verdict(step["id"]), "attempts": len(attempts)}
            if attempts and attempts[-1].get("reason"):
                entry["reason"] = attempts[-1]["reason"]
            out.append(entry)
        return out

    def next_steps(self) -> list[dict[str, Any]]:
        """Steps that still take an action, each with what it waits for; concluded and closed steps are left out."""
        out = []
        for step in self.plan.steps:
            verdict = self.verdict(step["id"])
            attempts = self.state(step["id"])["attempts"]
            pending = bool(attempts) and attempts[-1].get("verdict") is None
            if verdict != "awaiting-confirmation" and not (verdict == "not-run" and (pending or not attempts or step["list"] == "cleanup")):
                continue
            waiting = None
            try:
                if verdict != "awaiting-confirmation":
                    self.gate(step)
            except Exception as error:  # noqa: BLE001 - a Refused names what the step waits for
                problems = getattr(error, "problems", None)
                waiting = problems[0]["code"] if problems else "refused"
            if waiting == "run-closed":
                continue
            action = "confirm" if verdict == "awaiting-confirmation" or step["stage"] != "automatic" else "prepare"
            out.append({"id": step["id"], "list": step["list"], "stage": step["stage"], "action": action, "waitingFor": waiting})
        return out

    def requirement_verdicts(self) -> list[dict[str, Any]]:
        out = []
        for ident, requirement in self.plan.requirements.items():
            steps = [step["id"] for step in self.plan.steps if ident in step["requirements"] and step["list"] != "cleanup"]
            verdicts = ["not-evaluated" if self.verdict(s) == "skipped" else self.verdict(s) for s in steps] or ["not-evaluated"]
            worst = min(verdicts, key=WORST.index)
            out.append({"id": ident, "text": requirement["text"], "source": requirement["source"], "verdict": worst, "steps": steps})
        return out

    def execution(self) -> str:
        if self.data["state"] == "stopped":
            return "stopped"
        open_steps = [s for s in self.plan.steps if s["list"] != "cleanup" and self.verdict(s["id"]) in ("not-run", "awaiting-confirmation")]
        return "incomplete" if open_steps else "completed"

    def final(self) -> dict[str, Any]:
        return {
            "holds": self.data["holds"],
            "cleanupPending": [s["id"] for s in self.plan.steps if s["list"] == "cleanup" and self.verdict(s["id"]) != "pass"],
            "notRun": [s["id"] for s in self.plan.steps if s["list"] != "cleanup" and self.verdict(s["id"]) == "not-run"],
        }

    def summary(self) -> dict[str, Any]:
        counts: dict[str, int] = {}
        for step in self.plan.steps:
            counts[self.verdict(step["id"])] = counts.get(self.verdict(step["id"]), 0) + 1
        return {
            "execution": self.execution(),
            "steps": counts,
            "requirements": {item["id"]: item["verdict"] for item in self.requirement_verdicts()},
            "openNonconformities": [nc["id"] for nc in self.data["nonconformities"] if nc["status"] == "open"],
            "holds": len(self.data["holds"]),
        }

    def run_view(self) -> dict[str, Any]:
        return {
            "path": self.relative(self.folder),
            "runId": self.data["runId"],
            "state": self.data["state"],
            "revision": self.data["revision"],
            "phase": self.data["plan"]["phase"],
        }

    def write_report(self) -> dict[str, Any]:
        with self.locked():
            steps = []
            for step in self.plan.steps:
                view = self.step_view(step["id"])
                steps.append(view)
            document = {
                "format": 1,
                "kind": "commissioning-report",
                "runId": self.data["runId"],
                "runRevision": self.data["revision"],
                "writtenAt": report.stamp(),
                "statement": report.STATEMENT,
                "phase": self.data["plan"]["phase"],
                "plan": self.data["plan"],
                "execution": self.execution(),
                "startedAt": self.data["startedAt"],
                "stop": self.data.get("stop"),
                "setup": self.plan.setup,
                "inputs": self.data["inputs"],
                "requirements": self.requirement_verdicts(),
                "steps": steps,
                "nonconformities": self.data["nonconformities"],
                "holds": self.data["holds"],
                "signoffs": self.data["signoffs"],
                "summary": self.summary(),
            }
            report.write_json(self.folder / "report.json", document)
            (self.folder / "report.md").write_text(report.markdown(document), encoding="utf-8", newline="\n")
            return {"json": self.relative(self.folder / "report.json"), "markdown": self.relative(self.folder / "report.md")}
