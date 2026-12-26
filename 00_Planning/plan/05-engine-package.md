# WP5 - Build and ship the engine package

**Goal:** every desktop package contains what a Linux x64 machine needs to run the matching engine, offline.

**Needs:** WP4. Read the sizes in "Results of WP0" first.

## Parts

The engine is a set of parts, each identified by the SHA-256 of its content. An update copies only the parts
that changed.

| Part | Content | Changes | Source |
|---|---|---|---|
| `node` | Node 24 for linux-x64 and its license | rarely | `toolchain.json`, checksum pinned |
| `deps` | The `node_modules` closure for linux-x64, with `node-pty` compiled | sometimes | npm lock file |
| `app` | The `vera-engine` bundle, workers, help | every build | `build-engine.mjs` |
| `uv` | uv for linux-x64 | rarely | `src/uv/uv-manifest.json` |
| `plugins` | The bundled plugin catalog | every release | desktop `resources/plugins` |
| `models` | The embedding models | almost never | desktop `resources/models` |

`node`, `deps`, `app` and `uv` ship as `.tar.gz` files in `resources/engine/linux-x64/`. `plugins` and `models`
are already in the desktop's resources and are listed as loose files, so they are not shipped twice.
`engine.json` holds the build id, the glibc minimum and, per part, its id, size and files with checksums.

## Steps

1. `02_Tools/build/build-engine.mjs`: bundle `apps/engine` like `build-cli.mjs`, with every worker entry.
2. `02_Tools/release/package-engine.mjs` (npm script `package:engine`), Linux only: stage the closure with the
   logic of `copyDependency` in `package.mjs` (share it, do not copy it), leave out Electron, `playwright-core`
   and `electron-updater`, compile `node-pty`, and write reproducible archives (sorted, fixed times and owners).
3. **glibc check:** fail when a native file needs a newer `GLIBC_` symbol than the minimum set by WP0. If the
   Ubuntu 24.04 host links too new a version, compile `node-pty` in an older image and record that in the script.
4. `package.mjs` includes the engine in the Windows and the Linux package. The Windows build takes the Linux
   artifact by path and checks it against `engine.json`; a missing or stale one stops the build with the
   command that creates it. `delivery:vera` runs the steps in the right order.
5. In development, the engine files come from a local build folder, so WP6 works from `npm run dev`.
6. Third-party notices for Node and the Linux native libraries. `check:release-notes` and
   `tests/tooling/third-party.test.ts` stay green.

## Watch out

- `sharp` needs its linux-x64 binary and `libvips` packages. npm does not install them on Windows, which is
  one more reason to build this part on Linux.
- `onnxruntime-node` carries every platform; keep `linux/x64` only.
- The build id must change when any engine source changes, also in development. Use the hash of the `app` part.

## Done

- `package:engine` twice on the same commit gives identical part ids.
- The unpacked engine runs offline in a clean Ubuntu 22.04 container or WSL without Node installed: the replay
  turn, PDF indexing and terminal of WP4 pass there.
- Windows and Linux desktop packages contain the engine. `package-checks.mjs` verifies it and reports its size.
- The growth of both installers is recorded in the package report and in the hand-over.

**Focused checks:** `tests/tooling/components.test.ts`, `delivery.test.ts`, `third-party.test.ts`, the
packaging tests touched, `npm run package:test` once per platform.

**Requirements and docs:** new requirement for the engine parts; `native-packaging.md`, `delivery-parts.md`,
`environment.md`, `01_Documentation/Releases.md` if the release procedure gains a step.
