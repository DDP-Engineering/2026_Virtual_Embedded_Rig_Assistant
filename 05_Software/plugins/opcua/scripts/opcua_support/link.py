"""The one way opcua-tool reaches a server (spec REQ-DATA-cc17ab09 sections 1, 6 and 7).

`session` opens a discovery channel without a session for GetEndpoints and refuses, before any session, an endpoint
that is not offered with the declared policy and mode (REQ-SEC-a3527e4d), another application URI (REQ-SEC-9ca26e9e)
or a certificate other than the pinned one (REQ-SEC-4177e3c6); it then opens the secure session with the pinned
certificate and reads the namespace array (REQ-REL-cc9c587e). asyncua's own reconnect stays off: `plain` repeats a
Read or Browse up to --retries times, with a new session when the connection is gone (REQ-REL-9964b9ef), and `once`
sends a Write or Call exactly once and turns a missing answer into ResponseLost (REQ-REL-ce3f5cd6). Only the services
below exist (REQ-SEC-daaa82ea).
"""

from __future__ import annotations

import asyncio
import logging
from collections import Counter
from pathlib import Path
from typing import Any, Awaitable, Callable

from . import security as securities
from .lifecycle import Lifecycle
from .registry import Server
from .report import Ended, refused

# asyncua logs to stderr itself (certificate warnings, lost transports); stdout carries one JSON document only and the
# client key never reaches a log.
logging.disable(logging.CRITICAL)

from asyncua import Client, ua  # noqa: E402
from asyncua.client.ua_client import UaClientState  # noqa: E402
from asyncua.crypto import security_policies, uacrypto  # noqa: E402

WATCHDOG = 24 * 3600.0
POLICY_CLASSES = {
    "Basic256Sha256": security_policies.SecurityPolicyBasic256Sha256,
    "Aes128_Sha256_RsaOaep": security_policies.SecurityPolicyAes128Sha256RsaOaep,
    "Aes256_Sha256_RsaPss": security_policies.SecurityPolicyAes256Sha256RsaPss,
}
# Status codes that mean the answer did not come, not that the server refused the request.
LOST = {
    ua.StatusCodes.BadTimeout,
    ua.StatusCodes.BadRequestTimeout,
    ua.StatusCodes.BadCommunicationError,
    ua.StatusCodes.BadConnectionClosed,
    ua.StatusCodes.BadSecureChannelClosed,
    ua.StatusCodes.BadNotConnected,
    ua.StatusCodes.BadServerNotConnected,
    ua.StatusCodes.BadDisconnect,
}
# Status codes of a server that refuses the client's certificate, identity or session.
REJECTED_NAMES = ("BadSecurityChecksFailed", "BadCertificate", "BadIdentityToken", "BadUserAccessDenied", "BadSecurityPolicyRejected", "BadNoValidCertificates", "BadApplicationSignatureInvalid")


class ResponseLost(Exception):
    """A request was sent and its answer never came: it may have been applied."""


class NoAnswer(Exception):
    """No answer to a plain request after every allowed attempt."""

    def __init__(self, attempts: int) -> None:
        super().__init__(f"no answer after {attempts} attempt(s)")
        self.attempts = attempts


class Stopped(Exception):
    """VERA asked the run to stop before the next request."""


def _missing(error: BaseException) -> bool:
    """Whether an exception means no answer (timeout, closed connection), rather than a refusal."""
    if isinstance(error, ua.UaStatusCodeError):
        return error.code in LOST
    return isinstance(error, (TimeoutError, asyncio.TimeoutError, ConnectionError, OSError, ua.UaError, asyncio.CancelledError))


def _first_certificate(data: bytes) -> bytes:
    """The first DER certificate of a chain as an endpoint carries it."""
    if len(data) < 2 or data[0] != 0x30:
        return data
    if data[1] < 0x80:
        return data[: data[1] + 2]
    count = data[1] & 0x7F
    return data[: int.from_bytes(data[2 : 2 + count], "big") + 2 + count]


def short_policy(uri: str) -> str:
    return uri.rsplit("#", 1)[-1] if uri else ""


class Link:
    def __init__(self, server: Server, plan: securities.Plan, application_uri: str, timeout_ms: int, retries: int, lifecycle: Lifecycle, folder: Path | None) -> None:
        self.server = server
        self.plan = plan
        self.application_uri = application_uri
        self.timeout = timeout_ms / 1000
        self.retries = retries
        self.lifecycle = lifecycle
        self.folder = folder
        self.client: Client | None = None
        self.namespaces: list[str] = []
        self.requests: Counter[str] = Counter()

    # -- discovery and session ----------------------------------------------------------------------------------

    async def endpoints(self) -> list[Any]:
        """GetEndpoints on a discovery channel (policy None, no session, no identity), closed again."""
        client = Client(self.server.endpoint, timeout=self.timeout, watchdog_intervall=WATCHDOG)
        self.requests["GetEndpoints"] += 1
        try:
            return list(await asyncio.wait_for(client.connect_and_get_server_endpoints(), self.timeout * 3))
        except Exception as error:  # noqa: BLE001 - every failure to reach the server is one result
            if isinstance(error, ua.UaStatusCodeError) and error.code not in LOST:
                raise Ended("fail", "endpoints-refused", f"The server refused GetEndpoints: {type(error).__name__}.") from error
            raise Ended("incomplete", "unreachable", f"The server {self.server.alias} at {self.server.endpoint} could not be reached ({type(error).__name__}); no session was opened.") from error

    def choose(self, endpoints: list[Any]) -> Any:
        policy_uri = securities.POLICY_URIS[self.plan.policy]
        mode = securities.MODE_NUMBERS[self.plan.mode]
        offered = [f"{short_policy(item.SecurityPolicyUri)}/{securities.MODE_NAMES.get(int(item.SecurityMode), item.SecurityMode)}" for item in endpoints]
        matching = [item for item in endpoints if item.SecurityPolicyUri == policy_uri and int(item.SecurityMode) == mode]
        if not matching:
            raise refused(
                "endpoint-not-offered",
                f"The server offers no endpoint with {self.plan.policy}/{self.plan.mode}; it offers {', '.join(sorted(set(offered))) or 'none'}. No other endpoint is used.",
            )
        endpoint = matching[0]
        reported = endpoint.Server.ApplicationUri or ""
        if reported != self.application_uri:
            raise refused("identity-mismatch", f"The server reports the application URI '{reported[:256]}' instead of '{self.application_uri}'; no session was opened.")
        if self.plan.secure:
            presented = _first_certificate(bytes(endpoint.ServerCertificate or b""))
            presented_sha = securities.thumbprint(presented)
            if presented_sha != self.plan.server_sha256:
                if self.folder is not None and presented:
                    (self.folder / "server-certificate-presented.der").write_bytes(presented)
                raise refused(
                    "server-certificate-changed",
                    "The server presents a certificate other than the pinned security.serverCertificate; no session was opened. Compare server-certificate-presented.der with the server before pinning it.",
                    pinnedSha256=self.plan.server_sha256,
                    presentedSha256=presented_sha,
                )
        return endpoint

    async def session(self, renumbered: bool = False) -> None:
        """Discovery checks, then the secure session and the namespace array. A later session whose namespace array
        differs from the first one's ends the run (`namespace-changed`): node ids built earlier would address other
        nodes. `renumbered` allows it for callers that build their node ids again."""
        previous = self.namespaces
        await self.close()
        self.choose(await self.endpoints())
        # asyncua's watchdog would send its own Read every second; the helper sees a lost transport by its state.
        client = Client(self.server.endpoint, timeout=self.timeout, watchdog_intervall=WATCHDOG)
        client.name = "VERA opcua-tool"
        client.application_uri = self.plan.client_uri or "urn:vera:opcua-tool"
        if self.plan.secure:
            # The certificates go as their checked DER bytes and the key as PEM, whatever the files are called.
            await client.set_security(
                POLICY_CLASSES[self.plan.policy],
                self.plan.client_der,
                uacrypto.CertProperties(str(self.plan.client_key), extension="pem"),
                server_certificate=self.plan.server_der,
                mode=ua.MessageSecurityMode(securities.MODE_NUMBERS[self.plan.mode]),
            )
        self.requests.update(["OpenSecureChannel", "CreateSession", "ActivateSession"])
        try:
            await asyncio.wait_for(client.connect(), self.timeout * 5)
        except Exception as error:  # noqa: BLE001 - mapped to one result
            await self._drop(client)
            name = type(error).__name__
            if isinstance(error, ua.UaStatusCodeError) and error.code not in LOST:
                if name.startswith(REJECTED_NAMES):
                    raise Ended("fail", "authentication-rejected", f"The server rejected the client certificate or session ({name}); it was not retried.") from error
                raise Ended("fail", "session-refused", f"The server refused the session ({name}).") from error
            if isinstance(error, (ConnectionRefusedError, OSError)) and not isinstance(error, ConnectionResetError) and not self.plan.secure:
                raise Ended("incomplete", "unreachable", f"The server could not be reached ({name}); no session was opened.") from error
            # The discovery channel answered moments ago: a channel the server closes or leaves unanswered while
            # opening the secure session means it does not accept this client.
            raise Ended("fail", "authentication-rejected", f"The server closed or ignored the session request ({name}); the client certificate or session was not accepted. It was not retried.") from error
        self.client = client
        self.requests["Read"] += 1
        try:
            namespaces = list(await asyncio.wait_for(client.get_namespace_array(), self.timeout * 2))
        except Exception as error:  # noqa: BLE001
            raise Ended("incomplete", "timeout", f"The server's namespace array could not be read ({type(error).__name__}).") from error
        if previous and namespaces != previous and not renumbered:
            raise Ended(
                "incomplete",
                "namespace-changed",
                "The server's namespace array changed between two sessions of this run; the request was not sent again to nodes that may now be others.",
            )
        self.namespaces = namespaces

    def index(self, uri: str) -> int:
        """The namespace index of a URI in this session; refuses a URI the server does not have."""
        if not uri:
            return 0
        if uri not in self.namespaces:
            raise refused("namespace-missing", f"The server's namespace array has no '{uri[:256]}'; no node request was sent. The server's application may have changed.")
        return self.namespaces.index(uri)

    def connected(self) -> bool:
        return self.client is not None and self.client.uaclient.state is UaClientState.CONNECTED

    async def _drop(self, client: Client) -> None:
        try:
            client.disconnect_socket()
        except Exception:  # noqa: BLE001 - dropping never decides a result
            pass

    async def close(self) -> None:
        client, self.client = self.client, None
        if client is None:
            return
        if client.uaclient.state is UaClientState.CONNECTED:
            self.requests["CloseSession"] += 1
            try:
                await asyncio.wait_for(client.disconnect(), self.timeout * 2)
                return
            except Exception:  # noqa: BLE001 - closing never decides a result
                pass
        await self._drop(client)

    # -- requests -------------------------------------------------------------------------------------------------

    async def plain(self, service: str, call: Callable[[Client], Awaitable[Any]]) -> Any:
        """A request without effect (Read, Browse, BrowseNext), sent again up to --retries times without an answer."""
        attempts = 1 + self.retries
        lost = False
        for attempt in range(attempts):
            if self.lifecycle.stop_requested():
                raise Stopped()
            if attempt == 0 and self.client is None:
                raise Ended("incomplete", "connection-lost", "The connection to the server was lost before the request.")
            if lost or not self.connected():
                # A new session, checked like the first one, before the request is sent again.
                await self.session()
            assert self.client is not None
            self.requests[service] += 1
            try:
                return await asyncio.wait_for(call(self.client), self.timeout + 0.5)
            except Exception as error:  # noqa: BLE001
                if not _missing(error):
                    raise
                lost = not isinstance(error, (TimeoutError, asyncio.TimeoutError)) or not self.connected()
        raise NoAnswer(attempts)

    async def once(self, service: str, call: Callable[[Client], Awaitable[Any]], effect: bool = False) -> Any:
        """A request sent exactly once: a Write or Call (`effect`: the physical state turns pending only now), a
        readback or the check before a write."""
        if self.lifecycle.stop_requested():
            raise Stopped()
        if not self.connected():
            raise Ended("incomplete", "connection-lost", f"The connection to the server was lost before the {service} request; that request was not sent.")
        assert self.client is not None
        if effect:
            self.lifecycle.report("acting", "pending")
        self.requests[service] += 1
        try:
            return await asyncio.wait_for(call(self.client), self.timeout + 0.5)
        except Exception as error:  # noqa: BLE001
            if _missing(error):
                raise ResponseLost() from error
            raise


__all__ = ["Link", "NoAnswer", "ResponseLost", "Stopped", "short_policy"]
