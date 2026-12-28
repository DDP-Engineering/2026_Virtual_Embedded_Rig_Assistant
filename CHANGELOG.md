# Changelog

Notable changes to VERA. Format: Keep a Changelog; versions: Semantic Versioning. Every version below
1.0.0 is a pre-release with no upgrade path from earlier builds. Rules: `01_Documentation/Releases.md`.
Older releases: `06_SoftwareDocu/CHANGELOG-archive.md`.

## [Unreleased]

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

## [0.16.0] - 2026-12-26

### Added

- Choose the prompt role per session in the composer, and let a delegating agent pick its child's role.
- Add, edit and delete your own prompt roles in Settings → Roles: one Role drop-down shows the selected role's identity and instructions, and Clone copies them; built-in roles stay locked.
- Scheduled tasks: VERA sends a saved prompt in a workbench by itself, once, at an interval or on days.
- Start VERA at sign-in: an option that opens installed VERA in the tray, so that scheduled tasks run after a restart.
- Branch a session from one of your messages or after a reply; the original and the files stay as they are.

### Changed

- Open very long sessions faster.
- Leave FreeCAD out of the Windows offline dependency kit by default, and stop a kit build that reaches GitHub's 2 GiB asset limit.
- Include sigrok in the offline dependency kits; its package can be downloaded now.
- codesys 0.1.2, mqtt-tools 0.2.6, wokwi 0.3.1: help, README and skills no longer send the agent to the removed `credential_get`; each program still gets its stored credential on stdin.
- wireshark-tshark 0.13.1: help no longer says the agent can read a login stored in VERA for a remote capture.

### Removed

- The agent's `credential_get` tool, which returned stored MQTT, Wokwi and CODESYS credentials to the model. The plugins still receive them; for any other use, give the login in the chat or name a file. A workbench that turned the tool off shows an unknown-name warning until `credential_get` is removed from `tools.disabled`.

### Fixed

- codesys 0.1.2: the plugin runs again; 0.1.1 refused its own adapter script with `script-modified` because the pinned checksum was not updated.
- Open the last workbench again after VERA quits with its window open, for example from the tray menu.
- Name the provider's address when it cannot be reached, in the chat and in the list of scheduled tasks.
- Keep the maximized window after signing out of Windows while VERA is open or in the tray.
- Give the packages for Windows and Linux VERA's icon instead of Electron's.
- Keep an update of the Linux deb from replacing the AppImage of another program whose terminal started VERA.
- Quit VERA also when the installation of a downloaded update fails; it stayed open without its services.
- Name DDP Engineering as the company of `vera.exe` and as the publisher in the installed apps of Windows.
- Show a changed plugin at once on the Plugins page; a list still loading could bring back its old state.
- Offer the model `load_skill` and `run_program` from the first request; it used shell commands in their place.
