# Canonical system prompt

## Contract

`buildSystemPrompt({ workbench, pinned, skills, programs?, help?, commands?, env })` returns `{ text, characters }`.
`workbench` needs the shared WorkbenchConfig name; `pinned` is decoded .vera/WORKBENCH.md text. `skills` is a readonly array of resolved available `{ name, description }` metadata in caller order. `programs` lists enabled plugin programs (`ProgramPromptEntry`: name, version, plugin, description, skills, optional `missing` when the plugin is enabled but the program is not installed). `help` and `commands` say the session offers the help tool and the command shell. `env` supplies Clock, OS family (`windows` or `linux`), optional shell for run_command, VERA version, session permission mode using the shared workbench mode type, indexedDocuments count and optional Git branch. Inputs are host-validated; the builder performs no I/O/catalog filtering or session state work.

Role and the nine canonical rules are literal in core `agent/prompt.ts`, except that with `indexedDocuments` 0 the second rule (search_docs first) is replaced by one saying the workbench has no indexed documents yet, not to call search_docs, and to use enabled web tools when the workbench files do not answer. Optional rules follow the nine: the run_command rule when `commands` is set and the mode is not read-only, the help rule when `help` is set, the plugin-program rule when programs are listed. Blocks use LF separators: role, blank line, Rules with dash-lines, blank line, workbench tags around pinned text, optional skills tags with dash-lines, optional programs tags with one dash-line per program (a `missing` program says run_program cannot run it and how the user installs it from the plugin card), then Environment with date/OS/optional shell/VERA version/permission mode/indexed documents/optional Git branch. In Bypass a final paragraph states the full file access scope and the boundaries that remain. Empty pinned text remains between workbench tags. Whitespace and BOM remain verbatim.

The threshold is16384 UTF8 bytes, matching WorkbenchService. Oversized text contributes its longest Unicode-scalar prefix whose encoded size is <=16384, then `[.vera/WORKBENCH.md truncated at 16 KiB (UTF-8).]` on a separate line inside workbench tags. The marker is outside the pinned byte budget. Original text remains untouched. An exact-limit string is not marked. UTF16 character size is `text.length`, including the marker and every generated block; this matches existing JavaScript text conventions and is distinct from UTF8 bytes/token budgets.

Date uses `env.clock.now().toISOString().slice(0, 10)` once per call. Environment metadata reflects supplied session mode, independently of workbench default. Future session/UI callers consume `.text`/`.characters`.

## Verification

Snapshot no skills, two skills,20KiB pinned, each mode, programs (including a missing one), commands and help. Boundary assertions cover multibyte cutoffs, exact limit, trailing whitespace, BOM, Unicode count, mutable clock, OS/count metadata and immutable inputs. All rules have a literal oracle independent of snapshots. No live provider required.
