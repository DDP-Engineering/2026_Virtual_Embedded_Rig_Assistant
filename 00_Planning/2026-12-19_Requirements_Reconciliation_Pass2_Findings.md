# Requirements reconciliation, second pass: findings (2026-12-19)

The second pass compared every active AEGIS requirement (2698) with the code, line by line where the
requirement states numbers, limits, error codes or step order. The code is authoritative: requirement text,
verification, affected paths and links were changed; production code was not. Base commit f950f522.

## Result

- 391 requirement files changed, none retired. Most changes add limits, error codes or conditions the code
  has and the text left out; about 100 only rewrite a vague or manual verification to name the test that
  checks the behavior.
- `aegis check`: no stale paths, no requirement without tests. Remaining warnings: manual-verification 39,
  journal-header 13, context-size 10, scope-drift 4 (old tasks), ticket-ref 8 (false positives: IEC
  categories AC-1/3/4, TP-01, DEMO-01, the colour #101316, and the history of a retired requirement).
- Spacing typos ("at most1MiB", "more than512") fixed in 14 requirements. One remains in
  REQ-NFR-3d884630, because it quotes a test name that has the same typo (`cli.test.ts`, "...and exit1").

## Fixed in this pass outside requirements

| What | Why |
| --- | --- |
| `tests/plugins/subcommand-help.test.ts` lists `burn-key-digest` for esp32-efuse | The manifest gained it in 69ca0205; the exact-list test failed |
| `tests/plugins/esp32-efuse.test.ts` installs the zip named from the manifest version | It named `esp32-efuse-0.2.2.zip`; the plugin is 0.2.3 |
| `.agentic/specs/REQ-DATA-47799708.md` clippy `--timeout 10-3300 s` | The code (`rust_quality_support/cli.py:93`) and the same spec's line 32 say 3300 |

Both tests pass (20 passed, 2 skipped because they need a real espefuse).

## Possible code defects (not changed)

1. FIXED (a28010a9). **Approval text misstates the command** (`plugins/firmware-static-analysis/plugin.yaml`, rule
   `static-analysis {analyze,compare} *`): the note says it runs the pinned clang-tidy, but
   `analyze --engine cppcheck` runs cppcheck and `compare` runs no engine. The security posture counts
   approval text that misstates a command as a real defect.
2. FIXED (45ff6b7c, guarded by `tests/plugins/helper-versions.test.ts`). **Helper version differs from the manifest** in four official plugins (no test enforces it):
   kicad-layout 0.3.2 vs 0.3.3 (`kicad-layout.test.ts:317` expects 0.3.2), hil-testing 0.2.4 vs 0.2.5,
   parts-search 0.4.0 vs 0.4.3, renode 0.3.1 vs 0.3.2.
3. FIXED (an image opens no document menu; `document-menu.test.ts`). **Empty context menu on image tabs**: `menuItems()` returns `[]` for an image
   (`renderer/components/documents/document-tabs.tsx:614`), but right-click and Shift+F10 still open a
   menu (`viewer-context.tsx:1092-1097`, `document-tabs.tsx:672-687`, `774-779`).
4. FIXED (TASK-9239d0f7: `diffIncomplete` replaces the counts; the Changes tab shows a localized "line counts unknown"). **Edit history records 0/0 for an unknown diff**: when an edit's diff runs out of its budget the tool
   result says the counts are unknown (`diffIncomplete`), but the change event and history store
   `added: 0, removed: 0` (`core/src/tools/changes.ts:250-252`, `420-426`, recovery `478-486`).
5. FIXED (TASK-8a51f736: New session reuses the newest empty session created with the current next-step setting). **New session reuse** looks only at the newest empty session; an older matching empty session is
   ignored and a new one is created (`core/src/sessions/service.ts:593-607`).
6. FIXED (each evidence row carries the manifest version and names the version its evidence was gathered on; electrical-model added to both tables). **Knowledge page lags**: the evidence table in `.agentic/knowledge/official-plugins.md` shows older
   plugin versions (for example analysis-skills 0.3.0 vs 0.4.2, git 0.3.0 vs 0.4.0).

## Behavior to confirm as intended (requirements now describe it)

- CONFIRMED (user, 2026-12-19: transient timeouts and busy ports justify it; an absent device fails fast). HIL executor retries any attempt that did not pass, including error and blocked ones such as an absent
  instrument (`plugins/hil-testing/src/executor.ts:515`).
- CONFIRMED (user, 2026-12-20: Peukert extrapolated to short UPS discharges can err either way; the minutes stay visible). Battery sizing: a Peukert estimate below the required autonomy reports `unknown`, never `fail`
  (`engine.py:270`).
- CONFIRMED (user, 2026-12-20: datasheets state values at test points inside the operating region; full-range capability is checked by `covers`). Parts evaluation: a range condition counts when the ranges overlap, not when the row covers the wanted
  range (`parts-search/scripts/parts_support/evaluate.py:157-161`).
- CONFIRMED (user, 2026-12-20: the long case needs a slow answer right after a rate limit; the call stays bounded and Stop cancels it). Supplier calls: the 30 s deadline restarts after a 429 retry, so one call can take about 65 s
  (`parts-search/src/http.ts:70`).
- CHANGED (TASK-493b4a73, user 2026-12-20: differences now writes the same coverage block as test-run). Zephyr `differences` wrote no "not covered" list, unlike test-run (`zephyr_support/tests.py:223-244`).

## Missing tests proposed by the agents

- ADDED (2026-12-20, search.test.ts: model-unavailable code falls back in hybrid and semantic modes). Document search falls back to keyword results when the embedding model is missing or altered
  (REQ-FUNC-5e627a51 is verified by inspection only).
- ADDED (2026-12-20, lab-validation.test.ts "comparison gaps and work limits" and the -h classification; the two limits are in no requirement). Lab validation: a comparison over a gap with `missingData: exclude` gives a gap note; `lab-validate -h`
  is classified safe; `limit` refusals for a resample above 5,000,000 points and the cross-correlation
  work limit.
- ADDED (2026-12-20, commissioning.test.ts "blocks a passing write without a confirmed readback..."; modbus-tool itself never reports pending, so the test derives both documents from a real write). Commissioning: evidence with physical state "pending" creates a hold (`evidence.py:124`); a write that
  passes without a confirmed readback is blocked as `readback-not-evaluated` (`evidence.py:129`).
- ADDED (2026-12-20, electrical-model tools.test.ts "refuses view report without a run ID..."). Electrical model: the `report` view called without a runId (`tools.ts:224`).
- ADDED (2026-12-20, the reveal moved unchanged into revealWorkbench in reveal-path.ts and tested in reveal-path.test.ts). Revealing a workbench folder (REQ-FUNC-0c165902, `desktop/src/main/index.ts:2364-2369`).

## Depth

Each agent named the requirements it could only check at the level of key numbers, identifiers and test
names: about 15-40 % per batch. The least deep areas are provider presets, delegation and plan review in
the renderer, Git review and masking in the desktop main process, lighting design, power quality, the
analysis skills (checked against the skill text and scorer), and requirements whose contract is a spec
file. Requirements that need real hardware or tools (KiCad, ngspice, GDB, native Ubuntu) were compared
with the code and the test assertions, not run.
