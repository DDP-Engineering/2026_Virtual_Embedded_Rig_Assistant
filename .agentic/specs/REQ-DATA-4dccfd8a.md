# firmware-static-analysis: operations, compile database rules, documents and exit codes

Owner requirement: REQ-DATA-4dccfd8a. Plugin `05_Software/plugins/firmware-static-analysis/` (FQA-01, #156). Security
rules of section 3 also serve REQ-SEC-f86a5a3f; fixes (section 7) REQ-SEC-9b988a2f; states (section 5)
REQ-REL-74f8a330 and REQ-REL-448053cb.

## 1 Program

| Program | Install | Role |
|---|---|---|
| `static-analysis` | script `scripts/static_analysis.py`, PEP 723, Python >= 3.11, `clang-tidy==23.1.6`, `cppcheck==1.5.3` (cppcheck 2.22.0); otherwise standard library | `inspect`, `checks`, `analyze`, `fixes`, `compare`, `report` |

The support package is `scripts/static_analysis_support/`; `workspace.py` is a byte-identical copy of the ELEC/lab path
module. The engine is the clang-tidy executable of the installed `clang_tidy` package
(`clang_tidy/data/bin/clang-tidy[.exe]`); the environment variable `STATIC_ANALYSIS_CLANG_TIDY` names another
executable, or a JSON array argv prefix (tests). `--version`, `--help`, `inspect` and every refusal never import the engine
package: `analyze` reads and checks every input, the database and the run id first. clang-tidy's `--export-fixes` YAML (LLVM's YAML writer: block mappings and sequences, plain, single- and
double-quoted scalars, empty flow `[]`/`{}`) is read by the helper's own parser (`exportyaml.py`).

Rules: `--version`/`--help` and `inspect`, `checks`, `analyze`, `fixes`, `compare`, `report` with any arguments are
`safe`; `analyze * --query-driver *` is `device-write` (it runs the compiler a compile database names, see 3.4).

## 2 Options

Every option is `--name value` (argparse, abbreviations off). Path options follow `workspace.py`: inside the working
directory, anywhere in Bypass mode, never `.vera`. Operations that write take `--results-dir <dir>` (default
`firmware-quality-results`) and `--run-id <1-64 of [A-Za-z0-9._-]>` (default `<UTC yyyymmddThhmmssZ>-<operation>-<4
hex>`); the run folder is created exclusively after every input was read and checked. `--run <ref>` names a run id
under the results directory or a run folder path.

- `inspect --compile-db <file|folder> [--project <dir>] [--include <glob>]... [--exclude <glob>]...` - reads the
  database (a folder means its `compile_commands.json`) and prints document `vera-static-analysis-inspection` (section
  4.1); writes nothing, runs nothing.
- `checks [--profile <p>] [--checks <list>] [--project <dir> --project-config]` - prints the engine version and the
  checks the configuration enables (`clang-tidy --list-checks`).
- `analyze --compile-db <...> [--project <dir>] [--include <glob>]... [--exclude <glob>]... [--profile
  default|security|strict] [--checks <list>] [--define NAME[=VALUE]]... [--undefine NAME]... [--include-dir <dir>]...
  [--label <text>] [--query-driver <glob>]... [--project-config] [--baseline <run>] [--suppressions <file>] [--jobs
  1-16, default min(4, CPUs)] [--unit-timeout 10-3600 s, default 300] [--max-units 1-5000, default 2000]` - section 5.
- `fixes --run <ref> [--finding <fingerprint or prefix of 8+ hex>]` - section 7.
- `compare --base <ref> --head <ref>` - section 8; writes a run folder.
- `report --run <ref>` - rewrites `report.md` of the run from its manifest and prints its summary (section 6).

`--project` defaults to the working directory. `--include`/`--exclude` are globs on the project-relative source path
(`/` separators, `**` crosses folders); with no `--include` every project source is in scope. `--checks` is a
clang-tidy check list (`[A-Za-z0-9*.,_-]`, at most 2000 characters) appended to the profile. `--define` values and
`--label` are printable text of at most 200 characters.

Profiles (recorded verbatim; the run also records every check they enable):

| Profile | Checks |
|---|---|
| `default` | `clang-analyzer-*,-clang-analyzer-security.insecureAPI.DeprecatedOrUnsafeBufferHandling,bugprone-*,-bugprone-easily-swappable-parameters,-bugprone-reserved-identifier,-bugprone-macro-parentheses` |
| `security` | `clang-analyzer-*,bugprone-*,-bugprone-easily-swappable-parameters,cert-*` |
| `strict` | `security` plus `misc-*,performance-*,portability-*,readability-*,cppcoreguidelines-*` |

## 3 Compile database

### 3.1 Entries

The database is a JSON array of at most 100000 entries and 256 MiB. Each entry needs `directory` and `file` and one of
`arguments` (array of strings, preferred) or `command`. `command` is split as clang splits it: Windows command-line
rules on Windows, POSIX shell word rules elsewhere; nothing is expanded. A first argument `ccache` or `sccache` is
dropped. An entry that fails these rules is a unit `failed` with reason `entry-invalid`.

### 3.2 Scope and unit status

Units are entries in database order, ids `u0001`... A unit is in scope when its source (resolved against
`directory`) lies inside `--project` and matches the include/exclude globs; otherwise it is `skipped` with reason
`outside-project` or `excluded`. A source with an extension other than `.c .cc .cpp .cxx .c++ .C .h .hpp` is `skipped`
`not-c-family` (assembler). Statuses: `analyzed`, `failed` (a clang error, a missing source, an invalid entry, an
engine crash), `timeout`, `unsupported` (reasons `msvc-driver`, `unknown-compiler`), `limit` (beyond `--max-units`),
`skipped`. In-scope units with `failed`, `timeout`, `unsupported` or `limit` make the run `incomplete`.

### 3.3 Arguments

The compiler's basename (lower case, without `.exe` and a trailing `-<digits>` version) sets the family: `cl` and
`clang-cl` are `msvc` (unsupported); `gcc cc g++ c++ clang clang++` are `host`; `<triple>-<one of those>` is cross
with that triple (`riscv-none-elf`/`riscv-none-embed` become `riscv32-unknown-elf`; others are passed as
`--target=<triple>`); anything else is unsupported `unknown-compiler`. A C++ driver (`g++ c++ clang++`) adds `-x c++`
for a `.c` source.

Response files `@file` are expanded (POSIX word rules, depth 3) only when the file lies inside the entry directory, the
build folder holding the database or the project; another one is refused. The unit's argument list is rebuilt from
these forms only, each kept with its value:

- `-D -U -I -isystem -iquote -idirafter` (joined or separate value), `-include -imacros -isysroot` (separate value
  only; `-include-pch` is another option and is dropped), `-std=`, `-x c|c++|c-header|c++-header`,
  `--target=`/`-target`, `--sysroot=`/`--sysroot`/`-isysroot`, `-O<level>`, `-ansi`, `-pthread`, `-nostdinc`,
  `-nostdinc++`, `-ffreestanding`, `-fno-builtin`, `-fno-builtin-<name>`, `-f[no-]signed-char`, `-f[no-]unsigned-char`,
  `-fshort-enums`, `-fshort-wchar`, `-f[no-]exceptions`, `-f[no-]rtti`, `-fms-extensions`, `-f[no-]common`,
  `-fgnu89-inline`;
- family flags: arm `-mcpu= -march= -mtune= -mthumb -marm -mfloat-abi= -mfpu= -mlittle-endian -mbig-endian`; riscv
  `-march= -mabi= -mcmodel=`; avr `-mmcu=`; host `-m32 -m64 -march=`.

Refused (listed under `refused`, never passed): `-fplugin*`, `-fpass-plugin*`, `-Xclang`, `-Xpreprocessor`,
`-Xassembler`, `-Xlinker`, `-Wl,* -Wp,* -Wa,*`, `-load`, `--config*`, `-B*`, `-specs*`/`--specs*`, `-wrapper`, `-fprofile-use*`, a
response file outside the allowed folders, a kept option whose value starts with `@` (clang would read it as a
  response file), any argument holding a control character. Every other argument is listed
under `dropped` (with the value of `-o -MF -MT -MQ -arch -aux-info`). Then come `--define`, `--undefine` and
`--include-dir` of the run, and the toolchain include folders (3.4). The exact list is saved as
`units/<id>.args.json` and clang-tidy's output as `units/<id>.log`; clang-tidy runs `[engine, --config-file=<run>/clang-tidy.yaml, --export-fixes=<tmp>,
<source>, --, ...list]` in the entry directory, never a shell.

### 3.4 Toolchain headers

For a cross unit whose compiler resolves (absolute, relative to the directory, or found on PATH) the helper reads the
toolchain layout without running it: the highest `lib/gcc/<triple>/<version>/include` and `include-fixed`, then
`<triple>/include` (C++ first adds `<triple>/include/c++/<version>`, its `<triple>` and `backward` folders), each as
`-isystem` after `-nostdinc` (`includeSource: layout`). With `--query-driver <glob>` (fnmatch on the resolved path
with `/`, letter case ignored on Windows) a matching compiler of a gcc-like family runs once per distinct (compiler,
language, flags) as `[compiler, -E, -v, -x, c|c++, -, ...family flags, --sysroot, -specs files inside the allowed
folders]` with empty input, a minimal environment and 30 s; its `Target:` line sets the target and its `#include <...>`
search list the folders (`includeSource: query`). A failed query is recorded and the layout is used. The run records
each driver: path, SHA-256, family, target, flags, include folders, source.

## 4 Documents

All JSON is UTF-8, format 1; relative paths use `/` and are relative to the project unless named otherwise.

### 4.1 Inspection (`inspect`, printed)

`{format, kind: "vera-static-analysis-inspection", compileDb {path, sha256, entries}, project, units: [{id, file,
directory, compiler, family, target, inScope, status?, reason?, defines, includeDirs, dropped[], refused[]}] (first 500,
`unitsTruncated`), summary {entries, inScope, byFamily{}, skipped{reason: n}, unsupported, refusedArguments{arg: n},
droppedArguments{arg: n}}, toolchains [{compiler, family, resolved, includeSource}], externalIncludeRoots[]}`.

### 4.2 Run manifest (`<run>/manifest.json`)

`{format: 1, kind: "vera-static-analysis-run", runId, operation: "analyze", createdAt, finishedAt, state, verdict,
engine {name: "clang-tidy", version, helper, python, platform}, inputs {compileDb {path, sha256, entries}, project,
include[], exclude[], suppressions? {path, sha256}, baseline? {runId, path}, projectConfig? {path, sha256,
ignoredKeys[]}}, configuration {label, profile, checks, enabledChecks[], defines[], undefines[], includeDirs[],
queryDriver[], drivers[], jobs, unitTimeout, maxUnits, headerFilter}, units [{id, file, entry, compiler, family,
target, status, reason?, durationMs?, findings, nolint, errors [{file, line, column, message}] (first 20), dropped[],
refused[], arguments}], summary {entries, inScope, analyzed, failed, timeout, unsupported, limit, skipped{}, findings,
active, suppressed, nolint, outsideProject, new?, existing?, fixed?, bySeverity{}, byCheck{}}, findings[], fixed[]?,
sources [{file, sha256}], files {sarif, report, fixes?}, limits {findings: 20000, notes: 64}, findingsTruncated}`.

A finding: `{fingerprint, check, severity, level, message, file, line, column, sourceSha256, snippet, notes [{file,
line, column, message}], units[], fix, baseline?: new|existing, suppressed?: {reason, source}}`. `fingerprint` is the
first 32 hex of SHA-256 over `check \0 file \0 trimmed source line \0 message`, with `#<n>` appended for the n-th
repeat in one file; a finding seen from several units is listed once with every unit. Severity: `clang-analyzer-*`
high; `bugprone-* cert-* clang-diagnostic-*` medium; others low. Level is clang-tidy's (`warning`, `error`).
A `clang-diagnostic-error` is not a finding: it marks its unit `failed`. A diagnostic located outside the project only
counts in `outsideProject`.

### 4.3 SARIF (`<run>/results.sarif`)

SARIF 2.1.0: one run, `tool.driver {name: clang-tidy, version, informationUri, rules [{id, helpUri}]}`,
`originalUriBaseIds.PROJECTROOT`, `artifacts [{location {uri, uriBaseId}, hashes {sha-256}}]`, results with `ruleId`,
`level` (high error, medium warning, low note), `message`, one physical location (uri, region startLine, startColumn,
snippet), `codeFlows` from the notes, `partialFingerprints {"veraFingerprint/v1"}`, `baselineState` (`new`,
`unchanged`) when a baseline was given, `suppressions [{kind: external, justification}]` when suppressed;
`invocations [{executionSuccessful: state == completed, toolExecutionNotifications}]` names each unit not analysed.

### 4.4 Suppressions file

`{format: 1, kind: "vera-static-analysis-suppressions", entries: [{fingerprint | check (+ optional path glob), reason
(1-500 chars)}]}`, at most 5000 entries. A matched finding stays listed with `suppressed` and does not count as
active. Inline `NOLINT` suppressions that clang-tidy applies are counted per unit (`nolint`) from its output.

## 5 analyze, states and verdicts

The run folder holds `manifest.json`, `clang-tidy.yaml` (Checks, CheckOptions of `--project-config`,
`WarningsAsErrors: ''`, `HeaderFilterRegex` matching the project folder, `SystemHeaders: false`), `units/`,
`results.sarif`, `report.md` and `fixes.json` when an engine fix exists. Before the first unit runs the manifest is
written with state `interrupted`; it is rewritten after every finished unit (at most once a second for runs of more
than 200 units) and replaced at the end, so a Stop, timeout or crash leaves `interrupted` with the units finished so
far; such a manifest's verdict is `fail` when it lists an active finding, otherwise `unknown`. A failure of the run
itself after its folder exists ends it with state `error`, verdict `not-evaluated`, the message under `error` and exit 3.
A unit whose engine output cannot be used is `failed` with reason `engine-output`; the run goes on.

States: `completed` (every in-scope unit analysed), `incomplete` (3.2), `interrupted`, `error` (the run failed
after its folder existed; an engine that is missing or does not start is refused as `engine-missing` before that). Verdicts: `fail` when an active finding exists; otherwise `pass` when
`completed` with at least one analysed unit, `unknown` when `incomplete` or `interrupted`, `not-evaluated` when no unit
was analysed. Exit codes: 0 pass, 1 fail of a completed run, 2 refused before anything was written, 3 any state other
than completed, or a completed run with the verdict `not-evaluated`.

With `--baseline` every finding is `new` or `existing`; `fixed` lists baseline findings that are absent while every
unit that saw them was analysed in this run and their check is still enabled; any other absent finding is not fixed.

## 6 report

`report.md`: state and verdict first; engine and check versions; configuration; every unit not analysed with reason;
findings by severity (check, location, message, baseline, suppression); suppressions and NOLINT counts; the
statement that a run without findings does not prove the absence of defects and makes no MISRA conformance claim.
`report --run` exits with the run's exit code (an `interrupted` manifest exits 3).

## 7 fixes

`fixes.json` (`kind: vera-static-analysis-fixes`) holds one candidate per finding with engine replacements: `{fingerprint,
check, file, baseSha256, edits [{startLine, endLine, oldText, newText}]}` where the texts are whole lines. `fixes --run`
prints every candidate (or the one `--finding` selects) with `status: ready` when the file's current SHA-256 equals
`baseSha256`, `conflict` otherwise, `overlap` when two candidates touch the same lines; exit 0 when all are ready, 3
otherwise. The helper never writes a source; the agent applies a ready candidate with VERA's edit tool.

## 8 compare

`compare --base A --head B` writes `comparison.json` (`kind: vera-static-analysis-comparison`) and `comparison.md`:
findings `new`, `fixed`, `unknown`, `unchanged`, `suppressed` by fingerprint (`fixed` only when the head run analysed
every unit that saw the finding with its check enabled; otherwise `unknown`); `differences` in engine version, profile, enabled
checks (added, removed), defines, and units whose status changed; `warnings` when either run is not completed or the
engines or checks differ. Exit 0 with no new finding and no newly failed unit, 1 with either, 3 when a run is not
completed.

## 9 Second engine: cppcheck

`analyze --engine clang-tidy|cppcheck|both` (default `clang-tidy`) selects the engines; `checks --engine` lists the
selected engines' checks (cppcheck's from `--errorlist`, as `cppcheck:<id>`). cppcheck is the executable of the installed `cppcheck` package (`cppcheck/Cppcheck/cppcheck[.exe]`) or
`STATIC_ANALYSIS_CPPCHECK` (a path or a JSON argv). It runs once per run on `<run>/cppcheck-project.json`, a compile
database the helper writes with the queued units and their rebuilt arguments (section 3.3, toolchain include folders
included), as `[cppcheck, --project=<file>, --enable=<classes>, --platform=<p>, --xml, --xml-version=2,
--checkers-report=<run>/cppcheck-checkers.txt, --cppcheck-build-dir=<run>/cppcheck-build, -j <jobs>, --quiet]` with a
deadline of `--unit-timeout` times the number of queued units, at least 60 s (start-up and the whole-program pass) and
at most 3600 s; output above 200 MiB is not read (`engine-output`); inline `cppcheck-suppress` comments are
not honoured (VERA's suppressions file applies).

Classes per profile: `default` `warning,performance,portability,missingInclude`; `security` and `strict` add `style`.
Platform per unit family: arm `arm32-wchar_t4`, aarch64 `arm64-wchar_t4`, riscv32 `riscv32`, riscv64 `riscv64`, avr
`avr8`, xtensa `unix32`, host `native`; one run uses the platform of the most frequent family (units of another family
are listed under `platformMismatch`).

Each `error` element becomes a finding with `engine: cppcheck`, check `cppcheck:<id>`, severity (`error` high,
`warning` medium, `style`/`performance`/`portability` low), `cwe`, the first location as the finding and the other
locations as notes. `missingInclude`, `syntaxError`, `internalError`, `preprocessorErrorDirective`, `cppcheckError` and
`unknownMacro` are not findings: they mark their unit `failed` for cppcheck (reasons `missing-include`, `parse-error`,
`engine-error`); one reported in a header or without a location marks every queued unit failed, since any unit may
depend on it. A queued unit missing from the build folder's `files.txt` is `failed` with reason `not-processed`;
unreadable XML or an unusable value fails every unit with `engine-output`; `missingIncludeSystem`, `checkersReport`, `toomanyconfigs`, `normalCheckLevelMaxBranches` are notes
counted under `configuration.cppcheck.notes` (with the platform, `platformMismatch`, classes and project file). A queued unit is `analyzed` only when every selected engine analysed it; each unit
holds `engines {<name>: {status, reason?}}`.

The manifest's `engines` lists `{name, version}` per selected engine (and `engine` keeps clang-tidy's when it ran);
`configuration.enabledChecks` holds clang-tidy's checks and `cppcheck:<checker>` for each active cppcheck checker of the
report. SARIF holds one run per engine. Every finding carries `engine`; fingerprints include the check, so two engines'
findings at one line stay apart. A cppcheck finding in a header lists the unit `*` (every unit); with a baseline it is
`fixed` only when every queued unit was analysed. cppcheck findings count as enabled whenever cppcheck ran (its
checkers report names checkers, not the ids findings carry); `compare` warns when the engines or their versions differ.
