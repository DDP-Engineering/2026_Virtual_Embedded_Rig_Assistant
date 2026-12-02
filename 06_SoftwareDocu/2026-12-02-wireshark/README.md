# Network captures in VERA sessions (wireshark-dumpcap, wireshark-tshark) — 2026-12-02

How an embedded developer looks at what a board sends and receives on the wire through VERA: find the interface the
traffic is on, capture it for a set time, around an action or as a rolling capture, then ask for protocols, top
talkers, failing requests, a stream's content and a filtered file. These are the first real VERA sessions of both
plugins with live captures on Windows. Before this review, Windows live capture had no proof (see
[Wireshark coverage](../Wireshark-coverage.md)).

**Verdict:** the analysis was right every time. Protocol counts, CoAP 4.04s, HTTP 500s, the failing request body and
the HTTP response times all matched tshark run by hand. Live capture had three real gaps, though:
- a **Stop** of a background or rolling capture on Windows threw away every packet of the running segment, so
  "capture around an action" returned nothing;
- a Dumpcap capture lives in VERA's managed storage, so when the user also wanted a `.pcapng` file the model
  captured the same 20 seconds a second time with tshark;
- a rolling capture sized with large segments ended on its own after 20 s of the 90 s the model asked for.

After the fixes, the same around-an-action turn gave the three response times in 50 s. The file turn took 85 s
instead of 178 s, with 2 approvals instead of 4 and no shell command. A 10-minute rolling watch kept the segment
the Stop interrupted.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300; Wireshark, TShark and Dumpcap 4.6.10 with Npcap (already installed) |
| Plugins | `wireshark-dumpcap` 0.3.0 → 0.3.1, `wireshark-tshark` 0.12.0 → 0.12.1, installed from the worktree with `vera plugin install --path`. A folder install has the tier `local`, and the typed tools (`wireshark_capture`, `wireshark_dumpcap*`) need `official`, so the install records were set to `official`, as a catalog install sets them |
| Traffic | Turns 1 and 6: the PC's own Ethernet (a busy office LAN). Turns 2–5 and 7–10: [`board_sim.py`](data/programs/board_sim.py) on loopback, a pretend board that sends CoAP `GET /sensors/temp` every second (every 10th asks `/sensors/humidity` → 4.04) and POSTs JSON telemetry over HTTP every 2 s (every 5th → 500) |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "Wireshark review" with both plugins enabled; a new session per turn |
| Driver | Playwright `_electron` through the review harness. It approved every card, including the shell commands the model asked for |

## The evaluation path

| # | Developer | VERA | Result |
|---|---|---|---|
| 1 | "Capture about 10 seconds of traffic on this PC's active network interface (find which one carries traffic), then analyse it: which protocols are in it, who the top talkers are, and the DNS queries with their answers. Keep the capture in the workbench." | `activity` 3 s → Ethernet (1,442 packets, the only busy non-loopback interface); Dumpcap 10 s; protocol hierarchy, IPv4 and IPv6 endpoints and a DNS query sent **in parallel**: the fourth call failed `capture_busy` (WS-1); `statistics` with `offset` and with `evidenceMode` refused with no reason given (WS-2); a cursor with a different `limit` refused (WS-3) | 2,964 frames, 96 % TCP, 688 TLS, 22 DNS; top talkers; 11 unicast DNS queries, all NXDOMAIN; mDNS of an Android phone. Right, but 4 failed calls — 117 s |
| 2 | "A board simulator on this PC talks … CoAP on UDP 5683 and HTTP on TCP 8080. Capture 20 seconds … which CoAP requests fail and with what code, which HTTP requests fail, … one failing HTTP exchange. Also save just the HTTP traffic as captures/http-only.pcapng and give me its packet count and duration." | Dumpcap 20 s on loopback, CoAP and HTTP presets, `follow`, then a search for a way out of managed storage: `wireshark_derive select`, `help` ×2, `file_lineage`, `capabilities` (WS-4); `New-Item captures` in the shell (WS-5); **a second 20 s capture** with `tshark -w`; `tshark -r … -w captures/http-only.pcapng`; the analysis redone on the second capture | 2 of 20 CoAP GETs → 4.04 (`/sensors/humidity`), 2 of 10 POSTs → 500 `{"error":"queue full"}`, the request body shown; http-only 155 packets, 18.37 s — 178 s, 4 approvals |
| 3 | "… Start a capture of TCP port 8080 on the loopback interface in the background, then request http://127.0.0.1:8080/status three times, stop the capture and tell me how long each status request took …" | Dumpcap in the background (180 s), `curl` ×3 in the shell, `stop` | **"Dumpcap reported one incomplete segment and no usable capture"**: `segments: []` (WS-6); response times "Not available" — 46 s. A first attempt ended with the provider's "servers are currently overloaded" |
| 4 | (after the fixes) the prompt of turn 3 | the same steps; `stop` returns the segment; one HTTP query | **0.3549, 0.2986 and 0.3117 ms**, 200 OK `{"fw": "1.4.2", …}`, 134 packets — 50 s |
| 5 | (after the fixes) the prompt of turn 2 | `tshark -D`, **one** 20 s `tshark -w captures/loopback-20s.pcapng`, presets, `follow`, `tshark -r … -w captures/http-only.pcapng`, `capinfos` | the same failures (MID 4936 and 4946 → 4.04; streams 0 and 5 → 500); http-only 150 packets, 18.33 s — **85 s, 2 approvals, no shell** |
| 6 | (after the fixes) the prompt of turn 1 | `activity`, then `tshark -w captures/ethernet-10s.pcapng` (the user asked to keep the file), statistics, DNS and mDNS queries one after another | 4,640 packets, 96.1 % TCP, TLS, QUIC, SMB2, SSH; no failed call — 373 s, of which 324 s were four pauses of the model (44, 33, 122 and 125 s) |
| 7 | (after the fixes) "For captures/loopback-20s.pcapng give me at once: the protocol hierarchy, the IPv4 endpoints, the TCP conversations, the UDP conversations, the Expert Info diagnostics and the CoAP response times. Read them in parallel." | **six `wireshark_capture` calls started within 6 ms**; three ran, three waited for a slot | all six ok (0.32–1.28 s) — 67 s, no approval |
| 8 | "… Keep a rolling capture of that CoAP traffic with 5-second segments, keeping the newest 3, wait long enough for at least one 4.04 response, then stop it …" | Dumpcap rolling, `durationSeconds: 90`, **`segmentBytes: 4194304`** with the 16 MiB default; `status`, `stop` | The 4.04 was found in segments 2 and 4. With 16 MiB / 4 MiB = 4 segments the capture **ended by itself after 20 s** (WS-7); the model happened to stop at that moment — 64 s |
| 9 | (after the fixes) the prompt of turn 8, "for up to 10 minutes" | rolling with `totalBytes` 64 MiB and **`segmentBytes: 559240`** (120 segments); a `tshark -Y "coap.code == 132"` watcher in the background and `program_output … until` to wait for the event; `stop` | segments 4–6 kept (10, 11 and 5 packets), 1–3 rotated out; **segment 6, cut by the Stop, kept** as the partial last segment — 73 s |
| 10 | (after the fixes, `captures/` renamed away) "Capture 10 seconds of the CoAP traffic on loopback (UDP 5683) with tshark into captures/coap.pcapng, then list the CoAP requests with their response codes." | `write captures/README.md`, `tshark -i 11 … -w captures/coap.pcapng`, CoAP preset | 20 packets, 10 requests, each answered — 65 s, **no shell** |

| Turn | Wall time | Approvals | Shell commands | Live captures | Failed tool calls |
|---|---|---|---|---|---|
| 1 | 117 s | 1 | 0 | 1 | 4 |
| 2 | 178 s | 4 | 1 | **2** | 0 |
| 3 | 46 s | 2 | 1 (curl) | 1, **empty after Stop** | 0 |
| 4 | 50 s | 2 | 1 (curl) | 1 | 0 |
| 5 | 85 s | 2 | 0 | 1 | 0 |
| 6 | 373 s | 1 | 0 | 1 | 0 |
| 7 | 67 s | 0 | 0 | 0 | 0 |
| 8 | 64 s | 1 | 0 | 1 | 0 |
| 9 | 73 s | 2 | 0 | 1 + a tshark watcher | 1 (`until` regex, see below) |
| 10 | 65 s | 2 | 0 | 1 | 0 |

Checked by hand: `tshark -Y "http.response" -e http.time` on turn 4's capture gives 0.000354900, 0.000298600 and
0.000311700 s for the three `/status` responses. A Dumpcap force-killed after 8 s on loopback (as Windows stops it)
leaves a 79-packet file that TShark and capinfos read without error
([`killed-dumpcap-segment.pcapng`](data/by-hand/killed-dumpcap-segment.pcapng)); VERA discarded such a file because
dumpcap's exit code was 1.

## Findings

| # | Finding | Fix |
|---|---|---|
| WS-6 | A **Stop** of a background or rolling Dumpcap capture lost the segment that was running. On Windows the runner ends dumpcap without a close (exit code 1), and the finalization kept only segments with exit code 0 or a rotation receipt. Turn 3 returned `segments: []` and "no usable capture" after three good requests. The native Dumpcap test missed it because its captures end on their own | After a Stop or the host deadline, the last segment's complete PCAPNG blocks are kept (a torn last block is cut off) and reported as the partial last segment. A native failure still drops it (REQ-DATA-f244eef4 changed; a test feeds a stopped file with a torn block). Proven in turns 4 and 9 |
| WS-4 | A Dumpcap capture lives in VERA's managed storage, which no program and no file tool can read. When the user also wanted a `.pcapng` in the workbench, the model looked for a way out with five calls and then captured the same 20 seconds again with tshark, so the analysis and the file came from different traffic | The Dumpcap skill and help say a segment is not a workbench file and that a capture the user wants as a file is made with `tshark -w`. The tshark skill says to choose before capturing, so the traffic is captured once (dumpcap 0.3.1, tshark 0.12.1). Proven in turn 5 |
| WS-1 | `wireshark_capture` ran three offline analyses at a time and refused a fourth with `capture_busy`. Models ask for several readings of one capture at once: turn 1's DNS query failed and was retried | A fourth call waits for a free slot instead of failing (`acquireAnalysisSlot`). Proven in turn 7: six parallel calls, all ok |
| WS-7 | `totalBytes` counts every rotated segment, so a rolling capture ends after `totalBytes / segmentBytes` segments. Nothing said so: the model chose 4 MiB segments for a 90 s watch and the capture ended after 4 segments, 20 s | The rolling skill and the tool description explain the segment budget, with an example for a 10-minute watch. Proven in turn 9: 559,240-byte segments, 120 possible, 600 s |
| WS-5 | The capture skill wrote into `captures/` but tshark creates no folders: the model ran `New-Item` in the shell, a separate approval | The skill creates a missing `captures/` by writing `captures/README.md`. Proven in turn 10 |
| WS-2 | A call with an input its operation does not take was refused with "Supply only the inputs for the selected capture operation." and no input named; the model guessed and retried twice | The message names the operation and the inputs it does not take ("statistics does not take offset, evidenceMode"), for `wireshark_capture` and `wireshark_derive`; unit test. Not repeated in a session (the model did not make the mistake again) |
| WS-3 | A traffic cursor passed with another `limit` than the page it came from was refused as `cursor_mismatch` (the page size was part of the query hash) | The page size is no longer part of the query: the next page may ask for more or fewer rows. The message now says what to repeat. Existing cursor tests pass; not repeated in a session |
| WS-8 | The tshark help opened with eight paragraphs on Wi-Fi, BLE, VoIP, hexdumps and automotive, and only then said what the plugin is | The overview paragraph comes first, in all four languages |

Not the plugins:
- `program_output` refused `until: "(?m)^132\t"` as "not a valid regular expression": the inline flag is Python
  and PCRE syntax, not JavaScript. The model retried without it.
- Turn 3's first attempt ended with the provider's "Our servers are currently overloaded". Turn 6 spent 324 s in four
  pauses of the model between tool calls, with five review sessions sharing one subscription.
- The sidebar listed the workbench twice, as `D:\Temp\…` (from the review's profile) and `D:\TEMP\…` (as opened).

## What is not covered

- A real board: the traffic came from the PC's own Ethernet and from a simulator on loopback.
- Linux and native Ubuntu (dumpcap's own close on SIGTERM), USBPcap and extcap interfaces, Wi-Fi monitor mode, BLE
  sniffers, multi-interface captures.
- TLS key logs, `compare`, hexdump import, the media, network and automotive profiles, `export_*`.
- Clicking a cited frame to open it in Wireshark Desktop.
- Auto-edit and Bypass modes.
- WS-2 and WS-3 in a session.
- Raw captures of turns 1 and 6 (real office traffic) are not kept; corporate host names are replaced in the turn
  records.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Stop a rolling capture on an event: `until` with a display filter (for example `coap.code == 132`) and a few seconds of trailing traffic. Today the model built this itself with a second, separately approved tshark watcher (turn 9) | medium |
| 2 | Save a managed capture as a workbench file: `wireshark_derive` with a `saveAs` path, approved as a write, so one Dumpcap capture serves both the typed analysis and a file to keep or share (WS-4 avoided rather than steered around) | small–medium |
| 3 | Stop Dumpcap gracefully on Windows through its signal pipe (`-Z`), so a stopped capture closes its file and reports captured and dropped counts, which are unknown after a Stop today | medium |
| 4 | Find the board's interface by its address: `activity` with a capture filter (`host 192.168.7.10`), counting only the board's packets per interface, so a busy office LAN does not win over the board's USB-Ethernet adapter | small |
| 5 | Accept `(?m)` / `(?i)` prefixes in `program_output until`, the form models write from Python habits | small |
| 6 | A board-traffic simulator in the tests (CoAP, HTTP, MQTT with planned failures, like [`board_sim.py`](data/programs/board_sim.py)) for a native Windows and Linux proof of Stop, rolling and parallel analysis | small |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time; `turn3-provider-error.json` is the overloaded first attempt |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Turns 2–5 and 7–10; the Dumpcap card of turn 1, the shell `New-Item` and the second capture of turn 2, the `captures/README.md` write of turn 10 |
| [`data/captures/`](data/captures/) | The simulator captures: turn 4's stopped background capture, turn 5's 20 s capture and its HTTP-only cut, turn 9's three rolling segments (6 is the one the Stop cut), turn 10's CoAP capture |
| [`data/by-hand/`](data/by-hand/) | The force-killed Dumpcap file, turn 9's manifest, the native Windows Dumpcap test run (`native-dumpcap/`: short and rolling loopback captures with manifests) |
| [`data/programs/board_sim.py`](data/programs/board_sim.py) | The pretend board |

User names in paths are replaced by `<user>`.

## Repeating the evaluation

1. Install Wireshark with Npcap. Install both plugins with Install with dependencies and enable them in a workbench.
2. Start the simulator: `python -I board_sim.py 3600`.
3. In Ask mode send the prompts of turns 4, 5, 7, 9 and 10, each in a new session.
4. Check: turn 4 has a segment after `stop` and three response times under a millisecond; turn 5 captures once,
   with no shell command; turn 7's parallel calls all succeed; turn 9 picks small segments and keeps the
   interrupted last one; turn 10 creates `captures/` with a write, not a shell.
5. The native Dumpcap test runs with `VERA_DUMPCAP_TEST_BINARY`, `VERA_DUMPCAP_TEST_TSHARK` and
   `VERA_DUMPCAP_TEST_INTERFACE=\Device\NPF_Loopback` set.
