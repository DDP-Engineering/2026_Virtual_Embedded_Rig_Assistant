# opcua

Bounded OPC UA client operations on a declared server. One program, `opcua-tool`, a PEP 723 script pinned to asyncua
2.1.0, which VERA installs with its own uv.

## What it does and does not do

| Supported | Not supported |
|---|---|
| `opc.tcp` binary transport | HTTPS and WebSocket transports, reverse connect |
| Security policies None, Basic256Sha256, Aes128_Sha256_RsaOaep, Aes256_Sha256_RsaPss; modes Sign and SignAndEncrypt | Deprecated policies (Basic128Rsa15, Basic256) |
| Anonymous user identity | User name and X.509 user identity tokens (planned with a host credential scope) |
| Scalar variables of the built-in types Boolean, SByte, Byte, Int16, UInt16, Int32, UInt32, Int64, UInt64, Float, Double, String (read and write), DateTime and ByteString (read) | Arrays, structures, events, alarms, history, Companion Specification types |

Services sent: GetEndpoints (discovery, without a session), OpenSecureChannel, CreateSession, ActivateSession, Read,
Write, Browse, BrowseNext, Call, CreateSubscription, CreateMonitoredItems, Publish, DeleteSubscriptions, CloseSession.
No raw request, no node outside the profile, no server administration and no network scan. Windows x64 and native
Ubuntu x64 are the targets; neither has seen a real server: the tests run against a local test server only.

## Declare the server

`lab/resources.json` (the bench registry shared with the other lab plugins):

```json
{ "format": 1, "resources": [
  { "alias": "skid", "kind": "opcua-server", "endpoint": "opc.tcp://192.168.10.30:4840", "note": "pump skid PLC" } ] }
```

The endpoint is `opc.tcp://<host>[:<port>][/<path>]` (port 4840 when absent); the helper always connects to it and
never follows another URL the server reports. Every run on a server reserves `opcua:<host>:<port>` across VERA windows
and the CLI, so a second run on the same server is BUSY.

## Certificates and trust

The server certificate is pinned, never accepted by itself:

1. `opcua-tool endpoints --server skid` lists the endpoints (policy, mode, user tokens, application URI) without a
   session and saves each certificate as `endpoint-<n>.der` in the run folder, with its SHA-256 thumbprint.
2. Compare the thumbprint with the server (its certificate page or administrator), copy the file into the workbench
   (for example `opcua/pki/server.der`) and name it in the profile's `security.serverCertificate`.
3. Create the client application certificate (DER or PEM, with a SubjectAltName URI that becomes VERA's application
   URI) and its unencrypted PEM key, for example with `openssl` or the server vendor's tool, and name them in
   `security.clientCertificate` and `security.clientKey`. Put the client certificate into the server's trust list.

Before every session the helper checks that the server offers the declared policy and mode (`endpoint-not-offered`
otherwise, never a weaker endpoint), that it reports the declared application URI (`identity-mismatch`), and that it
presents the pinned certificate (`server-certificate-changed`, with both thumbprints and the presented certificate
saved for review). A server that rejects the client certificate is `authentication-rejected`, never retried. The
client key file stays in the workbench: keep it out of version control and shared folders. Its content never appears
in output or results; results name certificates by subject and thumbprint.

## The profile

A JSON file in the workbench (example in `profiles/`): `format` 1, `name`, `server.applicationUri`, `security`,
optional `browse` (`roots` by name and node, `maxDepth` 1-3, `maxReferences` 1-1000), up to 256 `points` (`name`,
`node`, `type`, optional `unit`, `tolerance`, `tag`, `note`; writable points with `min`/`max`, or `maxLength` for a
String, optional `effect` and `readback`) and up to 64 `methods` (`object`, `method`, typed `inputs` with limits,
optional `effect`). Node ids are `nsu=<namespace URI>;s=...` (or `i=`, `g=`, `b=`); a namespace index `ns=` is
refused, because a server may renumber its namespaces. Every session resolves the URIs again
(`namespace-missing` when one is gone).

## Operations

| Operation | Risk | What it does |
|---|---|---|
| `capabilities [--profile P]` | safe | backend, limits and a profile's nodes, without a server |
| `release --server A` | safe | VERA's cleanup: records the server state unknown, opens nothing |
| `endpoints --server A [--profile P]` | device-read | endpoints and certificates, without a session |
| `browse --server A --profile P [--root N]... [--depth D]` | device-read | the nodes below declared roots, within the limits |
| `read --server A --profile P [--point N]...` | device-read | value, type, status and timestamps of declared variables |
| `subscribe ... --duration S --interval MS [--max-notifications N] [--reconnects R]` | device-read | data changes into `notifications.csv` with statistics |
| `write --server A --profile P --point N --value V [--acknowledge-effect]` | device-write | one writable variable within its limits, sent once, read back once |
| `call --server A --profile P --method M [--arg NAME=VALUE]... [--acknowledge-effect]` | device-write | one declared method, sent once |

Server operations take `--timeout MS` (100-10000, default 2000) and `--retries N` (0-2, default 1): a Read or Browse
without an answer is sent again, after a new session when the connection dropped; a Write or Call is sent once. A
Write or Call without an answer is `response-lost`: it may have been applied, it is not sent again and not read back.
A bad status of a read value or a value of another type than declared fails the read; an uncertain status is a
warning. A subscription that loses its connection reconnects up to `--reconnects` times (default 1), marks the last
values stale for the gap and ends incomplete (`gap`, or `connection-lost`); notifications beyond
`--max-notifications` are dropped and counted (`overflow`).

Results go to `electrical-automation-results/<run-id>/` (result.json, report.md, notifications.csv for a
subscription, endpoint certificates). Exit codes: 0 pass, 1 fail, 2 blocked before any server effect, 3 incomplete or
error.

## Tests

`tests/plugins/opcua.test.ts` runs the helper against `tests/support/opcua-test-server.py`: an asyncua server on
127.0.0.1 behind a TCP proxy that parses OPC UA chunk headers itself, counts request types and injects faults
(dropped responses, delays, cut connections), with throwaway certificates generated per run. The test Python needs
asyncua 2.1.0. It is offline evidence only; a real server, a softPLC and native Ubuntu are still pending.
