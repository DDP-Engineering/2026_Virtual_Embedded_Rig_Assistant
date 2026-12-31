# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

### Added

- freecad 0.5.0: runs write PNG pictures of the model, and the agent looks at them before it reports.
- CAD models open in FreeCAD, or in the system's default program, from Files and from links in the chat.
- freecad 0.6.0: the agent names a new or changed model as a link that opens it in FreeCAD.
- freecad 0.7.0: the agent makes and changes any part with an approved FreeCAD script; declared sizes are checked.
- freecad 0.9.0: `clearance` measures overlap, distance and shifted holes between the parts of up to 16 models.
- freecad 0.10.0: models that link other files, or hold objects of FreeCAD add-ons, can be read and exported.
- freecad 0.11.0: with the add-on VERA Link, the agent sees the open document, the selection and the view.
- freecad 0.12.0: a proven change goes into the document that is open in FreeCAD, as one Undo step.
- freecad 0.12.1: curved parts have their exact size; before, rings and shafts with a cross hole were refused.
- freecad 0.12.1: FEM solves parts with sharp round edges and accepts forces on round faces.
- freecad 0.12.1: results show sizes and mesh levels; a warning names a changed value that has no effect.

### Changed

- "Thinking…" in the chat shows the seconds since the model began this reasoning.
- An LM Studio model that is not loaded starts at 32,768 tokens or its smaller maximum, not at its maximum.
- A refused first message names the tokens needed, the input budget and the window; no Compact now there.
- VERA asks before a window close or a quit that would stop a turn, a program or a waiting approval.
- Ask offers Always allow for shell commands; allowed ones, also from Auto-edit, run without a card in both modes.
- Testing an LM Studio connection turns on Accepts images for the models LM Studio reports as seeing images.
- Scheduled tasks shows Needs approval or Needs answer for a run that waits for the user, not Running.
- Token limits that cannot be saved name the largest output or the smallest context that would be accepted.
- "Discard unsaved changes?" makes Cancel the primary button.
- `vera-cli` says when another VERA holds the workbench; the error key is `workbench.readOnly`, not `errors.DENIED`.
- Dates and times follow the regional format of the system when it matches the interface language.
- The model list names the default model, and the plugin install result says where to enable the plugin.
- In Read-only the agent names the permission mode control next to the message box, not the settings.
- The help splits the terminal chat and Roles sections into short parts.
- The controls under the message box are smaller and stay on one row; narrow windows shorten the fields.
- A line in the chat marks where VERA summarized earlier messages for the model.
- `vera-cli run --format pretty` prints readable text instead of one JSON line per event; scripts use `jsonl`.
- `vera-cli run --permission-mode read-only|ask|auto-edit` sets the mode of the run; Bypass is not offered.
- The first Ctrl+C in the `vera-cli` chat stops the running turn; the next one closes it.
- `vera-cli --version` prints the version, `--help` works after a command, and errors start with `vera:`.
- `allowScripts` denies install scripts by name, so a dependency update no longer lets a denied one run.
- Update Electron to 45.8.3, hono to 4.13.28 and, for packaging, tar to 8.2.3.
- Update the browser runtime to Chrome for Testing 159.0.8154.112 (security); install it again in Web access.
- Installing or removing the browser runtime also deletes the versions left by earlier VERA releases.
- The dependency review names its commands, every pinned component and where its report is saved.
- `THIRD-PARTY-NOTICES.txt` and About list every shipped package and native library, with their license texts.
- Installers leave out TypeScript sources and package tests; a release uses electron-builder's full compression.
- The Windows build unpacks the VC++ DLLs from Microsoft's pinned setup program, not from the build computer.
- `set-version` takes the release date; two part builds can record in `delivery.json` at the same time.
- Interrupted browser and dictation downloads continue where they stopped, also after a restart; Cancel discards.
- VERA for Linux declares glibc 2.34; the AppImage names an older one, and packaging checks every binary.
- freecad 0.4.0: works with FreeCAD 1.1 and 26.3 and refuses other versions; before, untested ones were accepted.

### Fixed

- Desktop sends its model, web and download requests through the system proxy and certificate store.
- vera-cli follows HTTP_PROXY, HTTPS_PROXY and NO_PROXY and trusts the system store; list local servers in NO_PROXY.
- An approved HTTPS web_download follows the system proxy instead of a direct connection.
- Python packages of plugins install behind TLS inspection: uv also trusts the system certificate store.
- The LM Studio editor keeps a connection's limits when a failed Test is followed by a good one.
- The Bypass question says when VERA could not read the irreversible plugin commands, instead of listing none.
- An entry of the ChatGPT model list that VERA cannot read is left out; it no longer disables the provider.
- With Cmd as the shell, agent commands run in a network folder instead of the Windows folder.
- `read_doc` returns the existing pages when a requested range ends after the last page.
- After a model change the context indicator no longer shows the percentage of the previous model.
- The diagnostics bundle masks secrets before it cuts text, and more names, curl logins and Git Bash paths.
- Plugins installed from a signed bundled catalog keep their tools after an app update; reinstall earlier ones once.
- A document that keeps changing while it is indexed waits until it is unchanged for 30 s, not in an endless loop.
- A changed chunk size or overlap rebuilds the document index; before, only Reindex applied it.
- A workbench opened through a mapped drive letter shows the network-share warning, like a UNC path.
- An update that finishes downloading during the shutdown no longer leaves VERA running without a way to quit.
- "Thinking…" and an unfinished reasoning block no longer stay after a turn stopped during reasoning.
- Restored file tabs show the file name at once instead of `[REDACTED]`.
- A plugin update removes the archives only its old version used when VERA quits; earlier leftovers stay.
- The connection test gives a thinking model 4,096 tokens and no longer turns off tools after a cut answer.
- An Ollama connection uses the context Ollama loaded; connections saved before this must be added again.
- `delivery:vera` packages the signed plugin catalog of the same commit instead of rebuilding it unsigned.
- Sessions with the same long title keep their number visible in the session list.
- A window that crashes twice in a row asks to reload or quit instead of staying blank.
- Links in the terminal open after VERA's own question, which shows the real address.
- A and D no longer decide an approval while one of its buttons has the focus.
- A window hidden in the tray stops asking for session changes every two seconds.
- With Minimize to tray on close, a Linux desktop without tray icons no longer hides VERA with no way back.
- New skills and terminal exports can be created on FAT32 and exFAT drives.
- A program version that a plugin does not support no longer hides a supported one that is also installed.
- The GitHub release is created on the commit the installers were built from, never on another one.
- The update files no longer list the portable zip twice, and the unused `alpha` channel files are gone.
- Uninstalling VERA on Windows also deletes the installer kept for the next update.
- The Catalog URL hint and the help no longer mention a default plugin catalog; VERA has none.
- On Windows, file names with accents in the output of gcc and other non-UTF-8 programs are readable.
- The AppImage keeps the Chromium sandbox; where Linux refuses it, a message names the cause and the solution.
- Installers no longer carry five unused packages of the ONNX Runtime browser build and type declarations.
- Limits of a preset connection's models can be saved after a connection test found tool support.
- A repeated delegated launch with another role is a conflict instead of returning the first session.
- `view_image` shows the rows that arrived of a BMP picture that was cut short.
- Opening a downloaded PDF waits as long as the Document extraction time limit allows.
- The setup of a workbench's plugins offers Install dependencies for a download whose hash no longer matches.
- After a file failed to load, choosing the view that is already selected loads it again.
- Field borders are easier to see in the Cobalt 89, Silverline, Glacier and Night Orbit themes.
- Opening a session of another workbench from Activity stops the model warm-up of the previous workbench.
- The agent's program list no longer offers plugin files that are not programs, such as the FreeRouting archive.
- kicad 0.4.2: `jobset --output` runs the chosen output; before, KiCad got a wrong command.
- modbus 0.1.1: a capture whose interval is longer than its duration reads once instead of passing empty.
- ble-tools 0.2.3: a write that the device refuses until it is paired is reported as refused, not unknown.
- micropython 0.4.1: `install-package` writes `boot.py` or `main.py` only with `--startup`.
- platformio 0.3.1: `test_framework = custom` builds once every custom test runner file is approved.
- kicad 0.4.2: `fab` keeps its position file with the Gerber files, and every result file is listed with its hash.
- hil-testing 0.2.7: a setup step that ends without a verdict blocks the plan; before, the test steps ran.
- plc-testing 0.1.2: a long simulated step no longer writes a result that `evaluate` refuses.
- wireshark-tshark 0.13.2: comparing captures and checking a reference accept files up to 512 MiB, not 64 MiB.
- bus-tools 0.2.1: Stop during the wait for a UART answer is reported as stopped, not as no answer.
- lab-validation 0.3.3: `inspect` reads the result folder of a power capture.
- parts-search 0.5.2: an unreadable supplier answer is named; saved results with NaN or duplicate keys are reported.
- codesys 0.1.3: `test` names the reason when the application was not generated by `plc-tool`.
- battery-simulation 0.2.1: the printed result says preliminary whenever the saved result does.
- firmware-rust-quality 0.1.3: a missing or old fuzz lock file names the `rust-quality` command that creates it.
- electrical-network 0.3.3, protection-coordination 0.2.2: two assumption texts name what was really assumed.
- freecad 0.5.0: files, pictures, comparison, board fit and FEM use a part where its container places it.
- freecad 0.7.0: models that VERA made no longer open with every object hidden in FreeCAD 1.1.

### Removed

- freecad 0.8.0: the templates (`generate`) and the board check (`fit`); the `script` operation makes any part.

## [0.16.1] - 2026-12-28

### Changed

- `set-version` writes the new version into the README badge and Status section.
- The offline guide and help page name the AppImage's FUSE 2 need, the real kit size and the `vera-cli` command.
- `vera-cli run` ends with exit code 1 when it denied a request for lack of `--approve` and of a terminal.

### Fixed

- Desktop `web_download` follows HTTPS redirects instead of ending with "Redirect was cancelled".
- Stop puts a withdrawn queued message back into the message box also when a newer draft is there.
- The Linux deb declares `libasound2` and `libgbm1`, which the binary needs to start.
- The README names the current version, Electron 45 and `vera-cli`.
- A document whose file was saved again with the same content stays findable in document search.
- On Windows, document patterns and the search path filter ignore letter case, like glob and grep.
- A dependency kit without a readable `kit.json` fails the wheel check instead of passing it.
