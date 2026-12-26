# WP1 - Move the Electron-free modules to `@vera/engine`

**Goal:** the code both the desktop and the remote engine need lives in one library. Nothing behaves differently.

**Needs:** WP0.

## Changes

1. New workspace `libraries/engine` (`@vera/engine`): strict ESM TypeScript like core. It may import Node,
   `@vera/core`, `@vera/shared` and `node-pty`; never `electron`, `react` or `apps/`.
2. Move these modules with their tests (`git mv`, imports updated, no other edits):
   - **Sessions:** `sessions`, `session-router`, `session-events`, `session-export`, `workbench-runtimes`,
     `workbench-memory`, `plan-review`, `events`, `artifacts`
   - **Documents:** `display-documents`, `display-identities`, `document-viewer`, `document-processor`,
     `document-embedding-worker`, `embedding-warmup`, `pdf-worker`, `grep-worker`
   - **Indexer:** `indexer-host`, `indexer-handler`, `indexer-process`
   - **Git:** everything in `git/`
   - **Terminals:** `terminals`, `terminal-pty`, `terminal-processes`, `terminal-command-prompt`
   - **Programs and plugins:** `process-host`, `worker-pool`, `run-presentation`, `program-resolver`,
     `provisioner-hosts`, `plugin-provision-jobs`, `plugin-list-host`, `plugin-list-worker`, `catalog-checks`
   - **Base:** `diagnostics`, `logger`, `host-ports`, `file-access`
3. Cut the two ties of `sessions.ts` to the desktop:
   - `gateway: () => ProviderGateway` becomes a small interface in the engine with the members used:
     `api`, `modelReference`. `ProviderGateway` stays in the desktop and satisfies it.
   - `authorizedSender`, `InvokeSender` and `RendererTarget`: the engine's `subscription` takes the action
     and payload only. The desktop checks the sender before calling. `SessionRouter.subscription` and
     `SessionsHost.authorized` change the same way. **Keep the check on every subscription call**, including
     after an awaited step (`sessions.ts:722`).
4. `indexer-process.ts` uses Electron's `process.parentPort`. Give it one message-port parameter, with an
   adapter for `parentPort` and one for a Node child process (`serialization: "advanced"`, because vectors
   are `Float32Array`). `IndexerEndpoint` in `indexer-host.ts` already abstracts the other side.
5. Workers are loaded by URL (`new URL("./pdf-worker.js", import.meta.url)`). Update the entry points in the
   electron-vite configuration so every worker is still emitted beside the bundle that loads it.
6. `biome.json`: import rules for `libraries/engine`, with cases in `tests/tooling/boundaries.test.ts`.
7. TypeScript references, vitest projects and coverage paths; `02_Tools` scripts that name moved files.

## Watch out

- The CLI has its own `host-ports`, `process-host`, `worker-pool` and `document-processor`. Leave them;
  merging them is a separate clean-up.
- `credentials.ts` and the provider modules stay in the desktop. If a moved module imports one, pass a port instead.
- Check the packaged paths: the unpack rules in `package.mjs`, `package-checks.mjs` and the CLI bundle may name
  worker files.

## Done

- `main/` has no copy of a moved module, and `@vera/engine` has no import of Electron or `apps/`.
- The moved tests pass unchanged, except for imports and the subscription signature.
- `npm run build` starts; an unpacked package on this host opens a workbench, indexes a PDF and opens a terminal.

**Focused checks:** typecheck, lint, the moved tests, `tests/tooling/boundaries.test.ts`,
`tests/integration/worker-hosts.test.ts`, `document-hosts.test.ts`, `process-hosts.test.ts`,
`e2e/workbench.spec.ts`.

**Requirements and docs:** revise `REQ-PLAT-6f3e3500`; L1 in `project.md`; `software-tooling.md`; the source
paths in every knowledge page that names a moved file; `05_Software/README.md`.
