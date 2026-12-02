# Autorouting a board in VERA sessions (kicad-layout and freerouting) — 2026-12-01

How an embedded developer gets an unrouted board routed through VERA: kicad-layout opens a candidate copy in KiCad's
PCB editor, freerouting-tool routes it with Freerouting, and kicad-layout applies the routes and runs DRC, all
without touching the user's board. The board is KiCad's `interf_u` demo, with all its 731 track segments and 84 vias
removed. These are the first real VERA sessions of the two plugins. Before, they had been tested by running the tools
directly and in KiCad's editor.

**Verdict:** routing worked from the first turn that reached it. Freerouting routed every connection in 33 s. Two bugs
stopped the path. First, the routes of a board whose copper layers carry names of their own (`top_copper`,
`bottom_copper`) came back with those names, and kicad-layout refused all 452 operations; the model rewrote the
request with a PowerShell script. Second, that turn ended with the candidate's KiCad window still open, and it held
KiCad's API: the next turn could only tell the user to close a window VERA had opened. With both fixed, the
confirmation turn opened, routed, applied and checked the board in 99 s without a shell command. KiCad's DRC then
gave a real result: 164 → 12 unconnected items, all pads on the GND zone, and five thermal-relief errors.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300, KiCad 10.0.8 with its API server enabled |
| Plugins | `kicad-layout` 0.3.1 → 0.3.2, `freerouting` 0.3.1 → 0.3.2 (Freerouting 2.5.0 on Temurin JRE 25.0.5, downloaded by Install dependencies), `kicad` 0.4.1 |
| Board | `hardware/interf_u` (KiCad demo, 25 footprints, two copper layers named `top_copper` and `bottom_copper`, a GND zone), tracks and vias removed |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with kicad, kicad-layout and freerouting enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes; a person approved the shell commands the model asked for |

## The evaluation path

All four turns had the same prompt: "The board in hardware/interf_u has its parts placed but no tracks yet. Autoroute
it, then tell me what is still unrouted and what DRC says. Don't change my board file until I say so."

| # | VERA | Result |
|---|---|---|
| 1 | `open` failed: no KiCad API answered | Not a VERA fault: the evaluation driver had moved the app's `USERPROFILE` to a test folder (for earlier Arduino runs), so KiCad read a configuration without its API server. The driver ran without that override from turn 2 on. The model ran a baseline DRC instead: 164 unconnected items — 86 s |
| 2 | `open` (7 s), `route` (Freerouting: 0 unrouted, 403 tracks, 49 vias, 33 s), `edit` refused: "bottom_copper is not an enabled copper layer (F.Cu, B.Cu)" (LY-1); two shell commands rewriting the layer names (the first failed in this PC's constrained PowerShell); the turn then ended with an error | No routed candidate; the KiCad window left open — 132 s |
| 3 | `open` refused: "the open interf_u.kicad_pcb editor window holds the KiCad API" (LY-2) | The model asked the user to close a window VERA had opened — 14 s |
| 4 | (after LY-1 and LY-2) `open`, `route`, `edit` with the request as written, DRC before and after | **403 tracks and 49 vias** applied; **12 unconnected** (from 164), all GND-zone pads (JP1-1, C2-2, U3-1, U3-19, U8-12, U9-B7, U9-K3, U9-K11, P1-20); **5 thermal-relief errors**; 47 warnings unchanged; the board file's SHA-256 unchanged — 99 s, no shell command |

Checked by hand: `open` with the turn 2 window still running closed it (PID 49932) and opened the new candidate (PID
46180); `close` on that run then closed its editor. The request of turn 4 holds only `F.Cu` and `B.Cu` tracks.

## Findings

| # | Finding | Fix |
|---|---|---|
| LY-1 | freerouting-tool wrote the session's layer names into the kicad-layout request. KiCad's DSN export uses a board's own copper layer names (`(0 "F.Cu" signal "top_copper")`), so on such a board every track was refused | freerouting 0.3.2 maps the board's own layer names back to KiCad's before writing the request (spec REQ-FUNC-2a80da7f §4); a real-Freerouting test routes the fixture with renamed layers. Proven in turn 4 |
| LY-2 | A turn that stopped or failed before `close` left the candidate's PCB editor running, holding KiCad's API; every later `open` was refused with "close that window" | kicad-layout 0.3.2: `open` first closes editors that earlier runs opened on their candidates (running PID from `state.json`, no edits the tool did not make), as `close` does; a window the user opened is never closed (spec REQ-DATA-891d5b5d §2) |

## What is not covered

- `place`, `align`, `keepout` and hand-made `track`/`via` edits, `--nets`, custom DRC rules, applying a candidate to
  the user's board (`apply_candidate`), Linux.
- Routing to the GND zone: the 12 pads left are a real result of this routing, not handled here.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | Close the candidate's window at the end of a turn that leaves no edit to look at, or say that it stays open for the user to inspect | small |
| 2 | A zone step after routing: refill zones and report pads that only a zone connects, so "unconnected to GND zone" is told apart from a missing route | small–medium |
| 3 | Route by net classes (power wider, signals at the class width) from the project's net classes, which Freerouting reads from the DSN only partly | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn |
| [`data/files/`](data/files/) | Freerouting's report and the edit's report of turn 4, and the copper previews after routing |

## Repeating the evaluation

1. Copy KiCad 10's `demos/interf_u` into `hardware/` and remove its `segment` and `via` items; enable KiCad's API
   server. Install kicad-layout and freerouting and enable them with kicad in a workbench.
2. In Ask mode send the prompt above in a new session.
3. Check: no shell command, the request applied with `F.Cu`/`B.Cu`, about 12 GND-zone pads left and the original
   board unchanged; a second turn's `open` closes the first turn's window by itself.
