# opcua-tool: operations, node profile, registry entry, security and results

Governs REQ-DATA-cc17ab09 and the opcua requirements that name this spec. The host side of the registry kind
`opcua-server` (schema and identity key) is `.agentic/specs/REQ-DATA-f2cbfc23.md` sections 1 and 2.

## 1 Backend and services

asyncua 2.1.0 (the asynchronous client, `auto_reconnect` off: the helper decides every reconnect) in the PEP 723
script `scripts/opcua_tool.py`. Transport: OPC UA binary over TCP (`opc.tcp`). Services sent: GetEndpoints (on a
discovery channel without a session), OpenSecureChannel, CloseSecureChannel, CreateSession, ActivateSession (Anonymous
identity), CloseSession, Read, Write, Browse, BrowseNext (and releasing a continuation point), Call,
CreateSubscription, CreateMonitoredItems, Publish, DeleteSubscriptions. No other service, no node outside the profile's
declarations and browse roots, no raw request, no server administration, no address or port scan. Verified against
the local test server only until a real server is connected (open blocker). No Companion Specification is assumed.

## 2 Command line

```text
opcua-tool --version | --help
opcua-tool capabilities [--profile FILE]
opcua-tool endpoints    --server ALIAS [--profile FILE]
opcua-tool browse       --server ALIAS --profile FILE [--root NAME]... [--depth N]
opcua-tool read         --server ALIAS --profile FILE [--point NAME]...
opcua-tool subscribe    --server ALIAS --profile FILE [--point NAME]... --duration S --interval MS
                        [--max-notifications N] [--reconnects N]
opcua-tool write        --server ALIAS --profile FILE --point NAME --value V [--acknowledge-effect]
opcua-tool call         --server ALIAS --profile FILE --method NAME [--arg NAME=VALUE]... [--acknowledge-effect]
opcua-tool release      --server ALIAS
```

Server operations (endpoints, browse, read, subscribe, write, call) take `--timeout MS` (100-10000, default 2000, per
request) and `--retries N` (0-2, default 1; section 7). Every operation except capabilities and release takes
`--run-id ID` (1-64 of `[A-Za-z0-9._-]`, a letter or digit at both ends) and `--results-dir DIR` (default
`electrical-automation-results`, inside the working directory, anywhere with `VERA_PATH_SCOPE=filesystem`, never under
`.vera`). `--profile` and the certificate files the profile names stay inside the same directories; a profile is a regular
file of at most 64 KiB, a certificate or key file at most 64 KiB. `--point` repeats up to 64 times; without it read and
subscribe take every point. `--root` names declared browse roots (none: all). `--depth` is 1-3 (default the profile's
`browse.maxDepth`). `--duration` is 1-3500 s (the subscribe rule's timeout is 3600 s), `--interval` 100-60000 ms (the
publishing interval and every item's sampling interval), `--max-notifications` 1-100000 (default 10000),
`--reconnects` 0-3 (default 1). `--arg` repeats once per declared input argument. Abbreviated options are refused. The
registry is the file `$OPCUA_REGISTRY` (VERA sets `<workbench>/lab/resources.json`).

## 3 Registry entry (kind `opcua-server`)

```json
{ "alias": "skid", "kind": "opcua-server", "endpoint": "opc.tcp://192.168.10.30:4840", "note": "pump skid PLC" }
```

- `endpoint`: `opc.tcp://<host>[:<port>][/<path>]`, at most 256 characters; host a name, an IPv4 address or a
  bracketed IPv6 address; port 1-65535 (4840 when absent); path printable ASCII without spaces. No user info, query or
  fragment.
- Optional `note` (at most 256 characters). Unknown keys are refused.
- Identity key: `opcua:<host lower-case, without brackets>:<port>`, so two runs on one server exclude each other.
- The helper always connects to this URL; an endpoint URL the server reports is never followed.

## 4 Node profile (a workbench JSON file)

```json
{
  "format": 1,
  "name": "Pump skid",
  "server": { "applicationUri": "urn:acme:skid:plc" },
  "security": { "policy": "Basic256Sha256", "mode": "SignAndEncrypt", "serverCertificate": "opcua/pki/server.der",
                "clientCertificate": "opcua/pki/vera.der", "clientKey": "opcua/pki/vera-key.pem" },
  "browse": { "roots": [ { "name": "pump", "node": "nsu=urn:acme:skid;s=Pump1" } ], "maxDepth": 2, "maxReferences": 200 },
  "points": [
    { "name": "speed", "node": "nsu=urn:acme:skid;s=Pump1.Speed", "type": "Double", "unit": "Hz", "tolerance": 0.01,
      "writable": true, "min": 0, "max": 50, "effect": "changes the speed of pump P1", "tag": "M1" },
    { "name": "running", "node": "nsu=urn:acme:skid;s=Pump1.Running", "type": "Boolean" }
  ],
  "methods": [
    { "name": "start", "object": "nsu=urn:acme:skid;s=Pump1", "method": "nsu=urn:acme:skid;s=Pump1.Start",
      "inputs": [ { "name": "speed", "type": "Double", "min": 0, "max": 50 } ], "effect": "starts pump P1" }
  ]
}
```

- `format` 1; `name` 1-128 characters; optional `note` (at most 256); `server.applicationUri` (1-256 printable ASCII,
  required): the application URI the server's endpoints must report (section 6).
- `security.policy`: `None`, `Basic256Sha256`, `Aes128_Sha256_RsaOaep` or `Aes256_Sha256_RsaPss`; `security.mode`:
  `None` exactly with policy `None`, else `Sign` or `SignAndEncrypt`. A policy other than `None` needs
  `serverCertificate` (the pinned server certificate, DER or PEM), `clientCertificate` (the client application instance
  certificate, DER or PEM, with a SubjectAltName URI that becomes the client's application URI) and `clientKey` (its
  unencrypted PEM private key); policy `None` takes none of them and gives the warning `security-none` on every server
  operation.
- Node ids are text: `nsu=<namespace URI>;<i|s|g|b>=<identifier>`, or `i=<n>` / `s=...` alone for namespace 0. A
  namespace index (`ns=`) is refused: indexes change, URIs do not.
- `points`: 0-256, unique `name` `^[a-z][a-z0-9_]{0,47}$`, `node`, `type` one of `Boolean`, `SByte`, `Byte`, `Int16`,
  `UInt16`, `Int32`, `UInt32`, `Int64`, `UInt64`, `Float`, `Double`, `String`, `DateTime`, `ByteString` (scalars
  only). Optional `unit` (at most 16), `tolerance` (finite, at least 0, default 0), `tag` (1-64 printable ASCII),
  `note` (at most 256). Writable points (`writable: true`, types other than `DateTime` and `ByteString`): numeric types
  need `min` and `max` (finite, min not above max, inside the type's range), `String` needs `maxLength` 1-1024,
  `Boolean` takes neither; optional `effect` (1-200 characters) and `readback` (default true). Write fields on a point
  that is not writable are refused.
- `methods`: 0-64, unique `name`, `object` and `method` node ids, `inputs` 0-16 `{name, type, min?, max?, maxLength?}`
  with the writable point rules per type, optional `effect` and `note`.
- `browse` (optional): `roots` 1-16 unique `{name, node}`, `maxDepth` 1-3 (default 1), `maxReferences` 1-1000
  (default 200).
- At least one point, method or browse root. Unknown keys are refused at every level.

## 5 Operations

| Operation | Server traffic | Physical state |
|---|---|---|
| capabilities | none: backend, limits, services, and with `--profile` its points, methods and roots | none |
| endpoints | GetEndpoints on a discovery channel; certificates saved as `endpoint-<n>.der` | unchanged |
| browse | session (section 6), then Browse/BrowseNext level by level from the roots | unchanged |
| read | session, then one Read of the Value attribute of every named point | unchanged |
| subscribe | session, one subscription with one monitored item per distinct node, Publish until the duration ends | unchanged |
| write | session, a Read of DataType and UserAccessLevel, one Write, then one Read when `readback` | confirmed, or unknown |
| call | session, one Call of the declared method on its object | unknown |
| release | none: VERA's cleanup after an interrupted run | unknown |

- read reports per point `{name, node, nodeId, type, variantType, value, status {code, name, severity},
  sourceTimestamp, serverTimestamp, unit?, tag?, check?}`. Severity follows the top two bits of the status code: good,
  uncertain, bad. A bad status (`bad-status`) or a variant type other than the declared type (`type-mismatch`) sets
  `check: fail` and status fail; an uncertain status gives the warning `uncertain`. Values: integers and Booleans as
  JSON, Float/Double as numbers (non-finite as null with `nonFinite`), DateTime as ISO 8601 UTC, ByteString as hex of
  at most 256 bytes and String at most 1024 characters (`truncated: true` beyond).
- write converts `--value` to the declared type before any connection: Boolean `true`, `false`, `1` or `0`; integers
  decimal within the type's range; Float/Double finite (Float within its range); String without control characters
  and at most `maxLength` characters. A numeric value outside `min`..`max` is `out-of-range`, text that is no value of
  the type `invalid-value`, a point not declared writable `not-writable`, an effect without `--acknowledge-effect`
  `effect-not-acknowledged`. On the session, a node the server does not know is `node-unknown`, a node whose DataType differs from the declared type is `type-mismatch`
  and one without the CurrentWrite bit in its UserAccessLevel `not-writable` (both blocked, nothing written). The Write
  carries a Variant of the declared type and no timestamps. A bad status answer is `write-rejected` (fail, physical
  unknown). The readback reads the Value once: equal (Float/Double within the point's tolerance, Float compared after
  rounding to single precision) is `readback: confirmed` (physical confirmed); else `readback-mismatch` (fail, physical
  unknown). Without readback the write is `readback: not-evaluated` (pass, physical unknown).
- call takes every declared input once as `--arg NAME=VALUE`, converted like a write value; a missing, repeated or
  undeclared argument is `arguments`. The result holds `call {method, object, inputs, outputs [{value, variantType}],
  status}`. A bad status of the call is `call-rejected` (fail); bad input-argument results are listed in
  `call.inputResults`. Physical state unknown: the
  server's answer is not an observation of the machine.
- browse follows HierarchicalReferences forward from each root, node classes Object, Variable and Method, at most 100
  references per node per request, BrowseNext for continuation points, level by level up to the depth, and stops at
  `maxReferences` found nodes in total (`truncated: true`, continuation points released). Each node: `{root, depth,
  parent, nodeId (nsu form), browseName, displayName, nodeClass, declared?}` where `declared` names the point or method
  with that node id.
- subscribe writes `notifications.csv` (`time_s, point, value, status, severity, source_timestamp, server_timestamp`)
  and per point `{samples, good, uncertain, bad, min?, max?, mean?, last, lastStatus, stale?}`. A monitored item the
  server refuses ends the run as fail `bad-status` naming the points; a subscription the server refuses is
  `subscription-refused` (fail), one it does not answer `timeout` (incomplete). Notifications beyond
  `--max-notifications` are dropped and counted (`dropped`), and the run ends incomplete with `overflow`. A status with
  the Overflow info bit is counted as `serverOverflow` per point.
- endpoints reports `[{index, url, securityPolicy, securityMode, userTokens, applicationUri, productUri,
  certificateSha256, certificateFile}]`; with `--profile` each endpoint also has `pinned: true|false`. A new
  certificate is never trusted by this: the user pins it by copying the file and naming it in the profile.

## 6 Session, certificates and identity

Every session operation (browse, read, subscribe, write, call) first opens a discovery channel (policy None, no
session, no identity) for GetEndpoints and closes it. Then, in this order, before any session:

1. The endpoint with exactly the declared policy and mode must be offered: otherwise `endpoint-not-offered` (blocked)
   with the offered pairs; no other endpoint is used.
2. Its `Server.ApplicationUri` must equal `server.applicationUri`: otherwise `identity-mismatch` (blocked).
3. With a policy other than None, the SHA-256 of the endpoint's certificate (the first of a chain) must equal the
   SHA-256 of the pinned `serverCertificate`: otherwise `server-certificate-changed` (blocked) with both thumbprints,
   and the presented certificate is saved as `server-certificate-presented.der` in the run folder.

The session then opens with the pinned certificate and the client certificate and key, and an Anonymous identity
token. A server that rejects the client certificate or the session (status BadSecurityChecksFailed,
BadCertificate..., BadIdentityToken..., BadUserAccessDenied or a closed channel during OpenSecureChannel,
CreateSession or ActivateSession) is `authentication-rejected` (fail), never retried. Then the NamespaceArray (i=2255)
is read and every namespace URI the operation's nodes name is resolved; a missing URI is `namespace-missing` (blocked,
no node request). The result holds `security {policy, mode, serverCertificateSha256?, clientCertificate {subject,
sha256}?}` and `session {applicationUri, namespaces {uri: index}}`. The client key is read only to build the secure
channel; its content is never printed, stored or logged. A client certificate that is expired, not yet valid, has no
SubjectAltName URI or does not match the key is refused as `client-certificate` before any connection; a key that is
encrypted or not PEM as `client-key`.

## 7 Errors, retries, reconnects and lost responses

- A connection that cannot be opened is `unreachable` (incomplete) before any request.
- A Read or Browse without an answer within `--timeout`, or whose connection dropped, is sent again up to `--retries`
  times, after a new session (section 6 again) when the connection is gone; still without an answer it ends as
  `timeout` (incomplete). A new session whose namespace array differs from the first one's ends the run as
  `namespace-changed` (incomplete) before any further request, except in subscribe, which builds its node ids again.
- A Write or Call is sent exactly once. Without an answer (timeout or a closed connection after sending) it is
  `response-lost` (incomplete, physical unknown): the result says the command may have been applied; it is not sent
  again, not read back, and no later node request follows (only CloseSession when the connection still stands). The
  physical state turns pending only when the Write or Call is about to be sent; the DataType and UserAccessLevel check
  before a write is sent once too (`timeout` without an answer, nothing written).
- subscribe checks the connection every 100 ms. When it drops, the gap starts, every point's last value is marked
  `stale`, and the helper reconnects up to `--reconnects` times (1 s apart, section 6 again each time) and creates the
  subscription again; the gap ends with the new subscription. Any gap ends the run incomplete with `gap` (a list of
  `{from_s, to_s}`), and a gap that never ended with `connection-lost`. Notifications after a gap are fresh values.
- Before any connection a call whose worst case could exceed the time VERA gives it is refused as `time-budget`. With
  `t` the timeout in seconds, `a` = 1 + retries, a session `S = 10t` (discovery 3t, connection 5t, namespace array
  2t), closing `C = 2t` and one request `r = t + 0.5`: endpoints `3t`; read `S + C + a·r + (a - 1)·S`; browse
  `S + C + n·a·r + (a - 1)·S` with `n = depth + ceil(maxReferences / 100) + 1`; write `S + C + 3r`; call `S + C + r`;
  all at most 110 s. subscribe: `S + 2r + duration + reconnects × (1 + S + 2r) + r + C` at most 3590 s.

## 8 Results and exit codes

Every operation prints one JSON document; operations with a run folder also write it as `result.json` and a
`report.md` to `<results-dir>/<run-id>/` (an existing folder is refused). Fields: `format` 1, `kind`
`opcua-tool-result`, `tool`, `version`, `operation`, `status` (`pass`, `fail`, `blocked`, `incomplete`, `error`),
`errors` `[{code, message, ...}]`, `warnings`, `startedAt`, `finishedAt`, `runId`, `resultPath`; server operations add
`server {alias, endpoint, registrySha256}`, `backend {asyncua}`, `security`, `session`, `requests` (count per service
the helper sent), `lifecycle {phases, physical, stopRequested}`; profile operations add `profile {path, sha256, name}`.
A previous unknown state VERA passes in `VERA_RESOURCE_STATE` gives the warning `previous-state-unknown`. The printed
document cuts `endpoints`, `browse.nodes`, `points`, `profile.points`, `profile.methods`, `subscription.stats`,
`warnings` and `errors` from the end until it fits 11000 UTF-16 units and counts the cuts in `omittedFromOutput`;
`result.json` keeps them whole. Exit codes: 0 pass, 1 fail, 2 blocked before any server effect, 3 incomplete or error.

## 9 Supervision

The run reports phases `start`, `identified`, `acting`, `cleaning`, `released` and the physical state through
`$VERA_RUN_CONTROL/state.json`, and stops at the next safe point (between requests, and every 100 ms of a
subscription) when VERA creates `stop` there: status incomplete with `stopped`; the subscription is deleted and the
session closed when the connection still stands. A request already sent is not cancelled. On Linux SIGTERM ends the
run the same way. `release` opens nothing and reports `released` with physical unknown, which the runner records as an
unconfirmed cleanup (`cleanup: failed`).
