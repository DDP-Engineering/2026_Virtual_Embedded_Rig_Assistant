"""subscribe: one subscription for the named points for a bounded time and notification count, restored after a lost
connection a bounded number of times (spec REQ-DATA-cc17ab09 sections 5 and 7, REQ-FUNC-dc968ec9, REQ-REL-21ddff71).

Notifications beyond --max-notifications are dropped and counted, never queued without bound. When the connection
drops, every point's last value is marked stale until a fresh notification arrives, and the run never ends as pass.
"""

from __future__ import annotations

import asyncio
import csv
import time
from typing import Any

from . import values, workspace
from .link import Stopped
from .report import Ended, Refused

POLL = 0.1
RECONNECT_DELAY = 1.0


class Recorder:
    def __init__(self, session: Any, handle: Any) -> None:
        self.started = time.monotonic()
        self.limit = session.args.max_notifications
        self.points = session.plan.points
        self.writer = csv.writer(handle, lineterminator="\n")
        self.handle = handle
        self.writer.writerow(["time_s", "point", "value", "status", "severity", "source_timestamp", "server_timestamp"])
        self.rows = 0
        self.dropped = 0
        self.stale_marks = 0
        self.stats: dict[str, dict[str, Any]] = {
            point.name: {"samples": 0, "good": 0, "uncertain": 0, "bad": 0, "serverOverflow": 0} for point in self.points
        }
        self.numbers: dict[str, list[float]] = {point.name: [] for point in self.points}
        self.by_node: dict[Any, list[str]] = {}

    def now(self) -> float:
        return round(time.monotonic() - self.started, 3)

    def add(self, names: list[str], data: Any) -> None:
        for name in names:
            if self.rows >= self.limit:
                self.dropped += 1
                continue
            code = int(data.StatusCode.value) if data.StatusCode is not None else 0
            status = values.status(code)
            value = data.Value.Value if data.Value is not None else None
            shown, _ = values.show(value)
            self.writer.writerow(
                [self.now(), name, "" if shown is None else shown, status["name"], status["severity"], values.timestamp(data.SourceTimestamp) or "", values.timestamp(data.ServerTimestamp) or ""]
            )
            self.rows += 1
            stats = self.stats[name]
            stats["samples"] += 1
            stats[status["severity"]] += 1
            if status.get("overflow"):
                stats["serverOverflow"] += 1
            stats["last"] = shown
            stats["lastStatus"] = status["name"]
            stats.pop("stale", None)
            if status["severity"] != "bad" and isinstance(value, (int, float)) and not isinstance(value, bool) and shown is not None:
                self.numbers[name].append(float(value))
        self.handle.flush()

    def mark_stale(self) -> None:
        for name, stats in self.stats.items():
            self.writer.writerow([self.now(), name, "" if stats.get("last") is None else stats["last"], "stale", "stale", "", ""])
            stats["stale"] = True
            self.stale_marks += 1
        self.handle.flush()

    def summary(self) -> dict[str, dict[str, Any]]:
        shown = {}
        for name, stats in self.stats.items():
            entry = dict(stats)
            numbers = self.numbers[name]
            if numbers:
                entry.update({"min": min(numbers), "max": max(numbers), "mean": round(sum(numbers) / len(numbers), 9)})
            shown[name] = entry
        return shown


class Handler:
    def __init__(self, recorder: Recorder) -> None:
        self.recorder = recorder

    def datachange_notification(self, node: Any, _value: Any, data: Any) -> None:
        names = self.recorder.by_node.get(node.nodeid.to_string(), [])
        self.recorder.add(names, data.monitored_item.Value)

    def status_change_notification(self, _status: Any) -> None:
        pass


async def _subscribe(session: Any, recorder: Recorder) -> Any:
    from asyncua import ua  # noqa: PLC0415

    link = session.link
    interval = float(session.args.interval)
    link.requests["CreateSubscription"] += 1
    subscription = await asyncio.wait_for(link.client.create_subscription(interval, Handler(recorder)), link.timeout + 0.5)
    nodes = []
    recorder.by_node = {}
    for point in session.plan.points:
        node_id = session.node_id(point.node)
        key = node_id.to_string()
        if key not in recorder.by_node:
            recorder.by_node[key] = []
            nodes.append(link.client.get_node(node_id))
        recorder.by_node[key].append(point.name)
    link.requests["CreateMonitoredItems"] += 1
    results = await asyncio.wait_for(subscription.subscribe_data_change(nodes, queuesize=1, sampling_interval=interval), link.timeout + 0.5)
    refused_items = []
    for node, result in zip(nodes, results if isinstance(results, list) else [results]):
        if isinstance(result, ua.StatusCode):
            names = recorder.by_node.get(node.nodeid.to_string(), [])
            refused_items.append((names, values.status(int(result.value))["name"]))
    if refused_items:
        points = [name for names, _ in refused_items for name in names]
        detail = ", ".join(f"{'/'.join(names)} ({status})" for names, status in refused_items)
        raise Ended("fail", "bad-status", f"The server refused to monitor {detail}; no value of these points is recorded.", points=points)
    return subscription


async def subscribe(session: Any) -> None:
    args = session.args
    link = session.link
    path = session.folder / "notifications.csv"
    handle = path.open("w", encoding="utf-8", newline="")
    recorder = Recorder(session, handle)
    gaps: list[dict[str, Any]] = []
    reconnects = 0
    left = args.reconnects
    subscription = None
    lost: str | None = None
    try:
        try:
            subscription = await _subscribe(session, recorder)
        except (TimeoutError, asyncio.TimeoutError) as error:
            raise Ended("incomplete", "timeout", "The server did not answer the creation of the subscription.") from error
        except Ended:
            raise
        except Exception as error:  # noqa: BLE001 - a refused subscription is one result
            raise Ended("fail", "subscription-refused", f"The server refused the subscription ({type(error).__name__}).") from error
        end = recorder.started + args.duration
        while time.monotonic() < end:
            if session.lifecycle.stop_requested():
                raise Stopped()
            if not link.connected():
                gap: dict[str, Any] = {"from_s": recorder.now(), "to_s": None}
                gaps.append(gap)
                recorder.mark_stale()
                subscription = None
                restored = False
                while left > 0 and time.monotonic() < end and not restored:
                    left -= 1
                    reconnects += 1
                    await asyncio.sleep(RECONNECT_DELAY)
                    if session.lifecycle.stop_requested():
                        raise Stopped()
                    try:
                        # Node ids are built again from the new session's namespace array.
                        await link.session(renumbered=True)
                        session._resolve_namespaces()  # noqa: SLF001 - the URIs again, on the new session
                        subscription = await _subscribe(session, recorder)
                        restored = True
                    except Exception as error:  # noqa: BLE001 - every failed restore leaves the gap open
                        if isinstance(error, Ended):
                            lost = error.problem["message"]
                        elif isinstance(error, Refused):
                            lost = error.problems[0]["message"]
                        else:
                            lost = type(error).__name__
                if not restored:
                    break
                gap["to_s"] = recorder.now()
                continue
            await asyncio.sleep(POLL)
    finally:
        if subscription is not None and link.connected():
            link.requests["DeleteSubscriptions"] += 1
            try:
                await asyncio.wait_for(subscription.delete(), link.timeout)
            except Exception:  # noqa: BLE001 - deleting never decides a result
                pass
        handle.close()
        session.document["subscription"] = {
            "file": workspace.relative(session.cwd, path),
            "rows": recorder.rows,
            "dropped": recorder.dropped,
            "staleMarks": recorder.stale_marks,
            "intervalMs": args.interval,
            "durationS": args.duration,
            "maxNotifications": args.max_notifications,
            "reconnects": reconnects,
            "gaps": gaps,
            "stats": recorder.summary(),
        }
        session.document["points"] = [point.meta() for point in session.plan.points]
    if gaps and gaps[-1]["to_s"] is None:
        detail = f" ({lost})" if lost else ""
        raise Ended("incomplete", "connection-lost", f"The connection dropped at {gaps[-1]['from_s']} s and was not restored after {reconnects} reconnect(s){detail}; the last values are stale.")
    if recorder.dropped:
        raise Ended("incomplete", "overflow", f"{recorder.dropped} notifications beyond --max-notifications {args.max_notifications} were dropped.")
    if gaps:
        raise Ended("incomplete", "gap", f"The connection dropped {len(gaps)} time(s); the subscription was restored, but values during {len(gaps)} gap(s) are unknown.")
