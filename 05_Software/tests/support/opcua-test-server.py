"""Local OPC UA test server for tests/plugins/opcua.test.ts, on 127.0.0.1 only.

An asyncua Server holds the fixture nodes; clients reach it through a TCP proxy written here without the OPC UA
library. The proxy cuts the byte stream into OPC UA chunks by their 8-byte headers, reads the security policy URI of
each OpenSecureChannel request and, on a channel without security, the type id of each service request; it logs every
request as a JSON line and injects faults by request type: `drop` (forward, then close the connection, as a lost
response), `swallow` (never forward, never answer) and `delay`. Creating the file `<log>.cut` closes every live
connection once. The helper under test and this server share asyncua; the request counts and faults the tests rely on
come from the proxy only.

    python opcua-test-server.py --make-certs DIR
    python opcua-test-server.py --config CONFIG.json --log LOG.jsonl

`--make-certs` writes throwaway self-signed certificates (DER `.der` and PEM `.crt`) and unencrypted PKCS#8 keys (PEM): server, server2
(another key, same application URI) and client. The server prints `READY {"port": <proxy>, "direct": <server>}`.
"""

from __future__ import annotations

import argparse
import asyncio
import datetime
import ipaddress
import json
import logging
import struct
import sys
import time
from pathlib import Path
from typing import Any

HOST = "127.0.0.1"
# Binary encoding ids of the service requests (OPC UA Part 6, NodeIds.csv), so the proxy names a request without the
# OPC UA library.
REQUESTS = {
    428: "getendpoints",
    446: "opensecurechannel",
    461: "createsession",
    467: "activatesession",
    473: "closesession",
    527: "browse",
    533: "browsenext",
    631: "read",
    673: "write",
    712: "call",
    751: "createmonitoreditems",
    787: "createsubscription",
    826: "publish",
    847: "deletesubscriptions",
}
NONE_POLICY = b"http://opcfoundation.org/UA/SecurityPolicy#None"


def make_certs(folder: Path) -> None:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

    folder.mkdir(parents=True, exist_ok=True)
    for name, uri in (("server", "urn:vera:test:server"), ("server2", "urn:vera:test:server"), ("client", "urn:vera:test:client")):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, f"VERA test {name}")])
        now = datetime.datetime.now(datetime.timezone.utc)
        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(subject)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=30))
            .add_extension(
                x509.SubjectAlternativeName(
                    [x509.UniformResourceIdentifier(uri), x509.DNSName("localhost"), x509.IPAddress(ipaddress.ip_address(HOST))]
                ),
                critical=False,
            )
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(
                x509.KeyUsage(
                    digital_signature=True, content_commitment=True, key_encipherment=True, data_encipherment=True,
                    key_agreement=False, key_cert_sign=False, crl_sign=False, encipher_only=False, decipher_only=False,
                ),
                critical=True,
            )
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH, ExtendedKeyUsageOID.CLIENT_AUTH]), critical=False)
            .sign(key, hashes.SHA256())
        )
        (folder / f"{name}.der").write_bytes(cert.public_bytes(serialization.Encoding.DER))
        (folder / f"{name}.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        (folder / f"{name}-key.pem").write_bytes(
            key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        )


class Proxy:
    """Forwards bytes between a client and the server, chunk by chunk, logging and faulting requests."""

    def __init__(self, upstream: int, log: Path, faults: list[dict]) -> None:
        self.upstream = upstream
        self.log = log
        self.faults = [dict(fault, seen=0) for fault in faults]
        self.connections: list[tuple[asyncio.StreamWriter, asyncio.StreamWriter]] = []
        self.started = time.monotonic()
        self.number = 0

    def write_log(self, entry: dict) -> None:
        entry["t"] = round(time.monotonic() - self.started, 3)
        with self.log.open("a", encoding="utf-8", newline="\n") as handle:
            handle.write(json.dumps(entry) + "\n")

    def fault(self, request: str) -> dict | None:
        for fault in self.faults:
            if fault.get("request") != request:
                continue
            fault["seen"] += 1
            if fault["seen"] <= fault.get("skip", 0):
                continue
            times = fault.get("times", 1)
            if times != -1 and fault["seen"] - fault.get("skip", 0) > times:
                continue
            return fault
        return None

    async def watch_cuts(self) -> None:
        cut = Path(str(self.log) + ".cut")
        while True:
            await asyncio.sleep(0.05)
            if cut.exists():
                cut.unlink()
                self.write_log({"event": "cut", "connections": len(self.connections)})
                for pair in list(self.connections):
                    for writer in pair:
                        writer.close()

    async def handle(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.number += 1
        number = self.number
        try:
            up_reader, up_writer = await asyncio.open_connection(HOST, self.upstream)
        except OSError:
            writer.close()
            return
        pair = (writer, up_writer)
        self.connections.append(pair)
        self.write_log({"event": "connect", "conn": number})
        state = {"plain": True}
        try:
            await asyncio.gather(self.client_to_server(reader, up_writer, writer, number, state), self.server_to_client(up_reader, writer, number, state))
        except (ConnectionError, asyncio.IncompleteReadError, OSError):
            pass
        finally:
            for side in pair:
                side.close()
            if pair in self.connections:
                self.connections.remove(pair)
            self.write_log({"event": "close", "conn": number})

    @staticmethod
    def forward(up_writer: asyncio.StreamWriter, data: bytes) -> None:
        if not up_writer.is_closing():
            up_writer.write(data)

    @staticmethod
    async def chunk(reader: asyncio.StreamReader) -> bytes:
        header = await reader.readexactly(8)
        size = struct.unpack_from("<I", header, 4)[0]
        return header + await reader.readexactly(size - 8)

    async def client_to_server(self, reader, up_writer, writer, number, state) -> None:
        while True:
            data = await self.chunk(reader)
            kind = data[:3].decode("ascii", "replace")
            entry: dict = {"conn": number, "dir": "c2s", "msg": kind, "len": len(data)}
            request = None
            if kind == "OPN":
                length = struct.unpack_from("<i", data, 12)[0]
                policy = data[16 : 16 + length] if length > 0 else b""
                state["plain"] = policy == NONE_POLICY
                entry["policy"] = policy.decode("ascii", "replace").rsplit("#", 1)[-1]
                request = "opensecurechannel"
            elif kind == "MSG" and data[3:4] in (b"F", b"C"):
                if state["plain"] and len(data) >= 28 and data[24] == 1:
                    code = struct.unpack_from("<H", data, 26)[0]
                    request = REQUESTS.get(code, f"type-{code}")
                    entry["hex"] = data[24:].hex()[:8192]
                else:
                    request = "encrypted"
            if request:
                entry["request"] = request
            fault = self.fault(request) if request else None
            if fault:
                entry["fault"] = fault["action"]
            self.write_log(entry)
            if fault and fault["action"] == "swallow":
                continue
            if fault and fault["action"] == "delay":
                # Forwarded later without holding back the requests behind it, as a slow server would answer.
                asyncio.get_running_loop().call_later(fault.get("ms", 1000) / 1000, self.forward, up_writer, data)
                continue
            if fault and fault["action"] == "drop":
                # From here on nothing the server sends reaches the client.
                state["mute"] = True
            up_writer.write(data)
            await up_writer.drain()
            if fault and fault["action"] == "drop":
                # The server receives and applies the request; its answer never reaches the client.
                await asyncio.sleep(0.3)
                writer.close()
                up_writer.close()
                return

    async def server_to_client(self, up_reader, writer, number, state) -> None:
        while True:
            data = await self.chunk(up_reader)
            kind = data[:3].decode("ascii", "replace")
            entry: dict = {"conn": number, "dir": "s2c", "msg": kind, "len": len(data)}
            if kind == "MSG" and state["plain"] and len(data) >= 28 and data[24] == 1:
                entry["type"] = struct.unpack_from("<H", data, 26)[0]
                entry["hex"] = data[24:].hex()[:8192]
            if state.get("mute"):
                entry["fault"] = "dropped"
                self.write_log(entry)
                continue
            self.write_log(entry)
            writer.write(data)
            await writer.drain()


async def serve(config: dict, log: Path) -> None:
    from asyncua import Server, ua
    from asyncua.crypto.validator import ServiceError

    logging.disable(logging.CRITICAL)
    certs = Path(config["certs"])
    server = Server()
    await server.init()
    server.set_endpoint(f"opc.tcp://{HOST}:{config.get('serverPort', 0) or 0}/vera")
    server.set_server_name("VERA test server")
    await server.set_application_uri(config.get("applicationUri", "urn:vera:test:server"))
    cert = config.get("cert", "server")
    await server.load_certificate(str(certs / f"{cert}.der"))
    await server.load_private_key(str(certs / f"{cert}-key.pem"))
    policies = {
        "None": ua.SecurityPolicyType.NoSecurity,
        "Basic256Sha256_Sign": ua.SecurityPolicyType.Basic256Sha256_Sign,
        "Basic256Sha256_SignAndEncrypt": ua.SecurityPolicyType.Basic256Sha256_SignAndEncrypt,
    }
    server.set_security_policy([policies[name] for name in config.get("policies", ["None", "Basic256Sha256_SignAndEncrypt"])])
    if config.get("rejectClient"):

        async def reject(_certificate, _description) -> None:
            raise ServiceError(ua.StatusCodes.BadCertificateUntrusted)

        server.set_certificate_validator(reject)
    for index in range(config.get("padNamespaces", 0)):
        await server.register_namespace(f"urn:vera:test:pad{index + 1}")
    nodes: dict[str, Any] = {}
    namespace = config.get("namespace", "urn:vera:test:pump")
    if namespace:
        ns = await server.register_namespace(namespace)
        pump = await server.nodes.objects.add_object(ua.NodeId("Pump1", ns), ua.QualifiedName("Pump1", ns))

        async def variable(name: str, value, kind, writable: bool = False):
            node = await pump.add_variable(ua.NodeId(f"Pump1.{name}", ns), ua.QualifiedName(name, ns), ua.Variant(value, kind))
            if writable:
                await node.set_writable()
            nodes[name] = node
            return node

        await variable("Speed", 12.5, ua.VariantType.Double, True)
        await variable("Mode", 7, ua.VariantType.Int16, True)
        await variable("Count", -42, ua.VariantType.Int32)
        await variable("Running", True, ua.VariantType.Boolean)
        await variable("Label", "pump one", ua.VariantType.String, True)
        await variable("Total", 2**40 + 5, ua.VariantType.UInt64)
        await variable("Ratio", 0.25, ua.VariantType.Float, True)
        await variable("Counter", 0, ua.VariantType.UInt32)
        await variable("Locked", 3.0, ua.VariantType.Double)
        sensor = await variable("Sensor", 1.0, ua.VariantType.Double)
        await sensor.write_value(ua.DataValue(ua.Variant(None, ua.VariantType.Null), StatusCode=ua.StatusCode(ua.StatusCodes.BadSensorFailure)))
        level = await variable("Level", 4.5, ua.VariantType.Double)
        await level.write_value(ua.DataValue(ua.Variant(4.5, ua.VariantType.Double), StatusCode=ua.StatusCode(ua.StatusCodes.UncertainLastUsableValue)))
        clamped = await variable("Clamped", 10.0, ua.VariantType.Double, True)

        def clamp(node_data, attr, value) -> None:
            # The server keeps at most 40.0: a write above reads back 40.0.
            kept = min(float(value.Value.Value), 40.0)
            node_data.attributes[attr].value = ua.DataValue(ua.Variant(kept, ua.VariantType.Double))

        server.iserver.aspace.set_attribute_value_setter(clamped.nodeid, ua.AttributeIds.Value, clamp)
        guarded = await variable("Guarded", 1.0, ua.VariantType.Double, True)

        def guard(_node_data, _attr, _value) -> None:
            # Writable by its access level, yet every write is refused with a bad status.
            raise ua.UaStatusCodeError(ua.StatusCodes.BadOutOfRange)

        server.iserver.aspace.set_attribute_value_setter(guarded.nodeid, ua.AttributeIds.Value, guard)

        async def start(parent, speed):
            if speed.Value > 45:
                return ua.StatusCode(ua.StatusCodes.BadInvalidArgument)
            await nodes["Running"].write_value(True)
            await nodes["Speed"].write_value(float(speed.Value))
            return [ua.Variant(True, ua.VariantType.Boolean)]

        speed_arg = ua.Argument()
        speed_arg.Name = "speed"
        speed_arg.DataType = ua.NodeId(ua.ObjectIds.Double)
        speed_arg.ValueRank = -1
        started_arg = ua.Argument()
        started_arg.Name = "started"
        started_arg.DataType = ua.NodeId(ua.ObjectIds.Boolean)
        started_arg.ValueRank = -1
        await pump.add_method(ua.NodeId("Pump1.Start", ns), ua.QualifiedName("Start", ns), start, [speed_arg], [started_arg])
    async with server:
        port = server.bserver._server.sockets[0].getsockname()[1]  # noqa: SLF001 - the bound port of port 0
        proxy = Proxy(port, log, config.get("faults", []))
        listener = await asyncio.start_server(proxy.handle, HOST, config.get("proxyPort", 0))
        tasks = [asyncio.create_task(proxy.watch_cuts())]
        if "Counter" in nodes:

            async def count() -> None:
                value = 0
                while True:
                    await asyncio.sleep(0.1)
                    value += 1
                    await nodes["Counter"].write_value(ua.Variant(value, ua.VariantType.UInt32))

            tasks.append(asyncio.create_task(count()))
        print("READY " + json.dumps({"port": listener.sockets[0].getsockname()[1], "direct": port}), flush=True)
        async with listener:
            await listener.serve_forever()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--make-certs")
    parser.add_argument("--config")
    parser.add_argument("--log")
    args = parser.parse_args()
    if args.make_certs:
        make_certs(Path(args.make_certs))
        return 0
    config = json.loads(Path(args.config).read_text(encoding="utf-8"))
    asyncio.run(serve(config, Path(args.log)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
