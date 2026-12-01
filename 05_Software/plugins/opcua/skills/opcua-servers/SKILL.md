---
name: opcua-servers
description: How to work with an OPC UA server through opcua-tool - declare the server, list its endpoints and pin its certificate, browse below declared roots, read variables with status and timestamps, subscribe for a bounded time, write a setpoint with readback and call a method. Use whenever a task reads or changes a PLC, SCADA or softPLC over OPC UA.
---
# opcua-servers

Every call names a server declared in `lab/resources.json` (`--server ALIAS`) and, except endpoints, a profile of
declared nodes (`--profile FILE`, see the opcua-profiles skill). There is no raw service, no free node id and no
scan: if a node is not in the profile, add it to the profile first (browse helps to find it).

## Before the first call

1. The user declares the server in `lab/resources.json`, kind `opcua-server`:
   `{"alias": "skid", "kind": "opcua-server", "endpoint": "opc.tcp://192.168.10.30:4840"}`.
2. `opcua-tool endpoints --server skid` lists the endpoints (security policy, mode, user tokens, application URI) and
   the certificate thumbprint of each, without opening a session, and saves each certificate in the run folder.
3. The user confirms the thumbprint with the server's owner and pins the certificate: copy the saved `.der` into the
   workbench and name it in the profile's `security.serverCertificate`. Never pin a certificate on the user's behalf
   without showing its thumbprint: a changed certificate is how a wrong or impersonated server shows itself.

## Calls

- `opcua-tool browse --server skid --profile opcua/skid.json [--root pump] [--depth 2]`: nodes below declared roots,
  with node ids by namespace URI, browse names and the declared point or method each matches. `truncated: true` means
  the reference limit cut the list.
- `opcua-tool read --server skid --profile opcua/skid.json --point speed --point running`: value, variant type, status
  (name and severity good/uncertain/bad) and source and server timestamps per point. A bad status or another type than
  declared fails the read; uncertain values come with a warning. Report values with their status, never a bad or stale
  value as current.
- `opcua-tool subscribe ... --duration 60 --interval 500`: data changes into `notifications.csv`, statistics per point.
  `--max-notifications` bounds the rows (`overflow` when exceeded). When the connection drops, the run reconnects up to
  `--reconnects` times; the result is never pass then: `gap` or `connection-lost`, and the CSV marks values `stale`.
- `opcua-tool write --server skid --profile opcua/skid.json --point speed --value 25`: only a point declared writable,
  within its limits; the node's data type and access level are checked first; sent once, read back once (`readback:
  confirmed`, or `readback-mismatch`).
- `opcua-tool call --server skid --profile opcua/skid.json --method start --arg speed=20`: only a declared method,
  every declared input exactly once.
- A point or method with a declared `effect` needs `--acknowledge-effect`: first tell the user what it does physically
  (quote the effect), then repeat the call with the flag.

## When something goes wrong

- `response-lost`: the write or call may have been applied. It was not sent again. Read the point (or the machine's
  state) before deciding anything, and never repeat the command without the user.
- `server-certificate-changed`, `identity-mismatch`, `endpoint-not-offered`: nothing was sent to a session. Show the
  user the thumbprints or URIs; do not change the profile's pin or security to make the call pass.
- `namespace-missing`, `type-mismatch`, `not-writable`, `node-unknown`: the server's address space differs from the
  profile; browse and fix the profile with the user.
- `authentication-rejected`: the server does not trust the client certificate (or revoked it). The user adds it to
  the server's trust list.
- `timeout`, `unreachable`: the server did not answer; nothing changed.
- BUSY: another run (in any VERA window or the CLI) holds this server; wait for it.
