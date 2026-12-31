# Official plugins: CAN, network capture and bus transactions

## Routing

Select for `can-python` (program `can`, a PEP 723 python-can script: list, listen-only capture, send, replay; skills
can-capture and can-transmit); `can-dbc` (pip cantools plus the `can-decode` script; skill can-decode);
`wireshark-tshark` (typed offline capture evidence, generic program risk classification, and bounded
live capture through the user's TShark); `wireshark-dumpcap` (typed, approved local acquisition with
short and rolling PCAPNG); and `bus-tools` (program `bus-tool`, a pinned flatbuffers/pyserial PEP 723 script:
I2C, SPI and UART transactions through a Bus Pirate 5/6 in BPIO2 mode declared in `lab/resources.json`, with
devices, capabilities, identify, pins, scan, configure-bus, read-register, write-register, transfer, sequence,
capture, release and report, the bus taken from a profile file or from the call's options; skills bus-transactions
and bus-profiles).

For bus-tools, start at plugins/bus-tools/plugin.yaml, scripts/bus_tool.py and scripts/bus_support/ (cli.py dispatch
and argument limits, registry.py bus-adapter entries, profile.py bus profiles, their defaults and `from_options`,
ports.py identity keys, adapter.py the binary-port link, late-reply discard and pin readings, bpio.py FlatBuffers
slots, cobs.py, operations.py the plan of steps, the operation flow and final state, lifecycle.py,
report.py) with spec .agentic/specs/REQ-DATA-634d35da.md; tests/plugins/bus-tools.test.ts and
tests/fixtures/bus-tools/fake-serial (a simulated Bus Pirate 5 in BPIO2 mode with I2C, SPI and UART targets, whose
error text, async UART data and pin labels follow the firmware source - offline evidence only) own its coverage. Its workspace.py is a byte-identical copy of circuitpython-tool's; its reservation and
cleanup are platform behaviour, see [Plugin bench resources](plugins-bench-resources.md).

The conventions shared by all official plugins (package format, catalog source, packs, versions and evidence
levels) and the page of every other plugin are in [Official plugins](official-plugins.md). The platform that
installs, classifies, approves and runs these programs is [Plugins](plugins.md); plugin skill discovery is
[Skills](skills.md).

## Purpose and boundaries

These plugins provide capture and device evidence for embedded work. The typed Wireshark
operations read verified saved files using externally installed TShark. Generic capture and
device commands follow their own program risk and approval rules.

## Public interface

- `wireshark-dumpcap` 0.3.2 is find-only and optional in the Wireshark pack, with the skill
  `wireshark-rolling-capture`. Discovery probes Dumpcap 4.2 or later and lists local devices; `activity`
  runs `dumpcap -S -M` for a few seconds (`ProgramRunner.captureOutput` with `stopAfterMs`) and returns the
  last packet and drop counts per interface. The prepared Start tool selects the interface by exact ID, then
  listed name in any letter case, then a name part only one interface has (`selectInterface`), takes an optional pcap filter that dumpcap itself compiles (no filter grammar in
  VERA), `durationSeconds` (default 30, max 3600), `totalBytes` (default 16 MiB, max 64 MiB), `promiscuous`
  (default true; `-p` only when false) and `background`. Its request is a plain device-read
  `run_program` request without `explicitUserApproval`: Ask asks, Auto-edit and Bypass run it. The control
  tool provides session-owned status and Stop. A capture of up to 60 s waits in the foreground; a longer
  one, `background: true` and a rolling capture return an owned handle
  (`LiveCaptureSessions.start(..., wait)`). Verified retained files and the format-1 manifest are published together in managed
  workbench capture storage. Retained references are readable by the separate TShark package.

- `can-python` 0.2.2, ecosystem `can` (CAN pack, Bus capture and transmit, default on), Windows x64/Linux x64:
  program `can` = `scripts/can_bus.py` on `python-can[serial,gs-usb,pcan,multicast]==4.6.1` (imports python-can
  lazily, so `--version` needs no dependency), timeout 300 s. `can list` prints `{configs, drivers}`:
  detected configs for pcan/vector/kvaser/slcan/gs_usb/socketcan and per-backend driver availability
  (ctypes library lookup, pyserial, libusb backend, Linux) with install hints; no bus opens. `capture`
  requires `--duration` or `--max-messages` (alone it still ends after 240 s, before the 300 s timeout), writes `.asc`/`.blf`/`.log` through `can.Logger` (text formats
  flushed per frame) or prints candump-style lines, and ends with `[can] N frames ... (mode) ..., stopped by
  duration|max-messages` on stderr. `send` (hex ID/data, extended, FD/BRS, count/period) and `replay`
  (`can.MessageSync` timing, `--ignore-timestamps`, `--max-messages`). Exit 0 done, 2 usage or refused capture
  before any bus opens, 3 open/IO failure with the backend hint. The first argument must be a command (a
  leading `--` would reach a subcommand on CPython 3.12+); every Bus gets `ignore_config=True` and digit-only
  channels are passed as integers (ignore_config skips python-can's casting); pcan, kvaser and gs_usb need --bitrate; the capture output must be new (removed again if the bus never opened); FD payloads use
  canonical lengths and --brs needs --fd; replay stops right after --max-messages. Rules: list/help/version
  and `--help` of capture/send/replay (`subcommandHelp`) safe, capture device-read, capture `--active` device-write, send/replay irreversible (confirm word =
  subcommand), backstop `can * {send,replay} *` irreversible.
- `can-dbc` 0.3.1, ecosystem `can` (DBC decoding, default on): pip `cantools>=45,<46` (version probe range
  `>=45,<46`; dump/list/convert/generate_c_source safe; decode/plot blocked because they read stdin, monitor
  blocked as an interactive view) and `can-decode` = `scripts/can_decode.py` on cantools 45.1.2 + python-can
  4.6.1: `--dbc --input [--id]... [--limit] [--no-choices] [--no-strict]`, one `time id message sig=value unit`
  line per decoded frame and a decoded/errors/unknown-ID summary; exit 2 for unreadable inputs; safe.
  Opt-in VERA_CAN_UV acceptance captures, transmits after typed words and decodes on udp_multicast; real
  adapters and Linux vcan0 remain unverified. Optional can-utils is not shipped.

- `wireshark-tshark` 0.13.2, ecosystem `wireshark` (own Wireshark pack, Capture analysis group, default
  on), Windows x64/Linux x64: find-only `tshark` (Windows `%PATH%` then `%ProgramFiles%/Wireshark/tshark.exe`;
  Linux `$PATH` then `/usr/bin/tshark`), never downloaded; missing shows the Wireshark/distribution hint with
  its download link. `--version` probe without a range (rules measured on 4.6.8), timeout 300 s.
  `optionSyntax: tshark` projects role tokens: `<info>` (-h/-v/-D/--list-sources, -G reports) and `<file>` (-r)
  safe; `<capture>` (-i/--source/-I/-L/--list-time-stamp-types, -A RPCAP credentials, or neither -r nor info)
  device-read; `<unknown>`
  (unrecognised or ambiguous) device-write; `<write>` (-w to a file, --export-objects,
  --export-tls-session-keys, --log-file) device-read;
  `<execute>` (-X lua_script*) device-write. The capture-file utilities
  run as programs too: `capinfos` safe, `editcap`, `mergecap` and `text2pcap` device-read (each writes a
  capture file). Skills wireshark-analyze (the typed tool for cited rows, tshark itself for everything
  else, windows past frame 50,000, cuts of large files with editcap, TLS key logs and Lua dissectors) and
  wireshark-capture (tshark -D, interface by number or name, optional capture filter, -a duration or -c
  bound, background capture around an action, ring buffer, saved .pcapng, tcpdump on a Raspberry Pi
  through pi-tool). Windows replay uses the real TShark and the
  generated sample; the opt-in VERA_TSHARK_LIVE_INTERFACE test captures self-sent loopback datagrams after
  approval on Windows/Npcap. Native Linux live capture remains unverified. `-o extcap.*` credential values are not refused.

- Capinfos, Editcap, Mergecap and Text2pcap are find-only dependencies with independent version probes.
  `capabilities` reports their per-operation readiness and measured local export support. `file_metadata` verifies format, packet count
  and hash with Capinfos and reports interface clocks, link types and available timestamps.
  `wireshark_derive` is a session tool for packet selection, splits, merge, conversion, reordering,
  deduplication, cleanup and local exports. Published managed references use ordinary analysis
  and citation navigation. Verified results include source identity, effective parameters, tool
  versions and a bounded preview of frame lineage. The managed lineage companion holds all
  verified mappings and has a SHA-256 reference and paged read operation. Field and HTTP data
  stay in session artifacts. Fixed
  native PDU taps produce a PCAPNG and an emitting-frame mapping when their tags support it.
  `import_hexdump` converts bounded ASCII offset records in a user-selected profile to PCAPNG.
  It verifies output encapsulation, packet bytes and times before publishing with a content-addressed
  provenance manifest. The manifest records the original bytes' digest and size, exact profile,
  Text2pcap version and which timestamps and headers were generated.

- The verified enabled official package enables `wireshark_capture` (read) and `wireshark_import`
  (session) in ordinary Desktop and CLI sessions. The typed read tool offers discovery, validation,
  inspection, queries, frame details and reference verification. Reference verification uses the
  stored bytes independently of externally discovered TShark. The capture contract includes
  SHA-256, frame number, available interface and timestamp, version, profile, filter and coverage.
  Query rows and frame details carry opaque frame refs for assistant citations.
  `query` and `frame` take up to 24 fields - any field TShark knows; there is no field or filter list in
  VERA, and TShark's own refusal comes back as `field_unavailable` or `invalid_filter` with its reason.
  `frame` reads any frame number directly and returns with `tree`/`bytes` the `-V` tree (12,000 chars) and
  `-x` dump (6,000 chars). `scanFrom` moves the 50,000-frame scan window (`coverage.scanFrom`), so
  `numbers()` reads frames after a start. A capture that an analysis, `compare` or `verify_reference` reads may be `analysisBytes` (512 MiB);
  import and the capture-file operations keep `captureBytes` (64 MiB). An operation has 120 s.
  The model reads a packet page compact (`model-output.ts` `compactPackets`): `columns` once and `rows`
  (frame, time, bytes, optional captured and interface, ref, the fields as text, list or null, optional
  cut); the retained tool record keeps whole packets and `citations.ts` `rowFrames` resolves a cited ref
  from either form.
  `query` with `preset` (`presets.ts`: mqtt, coap, modbus, dhcp, dns, http, tls) takes that protocol's filter
  and fields unless the call gives its own; a preset field the installed TShark lacks is dropped after its
  `field_unavailable` (`CaptureError.fields`). `tlsKeylog` on query, frame and follow snapshots a workbench key
  log (`snapshotKeyLog`, 4 MiB) into the scratch folder, passes `-o tls.keylog_file:` through
  `OfflineTshark.prefer` and records its SHA-256 in `analysis.tlsKeylog`, so citations of decrypted frames
  differ; Desktop opening ignores it. Desktop reopens a
  cited source or managed file through its owner, checks the exact bytes and packet in a private
  snapshot, then starts the installed Wireshark Desktop with the file's own frame number. It preserves
  applicable display filters and visibly adds the frame when a filter would hide it. Desktop removes
  completed or failed private viewer profiles, and reclaims orphaned profiles on startup after both
  associated processes have exited.

- The typed tool also returns measured protocol stacks, directional endpoints and conversations,
  interval counts and rates, expert codes, TCP and checksum observations, DNS/HTTP response timing,
  and TCP/UDP follow metadata. The scope carries saved observation interfaces, filter, time window,
  applicable native preferences and completeness. Follow returns counts and frame evidence from
  the native tap in stream order and, with `payload: text|hex`, the first 512 bytes of each record
  (`payloadCut` beyond); without the option a stream shows byte counts only.

- The typed `automotive` operation profiles saved DoIP, SOME/IP and SOME/IP-SD. Native
  ordered protocol nodes provide per-PDU header and SD entry metadata, payload lengths and
  frame/field locators. The projection keeps directional transport conversations, VLAN order,
  capture observations, and verified contributor citations for upstream TCP and SOME/IP-TP.
  Capture gaps, unsupported or ambiguous input and incomplete reassembly remain visible in coverage.

- The typed `network` operation applies finite Ethernet/VLAN, IPv4/IPv6, ARP/ND, DNS/DHCP,
  TCP/UDP, multicast and visible TLS field profiles to saved captures. Exchange rows expose
  message roles and corroborated native DNS frame links. Conversation rows count directions
  by native stream within a capture section, interface and VLAN stack. TCP symptoms are
  capture observations. Shared evidence reports scope, packet drops, truncation, reassembly
  and opaque TLS. Cooked VLAN tags, tunneled transport ambiguity and fragments remain visible.
  Reassembled rows can cite related same-context frames outside the filter and withhold
  higher-layer fields when contributor context is unverified. Compact evidence is a size mode:
  `model-output.ts` renders its rows without members that are false, null or empty, keeping every
  address, name, path and filter; the retained record keeps the rows whole. A capture with embedded
  decryption secrets is dissected with them.

- The typed `media` operation applies Wi-Fi, BLE, USB and VoIP profiles to saved
  captures and reports a bounded field projection with exact frame evidence.
  VoIP uses native signaling or a known UDP port for RTP Decode As. It counts
  unambiguous directional RTP observations and reports applicable sequence gaps,
  capture-arrival deltas and jitter under a labeled default 8 kHz RTP/AVP
  clock assumption for eligible unsignaled Decode As streams. Filtered,
  truncated and incomplete scopes retain observed packet counts. The result names the source path and
  filter; its fixed numeric fields carry no payload or endpoints. A PCAPNG with decryption secrets
  blocks is analyzed like any other capture. The tool record preserves the
  locator for Desktop. The [coverage matrix](../../06_SoftwareDocu/Wireshark-coverage.md)
  describes the Windows terminal basis and pending platform and Desktop checks.

- The typed `compare` operation snapshots a baseline and candidate and matches one TCP or UDP
  stream per exact pair of IP endpoints, ports, transport and ordered VLANs. The declared
  section/interface and half-open relative window are local to each capture. The comparison
  returns directional counts and wire bytes, observed TCP retransmissions and corroborated
  DNS/HTTP distributions. Incompatible coverage and unmatched traffic carry diagnostics.
  PCAPNG interface and operating system drop counters are separate from packet drops.
  A native stream shared across selected observation contexts leaves its tuples unmatched.
  Timing comparisons require two complete pairs per side and a declared clock uncertainty.
  Structured format-1 evidence and localized Markdown share the same bounds and frame
  representatives. The report can be saved through the local artifact store. Both original
  citation locators are kept for citation navigation.

- `bus-tools` 0.2.1, ecosystem `lab` (Arduino pack, group "Bus transactions (I2C, SPI, UART)", default on; activities
  `testing`, `debug`, `communication`), Windows x64 and Linux x64. Program `bus-tool` = `scripts/bus_tool.py` (PEP 723,
  `flatbuffers==25.12.19`, `pyserial==3.5`), timeout 120 s, env `BUS_REGISTRY=${workbench}/lab/resources.json`,
  `resources {option: --adapter, kinds: [bus-adapter], grace: 5, cleanup: [release], cleanupTimeout: 30}`. Risks:
  `devices`, `capabilities`, `report` and `--help` of the bus commands safe; `identify`, `pins` device-read; `scan`,
  `configure-bus`, `read-register`, `write-register`, `transfer`, `sequence` (these five 300 s), `capture` (360 s),
  `release` device-write; no irreversible rule
  (the supply is part of a device-write call). Backend `bus-pirate-bpio2` only: StatusResponse hardware major 5 or 6
  and FlatBuffers major 2 (`adapter-unsupported`; a packet-level error too); a port that answers no valid COBS/BPIO2
  status in 2 s is `not-bpio2`.
  The bus of a call is `--bus PROFILE` or its own options (`--mode`, `--address`, `--speed`, `--spi-mode`,
  `--pullups`; `profile.from_options` builds the same Profile, device `device`); never both. A profile needs only
  `bus.mode`: defaults I2C 100 kHz with pull-ups, SPI 1 MHz mode 0 CS idle high MSB first, UART 115200 8N1, limits
  512/512 bytes and 2 s, power external, final release, devices 0-16. Registers: `write` 0-4 bytes, `read` 0-64
  (default 1), `access` read (default) or read-clears, optional `expect`. No `rawTransfer`, no required
  `commonGround`. The device of a request: `--device`, else the only one, else unnamed on SPI/UART.
  Order per adapter call: registry (hash `registry-changed`, alias `adapter-unknown`), bus (`profile-invalid`,
  `arguments`), request as a plan of steps (`device-unknown`, `register-unknown`, `clears-flags`, `limit`,
  `power-not-allowed`, `capture-mode`, `scan-mode`), both ports by identity (`port-missing`, `identity-mismatch`),
  then only the binary port is opened. VERA's unknown-state marker refuses nothing.
  Wire: COBS frames ending in 0x00; RequestPacket version 2, minimum minor 0; one status, one configuration (mode
  I2C/SPI/UART, ModeConfiguration fields, pull-ups, psu_enable with mV/mA for `--supply` or `power.source: adapter`,
  capped by the registry's `power` when declared, else psu_disable), one status read-back (`config-error`,
  `config-mismatch`; its labelled pins become `configuration.lines`, an SDA/SCL under 700 mV warns `line-low`), byte
  limits also from the adapter's mode_max_write/read (`limit`), then the steps: one DataRequest each (I2C:
  address<<1 first, start/stop; SPI: start/stop as chip select), pauses through `Lifecycle.wait`. UART: the write
  is one DataRequest with bytes_read 0 and the answer is the async DataResponses, taken until the count, 0.3 s of
  silence or the timeout (`short-read` warning, none is `no-response` fail). Scan: one empty write per address,
  one transcript line for all probes, warnings `no-device` and `all-acknowledged`. Before each request, frames
  already waiting are drained: async kept, others discarded (`late-reply`).
  Data errors: on I2C the firmware's one text "Protocol request failed" or a text naming NACK is `nack` (message
  with address and low lines), else `adapter-error`; `count-mismatch`; `unexpected-value` names SPI mode, wiring and
  logic voltage; `no-response` (incomplete); serial failure `disconnected` (nothing more sent, physical unknown).
  A step is sent once and the first failure ends a sequence.
  Final state after configure-bus failures and every other bus operation: `keep` with `--keep`, else the profile's
  `release` (HiZ, pull-ups and supply off) or `keep`, read back -> `final.physical` confirmed/unknown; configure-bus
  leaves `configured`. Stop file checked before configuration, data, probes, during delays and capture (`stopped`,
  release applied). Capture: up to 300 s and 1 MiB, `capture.bin`, `capture.txt`, `capture.csv`, text in the
  result (whole to 4000 characters, else head 1200 + tail 2500). `pins`: `adc_mv` (slot 23) IO0-IO7 with
  `mode_pin_labels` (slot 11; ten labels frame eight readings), supply, pull-ups; no run folder. Results
  `arduino-iot-results/<run-id>/` (`bus-tool-result`, `report.md`); exit 0/1/2/3.
  Evidence: the simulated adapter only; no real Bus Pirate yet. The slot numbers were compared with `bpio.fbs`
  field by field; the error text, async UART receive (protocol minor 2) and pin labels follow the firmware source
  (`src/binmode/bpio*.c`) and are unconfirmed on hardware.

## Invariants

- Dumpcap accepts one discovered local device, captures promiscuously unless the call sets
  `promiscuous: false` and reserves headroom for
  native packet framing before applying the native size threshold. Start reserves managed quota through
  the workbench write queue and compiles the filter in a private working directory. A spare ring slot protects completed
  segments while one is being written. Close receipts and strict PCAPNG indexing precede publication.
  A failed native exit leaves the last attempted member incomplete and keeps earlier verified members.
  Interrupted or missing members, rotated-out evidence, truncated payloads and reported or unknown drops
  remain explicit. The runner stops the owned process and the session waits for finalization.

- can capture never opens a physical adapter actively by default: listen-only kwargs (pcan
  `state=PASSIVE`, vector/slcan `listen_only`, kvaser `driver_mode=False`), software buses
  (virtual, udp_multicast, socketcan `vcan*`) or a SocketCAN link that `ip -json -details` reports LISTEN-ONLY;
  everything else needs `--active`. The scripts are not named can.py/cantools.py so they never shadow packages.

- tshark parsing follows TShark: case-sensitive letters with the measured value letters, grouped flags,
  attached or separate values, exact-or-unique long abbreviations (ambiguous is `<unknown>`), and the end of
  options at the first non-option or `--`. Arguments after that end are still read for raising roles
  (capture, write, execute, credentials), never for `<info>` or `<file>`, so filter text cannot lower risk. A
  command that writes an output file asks like a capture; `-w -` stays safe. Generic runs use the
  user's Wireshark profile and its extensions.

- The typed host isolates personal configuration and plugin/extension directories, disables name
  resolution (`-n`), restricts Decode As to TCP/UDP port selectors, and returns the selected fields plus, when asked, the tree or
  bytes of a frame or the payload of a followed stream. A display filter is any single line up to 1,024 characters that TShark accepts.
  Packet field values are untrusted. The compact model rendering preserves structured coverage and pagination.
- Typed operations snapshot ordinary confined files. Query cursors bind the exact file, tool
  version, profile, filter, fields and query bounds. Coverage describes the scan and the remaining
  matching range after the cursor. Limits are 512 MiB for a capture that an analysis, `compare` or `verify_reference` reads (64 MiB for
  import, `file_metadata` and derived captures), 50,000 scan frames per window, 50 rows per page and a 120-second
  deadline. Import requires full validation and verified same-directory
  staging, with 32 files and 256 MiB per workbench.
- Capture-file derivation preserves source bytes. The host checks packet hashes, link types,
  lengths, required timestamps and lineage before group publication. Split and merge outputs
  use bounded private staging and the existing workbench write queue. Cleanup verifies the
  selected standard metadata is absent and compares the retained comments and secret
  blocks byte for byte. HTTP export represents bounded unencoded message bodies as
  inert data and reports partial protocol coverage.
  PCAPNG block kinds that may add unindexed native-visible frames produce a diagnostic
  before publication.
- Traffic cursors bind the selection, filter, window, dissection preferences, capture and scan limit.
  The host bounds aggregate groups, intervals, native field and follow text, and returned evidence.
  TShark follows the scanned prefix and VERA selects records by source frame. TCP loss and checksum
  markers are observations at saved capture points. Statistics count Expert severities and
  groups without the message text; a followed stream returns payload only with `payload: text|hex`, the first 512 bytes per record.
- Automotive Ethernet cursors bind the profile, declared selectors, native version/preferences,
  capture and page bounds. The parser retains numeric fields and native node references only.
  Unreported drop counts and timestamp synchronization remain unknown.

- bus-tool opens only the registry entry's binary port, sends each BPIO2 request once, never writes a bootloader, reset,
  self-test, pin-mask, LED or terminal-text field, and switches the adapter's supply on only when the call
  (`--supply`) or the profile asks, within the registry's limits when it declares them.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| CAN commands, listen-only map, driver hints | `plugins/can-python/scripts/can_bus.py`, `plugin.yaml` | `can.test.ts` matrix, fake python-can script cases, gate; `VERA_CAN_UV` real udp_multicast acceptance |
| DBC decoding or cantools rules | `plugins/can-dbc/` | `can.test.ts`; fixtures `tests/fixtures/can/` |
| tshark roles, rules, find list or skills | `plugins/wireshark-tshark/`, `shared/src/tshark-options.ts` | `wireshark-tshark.test.ts` (matrix, fake find roots, real-TShark replay; skips without tshark) |
| Typed capture evidence and managed files | `shared/src/wireshark.ts`, `plugins/wireshark-tshark/src/` | Typed replay in `wireshark-tshark.test.ts`, storage boundary tests in `plugins/wireshark-tshark/src/storage.test.ts` |
| Bounded live acquisition | `plugins/wireshark-dumpcap/`, its `src/tool.ts` and `src/live-*.ts` | `live-session.test.ts`, `wireshark-dumpcap.test.ts`, explicit isolated native loopback |
| Capture metadata, derivation, cleanup and exports | `shared/src/wireshark-files.ts`, `plugins/wireshark-tshark/src/capture-file*.ts` | Focused native capture-file replay, including boundary refusals, in `wireshark-tshark.test.ts` |
| Traffic statistics, Expert Info and followed streams | `shared/src/wireshark-traffic.ts`, `plugins/wireshark-tshark/src/traffic-analysis.ts` | Native statistics and tap reconciliation in `wireshark-tshark.test.ts`, native output rejection in `traffic-native.test.ts` |
| Automotive Ethernet profiles | `shared/src/wireshark-automotive.ts`, `plugins/wireshark-tshark/src/automotive*.ts` | Windows or Linux offline replay in `wireshark-tshark.test.ts`, native output boundary in `automotive-native.test.ts` |
| General networking profiles | `shared/src/wireshark-networking.ts`, `plugins/wireshark-tshark/src/network-*.ts` | Networking replay in `wireshark-tshark.test.ts` and native diagnostics in `traffic-native.test.ts` |
| Saved media profiles and RTP | `shared/src/wireshark-media.ts`, `plugins/wireshark-tshark/src/media*.ts` | Native media replay, Desktop preparation and missing-field diagnostics |
| Compare saved captures | `shared/src/wireshark-comparison.ts`, `plugins/wireshark-tshark/src/comparison*.ts` | Saved capture comparison replay in `wireshark-tshark.test.ts` with exact citation and report checks |
| Firmware and UART hexdump import | `shared/src/wireshark-files.ts`, `plugins/wireshark-tshark/src/hexdump-parser.ts`, `capture-hexdump.ts`, `storage.ts` | Native Text2pcap and TShark replay in `wireshark-tshark.test.ts` and grouped storage in `storage.test.ts` |
| A new TShark release | re-measure option arity with `tshark -r <file> -<letter>`, then `tshark-options.ts` | "classifies parsed tshark option roles" |

## Key behaviors

- `REQ-FUNC-05a80354`, `REQ-PLAT-818d0210`, `REQ-SEC-493d564f` govern Dumpcap discovery and input failures.
- `REQ-SEC-d4a52a4c`, `REQ-SEC-b3e2a49f`, `REQ-REL-2cf31772`, `REQ-FUNC-bb9e10e7` and
  `REQ-DATA-f244eef4` govern approved acquisition, ownership, limits, status and publication.

- `REQ-FUNC-ed24ef4a` / `REQ-REL-07f029dd` — can list with driver hints; open failure exit 3 with the hint.
- `REQ-SEC-2eb33af8` / `REQ-SEC-9be4b959` — CAN and cantools risk rules.
- `REQ-FUNC-cd61ecee` / `REQ-REL-35df942b` / `REQ-FUNC-4adc847a` / `REQ-FUNC-835a17ea` — listen-only capture, --active refusal, send, replay.
- `REQ-REL-292d1dd5` / `REQ-REL-5edff0c2` — can usage errors exit 2 before any bus; unreadable can-decode inputs exit 2.
- `REQ-FUNC-7951af72` / `REQ-UX-c9e6cb02` / `REQ-TEST-c20cfbb9` — can-decode, three skills, opt-in multicast acceptance.
- `REQ-PLAT-e0466566` — real adapter and Linux vcan0 acceptance (pending hardware/host).

- `REQ-FUNC-3a49793a` / `REQ-REL-0cc3c9ba` — find-only TShark discovery with version, missing hint and no download.
- `REQ-SEC-3fa7a69c` / `REQ-SEC-4e0621b6` — tshark option-role risk; a Lua script asks (device-write), -A credentials classify as a live capture (device-read).
- `REQ-UX-c68ec8b8` / `REQ-TEST-1fbadc3c` — analysis/capture skills; real-TShark replay of the sample capture.
- `REQ-PLAT-0b1587fd` — approved bounded live capture (opt-in loopback test; Windows run, Linux pending).
- `REQ-PLAT-c2323ad5` — capture-file analysis on Linux x64 (manual, pending a Linux host with tshark).
- `REQ-FUNC-610a4011`–`REQ-FUNC-610a4014`, `REQ-SEC-610a4015`, `REQ-DATA-610a4016` and
  `REQ-REL-610a4017`–`REQ-REL-610a4018` — typed capture evidence, managed storage and limits.
- `REQ-FUNC-610a4021`–`REQ-FUNC-610a4026`, `REQ-SEC-610a4027`, `REQ-REL-610a4028`–`REQ-REL-610a4029`
  cover traffic statistics, diagnostics, timing, follow, local payload and bounds.
- `REQ-FUNC-1610ba78`, `REQ-FUNC-56598fdc`, `REQ-REL-dd6f4b62`, `REQ-REL-1835b16c` —
  offline Automotive Ethernet profiles, PDU evidence, coverage and native diagnostics.
- `REQ-FUNC-3cdfc800`, `REQ-DATA-fe4b7a36`, `REQ-REL-fe778b38`, `REQ-REL-baf79e3d`,
  `REQ-FUNC-88cd2c7c` and `REQ-FUNC-c09647ae` govern the general networking profiles, framed evidence,
  compact rendering, captures with decryption secrets and native limits.
- `REQ-FUNC-78062da1`, `REQ-FUNC-3bd95cb0`, `REQ-FUNC-143f7173` and `REQ-REL-57b13fde` govern media
  observations, RTP metrics, exact frame references and native diagnostics.
- `REQ-FUNC-51a33001`–`REQ-FUNC-51a33009`, `REQ-DATA-51a33010`, `REQ-FUNC-51a33011`,
  `REQ-REL-51a33012` and `REQ-SEC-51a33013` govern capture-file operations and publication.
- `REQ-FUNC-7836f1cc`, `REQ-FUNC-b6277db6`, `REQ-DATA-80c2e7e1`, `REQ-REL-25df8c0c`,
  `REQ-REL-52df4686`, `REQ-REL-84e4d071`, `REQ-REL-4973eae0` and `REQ-SEC-5cccb37c` govern hexdump
  readiness, conversion, provenance, bounds and failure handling.

## Files

- `05_Software/plugins/wireshark-dumpcap/` — find-only package, four help locales and setup.
- `05_Software/src/libraries/shared/src/wireshark-live.ts` — requests, limits and format-1 manifest.
- `05_Software/tests/plugins/wireshark-dumpcap.test.ts` — official package, native discovery and opt-in live proof.

- `05_Software/plugins/can-python/` — manifest, README (drivers, listen-only), `scripts/can_bus.py`, skills can-capture and can-transmit.
- `05_Software/plugins/can-dbc/` — manifest, README, `scripts/can_decode.py`, skill can-decode.
- `05_Software/tests/plugins/can.test.ts`, `tests/fixtures/can/` — rules, stdlib fake python-can (`fake-python-can/can`, records Bus kwargs and frames), typed gate with a fake uv, fictional DBC and candump log, opt-in real acceptance.

- `05_Software/plugins/wireshark-tshark/` — manifest, README (risk table, capture setup, limits) and two skills.
- `05_Software/src/libraries/shared/src/tshark-options.ts` — tshark role projection for rules only.
- `05_Software/src/libraries/shared/src/wireshark.ts`, `wireshark-traffic.ts`, `wireshark-automotive.ts` —
  typed inputs, capture and frame evidence.
- `05_Software/plugins/wireshark-tshark/src/` — native dissection, reference verification and
  managed storage; `05_Software/src/libraries/core/src/wireshark/citations.ts` — citation locators.
- `05_Software/tests/plugins/wireshark-tshark.test.ts`, `tests/fixtures/wireshark-tshark/` — risk matrix,
  find/hint with a fake host, generated CoAP/Modbus, traffic/diagnostic and Automotive Ethernet
  captures and native TShark replay. The Automotive Ethernet fixture generator is under `tests/support/`.
