# TASK-6a45eb86 - Offline dependency kits per pack and several kits on a bench

stage: done
type: feature
interaction: autopilot
requirements: REQ-FUNC-e2fd9600, REQ-REL-1f8cd6d9, REQ-DATA-532b02f5, REQ-DATA-6cd3e1ec, REQ-FUNC-41582b95, REQ-FUNC-b1afbd8c
parent:
branch: feature/plugin-kit-packs
base: 7a4124f22394c8c7637b528b562fd55b576e80ce
opened: 2026-12-01

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: OBSERVED `vera catalog kit` builds one kit per platform for every official plugin (about 1.07 GiB of pinned downloads on windows-x64, most of it binutils), and a bench reads exactly one kit folder from `plugins.kit`. A bench that needs only one ecosystem must take the whole kit.
Desired outcome: STATED (user, 2026-12-01: "pack-uri care sa includa si dependintele ... instalarea sa se poata efectua complet offline"; "nu vreau incluse dependintele de nivel 2 ... trebuie doar arduino"; "adauga") A kit can be built for chosen packs only, holding the level-1 dependencies of their plugins (pinned program downloads, wheels of pip and script programs, CPython), and a bench can use several kits at once.
Actors: release maintainer building kits (CLI); bench user configuring `plugins.kit` and installing plugins offline.
Primary scenario: the maintainer runs `vera catalog kit --source <dir> --platform windows-x64 --out kit-arduino --pack arduino`; the bench user copies kit-arduino (and later kit-esp32), lists both in `plugins.kit`, and installs the arduino and esp32 plugins with no network.
Examples: `--pack arduino` holds arduino-cli and wokwi-cli downloads plus the wheels of the arduino pack's script programs and CPython, not binutils; `--pack arduino,esp32`; esp32-esptool requires serial-monitor, so a kit with esp32-esptool also holds serial-monitor's wheels.
Counterexamples: STATED arduino cores, board packages, libraries, PlatformIO platforms, Zephyr SDK and ESP-IDF that the programs fetch later are not in any kit (level 2). A kit without `--pack` stays the whole platform kit.
In scope: `--pack` on `vera catalog kit` (with the required-plugin closure), the packs recorded in kit.json and the success line; `plugins.kit` naming one or several kit folders; provisioning reading downloads, wheels, CPython and the kit wheel check from every listed kit; help offline-install, spec REQ-DATA-532b02f5, knowledge.
Out of scope: INFERRED level-2 dependencies (STATED by the user); per-pack zips in `npm run delivery:*` (not asked; the whole-platform delivery stays); a Settings UI for the kit (none exists today, OBSERVED: the setting is edited in settings.json).
Constraints: OBSERVED work on branch feature/plugin-kit-packs in worktree F:/2026_Virtual_Embedded_Rig_Assistant_kit because another agent works on master in the main checkout (STATED by the user). No format version bump (project rule): kit.json and settings stay format 1 with optional additions. OBSERVED uv reads `UV_FIND_LINKS` as a comma-separated list (probe with uv 0.11.25 on two folders), so kit folders cannot contain commas.
Success signals: a kit built with `--pack` holds only the plugins of those packs and their required plugins; an unknown pack exits 1 before any fetch; a bench with two kits installs a download program from the second kit and pip programs from wheels in either kit; the whole-platform kit is unchanged.
Evidence: OBSERVED `05_Software/src/libraries/core/src/plugins/dependency-kit.ts` (plan, buildDependencyKit, changedKitWheel, dependencyKitFile), `provisioning.ts` (uvEnvironment, installOne kit branches), `shared/src/settings.ts` pluginSettingsSchema.kit, `apps/cli/src/args.ts` and `catalog.ts`, `plugins/packs.yaml` (10 packs of groups), help `offline-install.md`, spec REQ-DATA-532b02f5.
Assumptions: INFERRED a pack's plugins are the plugins of all its groups, whether a group is selected by default or not.
Unknowns: none blocking.
Decision-blocking questions: none.
Proposed behaviors: (accepted by RULING-001) unknown pack id exits 1 like an unknown `--skip`; `--skip` still applies after `--pack`; `plugins.kit` accepts one folder or a list of 1-8 folders; the first kit that holds a download file or a CPython folder is used; every kit's wheels folder goes to uv.

## Requirement coverage

| Behavior | Requirement |
|---|---|
| `--pack` selects the packs' plugins and their required plugins; `--skip` after; packs recorded | REQ-FUNC-e2fd9600 (new) |
| Unknown pack exits 1 before any fetch | REQ-REL-1f8cd6d9 (new) |
| Kit contents and command line include `--pack` | REQ-DATA-532b02f5 (revised) |
| `plugins.kit` takes one folder or a list of 1-8 comma-free folders | REQ-DATA-6cd3e1ec (revised) |
| uv gets every kit's wheels, the first kit's CPython, and every kit's wheels are checked | REQ-FUNC-41582b95 (revised) |
| A download comes from the first kit that holds its file | REQ-FUNC-b1afbd8c (revised) |

## Design

- Core `dependency-kit.ts`: `buildDependencyKit(source, platform, out, tools, {skip?, packs?})`. `plan()` gets the
  selected ids: without packs every official id; with packs, the plugins of every group of each named pack from
  `read.packs`, closed over `manifest.requires` of the official plugins of the kit platform only, unknown pack -> DependencyKitError before any
  fetch. `--skip` still filters after. `DependencyKitIndex.packs?` (sorted), README line, CLI success line.
- Kit folders: shared `kitFolders(settings.kit)` normalises the setting (string or list) to a list; settings schema
  accepts `string | string[1..8]`, comma-free, distinct.
- Provisioning: `uvEnvironment` joins every kit's `wheels` with commas, mirror = first kit with a `python` folder
  (checked with existsSync at environment build; else first kit). `changedKitWheel` runs per kit. Download install:
  first kit whose `files/<sha>/<name>` exists.
- CLI: args `--pack` like `--skip` (comma list, non-empty ids).
- No UI change (no kit control exists); help offline-install, spec and knowledge updated.

## Log

- 2026-12-01 frame: journal opened
- 2026-12-01 frame: completed; next specify - scope recorded (autopilot, RULING-001) (7 Done checklist item(s) left unticked)
- 2026-12-01 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-01 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-01 build: red: npx vitest run src/libraries/core/src/plugins/dependency-kit.test.ts exit 1 - packs option ignored, other pack's plugin resolved (REQ-FUNC-e2fd9600, REQ-REL-1f8cd6d9)
- 2026-12-01 build: green: npx vitest run dependency-kit.test.ts catalog-args.test.ts exit 0 (REQ-FUNC-e2fd9600, REQ-REL-1f8cd6d9, REQ-DATA-532b02f5)
- 2026-12-01 build: red: npx vitest run plugins-ipc.test.ts -t 'dependency kit' exit 1 - a list of kit folders was refused (REQ-DATA-6cd3e1ec); green after: exit 0
- 2026-12-01 build: red: npx vitest run provisioning.test.ts -t kit exit 1 - a list of kits is passed to path joins (REQ-FUNC-41582b95, REQ-FUNC-b1afbd8c)
- 2026-12-01 build: green: npx vitest run provisioning/dependency-kit/plugins-ipc/catalog-args tests exit 0, 78 passed 1 skipped (REQ-FUNC-41582b95, REQ-FUNC-b1afbd8c, REQ-DATA-6cd3e1ec)
- 2026-12-01 build: green: tsc -b exit 0; biome check on changed files fixed formatting; check:release-notes and check:help exit 0
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: review r1 findings: requires closure expands plugins that the kit drops (off-platform/non-official); tests miss other pack's download, two-pack downloads, transitive requires, DependencyKitError type, first-kit-wins for downloads and python; CLI success line and exit 1 untested; help says every program comes from the first kit (wheels come from any kit); spec REQ-FUNC-714e26bc table, catalog-release bench section and kit README still single-kit; REQ-DATA-532b02f5 verification lacks --pack. Accepted: an empty pack kit is not refused (no requirement asks it).
- 2026-12-01 validate: returned to build - review round 1 findings
- 2026-12-01 build: red: dependency-kit.test.ts exit 1 - a community member's requirement entered the kit; green after r1 fixes: npx vitest run provisioning/dependency-kit/plugins-ipc/catalog-args exit 0 (79 passed, 1 skipped), tsc -b exit 0, check:help exit 0 (REQ-FUNC-e2fd9600, REQ-REL-1f8cd6d9, REQ-FUNC-b1afbd8c, REQ-FUNC-41582b95)
- 2026-12-01 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-01 validate: DEVIATION validate: after both round-2 approvals one spec clause was added (only an official plugin of the kit platform brings its requirements), as the spec reviewer suggested - wording only, it states the approved behaviour, not re-reviewed
- 2026-12-01 validate: inspection: catalog.ts prints 'packs <ids>, ' in the kit success line and reports a DependencyKitError through failed(), exit 1 (read in the source). Manual offline install from a real pack kit not run: needs the network to build a kit; recorded as a limitation
- 2026-12-01 validate: final: python .agentic/aegis.py check --task TASK-6a45eb86 --strict --run exit 1; ran lint, typecheck, i18n, help: typecheck and help exit 0; lint exit 1 and i18n exit 1 only on files this task does not touch (useTemplate in display-documents.ts, git/history.ts, safe-history.test.ts, noUselessFragments in plugins.tsx, noNonNullAssertion in web-access.ts, ch9143-uart.json format; unused key errors.providerOffline) - all present on base 7a4124f2, out of scope; biome on the task's 10 changed source files clean; focused vitest 79 passed 1 skipped. The worktree used a junction to the main checkout's git-ignored 02_Tools/runtime for the proof.
- 2026-12-01 validate: completed; next done (9 Done checklist item(s) left unticked)

## Rulings

- RULING-001 | date=2026-12-01 | decision=--pack <ids> limits the kit to the official plugins of those packs' groups plus their required plugins; unknown pack exits 1; --skip applies after; kit.json records packs; plugins.kit takes one folder or a list of 1-8 comma-free folders; downloads and CPython come from the first kit that holds them, wheels from every kit, the wheel check covers every kit | reason=User asked to add per-pack kits holding level-1 dependencies only, usable together; extends the existing kit contract without a format bump | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-6a45eb86.md
changed:
evidence: check --strict --run exit 1 (pre-existing lint/i18n on untouched files); focused tests 79 passed; typecheck and help exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-01)

- stage: validate; type: feature; branch: feature/plugin-kit-packs
- requirements:
  - REQ-FUNC-e2fd9600 - Build a dependency kit for chosen packs
  - REQ-REL-1f8cd6d9 - Refuse a kit pack that the catalog source does not define
  - REQ-DATA-532b02f5 - Build an offline dependency kit per platform
  - REQ-DATA-6cd3e1ec - Plugin setting kit folders
  - REQ-FUNC-41582b95 - Point uv at the dependency kits
  - REQ-FUNC-b1afbd8c - Install download programs from the dependency kits
- deviations: 1 recorded
  - validate: after both round-2 approvals one spec clause was added (only an official plugin of the kit platform brings its requirements), as the spec reviewer suggested - wording only, it states the approved behaviour, not re-reviewed
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 7a4124f: 29 file(s) changed, 593 line(s) added
- checks: errors=0 warnings=53 notes=44
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
