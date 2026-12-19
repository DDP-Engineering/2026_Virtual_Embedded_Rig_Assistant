# 2026-12-19 Requirements reconciliation: findings

The AEGIS requirements were reconciled with the code (the code is authoritative) in commit 483808e5. This file keeps what that pass found but did not change: questions for the owner, suspected code defects and gaps in tests or help.

## Test proposals (all applied in 483808e5)
- plugins-3: `05_Software/tests/plugins/ngspice.test.ts:1154` "installs the pinned engine through VERA's provisioner and runs ngspice-tool offline" installs `ngspice-0.3.1.zip`; the plugin is 0.4.0 -> take the version from the manifest.
- cli-and-tools: `renderer/components/metadata.test.ts` "shows one application identity without build or signing labels in all supported languages" loops en/ro/de only -> add fr.
- renderer-components-1: `pdf-viewer.test.ts:149` test name says zoom "within 50-200%", code allows 50-400% (pdf-viewer.tsx:80) -> rename (check REQ links to that name).
- plugins-5: `tests/plugins/kicad-layout.test.ts:776` "refuses a second open while the candidate window holds the API" holds the API with run a's own window, which open now closes (cli.py:159-161,358-388) -> hold it with a window on a board outside any run folder (GUI-gated test).
- plugins-5: `tests/plugins/arduino-cli.test.ts:190` assert `decode` classified safe; `:343` add `decode` to the operations help must list.
- shared-1: `core/src/sessions/advanced.test.ts` "caps a turn at the resolved Tool calls per turn: session over workbench over app over 50" -> rename to "over 200" (default 200, advanced-settings.ts:56); check linked_tests naming it.
- shared-1: `shared/src/plugins.test.ts` "accepts a credentials declaration with the mqtt or wokwi scope only" -> add codesys case and rename; check linked_tests.
- plugins-1: `tests/plugins/kicad.test.ts:2534` installs release/kicad-0.4.0.zip, manifest 0.4.1 -> version from manifest (opt-in test).
- plugins-1: `tests/plugins/lab-validation.test.ts:1990` installs lab-validation-0.3.1.zip, manifest 0.3.2 -> same.

## Findings (not requirement edits)
- core-plugins-1: REQ-DATA-d7846d7a help-page rules (en/ro/de/fr, UTF-8, <=256 KiB, store.ts:344-357) have no core test. FIXED: store test added and linked.
- core-plugins-1: REQ-FUNC-8c38d223 stopRun can also fail INTERNAL runs.stopUnconfirmed (runner.ts:1642). FIXED: requirement and verification name it.
- plugins-3: spec `.agentic/specs/REQ-DATA-29b9a988.md:1` says ngspice-tool 0.3.1 (plugin is 0.4.0). FIXED: version dropped from the title.
- plugins-3: REQ-REL-aa8de0c7 verification claims "later files unconfirmed" but the test deploys two files. FIXED: verification matches the test.
- core-plugins-2: OWNER CONFIRM - REQ-SEC-f0170107 rewritten: shell commands inherit user credential variables (shell.ts:17-31, tested) - security requirement now weaker. DECIDED 2026-12-19: keep as is (deliberate since 27e3ffac; values reach the model only through an approved command or Bypass).
- core-plugins-2: proxy variables with user:pass@ reach plugin programs (runner.ts:264-272) though credential variables are otherwise kept out (REQ-SEC-f5c114de). DECIDED 2026-12-19: keep as is.
- core-plugins-2: REQ-PLAT-fae260c3 verification says Ubuntu run "still owed".
- core-plugins-2: REQ-SEC-610a4015 lacks created/spec/priority keys. FIXED: keys added (priority normal).
- plugins-7: gdb-debug.test.ts:330 describe cites REQ-SEC-ad412ce8 (check it still exists). CHECKED: it exists and is active; no change.
- plugins-9: firmware-rust-quality plugin.yaml says `rust-quality fetch` "changes no project file" but fetch creates Cargo.lock (cli.py:251-266) - doc note wrong. FIXED: note and README corrected, plugin 0.1.2.
- plugins-9: esp32-efuse `burn-key-digest --help` asks irreversible confirmation (missing from subcommandHelp). FIXED: added to subcommandHelp and to the catalog reviewed list, with a test, plugin 0.2.3.
- renderer-other-workbench: REQ-UX-4a040007 AA contrast "in both themes" - e2e checks light/dark only, not named themes. FIXED: a unit test checks AA token contrast for all 13 themes; linked.
- shared-2: embedding model switch: confirmation carries `count` (shared/workbench.ts:81) but save never compares it (removed in 1796caec) - REQ-FUNC-c746b7e9 rewritten to code. DECIDED 2026-12-19: keep (code authoritative).
- core-sessions: DEPTH - ~40 of 100 compared line by line; the rest path/test-name/title level only.
- core-sessions: session-notifications MAX_SEEN 2000 - an older replayed alert could alert again (REQ-REL-0d7ecd44). DECIDED 2026-12-19: keep.
- cli-and-tools: REQ-PLAT-e5a51348 says native CPU ORT libs but packaging test requires DirectML/dxcompiler/dxil. FIXED: requirement names them.
- cli-and-tools: VERA_NETWORK_AUDIT read by no app code; REQ-TEST-0b2884f2 trivially true. DECIDED 2026-12-19: keep.
- cli-and-tools: exit codes 130/143 on second signal undocumented (REQ-REL-88dd69b2). FIXED: requirement states them.
- cli-and-tools: Bypass still refuses .vera/workbench.yaml and .vera/plugins writes (REQ-SEC-294dcab2). FIXED: requirement states the refusal in every mode.
- agent-llm: DEPTH - provider requirements (~49) checked via test names and key code paths, not line by line.
- agent-llm: REQ-FUNC-63733e2c rewritten: queued messages are withdrawn on Stop and on error (old text said they survive a Stop). DECIDED 2026-12-19: keep (code authoritative).
- renderer-components-1: affected_paths missing implementing files: REQ-FUNC-ab1df4d4 git-compare-form.tsx; REQ-REL-2c5c00b6 documents/byte-window.ts; REQ-UX-263ddff4 provider-preset-selector.tsx. REQ-FUNC-a1040002 duplicate link. FIXED: paths added, duplicate removed.
- plugins-4: analysis-skills behavior (ambiguous runs, register decoding, etc.) now verified by Inspection only - real-model harnesses deleted in 7cf68776; 23 verifications rewritten.
- plugins-5: arduino-tool --network without --password-file sends empty password= (upload.py:219-220). DECIDED 2026-12-19: keep.
- plugins-5: mqtt-tools stop says (SIGTERM) on Windows too. FIXED: stop messages no longer name the signal, plugin 0.2.4.
- tests-evaluators-misc: help advanced-settings.md (4 langs) lacks the pinnedContextKiB row ("Workbench instructions limit (KiB)"), 54 rows for 55 settings. FIXED: row added in four languages; a tooling help test now checks every setting has a row.
- shared-1: DEPTH - two sub-agents cut off partway; files they passed were counted unchanged, 5 spot-checked.
- core-tools-knowledge: DEPTH - indices 57-125 (knowledge, skills, help, diagnostics, storage, downloads) checked constants + test existence, not traced in depth.
- wireshark-core-root: DEPTH - long lineage/provenance requirements not traced clause by clause.
