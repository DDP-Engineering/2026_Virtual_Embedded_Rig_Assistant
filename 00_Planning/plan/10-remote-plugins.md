# WP10 - Plugins, provisioning and secrets on the remote machine

**Goal:** plugins run on the machine that holds the files and the boards. This is what makes a lab PC useful.

**Needs:** WP8.

## Behavior

- Each machine has its own installed plugins, in the engine's data folder. The Plugins page acts on the machine
  of the open workbench and shows its name.
- Programs, probes, serial ports, CAN adapters and leases are those of the remote machine.
- The official catalog is the one copied with the engine, so installing an official plugin works offline.
- Secrets saved in VERA stay in the desktop's credential store. The engine gets one when an approved run
  needs it.

## Changes

1. **Store and trust:** `PluginStore`, `ToolModuleTrust` and the catalog get their paths from
   `EngineResources` (WP2). Check that tool modules load from the engine's bundled catalog with the same
   signature rules as in the desktop.
2. **Installing from a file:** `plugins.choose` and `plugins.installArchive` open the dialog on the user's
   computer. Upload the package or dependency archive with WP9's `file.write` into the engine's staging folder,
   then use the unchanged review and install by path. If WP9 is not done yet, build that upload here.
3. **Exporting:** `plugins.export` streams the package back.
4. **Provisioning** runs on the remote machine with its own uv and network. Without internet there, the user
   gives a dependency kit: a folder on that machine or an uploaded archive. Error texts name the machine.
5. **Machine settings:** `shell` and `plugins` (index, proxy, kit folders, catalog) are edited per machine in
   Settings > Machines, with the existing form components.
6. **Secrets:** service `pluginCredential.read(scope, ref)` for `ProgramCredentials`. The engine keeps a value in memory for one run and does not write it to its settings, logs or run
   records. Program output is not filtered (`AGENTS.md`, Security posture).
7. **Parts search:** the engine offers the tool when the plugin is enabled in the workbench; the desktop runs the
   search with its own keys. The plugin therefore has to be installed on both; otherwise the tool says so.
8. **Approvals** are unchanged and computed in the engine. The approval card shows the machine name, because
   the same command has other consequences there.
9. **`lab/resources.json`** and leases are those of the remote machine. Its lease folder (`leaseRoot`) is shared
   by all engines and CLIs of that user.

## Watch out

- Plugins state their platforms. A Windows-only program on a Linux machine is shown as unavailable, by the
  existing platform rule, with the machine's platform rather than the desktop's.
- Search for `process.platform` in code that runs in the desktop but describes the workbench: labels, path
  examples, shell names.
- Device permissions on Linux (`dialout`, `plugdev`) surface as errors of the program. The help page
  explains them; VERA changes nothing on the machine.
- Programs with a window need a display and will fail. Nothing is forwarded.

## Done

- On a remote machine without internet: install an official plugin from the copied catalog, provision it from a
  kit, run one of its programs with approval, and see its log in Runs.
- A plugin with a stored secret works, and a marker secret is found in no file of the remote data folder.
- Local and remote workbenches with different versions of one plugin do not affect each other.
- The device lease of the remote engine and of a `vera run` on the same machine exclude each other.
- One real run on WSL or a lab machine with a plugin that needs no hardware.

**Focused checks:** plugin store, provisioning and credential tests, `tests/integration/provisioning.test.ts`,
`scoped-programs.test.ts`, the suite of the plugin used in the real run.

**Release notes, help:** yes, in the four languages.

**Requirements and docs:** L7 in `project.md`; `plugins-store.md`, `plugins-provisioning.md`,
`plugins-configuration.md`, `plugins-bench-resources.md`, `parts-search.md`.
