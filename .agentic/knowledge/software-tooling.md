# Software tooling and source workspaces

## Routing

Select for npm workspaces, exact dependency pins, TypeScript references, import boundaries,
verification commands and Electron test launchers, the Node fetch/socket network guard and smoke:live. Start at `05_Software/package.json`
and `tsconfig.json`; configuration/build tests are `tests/tooling/`, cross-component tests are `tests/integration/`, and distribution tests are `tests/packaging/`. Desktop runtime behavior belongs
to [desktop-shell](desktop-shell.md); toolchain installation is owned by `02_Tools/`.

Previous-session performance verification routes to `evaluators/performance/run.mjs`, `evaluators/performance/`,
`tests/tooling/session-performance.test.ts` and [the command guide](../../05_Software/evaluators/performance/README.md).
Synthetic Wireshark workflow verification routes to `evaluators/wireshark/` and
`tests/tooling/eval-wireshark.test.ts`. [The command guide](../../05_Software/evaluators/wireshark/README.md)
covers deterministic CLI replay, native utilities and bounded custom model runs.
Every evaluator family (`npm run eval:<family>`, [evaluators](../../05_Software/evaluators/README.md)) writes
`evaluation-outputs/<family>/<YYYY-MM-DD>_<HHMMSS>_<platform>_<subject>/` (`run.json`, `report.html`) without
`--output`; e2e evidence goes to `test-outputs/<spec-name>/` (or `<spec-name>/<native|browser|platform>/`), never to
evaluation outputs.

## Purpose and boundaries

The software root supplies four ESM workspaces, strict compilation, Biome boundaries,
Vitest projects and Playwright acceptance launchers. Shared tests are collected only from src/**/*.test.ts; generated dist copies are excluded. The tooling, integration, packaging and plugins projects run one file at a time because native CLI/build fixtures share generated outputs; Vitest otherwise uses up to four workers. Shared publishes zod IPC/settings/workbench schemas; core
publishes host ports, settings and workbench services; [Headless CLI](headless-cli.md) composes durable sessions and bounded workers through Node ports. Desktop owns the running Electron shell and renderer-only dev mode.

## Public interface

From `05_Software`, use `npm run verify` (preceded by `prepare:model -- --offline`: lint, typecheck,
`check:i18n`, `check:help`, `check:release-notes`, `check:plugin-catalogue` and `test`), `verify:all` (adds
`test:plugins`), `lint`, `format`, `typecheck`, `build`, `dev`, `dev:renderer`, `test:e2e` and `docs:plugins`
(`02_Tools/build/plugin-catalogue.mjs`: writes `06_SoftwareDocu/plugin-catalogue.html` from every plugin manifest,
`--pdf` an A4 PDF, `--lang ro|de|fr` a translated copy; `check:plugin-catalogue` fails when the committed page no
longer matches the manifests, `tests/tooling/plugin-catalogue.test.ts`). VERA_BUILD_ROOT is an optional build-time absolute output directory with main/preload/renderer children; omitted builds use desktop/out. The repository-local `python ../02_Tools/environment/npmw.py` wrapper selects pinned Node.

`eval:performance -- run|calibrate|compare` builds an isolated compiled native application and measures
real sidebar selection of persisted fictional sessions. Quick/full use 5/30 samples per selected
case; explicit references require two compatible full runs and absolute budgets. JSON/Markdown outputs
are exclusive-create; diagnostic measurement success is separate from a passing comparison. Reports
retain raw samples, complete source/fixture/environment identity and failures. Ordinary builds omit
the opt-in native/API probes; the measured loader/core behavior is unchanged.
Current acceptance is limited to descriptive Windows measurement (360 valid samples); calibration,
native controls and final regression acceptance remain pending, with no mandatory performance gate.
See [software README](../../05_Software/README.md) for setup and command details.
`prepare:model`, `package` and `package:test` route to [native packaging](native-packaging.md),
which owns verified assets, native staging and artifact measurements.

## Invariants

- Desktop pins node-pty 1.1.0, xterm 6.0.0 and FitAddon 0.11.0. The node-pty install script is allowed
  for Linux N-API compilation; setup checks g++/make. Desktop Vite keeps native loading at the host
  edge; [user terminals](terminals.md) routes exact runtime and extracted-artifact verification.

- Direct dependency versions are exact; install from the committed lockfile using npm ci.
  Core pins @earendil-works/pi-ai 1.10.0 for the gateway, zod 4.6.7/typebox 1.4.10 for tool-schema projection, yaml 2.9.1, ulid 3.0.2 and ignore 7.0.18 for parsing, identity and ignore rules; tinyglobby 0.2.17 for file discovery and diff 9.0.0 for structured unified file patches/counts. Tooling pins esbuild 0.28.2 for isolated worker bundles. The root pins @xmldom/xmldom 0.9.12 so official plugins, which bundle root-installed libraries, parse with the same xmldom as core (mammoth keeps its own 0.8).
- `.npmrc` sets `save-exact=true` and `engine-strict=true`; `engines` requires Node `>=24 <25`; workspaces are `src/libraries/*` and `src/apps/*`.
  Besides the pins in [environment](../context/environment.md), the stack pins Vite 8.4.4 (Rolldown; main keeps license comments and drops JSDoc, and bundles fflate's browser build, whose top-level `require` would collide with electron-vite's CommonJS shim), React 19.3.1, Tailwind CSS 4.3.5,
  lucide-react 1.94.0, TanStack Query 5.108.9 (renderer requests), `@huggingface/transformers` 4.3.2 on onnxruntime-node 1.30.0
  (CPU local embeddings; transformers pins that exact onnxruntime-node, so desktop follows it), pdfjs-dist 6.5.438 (PDF text in Node and the renderer viewer) and electron-updater 6.8.11.
- Desktop Vite main resolves core/shared from source; preload/renderer resolve shared from source.
  Core/desktop Vitest resolve their library dependencies from source; TypeScript supplies generated output for library consumers.
- The tooling TypeScript project references shared/core before compiling e2e contracts and worker-host test consumers.
- All four workspaces extend the strict base and participate in the root TypeScript solution.
- Core's Electron prohibition and the existing layer/import rules remain enforced by Biome regression tests.
- Core sources never import `node:child_process` or `child_process` (core tests and test-support files may);
  processes start through the ProcessHost port that desktop main and the CLI compose.
- E2e uses temporary userData and explicit Chromium sandboxing; non-loopback Node and Chromium requests are blocked.
- Native ingest retains its original first-index assertion/deadline. On failure only, its fixture captures timestamped index phases, document statuses, volume and IPC responsiveness as JSON under VERA_E2E_EVIDENCE_DIR (or in the failed-test output when no directory is supplied); no diagnostic is emitted on success.
- Linux acceptance runs through xvfb-run with platform-specific dependencies separate from Windows. VERA_E2E_SESSION_WRAPPER optionally names an executable that starts a window manager on that same display and then runs the supplied Node/Playwright argv; maximize/restore checks require that real manager.

## Module boundaries

Biome `noRestrictedImports` overrides in `biome.json` enforce these rules in `npm run lint`;
`tests/tooling/boundaries.test.ts` lints probe files at real workspace paths. Core test and test-support files may import `child_process`.

| Package | Must not import |
|---|---|
| `shared` | `electron`, `react`, any `node:*` module, `@vera/core`, `@vera/desktop`, `@vera/cli` (zod only) |
| `core` | `electron`, `react`, `@vera/desktop`, `@vera/cli`, any path under `apps/`, `child_process`, `node:child_process` (use `ProcessHost`) |
| `desktop/preload` | `@vera/core`, any path under `libraries/core`, `react` |
| `desktop/renderer` | `electron`, any `node:*` module, `@vera/core`, any path under `libraries/core` |
| `desktop/main`, `cli` | no rule |

## Change map

| Change requested | Start with | Focused verification |
|---|---|---|
| Workspace/pin/reference layout | manifests and `tsconfig*.json` | `skeleton.test.ts`, typecheck |
| Layer boundaries | `biome.json` | `boundaries.test.ts` |
| Test-build constant | desktop Vite config and `build-mode.ts` | `build-mode.test.ts` |
| Acceptance execution/isolation | `tests/support/`, `tests/e2e/network-guard.ts` | Electron acceptance and guard self-test |
| Saved-session latency/stalls | `evaluators/performance/`, main/API `session-performance.ts` | tooling report/fixture/watchdog tests and native quick/full runs |
| Synthetic Wireshark agent workflows | `evaluators/wireshark/` | Frozen fixture, scorer and native gateway replay checks |

Catalog audit scans renderer TypeScript AST for literal and finite registered translation keys, excluding tests; English defines required catalog keys.

## Key behaviors

- `REQ-TEST-4a040006` — check:i18n rejects missing, unused and translation-only catalog keys.
- `REQ-PLAT-6f3e3500` — four strict ESM workspace skeletons respect established boundaries.
- `REQ-TEST-21b726d6` — development, build and isolated acceptance commands are reproducible.
- `REQ-TEST-2308561a` — actual builds emit the configured test identity, unaffected by runtime overrides.

## Files

All paths are under `05_Software/`.

- `package.json`, `package-lock.json`, `.npmrc`, `README.md` — installation and commands.
- `biome.json`, `tsconfig.base.json`, `tsconfig.json`, `tsconfig.tools.json` — checks and compilation.
- `vitest.config.ts`, `playwright.config.ts` — test projects and acceptance settings.
- `tests/tooling/{boundaries,skeleton,build-mode}.test.ts` — boundary, layout and emitted-build regression tests, with private VERA_BUILD_ROOT output directories so verification leaves the running native acceptance output intact.
- `src/libraries/{shared,core}/{package.json,tsconfig.json,src/index.ts}` — library definitions and public exports.
- src/libraries/core/vitest.config.ts — core Node tests with shared source resolution.
- `src/apps/cli/{package.json,tsconfig.json,src/index.ts}` — CLI dispatch, interactive preview and headless host.
- `tests/support/test-e2e.mjs`, `dev-test-server.mjs` — build/acceptance and isolated Vite launchers.
- `tests/support/network-{guard,setup}.ts`, `tests/tooling/network-guard.test.ts` — unit-test transport interception and guard regression.
- `tests/e2e/network-guard.ts`, `shell.spec.ts` — connection interception and real-process acceptance.

- 02_Tools/build/check-i18n.mjs, tests/tooling/i18n.test.ts and tests/fixtures/i18n/missing-key.json — source-catalog usage/completeness audit and actual negative CLI regression.
