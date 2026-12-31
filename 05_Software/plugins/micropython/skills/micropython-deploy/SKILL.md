---
name: micropython-deploy
description: How to identify a MicroPython board, put files and micropython-lib packages on it and remove files safely with micropython-tool. Use whenever a task copies, replaces, removes or inspects files on a MicroPython board, installs a library on it, or needs to know which board and firmware are connected.
---
# micropython-deploy

Every board operation interrupts the program the board runs (Ctrl-C into the raw REPL). Say so before you start, and
pass `--restart` when the user wants the board's program to run again afterwards.

## Choose the board

1. `micropython-tool ports`: each port has an `identity` (`usb:<vid>:<pid>:<serial>` is stable, the others are not)
   and, for a common USB-to-serial bridge, `bridge`. A bridge says nothing about the board behind it: ask the user.
2. Pass both on every device operation: `--port COM5 --identity usb:2e8a:0005:E661`. A missing port or another
   identity is refused (`port-missing`, `identity-mismatch`); list the ports again, never guess another port.
3. `micropython-tool identify --port ... --identity ...` reports implementation, version, machine, unique id, memory and
   file-system space; on an ESP32 also `flashSize`, `cpuFrequency` and `heapTotal`. Anything but MicroPython 1.22
   or newer is refused (`incompatible-firmware`): load the `micropython-install` skill to put MicroPython on the
   board first, never as a side effect of a deploy.

## Look before you write

- `micropython-tool files --port ... --identity ... --path /lib` lists files with sizes and free space.
- `micropython-tool read-file ... --remote /main.py` copies a file into the run folder with its SHA-256.

## Deploy

A project of several files goes in one run, with one approval:

`micropython-tool deploy-files --port ... --identity ... --base app --remote / --source app/lib/sensor.py --source app/config.py`

- Each `--source` lands at its place below `--base`, under `--remote` (`app/lib/sensor.py` -> `/lib/sensor.py`);
  missing board folders are created. List the project's files with `glob` first and name each one.
- A file the board already holds with the same bytes is `unchanged` and not written again; the result counts
  `written` and `unchanged` and gives each file's `action`, `mechanism` and `verified`.
- `main.py` and `boot.py` among them need `--startup`, as below.

One file, with an expectation about what it replaces:

`micropython-tool deploy-file --port ... --identity ... --source app/sensor.py --remote /lib/sensor.py`

- The approval binds the workbench file's hash; a file changed after approval is refused with CONFLICT.
- Pass `--expect-sha256 <hash from read-file>` (or `--expect-absent`) when you replace a file you inspected: a different
  current file is refused (`conflict`), and a change during the transfer fails without replacing.
- `--mkdir` creates missing parent folders; otherwise a missing folder is `remote-missing`.
- `boot.py` and `main.py` need `--startup` and an irreversible approval: a faulty one can lock out the REPL until the
  firmware is reinstalled. Prefer a module in `/lib` that main.py imports.
- Read the result: `mechanism` is `rename` (atomic where the file system supports it) or `remove-then-rename` (the
  target was briefly absent); `verified: true` means the board's hash matched.
- `no-space` means nothing was replaced. `disconnected`, `device-reset` or `no-response` mean the board was lost
  during the transfer: the target is unchanged while `phase` is `transfer`, unknown when it is `replace` - check with
  `files` or `read-file` before anything else. There is no backup or restore of the board.

## Libraries and clean-up

- `micropython-tool install-package --port ... --identity ... --package aioble` installs a micropython-lib package
  (`name` or `name@version`; repeat `--package` for several) and its dependencies into `/lib` (`--target` for another
  folder; a package that holds `boot.py` or `main.py` needs `--startup`). The files are downloaded on this computer
  and checked against the package index before the board is touched; `package-not-found` or `download-failed` leave
  the board as it was. A driver that is not in micropython-lib goes to the workbench and onto the board with
  `deploy-files`.
- `micropython-tool remove-file --port ... --identity ... --remote /lib/old.py` removes one file (or an empty
  folder); `--expect-sha256` refuses a file that is not the one you inspected. Remove only what the user asked for.

A port that another VERA run uses (desktop app or CLI) is BUSY: wait for that run or stop it, never retry in a loop.
