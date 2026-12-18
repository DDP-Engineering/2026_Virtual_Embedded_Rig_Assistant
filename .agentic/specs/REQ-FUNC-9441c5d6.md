# Canonical system prompt

## Contract

`buildSystemPrompt({ workbench, pinned, skills, programs?, help?, commands?, memory?, env })` returns `{ text, characters }`.
`workbench` needs the shared WorkbenchConfig name and accepts its optional Advanced overrides; `pinned` is decoded .vera/WORKBENCH.md text. `skills` is a readonly array of resolved available `{ name, description }` metadata in caller order. `programs` lists enabled plugin programs (`ProgramPromptEntry`: name, version, plugin, description, skills, optional `missing` when the plugin is enabled but the program is not installed). `help` and `commands` say the session offers the help tool and the command shell. `memory` is the resolved workbench memory state, `"on"` or `"off"`; absent when the host has no workbench memory or for a review prompt. `env` supplies Clock, OS family (`windows` or `linux`), optional shell for run_command, VERA version, session permission mode using the shared workbench mode type, indexedDocuments count and optional Git branch. Inputs are host-validated; the builder performs no I/O/catalog filtering or session state work.

Role and the canonical rules are literal in core `agent/prompt.ts`, except that with `indexedDocuments` 0 the second rule (search_docs first) is replaced by one saying the workbench has no indexed documents yet, not to call search_docs, and to use enabled web tools when the workbench files do not answer. Optional rules follow the canonical rules: the run_command rule when `commands` is set and the mode is not read-only, the help rule when `help` is set, the plugin-program rule when programs are listed, then the memory rule: with `memory` `"on"` it asks the model to propose a note with memory_save for requests to remember something for later chats, to search notes with memory_search when earlier decisions may apply, and to call discover_tools first when these tools are not offered (REQ-FUNC-1fcffbaf); with `"off"` it asks the model to say memory is off and can be turned on in Edit workbench > Data & privacy (REQ-FUNC-91bd590f). Blocks use LF separators: role, blank line, Rules with dash-lines, blank line, workbench tags around pinned text, optional skills tags with dash-lines, optional programs tags with one dash-line per program (a `missing` program says run_program cannot run it and how the user installs it from the plugin card), then Environment with date/OS/optional shell/VERA version/permission mode/indexed documents/optional Git branch. In Bypass a final paragraph states the full file access scope and the boundaries that remain. Empty pinned text remains between workbench tags. Whitespace and BOM remain verbatim.

The UTF-8 byte limit matches WorkbenchService and the editor. It is the resolved workbench-only Advanced `pinnedContextKiB` value (1–128 KiB, default 16) multiplied by 1024. Oversized text contributes the longest complete Unicode-scalar prefix within that limit, followed by `[.vera/WORKBENCH.md truncated at <limit> KiB (UTF-8).]` on a separate line inside workbench tags. The marker is outside the pinned byte budget. Original text remains untouched. An exact-limit string is not marked. UTF16 character size is `text.length`, including the marker and every generated block; this matches existing JavaScript text conventions and is distinct from UTF8 bytes/token budgets.

Date uses `env.clock.now().toISOString().slice(0, 10)` once per call. Environment metadata reflects supplied session mode, independently of workbench default. Future session/UI callers consume `.text`/`.characters`.

For edits, the canonical rule asks the model to inspect relevant files and project instructions before editing, announce the change and obtain approval when needed. After the last edit it asks for the smallest check of the requested outcome. For documentation it asks for diff and reference review. The model is instructed to fix failures introduced by its own edit, rerun the check and report verified and unverified outcomes.

The indexed `search_docs` rule asks the model to stop at sufficient evidence, read the
relevant section when an excerpt is incomplete and target conflicting-source follow-ups to
applicability or precedence. The zero-index alternative keeps its own instruction.

The citation rule checks that the available passage supports the claim for the requested device,
revision and conditions. It asks for a targeted lookup when evidence is insufficient.

## Verification

Snapshot no skills, two skills,20KiB pinned, each mode, programs (including a missing one), commands and help. Boundary assertions cover multibyte cutoffs, exact limit, trailing whitespace, BOM, Unicode count, mutable clock, OS/count metadata and immutable inputs. All rules have a literal oracle independent of snapshots. No live provider required.
