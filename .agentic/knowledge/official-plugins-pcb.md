# Official plugins: KiCad review, PCB layout and autorouting

## Routing

Select for `kicad` (find `kicad-cli` for the user's KiCad 10 and the `kicad-tool` script that analyses a project on a
copy: inspect, ERC, DRC, BOM, netlist, exports, fabrication packages, review report, pin map, diff, jobsets, query;
skills schematic-review and pcb-review);
`kicad-layout`; and `freerouting`.

For kicad, start at plugins/kicad/plugin.yaml, scripts/kicad_tool.py and scripts/kicad_support/ with spec
.agentic/specs/REQ-DATA-c32834e3.md; tests/plugins/kicad.test.ts and tests/fixtures/kicad/ (fictional KiCad 10
projects, make_fixtures.py, internals.py) own its refusal, real-KiCad, integrity and provisioner coverage. The path
rules of the electronics plugins live in `workspace.py`, a byte-identical copy in elec_support, kicad_support and
parts_support (a test checks all three).

For kicad-layout, start at plugins/kicad-layout/plugin.yaml, scripts/kicad_layout_tool.py and
scripts/kicad_layout_support/ (cli.py for open/edit/close, kicad.py for the editor process, API session and binding,
operations.py for the checks and the commit, drc.py, report.py, state.py, candidate.py) with spec
.agentic/specs/REQ-DATA-891d5b5d.md; tests/plugins/kicad-layout.test.ts and tests/fixtures/kicad-layout/ (board
generator, hooks) own its coverage, the PCB editor tests only under VERA_TEST_KICAD_GUI. Applying a candidate is
the `apply_candidate` tool of the plugin's module (`src/candidate.ts`, tests beside it; [File tools](file-tools.md)). Its workspace.py is a byte-identical copy of kicad-tool's.

For freerouting, start at plugins/freerouting/plugin.yaml, scripts/freerouting_tool.py,
scripts/freerouting_support/{cli,ses}.py and scripts/export_dsn.py (run by KiCad's Python) with spec
.agentic/specs/REQ-FUNC-2a80da7f.md; tests/plugins/freerouting.test.ts owns its coverage (real router under
VERA_TEST_FREEROUTING_JAR + VERA_TEST_JAVA, the golden path through kicad-layout under VERA_TEST_KICAD_GUI).

The conventions shared by all official plugins (package format, catalog source, packs, versions and evidence
levels) and the page of every other plugin are in [Official plugins](official-plugins.md). The platform that
installs, classifies, approves and runs these programs is [Plugins](plugins.md); plugin skill discovery is
[Skills](skills.md).

## Public interface

- `kicad` 0.4.2, ecosystem `electronics` (Electronics design pack, group Schematic and PCB (KiCad), default on;
  activity `design`), Windows x64/Linux x64. Program `kicad-cli`: find `%PATH%` then
  `%ProgramFiles%/KiCad/*/bin/kicad-cli.exe` (Windows), `$PATH` then `/usr/bin/kicad-cli` (Linux), probe
  `kicad-cli version` against `>=10.0,<11`; only `kicad-cli {version,--version,-v,--help,-h} *` is safe and
  `kicad-cli {sch,pcb,fp,sym,jobset} *` is blocked with a note pointing to kicad-tool. Program `kicad-tool` =
  `scripts/kicad_tool.py` (PEP 723, standard library only), no `uses`: VERA starts it whether or not it found
  kicad-cli, so `inspect` (from the files: hierarchy, instances, board facts; nets empty, a warning) and `query` run
  without KiCad and the other operations answer with a `kicad` refusal. Timeout 1800 s; every operation is safe.
  `kicad-tool <inspect|erc|drc|bom|netlist|export|review-report|pinmap|diff|jobset> --project FILE|FOLDER
  [--results-dir DIR] [--run-id ID]`: drc/review-report refill zones on the copy by default (`--no-refill-zones`),
  `--variant` (KiCad 10 design variants, applied from the schematic's variant blocks), bom `--fields`, export
  `--kind sch-pdf|sch-svg|pcb-pdf|pcb-svg|gerbers|drill|pos|fab|step|glb|ipc2581|odb|dxf` with a default layer set
  per kind (Gerbers: every copper layer, mask, silk, paste, Edge.Cuts), `--include-dnp` (DNP left out of placement
  by default), `--per-sheet`, fab `--preset generic|jlcpcb|pcbway` (public column names, no rotation offsets);
  pinmap `--ref` (pin, name, type, net; `pinmap_<ref>.h`); diff `--against PATH|--against-rev REV` (`git archive`);
  jobset `--jobset FILE --output ID` with every output rewritten into the run folder. `kicad-tool query --run RUN
  --section S [--filter|--ref|--net|--match] [--offset --limit]` pages any list of a run's result.json. Each run
  creates `<results-dir>/<run-id>/` (default `electronics-results`) with `result.json` (the full document, file
  hashes included), `report.md` (summary first, hashes last) and KiCad's files; stdout is a brief of at most 8000
  UTF-16 units: counts and the top items by type first, then warnings, assumptions, limits, `sections` and the
  query hint. bom.csv uses parts-search's MPN and manufacturer field lists (a test pins both and imports it through
  parts-search). Refusals keep status `refused` and `errors` {code, path, message} (exit 2), failures exit 3.
  Evidence: KiCad 10.0.8 on Windows 11, also through the opt-in `VERA_KICAD_UV` run, and probes on 11 copied KiCad
  demos (Jetson's 88 MB board included); the Linux clone runs only the cases without KiCad; native Ubuntu and
  Flatpak not run.

- `kicad-layout` 0.4.1, ecosystem `electronics` (Electronics design pack, group "PCB placement and local routing
  (KiCad)", default off; activity `design`), Windows x64 and Linux x64. Program `kicad-cli`: found as the kicad
  plugin finds it, range `>=10.0,<11`, every `kicad-cli {sch,pcb,fp,sym,jobset}` command blocked. Program
  `kicad-layout-tool` = `scripts/kicad_layout_tool.py` (PEP 723: kicad-python 0.8.0, protobuf 5.29.6, pynng 0.9.0),
  `uses: [kicad-cli]`, `gui: true` (a declaration only; every program gets the user's display variables, which the PCB editor needs), operations
  open/edit/close safe (they change only a run folder and the editor window the helper started). The PCB editor is `pcbnew` next to that kicad-cli. `open` refuses (`binding`) while any KiCad API
  answers, copies the board, `<stem>.kicad_pro`, `.kicad_dru`, `fp-lib-table` and the folder's `.kicad_sch` files
  into `<results>/<run-id>/candidate/`, starts the editor on the copy (DEVNULL handles, PID in state.json), binds
  when the API's open documents name the copy (project folder + file name), saves through KiCad, reloads (revert)
  and records the in-memory text hash, writes board.json/board-open.json (footprints with pads, nets, copper
  layers, outline, routing), drc-before.json and before previews; any failure stops the editor and removes the
  folder. `edit` checks the request statically (format 1, units mm, place/align/keepout/track/via, limits, one
  move per footprint), then the candidate hashes and kicad-cli, connects, binds, compares the in-memory hash
  (unsaved edits -> `changed`), resolves the items itself (unknown or ambiguous footprint, uuid, net, non-copper
  layer, locked footprint - the API protects none of these), runs everything in one commit, then checks that every
  created track and via kept its net (KiCad gives new copper the net it touches: `net`), KiCad's bounding boxes
  against the outline and that no other item changed, by UUID and by count (revert and `net`/`outline`/`kicad`
  otherwise), binds again and saves. Right after the save state.json records the new hashes, the edit and
  objectives `none` (with requests/NNN.json and created.json); then `kicad-cli pcb drc --severity-all
  --refill-zones` (parity with a schematic) sets objectives pass/fail (new error-severity violations or more
  unconnected items than after open); a kicad-cli failure there exits 3 saying the edit was saved and quoting kicad-cli's message as written. result.json
  carries inputs, warnings and artifacts with SHA-256. `close` stops only the
  recorded PCB editor process when the candidate has no unsaved edits and removes KiCad's lock files. Evidence:
  KiCad 10.0.8 on Windows 11; native Ubuntu has not been run. Requests hold at most 1024
  operations (a routed request from freerouting).

- `freerouting` 0.3.2, ecosystem `electronics` (group "PCB autorouting (Freerouting)", default off; activity
  `design`), Windows x64 and Linux x64, requires kicad-layout.
  - Programs: `java` (Eclipse Temurin 25.0.5+8 JRE download, `java *` blocked); `freerouting` (the 2.5.0 jar, a
    `file` program: verified, never run, version from its file name, `freerouting *` blocked); `kicad-cli` (find);
    and `freerouting-tool route --run <kicad-layout run>` (safe), `uses: [java, freerouting, kicad-cli]`.
  - Route: copies the saved candidate's board, project and rules files; exports a DSN with KiCad's Python; marks the
    existing wiring `(type protect)`; runs `-cp jar app.freerouting.cli.FreeroutingCli` with a hosts file holding
    only localhost (no version check or analytics traffic) and user.home in `freerouting/NNN/home`; converts the
    SES's new wires and vias (0.1 µm units, Y negated) into a kicad-layout request (request.json).
  - The agent applies the request with `kicad-layout-tool edit --request`. Custom `.kicad_dru` rules are refused
    (`rules`) unless `--allow-custom-rules`.
  - Evidence: Freerouting 2.5.0, Temurin 25.0.5 and KiCad 10.0.8 on Windows 11 (the fixture routes
    to 0 unconnected, objectives pass). Native Ubuntu has not been run.

## Invariants

- kicad-tool runs kicad-cli only on a copy of the project in a temporary folder (`kicad-tool-*`) and never in the
  working directory: kicad-cli creates or rewrites `<project>.kicad_prl` in the folder of the file it reads
  (KiCad 10.0.8). Each operation copies only what it reads (no board for bom, libraries only for ERC, DRC, review-report and jobset, `${KIPRJMOD}`
  3D models only for step, glb and jobset); `../` sheets inside the workbench are copied, those outside only in Bypass. Past 2048
  files, library files are copied without a hash, with a warning. Boards are read one top-level item at a time with
  no size limit; DRC and the `ipc2581` and `odb` exports read only the header. After the last kicad-cli call every hashed source is
  hashed again (a change is `source`, exit 3); all kicad-cli calls of a run share a 1700 s budget.
- kicad-tool reads tolerantly and records what it did: a missing sheet is a `missingSheets` finding, a library named through an unresolved
  user variable a warning with the library marked unresolved, text-variable chains accepted, a network library or drawing
  sheet a warning (KiCad reads it in place), ERC's simulation model check set to ignore on the copy (an assumption),
  KiCad's layer names (canonical, standard such as `F.Silkscreen`, user names, any case) accepted and unknown names
  dropped with a warning, stray options ignored with a warning. It still refuses KiCad 7 and older formats and
  formats newer than KiCad 10's (schematic 20260306, board 20260206; oldest 20231120, 20240108), a file that is no
  S-expression, and a run without KiCad 10 for the operations that need it. KiCad 8/9 boards are read through their
  net table, so nets are names.
- kicad-tool builds every kicad-cli command line itself and never passes `--save-board` or `upgrade`; a nonzero
  kicad-cli exit is a failure (but exit 6 of a jobset, some of whose jobs failed) and violations are results with exit 0. An item KiCad marks `excluded: true` counts as
  `exclusion` (its `kicadSeverity` kept); KiCad 10.0.8's ERC also lists it once more unflagged, which is dropped.
  Connectivity comes from KiCad's netlist; an instance carries its unit; `singleNodeNets` leaves out KiCad's
  `unconnected-(...)` nets; exports are checked (Gerber copper layers and Edge.Cuts against the board, PDF pages
  against sheets or layers, placement rows without DNP). `erc` adds `duplicateReferences` (KiCad's ERC merges symbols
  that share a reference). Discovery: `VERA_PROGRAM_KICAD_CLI` when set, else the highest KiCad 10 across PATH,
  Program Files, `%LOCALAPPDATA%/Programs/KiCad`, `/usr/bin`, `/usr/local/bin` and Flatpak.

- kicad-layout: KiCad 10 serves its IPC API only from the first KiCad process on Windows, only with a GUI
  window, and lets clients move locked items and use unknown net names; it duplicates a footprint that one commit
  updates twice and gives a created track the net of the copper it touches. The helper therefore binds by the open
  document, refuses while another window holds the API, allows one move per footprint per request and checks
  locked items, nets (before and after the commit) and layers itself. The source board is never written by the
  plugin; only apply_candidate writes it, under the write policy.

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| A kicad-tool operation or its summary | `plugins/kicad/scripts/kicad_support/operations.py` and the parser it uses (`netlist`, `board`, `checks`, `bom`, `exports`) | the operation's real-KiCad case in `kicad.test.ts` against `tests/fixtures/kicad/README.md` |
| A kicad-cli command line | `kicad_support/kicad.py` builders | "builds every kicad-cli call itself" (recorded calls) |
| Project files, copy, version checks | `kicad_support/project.py`, `sexpr.py` | project and format refusal tests, unchanged-sources and stop tests |
| A new KiCad release | `discovery.py` major, `project.py` newest format versions, the manifest range | regenerate the fixtures (`make_fixtures.py`) and rerun the real cases |
| A kicad-layout operation, check or report field | `plugins/kicad-layout/scripts/kicad_layout_support/{operations,cli,report}.py`, spec REQ-DATA-891d5b5d | `kicad-layout.test.ts` offline cases; the PCB editor cases with VERA_TEST_KICAD_GUI |
| kicad-layout's KiCad connection or binding | `kicad_layout_support/kicad.py` | binding, unsaved-edit, Stop and lost-connection cases (VERA_TEST_KICAD_GUI) |
| A new kicad-python release | the PEP 723 pins in `kicad_layout_tool.py` and `tests/fixtures/kicad-layout/hooks/nudge.py` | the whole kicad-layout suite with VERA_TEST_KICAD_GUI |

## Key behaviors

- `REQ-FUNC-1ae67789` / `REQ-DATA-ece2d69c` / `REQ-SEC-17f1e8d5` / `REQ-REL-20ece322` — kicad package, catalog and pack, safe kicad-tool and blocked kicad-cli, no bytecode in the installed copy.
- `REQ-DATA-c32834e3` / `REQ-SEC-85467169` / `REQ-SEC-40a76c91` / `REQ-REL-1ab91569` — kicad-tool command line and documents, shared path rules, built kicad-cli calls, 8 000-unit brief.
- `REQ-FUNC-9383047c` / `REQ-REL-24dba971` — KiCad 10 discovery and its refusal.
- `REQ-REL-09628127` / `REQ-REL-da746e30` / `REQ-REL-05743834` — work copy, discarded run on a changed source, KiCad failure apart from violations.
- `REQ-REL-c4b14f26` / `REQ-REL-426ec335` / `REQ-REL-3fe4718a` / `REQ-REL-f1bcbb19` / `REQ-REL-421726b7` — project, format and layer refusals, non-ASCII paths, library issues.
- `REQ-FUNC-57feb0b5` / `REQ-DATA-5ff34212` / `REQ-FUNC-fa7fc405` / `REQ-FUNC-c2f97c86` / `REQ-DATA-1adc8a2b` — hierarchy, instance identity, board facts, netlist, BOM.
- `REQ-FUNC-25b51df0` / `REQ-FUNC-0bf83952` / `REQ-FUNC-3c1c35b7` / `REQ-FUNC-fdd959d4` — ERC, duplicate references, DRC with its limit, zone refill on the copy.
- `REQ-FUNC-bad2229c` / `REQ-FUNC-9cb44e40` / `REQ-FUNC-bb443178` / `REQ-UX-f366d2db` — checked exports, review report, review skills.
- `REQ-FUNC-4e1a7c20` / `REQ-FUNC-8b3d5f61` / `REQ-FUNC-2c9e6a14` / `REQ-FUNC-6f0b8d37` / `REQ-FUNC-a3c71e58` — query, pin map, diff, jobset, fabrication and 3D exports.
- `REQ-TEST-07b48fde` / `REQ-PLAT-c30fa145` / `REQ-PLAT-10747605` — fictional fixtures; VERA run on Windows (opt-in `VERA_KICAD_UV`) and native Ubuntu (manual, pending).

- `REQ-DATA-891d5b5d` / `REQ-PLAT-3957eafc` / `REQ-FUNC-32022bcd` / `REQ-FUNC-f92446a1` / `REQ-FUNC-cd7d1b3f` / `REQ-FUNC-9c4d809c` / `REQ-FUNC-350e262a` / `REQ-FUNC-b0cbbb04` — kicad-layout formats, package, open, edit, unchanged check, objectives, report, close.
- `REQ-REL-19ac705f` / `REQ-SEC-6bb41c34` / `REQ-REL-d2fd6d58` / `REQ-REL-2a3f09b8` / `REQ-REL-e30bf69f` / `REQ-SEC-438b7bbf` / `REQ-SEC-a6a6482e` / `REQ-SEC-f986d80d` / `REQ-SEC-f7a0b1fe` / `REQ-REL-233d6e0f` / `REQ-REL-1dd5113a` / `REQ-REL-ea280836` — kicad-layout refusals and failures; `REQ-UX-5367fe76` skill; `REQ-TEST-63c70d58` test gating.

## Files

- `05_Software/plugins/kicad/` — manifest, README, skills schematic-review and pcb-review, `scripts/kicad_tool.py` (entry), `scripts/kicad_support/` (`workspace` shared, `sexpr`, `discovery`, `project`, `kicad`, `netlist`, `board`, `checks`, `bom`, `exports`, `fab`, `jobset`, `pinmap`, `diff`, `query`, `review`, `document`, `operations`, `cli`).
- `05_Software/tests/plugins/kicad.test.ts`, `tests/fixtures/kicad/` (`hier`, `erc`, `board` projects, `make_fixtures.py`, README with the design-derived expectations, `internals.py` seams).
- `05_Software/plugins/kicad-layout/` — manifest, README, skill kicad-layout, `scripts/kicad_layout_tool.py` (entry, PEP 723 pins), `scripts/kicad_layout_support/` (`cli`, `request`, `state`, `candidate`, `kicad`, `operations`, `drc`, `report`, `workspace` shared).
- `05_Software/tests/plugins/kicad-layout.test.ts`, `tests/fixtures/kicad-layout/` (`make_fixtures.py` reusing the kicad fixture writers, `board/`, `hooks/` with the in-process hook, the second API client `nudge.py` and the editor stub).
