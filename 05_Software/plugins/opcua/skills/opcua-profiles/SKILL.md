---
name: opcua-profiles
description: How to write an opcua-tool node profile - the server's application URI, the security policy, mode and pinned certificates, browse roots, variables by namespace URI with built-in types, units and limits, and methods with typed inputs and declared effects. Use when an OPC UA server needs a profile, or a call returns namespace-missing, type-mismatch or not-writable.
---
# opcua-profiles

A profile is a JSON file in the workbench (for example `opcua/skid.json`) that declares what opcua-tool may touch on
one server application. The plugin ships `profiles/example-skid.json` as a pattern.
`opcua-tool capabilities --profile FILE` checks it without contacting the server.

## Top level

- `format` 1, `name`, optional `note`.
- `server.applicationUri`: the application URI the server's endpoints report (`opcua-tool endpoints` shows it). A
  server that reports another one is refused (`identity-mismatch`).
- `security`: `policy` `Basic256Sha256` (or `Aes128_Sha256_RsaOaep`, `Aes256_Sha256_RsaPss`) with `mode` `Sign` or
  `SignAndEncrypt`, plus `serverCertificate` (the pinned server certificate file), `clientCertificate` and `clientKey`
  (the client application certificate with a SubjectAltName URI, and its unencrypted PEM key). Policy `None` with mode
  `None` takes no files and leaves messages unsigned and unencrypted: use it only on an isolated test bench, and say
  so. Prefer SignAndEncrypt.
- `browse` (optional): `roots` `[{name, node}]`, `maxDepth` 1-3, `maxReferences` 1-1000.

## Node ids

`nsu=<namespace URI>;s=<string id>` (or `i=<number>`, `g=<GUID>`, `b=<base64>`), for example
`nsu=urn:acme:skid;s=Pump1.Speed`; namespace 0 nodes alone, for example `i=2258` (CurrentTime). Never `ns=3;...`: a
namespace index can change when the server's configuration changes, and a profile must never silently address another
node. Find node ids with `opcua-tool browse` or the server's documentation.

## Points

`{name, node, type}` with `type` one of Boolean, SByte, Byte, Int16, UInt16, Int32, UInt32, Int64, UInt64, Float,
Double, String, DateTime, ByteString - the variable's DataType exactly (a read of another type fails as
`type-mismatch`). Optional `unit`, `tolerance` (engineering units, used for readback of Float/Double), `tag` (for
example the electrical designation M1), `note`.

Writable points: `writable: true` with `min` and `max` for numbers, `maxLength` for a String, nothing more for a
Boolean; optional `readback` (default true) and `effect` (1-200 characters, what the write does physically, for example
"starts pump P1"). Declare an effect for every write that moves, heats, opens or switches something: the agent must
then tell the user and add `--acknowledge-effect`.

## Methods

`{name, object, method, inputs [{name, type, min?, max?, maxLength?}], effect?}`: the object node the method belongs
to, the method node, and every input argument in the server's order with its limits. A method can make a machine act;
give it an `effect` unless it only reads.

## Checklist

- Copy the application URI and namespace URIs from `opcua-tool endpoints` and a browse, not from memory.
- Pin the server certificate only after the user confirmed its thumbprint.
- Keep limits within the machine's documented safe range, not the data type's range.
- Run `capabilities --profile` after every edit, then one `read` of the new points.
