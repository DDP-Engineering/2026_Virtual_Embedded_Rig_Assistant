# Separating plugin implementations from VERA

Date: 2026-12-04. Status: design for decision, no product code changed. Numbers come from `git ls-files`,
`wc -l` and `git grep` on `master` at `77661188` plus the uncommitted review fixes.

## Implementation decisions

The host loads self-contained modules from verified official packages and keeps ownership of session
permissions, write approvals, and provider credentials. Desktop and CLI use the same loader.
The electrical model is an explicit plugin and is included in the electrical pack. Electrical design
plugins that declare it as a dependency require it to be enabled in the workbench.

The command option parsers stay in the host because their output controls command risk and approval.
Several interpret program semantics and are more than option tables, including the Git, Sigrok and
flash-tool parsers. Capture verification and dissection ship in the Wireshark plugin. The host retains
the capture citation format, handles historical citations and launches the verified viewer command.

The design below records the starting point and the alternatives that were considered.

## 1. Goal

VERA's libraries (`shared`, `core`) hold the application only. The implementation of a plugin lives
in `05_Software/plugins/<id>/`, is packaged with that plugin and is loaded when the plugin is enabled.

## 2. What is in the application today

### 2.1 Plugin logic in `core` and `shared`

| Domain | Where | Lines (code / tests) | Plugins it serves |
|---|---|---|---|
| Electrical | `core/src/electrical/` (27 files) | 17,612 / 10,449 | `electrical-network`, `protection-coordination`, `motor-drives`, `power-quality-pfc`, `lighting-design`, `industrial-catalog`, and the shared electrical model |
| Wireshark | `core/src/wireshark/` (39 files), `core/src/tools/wireshark.ts`, `wireshark-live.ts` | 9,463 + 332 / 1,248 | `wireshark-tshark`, `wireshark-dumpcap` |
| Candidate apply | `core/src/tools/apply-candidate.ts` | 360 | `kicad-layout`, `freecad` |
| HIL plans | `core/src/plugins/hil/`, `shared/src/hil-plan.ts` | 2,264 + 118 | `hil-testing` (and the argument forms of seven other plugins) |
| Parts search | `core/src/parts/`, `shared/src/parts-search.ts` | 1,591 + 150 | `parts-search` |
| Domain contracts | `shared/src/wireshark*.ts` (8 files), `electrical-model.ts`, `lighting-project.ts`, `industrial-catalog.ts`, `cable-table.ts`, `power-measurements.ts`, `lab-resources.ts` | 2,625 | the plugins above |
| Option tables | `shared/src/tshark-options.ts`, `sigrok-options.ts`, `stm32-options.ts`, `pymcuprog-options.ts`, `git-options.ts` | 1,216 | one plugin each, chosen by the closed enum `optionSyntax` in `shared/src/plugins.ts` |

About 36,000 lines of code and 12,000 lines of tests. Electrical and Wireshark alone are 42% of `core`.

Eight official plugins hold no code at all, only `plugin.yaml`, skills and help: the six electrical
ones and the two Wireshark ones. The other code-carrying plugins (44) keep Python scripts in
`plugins/<id>/scripts/`, run through the bundled `uv`.

### 2.2 How the application is tied to them

- `core/src/tools/registry.ts` imports 14 of these tools statically as built-ins.
- `shared/src/tools.ts` holds the table "tool name to plugin id" (`pluginToolProviders`,
  `electricalPluginTools`, `officialPluginToolNames`). A plugin switches on a tool that ships in VERA.
- `core/src/sessions/service.ts` filters with `electricalToolOffered` and holds `candidatePlugins`,
  `electricalPlugins`, live captures and capture navigation (19 references).
- Wireshark reaches furthest: `core/src/agent/citations.ts` (capture-frame citations),
  `core/src/sessions/masking.ts` (`maskCaptureOutput`), `core/src/tools/context.ts` (two context
  fields), desktop `main/wireshark.ts` and `main/wireshark-snapshots.ts` (264 lines), the IPC channel
  `wireshark.openFrame` and the renderer component `capture-citation.tsx` (135 lines).
- Three plugins have hard-coded credential services and nine IPC channels (`mqtt`, `wokwi`, `codesys`).

### 2.3 What the domains need from the application

| Domain | Uses | Third-party packages |
|---|---|---|
| Electrical | `ctx.root` (52 uses), `ctx.change` (9), the path guard, the change pipeline, the plugin store (1), Office extraction (1) | `zod`, `diff`, `@xmldom/xmldom` |
| Wireshark | `ctx.root`, `ctx.permissionMode`, `ctx.artifacts`, `ctx.programs`, `ctx.liveCapture`, `ctx.change`, the program runner, the write queue | `zod` |

Electrical is close to self-contained: it needs a workbench root, guarded file access and the
approval pipeline for changes. Wireshark also needs to run programs and owns behaviour inside the
application (citations, masking, a desktop hand-off).

### 2.4 Cause

A plugin can declare an external program with risk rules, or a Python script. It cannot contribute a
typed tool with a schema, a prepared change and an approval diff. Native logic had no other home.

## 3. Mechanisms compared

| | A. Tool module loaded in process | B. Plugin helper process | C. Per-plugin source in the repository, bundled into the app |
|---|---|---|---|
| What moves | Code to `plugins/<id>/src`, built to one module per plugin, shipped in the plugin's zip, imported by the host when the plugin is enabled | Code to `plugins/<id>/src`, run as a Node process speaking a JSON protocol | Code to `plugins/<id>/src`, still compiled into VERA's bundle, imported lazily |
| New in the app | A small tool API (definition, context, guarded files, change proposal, artifacts, program runs) and a loader | A protocol for every call that is direct today: approvals with diffs, the write queue, artifacts, program runs | A lazy import |
| Plugin ships independently of VERA | Yes | Yes | No |
| Third-party plugins get typed tools | Possible later, behind a trust rule | Yes | No |
| Trust | Plugin code runs inside the main process: only for catalog-signed plugins | Process boundary; the existing program rules apply | Same as today |
| Cost | Medium: the API is the work | High: a second approval and change pipeline over a protocol | Low |
| Risk | The API freezes too early | Behaviour drift from today's tools; slower calls | Does not reach the goal: the code moves folders but VERA still contains it |

A and C differ only in where the built code is loaded from. C is therefore a good first step towards
A, not an alternative to it.

## 4. Recommendation

**Mechanism A, reached through C, for catalog-signed plugins only.** Third-party plugins keep
programs and scripts until the API has settled; that is a decision for after 1.0.

1. **Plugin tool API.** A workspace `@vera/plugin-api` with the types a tool needs, taken from
   `core/src/tools/context.ts`: `ToolDefinition`, a narrowed `ToolContext` (`root`, guarded read and
   list, `change` for proposed writes, `artifacts`, `programs`), result bounding. No access to
   sessions, settings, credentials or the database.
2. **Manifest.** `plugin.yaml` gains `tools: { module: dist/tools.mjs }`. The module's default export
   is a list of tool definitions. The table in `shared/src/tools.ts` goes away: a tool belongs to the
   plugin whose module exports it.
3. **Loader.** The session host imports the module of each enabled plugin and registers its tools
   through the existing `host.registry` seam. The store's hash check already covers the file.
4. **Build.** `prepare-plugins.mjs` already uses esbuild; it bundles `plugins/<id>/src/index.ts` into
   `dist/tools.mjs` before zipping. Plugin tests move to `tests/plugins/<id>.test.ts` or beside the
   plugin source and run in `npm run test:plugins`.
5. **Shared code between plugins.** The electrical model is used by six plugins. It becomes a base
   plugin (`electrical-model`) that the six depend on, through the existing plugin dependencies (`requires`).

### Wireshark's extension points

Three things Wireshark does inside the application become generic, small extension points, or it
cannot leave:

| Today | Becomes |
|---|---|
| Capture citations in `agent/citations.ts` and `shared/src/refs.ts` (`capture:<hash>#f=<frame>`) | A plugin may register a citation kind: a prefix, a validator and a label |
| `maskCaptureOutput` in `sessions/masking.ts` | A tool's own `publish` hook, which `ToolDefinition` already has |
| `wireshark.openFrame`, `main/wireshark.ts`, `capture-citation.tsx` | A generic "open with the plugin's program" action on a citation: the plugin returns a program and arguments, the desktop runs it through the program runner |

## 5. Order of work

Each step leaves the application and plugin suites passing and can ship.

| Step | Content | Size |
|---|---|---|
| 1 | `@vera/plugin-api`, the manifest field, the loader, the build step. Proof: move `industrial-catalog` (the smallest electrical tool pair). | M |
| 2 | Electrical: base plugin `electrical-model`, then the five others. Removes `core/src/electrical` and five `shared` files; the 10,449 test lines move with it. | L, mostly mechanical |
| 3 | `parts-search` and `apply_candidate` (to `kicad-layout` and `freecad`). | M |
| 4 | Option tables: `optionSyntax` becomes data in the manifest for `tshark`, `sigrok-cli`, `pymcuprog`, `stm32cubeprog`. `git-options.ts` is too semantic for a table and moves into the `git` plugin's module. | M |
| 5 | Wireshark: the three extension points, then the move. | L, the only step with design risk |
| 6 | HIL plans into `hil-testing`; plugin credentials as one scoped service instead of three. | M |

Steps 1 and 2 already remove 17,600 lines from `core` and prove the mechanism on the easy domain.

Requirements and knowledge that change: a new requirement for plugin tool modules and their trust
rule; `plugins.md`, `plugins-manifest-rules.md`, `plugins-catalog.md`, `plugins-store.md`,
`agent-tools.md`, `official-plugins-electrical.md`, `electrical-model*.md`; later `sessions.md` and the
Wireshark pages. Step 1 is a durable product rule and uses the AEGIS workflow.

## 6. Decisions for the owner

1. **Mechanism.** A through C as recommended, or stop at C (cheaper, but VERA still contains the
   code), or B (isolation, at the price of a second pipeline)?
2. **Trust.** May a catalog-signed plugin run code inside VERA's main process? The alternative is a
   worker thread per plugin module, which costs the direct use of the change pipeline.
3. **Scope.** All six steps, or only electrical and Wireshark as asked?
4. **Electrical model.** A base plugin that the six depend on, as proposed, or does the model stay in
   the application as a product feature?
5. **Timing.** The working tree holds four uncommitted fix batches that touch `core/src/tools`,
   `sessions/service.ts` and `plugins/*`. They should be committed before step 1.
