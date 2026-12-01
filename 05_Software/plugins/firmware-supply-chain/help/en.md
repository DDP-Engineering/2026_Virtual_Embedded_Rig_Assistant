# Firmware SBOM and vulnerabilities

This plugin lets the agent list the third-party software your firmware project uses, as a software bill of materials
(SBOM) in the CycloneDX and SPDX formats, and check it against a database of known vulnerabilities, offline. It reads
lock files and manifests (Conan, vcpkg, Python, Rust, Go, npm and more) with Syft and adds the ESP-IDF components
locked in `dependencies.lock`. Grype matches the SBOM against a vulnerability database whose build time and checksum
are recorded with every scan. It also compares two SBOMs, for example between releases.

## What it needs

- **Syft and Grype**, which **Install dependencies** downloads at their pinned versions. No other program.
- **A vulnerability database**: the agent asks before downloading it (about 3.5 GB unpacked), or you import an archive
  copied from another computer. It is kept in your user folder, not in the workbench.

## How to use it

The agent uses the `sbom-vulnerability-triage` skill.

- "Generate an SBOM of this project for release 1.2.0."
- "Which known vulnerabilities affect our dependencies?"
- "Is the vulnerability database current?"
- "What changed in the dependencies since the last release?"
- "Which parts of the firmware could not be inventoried?"

## Risk and approvals

Inspecting, generating, validating, scanning, comparing and reporting are rated **Safe**: they work offline and write
a new run folder; sources and binaries are never uploaded and nothing is upgraded. Downloading the database
(`db-update`, network) and importing a database archive are rated **Device write** and need your approval. Running
Syft or Grype directly is **Blocked**.

## Limits

- Windows x64 and Linux x64.
- Firmware binaries without package metadata, PlatformIO `lib_deps` and Zephyr `west.yml` are not inventoried; they
  are listed as such.
- A match by product name (CPE) needs your check, a match is not proof that the firmware is exploitable, and no match
  is not proof that there is no vulnerability. A database older than 7 days never gives a pass.
