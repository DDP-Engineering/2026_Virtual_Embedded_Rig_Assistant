"""endpoints, browse, read, subscribe, write and call on a declared server (spec REQ-DATA-cc17ab09 sections 5-7).

`prepare` decides everything that can be decided without the server - registry entry, profile, certificates, points,
the value to write, the method's arguments, the effect acknowledgement and the time budget - so every refusal comes
before a connection is opened (REQ-REL-0304fda8, REQ-SEC-f07302f8, REQ-SEC-0ec833b6, REQ-SEC-899627bb). `Session.run`
then opens the checked session and runs the operation.
"""

from __future__ import annotations

import asyncio
import json
import math
import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from . import profile as profiles
from . import registry as registries
from . import security as securities
from . import values, workspace
from .lifecycle import Lifecycle
from .report import Ended, Refused, problem, refused

# Seconds the worst case of a call may take: under the program timeout (120 s) and the subscribe rule's (3600 s).
CALL_BUDGET = 110
SUBSCRIBE_BUDGET = 3590
CURRENT_WRITE = 0x02


@dataclass
class Plan:
    """What `prepare` settled before any server contact."""

    server: registries.Server | None = None
    profile: profiles.Profile | None = None
    security: securities.Plan = field(default_factory=lambda: securities.Plan("None", "None"))
    pinned_sha256: str = ""
    points: list[profiles.Point] = field(default_factory=list)
    roots: list[str] = field(default_factory=list)
    depth: int = 1
    value: Any = None
    method: profiles.Method | None = None
    arguments: dict[str, Any] = field(default_factory=dict)


def _previous_state(alias: str) -> dict[str, Any] | None:
    try:
        states = json.loads(os.environ.get("VERA_RESOURCE_STATE") or "{}")
    except ValueError:
        return None
    state = states.get(alias) if isinstance(states, dict) else None
    if isinstance(state, dict) and state.get("state") == "unknown":
        return problem(
            "previous-state-unknown",
            f"VERA recorded the state of {alias} unknown since {state.get('since')} ({state.get('reason')}); an earlier write or call may or may not have been applied.",
        )
    return None


def _load_profile(args: Any, document: dict[str, Any], cwd: Path, spelled: Path) -> profiles.Profile:
    try:
        file = workspace.regular_file(cwd, args.profile, "--profile", spelled)
    except workspace.PathRefused as error:
        raise refused("path", str(error)) from error
    profile = profiles.load(file, workspace.relative(cwd, file))
    document["profile"] = profile.identity()
    document["warnings"].extend(profile.warnings)
    return profile


def prepare(args: Any, document: dict[str, Any], cwd: Path, spelled: Path) -> Plan:
    plan = Plan()
    registry = registries.load()
    server = registry.server(args.server)
    plan.server = server
    document["server"] = server.summary(registry.sha256)
    previous = _previous_state(args.server)
    if previous:
        document["warnings"].append(previous)
    if args.operation == "endpoints":
        if args.profile:
            profile = _load_profile(args, document, cwd, spelled)
            if profile.security.policy != "None":
                _, data = securities._file(cwd, spelled, profile.security.server_certificate, "security.serverCertificate")  # noqa: SLF001
                der = securities.certificate_der(data)
                if der is None:
                    raise refused("server-certificate", "security.serverCertificate is no DER or PEM X.509 certificate.")
                plan.pinned_sha256 = securities.thumbprint(der)
        _budget(args, plan)
        return plan
    profile = _load_profile(args, document, cwd, spelled)
    plan.profile = profile
    if args.operation in ("read", "subscribe"):
        plan.points = profile.select(args.point)
    elif args.operation == "browse":
        if not profile.roots:
            raise refused("root-unknown", "The profile declares no browse root; browse starts only from declared roots.")
        for name in args.root or list(profile.roots):
            if name not in profile.roots:
                raise refused("root-unknown", f"The profile declares no browse root {name}; it declares {', '.join(profile.roots)}.")
            if name not in plan.roots:
                plan.roots.append(name)
        plan.depth = args.depth or profile.max_depth
    elif args.operation == "write":
        _prepare_write(args, profile, plan)
    elif args.operation == "call":
        _prepare_call(args, profile, plan)
    plan.security = securities.load(profile.security, cwd, spelled)
    _budget(args, plan)
    return plan


def _prepare_write(args: Any, profile: profiles.Profile, plan: Plan) -> None:
    point = profile.points.get(args.point)
    if point is None:
        raise refused("point-unknown", f"The profile declares no point {args.point}.")
    if not point.writable:
        raise refused("not-writable", f"Point {point.name} is not declared writable in the profile; nothing is written.")
    try:
        plan.value = values.parse(point.type, args.value, point.limits.minimum, point.limits.maximum, point.limits.max_length, f"Point {point.name}")
    except values.Invalid as error:
        raise refused(error.code, str(error)) from error
    if point.effect and not args.acknowledge_effect:
        raise refused(
            "effect-not-acknowledged",
            f"Writing point {point.name} {point.effect} (declared effect). Tell the user, then repeat the call with --acknowledge-effect.",
        )
    plan.points = [point]


def _prepare_call(args: Any, profile: profiles.Profile, plan: Plan) -> None:
    method = profile.methods.get(args.method)
    if method is None:
        raise refused("method-unknown", f"The profile declares no method {args.method}.")
    given: dict[str, str] = {}
    for item in args.arg or []:
        name, separator, text = item.partition("=")
        if not separator or not name:
            raise refused("arguments", f"--arg takes NAME=VALUE, not '{item[:60]}'.")
        if name in given:
            raise refused("arguments", f"--arg {name} is given twice.")
        given[name] = text
    declared = [argument.name for argument in method.inputs]
    extra = [name for name in given if name not in declared]
    missing = [name for name in declared if name not in given]
    if extra or missing:
        parts = ([f"undeclared {', '.join(extra)}"] if extra else []) + ([f"missing {', '.join(missing)}"] if missing else [])
        raise refused("arguments", f"Method {method.name} takes exactly the inputs {', '.join(declared) or '(none)'}: {'; '.join(parts)}.")
    for argument in method.inputs:
        try:
            plan.arguments[argument.name] = values.parse(
                argument.type, given[argument.name], argument.limits.minimum, argument.limits.maximum, argument.limits.max_length, f"Input {argument.name} of {method.name}"
            )
        except values.Invalid as error:
            raise refused(error.code, str(error)) from error
    if method.effect and not args.acknowledge_effect:
        raise refused(
            "effect-not-acknowledged",
            f"Calling method {method.name} {method.effect} (declared effect). Tell the user, then repeat the call with --acknowledge-effect.",
        )
    plan.method = method


def _budget(args: Any, plan: Plan) -> None:
    """Refuses a call whose worst case - every request waiting its full timeout and every allowed retry, with new
    sessions - could outlast the time VERA gives it, so a run is never killed without its result (spec section 7)."""
    t = args.timeout / 1000
    attempts = 1 + args.retries
    # A session: discovery 3t, connect 5t, namespace array 2t; closing 2t; one request t + 0.5 s.
    session, close, request = 10 * t, 2 * t, t + 0.5
    operation = args.operation
    if operation == "endpoints":
        worst, limit = 3 * t, CALL_BUDGET
    elif operation == "read":
        worst, limit = session + close + attempts * request + (attempts - 1) * session, CALL_BUDGET
    elif operation == "browse":
        assert plan.profile is not None
        requests = plan.depth + math.ceil(plan.profile.max_references / 100) + 1
        worst, limit = session + close + requests * attempts * request + (attempts - 1) * session, CALL_BUDGET
    elif operation == "write":
        worst, limit = session + close + 3 * request, CALL_BUDGET
    elif operation == "call":
        worst, limit = session + close + request, CALL_BUDGET
    else:
        restore = 1 + session + 2 * request
        worst, limit = session + 2 * request + args.duration + args.reconnects * restore + request + close, SUBSCRIBE_BUDGET
    if worst > limit:
        raise refused(
            "time-budget",
            f"With --timeout {args.timeout} and --retries {args.retries} this call could take {worst:.0f} s, more than the {limit} s VERA allows; lower --timeout or --retries, or shorten the call.",
        )


class Session:
    def __init__(self, args: Any, document: dict[str, Any], lifecycle: Lifecycle, plan: Plan, folder: Path | None, cwd: Path) -> None:
        self.args = args
        self.document = document
        self.lifecycle = lifecycle
        self.plan = plan
        self.folder = folder
        self.cwd = cwd
        self.link: Any = None

    async def run(self) -> None:
        from importlib.metadata import version  # noqa: PLC0415

        from .link import Link, NoAnswer, ResponseLost, Stopped  # noqa: PLC0415 - asyncua loads once a server operation runs

        self.document["backend"] = {"asyncua": version("asyncua")}
        assert self.plan.server is not None
        if os.name != "nt":
            import signal  # noqa: PLC0415

            # SIGTERM inside the loop sets the stop flag; a handler that raised would land in any asyncua task.
            asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, self.lifecycle.request_stop)
        self.lifecycle.report("start", "unchanged")
        uri = self.plan.profile.application_uri if self.plan.profile else ""
        self.link = Link(self.plan.server, self.plan.security, uri, self.args.timeout, self.args.retries, self.lifecycle, self.folder)
        try:
            if self.args.operation == "endpoints":
                await self._endpoints()
                return
            self.document["security"] = self.plan.security.summary()
            await self.link.session()
            self.document["session"] = {"applicationUri": uri, "namespaces": {}}
            self._resolve_namespaces()
            self.lifecycle.report("identified")
            self.lifecycle.report("acting")
            if self.args.operation == "read":
                await self._read()
            elif self.args.operation == "browse":
                from .browse import browse  # noqa: PLC0415

                await browse(self)
            elif self.args.operation == "subscribe":
                from .subscribe import subscribe  # noqa: PLC0415

                await subscribe(self)
            elif self.args.operation == "write":
                await self._write(ResponseLost)
            elif self.args.operation == "call":
                await self._call(ResponseLost)
        except Stopped as stop:
            raise Ended("incomplete", "stopped", "VERA asked the run to stop; it ended before the next request.") from stop
        except NoAnswer as missing:
            raise Ended("incomplete", "timeout", f"The server did not answer after {missing.attempts} attempt(s) of {self.args.timeout} ms.") from missing
        finally:
            await self.link.close()
            self.document["requests"] = dict(self.link.requests)

    # -- namespaces and nodes -------------------------------------------------------------------------------------

    def _nodes(self) -> list[profiles.NodeRef]:
        profile = self.plan.profile
        assert profile is not None
        nodes = [point.node for point in self.plan.points]
        if self.plan.method is not None:
            nodes += [self.plan.method.object, self.plan.method.method]
        nodes += [profile.roots[name] for name in self.plan.roots]
        return nodes

    def _resolve_namespaces(self) -> None:
        namespaces: dict[str, int] = {}
        for node in self._nodes():
            if node.uri and node.uri not in namespaces:
                namespaces[node.uri] = self.link.index(node.uri)
        self.document["session"]["namespaces"] = namespaces

    def node_id(self, ref: profiles.NodeRef) -> Any:
        from asyncua import ua  # noqa: PLC0415

        kinds = {"i": ua.NodeIdType.Numeric, "s": ua.NodeIdType.String, "g": ua.NodeIdType.Guid, "b": ua.NodeIdType.ByteString}
        return ua.NodeId(ref.identifier, self.link.index(ref.uri), kinds[ref.kind])

    @staticmethod
    def show_node(node_id: Any) -> str:
        return node_id.to_string()

    def data_value(self, point: profiles.Point, data: Any) -> tuple[dict[str, Any], str | None]:
        """A point's entry for a received DataValue, and its failure code (bad-status, type-mismatch) or None."""
        entry = point.meta()
        code = int(data.StatusCode.value) if data.StatusCode is not None else 0
        variant = data.Value
        kind = int(variant.VariantType.value) if variant is not None and variant.VariantType is not None else 0
        entry["variantType"] = values.NAMES.get(kind, variant.VariantType.name if variant is not None else "Null")
        shown, extra = values.show(variant.Value if variant is not None else None)
        status = values.status(code)
        entry.update({"value": shown, **extra, "status": status})
        entry["sourceTimestamp"] = values.timestamp(data.SourceTimestamp)
        entry["serverTimestamp"] = values.timestamp(data.ServerTimestamp)
        failure = None
        if status["severity"] == "bad":
            failure = "bad-status"
        elif entry["variantType"] != point.type or extra.get("array"):
            failure = "type-mismatch"
        if failure:
            entry["check"] = "fail"
        return entry, failure

    # -- endpoints ------------------------------------------------------------------------------------------------

    async def _endpoints(self) -> None:
        from .link import short_policy  # noqa: PLC0415

        endpoints = await self.link.endpoints()
        entries = []
        for index, item in enumerate(endpoints):
            der = bytes(item.ServerCertificate or b"")
            entry: dict[str, Any] = {
                "index": index,
                "url": str(item.EndpointUrl or "")[:256],
                "securityPolicy": short_policy(item.SecurityPolicyUri),
                "securityMode": securities.MODE_NAMES.get(int(item.SecurityMode), str(item.SecurityMode)),
                "userTokens": sorted({token.TokenType.name for token in item.UserIdentityTokens or []}),
                "applicationUri": str(item.Server.ApplicationUri or "")[:256],
                "productUri": str(item.Server.ProductUri or "")[:256],
            }
            if der:
                from .link import _first_certificate  # noqa: PLC0415

                first = _first_certificate(der)
                entry["certificateSha256"] = securities.thumbprint(first)
                if self.folder is not None:
                    name = f"endpoint-{index}.der"
                    (self.folder / name).write_bytes(first)
                    entry["certificateFile"] = name
                if self.plan.pinned_sha256:
                    entry["pinned"] = entry["certificateSha256"] == self.plan.pinned_sha256
            entries.append(entry)
        self.document["endpoints"] = entries

    # -- read -----------------------------------------------------------------------------------------------------

    async def _read(self) -> None:
        from asyncua import ua  # noqa: PLC0415

        points = self.plan.points
        params = ua.ReadParameters()
        params.TimestampsToReturn = ua.TimestampsToReturn.Both
        params.NodesToRead = [ua.ReadValueId(NodeId=self.node_id(point.node), AttributeId=ua.AttributeIds.Value) for point in points]
        results = await self.link.plain("Read", lambda client: client.uaclient.read(params))
        entries, failures = [], {}
        for point, data in zip(points, results):
            entry, failure = self.data_value(point, data)
            entry["nodeId"] = self.show_node(self.node_id(point.node))
            entries.append(entry)
            if failure:
                failures.setdefault(failure, []).append(point.name)
            elif entry["status"]["severity"] == "uncertain":
                self.document["warnings"].append(problem("uncertain", f"Point {point.name} has the uncertain status {entry['status']['name']}.", point=point.name))
        self.document["points"] = entries
        if failures:
            self.document["status"] = "fail"
            messages = {"bad-status": "have a bad status", "type-mismatch": "hold a value of another type than the profile declares"}
            for code, names in failures.items():
                self.document["errors"].append(problem(code, f"{', '.join(names)} {messages[code]}.", points=names))

    # -- write ----------------------------------------------------------------------------------------------------

    async def _write(self, response_lost: type[Exception]) -> None:
        from asyncua import ua  # noqa: PLC0415

        point = self.plan.points[0]
        node = self.node_id(point.node)
        check = ua.ReadParameters()
        check.NodesToRead = [ua.ReadValueId(NodeId=node, AttributeId=attribute) for attribute in (ua.AttributeIds.DataType, ua.AttributeIds.UserAccessLevel)]
        try:
            datatype, access = await self.link.once("Read", lambda client: client.uaclient.read(check))
        except response_lost as lost:
            raise Ended("incomplete", "timeout", f"The check of {point.node.text} before the write got no answer; nothing was written.") from lost
        if not datatype.StatusCode.is_good():
            raise refused("node-unknown", f"The server has no node {point.node.text} for point {point.name} ({values.status(int(datatype.StatusCode.value))['name']}); nothing was written.")
        declared = values.TYPES[point.type]
        found = datatype.Value.Value
        if (found.NamespaceIndex, found.Identifier) != (0, declared):
            shown = values.NAMES.get(found.Identifier, found.to_string()) if found.NamespaceIndex == 0 else found.to_string()
            raise refused("type-mismatch", f"Node {point.node.text} has the data type {shown}, not {point.type} as point {point.name} declares; nothing was written.")
        if not access.StatusCode.is_good() or not int(access.Value.Value or 0) & CURRENT_WRITE:
            raise refused("not-writable", f"The server does not let this session write {point.node.text} (UserAccessLevel); nothing was written.")
        entry: dict[str, Any] = {"point": point.name, "node": point.node.text, "nodeId": self.show_node(node), "value": self.plan.value}
        if point.effect:
            entry["effect"] = point.effect
        self.document["write"] = entry
        self.document["points"] = [point.meta()]
        params = ua.WriteParameters()
        params.NodesToWrite = [ua.WriteValue(NodeId=node, AttributeId=ua.AttributeIds.Value, Value=ua.DataValue(ua.Variant(self.plan.value, ua.VariantType(declared))))]
        try:
            statuses = await self.link.once("Write", lambda client: client.uaclient.write(params), effect=True)
        except response_lost as lost:
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended(
                "incomplete",
                "response-lost",
                f"The write of {point.name} got no answer: it may have been applied. It was not sent again and not read back; read the point to see its value.",
            ) from lost
        except ua.UaStatusCodeError as error:
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended("fail", "write-rejected", f"The server refused the write of {point.name} ({type(error).__name__}); it was not sent again.") from error
        status = values.status(int(statuses[0].value))
        entry["status"] = status
        if status["severity"] != "good":
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended("fail", "write-rejected", f"The server answered the write of {point.name} with {status['name']}; it was not sent again.", statusCode=status)
        if not point.readback:
            entry["readback"] = "not-evaluated"
            self.lifecycle.physical = "unknown"
            return
        read = ua.ReadParameters()
        read.TimestampsToReturn = ua.TimestampsToReturn.Both
        read.NodesToRead = [ua.ReadValueId(NodeId=node, AttributeId=ua.AttributeIds.Value)]
        try:
            results = await self.link.once("Read", lambda client: client.uaclient.read(read))
        except response_lost as lost:
            self.lifecycle.physical = "unknown"
            entry["readback"] = "not-evaluated"
            raise Ended("incomplete", "timeout", f"The write of {point.name} was answered Good, but its one readback got no answer.") from lost
        data = results[0]
        value = data.Value.Value if data.Value is not None else None
        entry["readbackValue"] = values.show(value)[0]
        entry["readbackStatus"] = values.status(int(data.StatusCode.value))
        if entry["readbackStatus"]["severity"] == "good" and values.same(point.type, self.plan.value, value, point.tolerance):
            entry["readback"] = "confirmed"
            self.lifecycle.physical = "confirmed"
            return
        entry["readback"] = "mismatch"
        self.lifecycle.physical = "unknown"
        raise Ended("fail", "readback-mismatch", f"Point {point.name} reads back {entry['readbackValue']} after writing {self.plan.value}; the server did not keep the written value.")

    # -- call -----------------------------------------------------------------------------------------------------

    async def _call(self, response_lost: type[Exception]) -> None:
        from asyncua import ua  # noqa: PLC0415

        method = self.plan.method
        assert method is not None
        request = ua.CallMethodRequest(
            ObjectId=self.node_id(method.object),
            MethodId=self.node_id(method.method),
            InputArguments=[ua.Variant(self.plan.arguments[argument.name], ua.VariantType(values.TYPES[argument.type])) for argument in method.inputs],
        )
        entry: dict[str, Any] = {"method": method.name, "object": method.object.text, "inputs": dict(self.plan.arguments)}
        if method.effect:
            entry["effect"] = method.effect
        self.document["call"] = entry
        try:
            results = await self.link.once("Call", lambda client: client.uaclient.call([request]), effect=True)
        except response_lost as lost:
            self.lifecycle.physical = "unknown"
            raise Ended(
                "incomplete",
                "response-lost",
                f"The call of {method.name} got no answer: it may have been executed. It was not sent again.",
            ) from lost
        except ua.UaStatusCodeError as error:
            self.lifecycle.physical = "unknown"
            raise Ended("fail", "call-rejected", f"The server refused the call of {method.name} ({type(error).__name__}); it was not sent again.") from error
        # The server's answer is not an observation of the machine.
        self.lifecycle.physical = "unknown"
        result = results[0]
        status = values.status(int(result.StatusCode.value))
        entry["status"] = status
        inputs = [values.status(int(item.value)) for item in result.InputArgumentResults or []]
        if any(item["severity"] == "bad" for item in inputs):
            entry["inputResults"] = inputs
        if status["severity"] != "good":
            raise Ended("fail", "call-rejected", f"The server answered the call of {method.name} with {status['name']}; it was not sent again.", statusCode=status)
        outputs = []
        for variant in result.OutputArguments or []:
            shown, extra = values.show(variant.Value)
            outputs.append({"value": shown, **extra, "variantType": values.NAMES.get(int(variant.VariantType.value), variant.VariantType.name)})
        entry["outputs"] = outputs


__all__ = ["Plan", "Refused", "Session", "prepare"]
