<!--
SPDX-FileCopyrightText: 2026 DDP Engineering
SPDX-License-Identifier: LicenseRef-PolyForm-Noncommercial-1.0.0
-->

# REQ-FUNC-4f6389c5 — Record one machine snapshot per session

Covers the snapshot data, its collection on Windows and Linux (REQ-FUNC-4f6389c5,
REQ-REL-88f80f78, REQ-FUNC-23917ffb), the Machine block (REQ-FUNC-90aa3568) and the
local time line (REQ-FUNC-ccb22310). Nothing is masked or filtered: every value goes
to the model provider the user chose.

## Behavior

**Setting.** `agent.environment_context` in `workbench.yaml` is a boolean; absent means
on (REQ-DATA-27aa1ed7). Any other value is invalid (REQ-DATA-f6345050).

**Choice.** The first ordinary request of a session records the choice together with the
prompt role in one `session.updated` event: `environmentContext` (boolean) and, when it
is true, `environment` (the snapshot). Resolution order for a session (REQ-FUNC-a1cd50fc):

1. a recorded `environmentContext` wins;
2. a session that has a `turn.started` but no recorded `environmentContext` uses off;
3. otherwise the workbench's current setting; it is recorded at the first ordinary request.

Plan-review prompts never carry the block. Later turns, Compact now and a reopened store
use the recorded choice and snapshot; nothing refreshes the snapshot.

**Collection** (REQ-FUNC-4f6389c5). Before an ordinary send, the host's preparation asks
the session service to prepare the snapshot. When the session would record "on" at that
request and has no snapshot staged, the service collects one and keeps it in memory for
that session; the first ordinary request records the staged snapshot. A staged snapshot of
a session whose first request records "off" is discarded.

**Without preparation** (REQ-FUNC-23917ffb). A delegated child session records its parent
session's recorded snapshot when there is one. Otherwise the session records the immediate
parts (system, folders and the Git branch or detached HEAD read from the `.git` HEAD file)
with Git changes unknown and the serial ports unavailable.

**Bounds** (REQ-REL-88f80f78). The Git probe and the serial probe run in parallel; each
settles within 5 s. A probe that fails, exits non-zero (except Git's "not a git
repository") or is late becomes `unavailable`, a late process is terminated, and the send
continues. The system part is read from the operating system without a process; when it
throws it is `unavailable`.

## Data / interface

`shared/src/machine.ts`, re-exported by `@vera/shared`:

```ts
machineSnapshotSchema = z.strictObject({
  system: z.discriminatedUnion("state", [
    z.strictObject({ state: "known", os: string≤200, version: string≤200, build?: string≤200,
      arch: string≤40, cpu: string≤200, cores: positive int, memoryBytes: non-negative int }),
    z.strictObject({ state: "unavailable" }),
  ]),
  folders: z.strictObject({ workbench: string≤4096, additional: string≤4096[] (≤64) }),
  git: z.discriminatedUnion("state", [
    z.strictObject({ state: "repository", branch?: string≤250, commit?: string≤64, changes?: boolean }),
    z.strictObject({ state: "none" }),
    z.strictObject({ state: "unavailable" }),
  ]),
  serial: z.discriminatedUnion("state", [
    z.strictObject({ state: "listed", ports: { name: string≤200, description?: string≤200,
      manufacturer?: string≤200, usb?: { vendorId: /^[0-9a-f]{4}$/, productId: /^[0-9a-f]{4}$/ } }[] (≤64) }),
    z.strictObject({ state: "unavailable" }),
  ]),
})
```

Longer strings are cut to their limit before parsing; more than 64 ports or folders keep the first 64.

**System** (no process): Windows `os` is `os.version()` with `Windows 10` replaced by
`Windows 11` when the build is 22000 or later, `version` is `os.release()` (for example
`10.0.26300`) and `build` its third number. Linux `os` is `PRETTY_NAME` from
`/etc/os-release` (else `os.type()`), `version` is `os.release()` (the kernel) and `build`
is `os.version()`. `arch` is `os.arch()`, `cpu` is the first `os.cpus()` model (trimmed),
`cores` is `os.availableParallelism()`, `memoryBytes` is `os.totalmem()`.

**Folders:** the workbench folder and the additional folders as configured, absolute.

**Git:** `git status --porcelain=v2 --branch --untracked-files=no` in the workbench folder
with the host's PATH, `LC_ALL=C` and `GIT_OPTIONAL_LOCKS=0`. `# branch.head <name>` gives
`branch` (absent when `(detached)`), `# branch.oid <sha>` gives `commit` as its first 7
characters (absent when `(initial)`), any line that does not start with `#` sets
`changes: true`, otherwise `changes: false`. Exit 128 whose stderr contains
`not a git repository` gives `{state: "none"}`. Untracked files are not changes.

**Serial, Windows:** System32 `pnputil.exe /enum-devices /class Ports /connected /format xml`,
started in its own process group without a console (it must not share the CLI's pseudo console).
Each `<Device>` whose `<DeviceDescription>` (the displayed name: the friendly name when the
device has one) ends with `(COM<n>)` is a port `COM<n>`; `description` is that name without the
suffix, `manufacturer` is `<ManufacturerName>`, and `usb` comes from `VID_xxxx` followed by
`&` or `+` and `PID_xxxx` in the `InstanceId` attribute (lower case). XML character
entities are decoded. pnputil gets half the serial part's limit. Its listing is not used, and
the ports come from System32 Windows PowerShell instead, when pnputil cannot be started, is
late, exits non-zero, prints no `<PnpUtil>` document (builds without `/format xml`), has a
`<Device>` element without a readable `InstanceId`, or a device's text does not decode as UTF-8
(pnputil writes the ANSI code page under its UTF-8 declaration). The query runs
`-NoProfile -NonInteractive -EncodedCommand` with
`Get-CimInstance Win32_PnPEntity -Filter "PNPClass='Ports'"`, keeping devices whose name
ends with `(COM<n>)`, written as JSON (`Name`, `Manufacturer`, `PNPDeviceID`), mapped the
same way, with the time pnputil left; under 50 ms left, the serial ports are unavailable.

**Serial, Linux:** each entry of `/sys/class/tty` with a `device` link is a port
`/dev/<name>`, except a `platform` device bound to the `serial8250` driver (the 8250
placeholder ports with no hardware behind them); board UARTs such as a Raspberry Pi's
PL011 are platform devices with another driver and stay listed. A tree that cannot be read
writes the serial ports as unavailable. When the subsystem is `usb-serial` the USB
interface is the device's parent, when it is `usb` the device itself; the USB device is the
interface's parent, and its `idVendor`, `idProduct`, `manufacturer` and `product` give
`usb`, `manufacturer` and `description`. Ports are sorted by name.

**Machine block** (REQ-FUNC-90aa3568), after the Environment block and before the Bypass
paragraph, identical for every set of prompt roles, LF separated:

```
Machine (recorded when this session started; not refreshed):
- OS: Windows 11 Enterprise, version 10.0.26300, build 26300, x64
- CPU: 13th Gen Intel(R) Core(TM) i7-13700H, 20 logical cores
- RAM: 31.7 GiB total
- Workbench folder: F:\bench
- Additional folders: D:\Temp; E:\logs
- Git: branch master, commit 7e5cb85, uncommitted changes
- Serial ports:
  - COM5: USB Serial Device; Microsoft; USB 2341:0043
```

- System unavailable: `- OS, CPU and RAM: unavailable` replaces the three lines; a missing
  build drops `, build …`.
- No additional folders: `- Additional folders: none`.
- Git: `not a Git repository`, `unavailable`, `detached` instead of `branch <name>`, no
  commit part without a commit, `no uncommitted changes`, and `uncommitted changes
  unavailable` when `changes` is unknown.
- Serial: `- Serial ports: none found` for an empty list, `- Serial ports: unavailable`;
  a port line joins name, then `: ` and the present parts of description, manufacturer and
  `USB vvvv:pppp` with `; `.
- RAM is `memoryBytes / 2^30` with one decimal.

The block is a prompt section of kind `machine`, counted as Environment in the context
breakdown.

**Time line** (REQ-FUNC-ccb22310): when the session's recorded choice is on, the runtime
builds the model's copy of each user message (typed, queued, steering or a parent agent's
instruction, except a plan review) as `[Local time: YYYY-MM-DD HH:mm <IANA zone> (UTC±HH:MM)]`, a newline, then
the existing content; a branch note goes before the line. Time and zone are the host's at the message's send timestamp. The
line is part of the stored model transcript, so every later request sends the same text;
the `message.user` event keeps the user's text alone (REQ-UX-2ebed62c).

## Examples

- A folder outside any repository: `- Git: not a Git repository`.
- A Git probe that runs 5 s: `- Git: unavailable`, the request is sent.
- No ports: `- Serial ports: none found`; pnputil and Windows PowerShell both failing: `- Serial ports: unavailable`.
- Time line in Bucharest on 2026-12-20 at 15:42 local: `[Local time: 2026-12-20 15:42 Europe/Bucharest (UTC+02:00)]`.

## Verification

Core unit tests render the block for full, unavailable and fallback snapshots, parse Git
output for a clean, changed, detached and initial repository and a folder outside a
repository, parse the Windows JSON and a Linux sysfs tree (directory junctions on Windows),
and time out a slow serial probe. Session tests cover recording, reuse after restart, a
setting change after the first request, delegated children and the time line.
