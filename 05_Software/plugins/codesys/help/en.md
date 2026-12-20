# CODESYS engineering and lab runtime

The CODESYS plugin works with your own CODESYS Development System 3.5 (SP19 or newer) on Windows. It inspects, imports, exports and builds a project, and it can download, start and stop the application on a CODESYS Control soft PLC in your lab. CODESYS runs without its window and only the plugin's fixed adapter script; the agent never writes a script for it. Results go to `electrical-automation-results/<run-id>/` in the workbench.

## What it needs

- **codesys-tool**: a script installed by **Install dependencies** on the plugin page.
- CODESYS Development System 3.5 SP19 or newer, installed from the standard distribution under Program Files. Start it once yourself after installing, so that it finishes its own installation.
- When several CODESYS versions or profiles are installed: `codesys/environment.json` in the workbench, naming the version and profile to use.
- For download, start and stop: a CODESYS Control soft PLC declared in `lab/resources.json` (kind `codesys-runtime`) with its gateway, host, port and device name, and its device user stored under CODESYS device users in this plugin's Configuration.

## How to use it

- "Which CODESYS do I have, and which profile will you use?"
- "Inspect pump-station.project and tell me which device descriptions are missing."
- "Import the PLCopen file from the last PLC design into a copy of the project and build it."
- "Show me the build warnings with their objects and lines."
- "Download that build to the lab soft PLC." Then, separately: "Start it." and later "Stop it."

## Risk and approvals

- Discover, inspect, import, export and build are safe: CODESYS opens a copy of your project in a new run folder, so your project file is never changed, and no PLC is contacted. A build never downloads.
- Login reads from the soft PLC. Download, start and stop change it; each asks for its own approval, and the soft PLC is reserved for the call.
- Download takes only a passing build whose files are unchanged, to a runtime that reports the declared device name. Start needs the runtime to hold exactly that application.
- Test runs a plc-testing plan on a soft PLC that you declared for tests (no field I/O): it resets and starts the application for each scenario and writes only inputs and software commands, never forced. It asks for its own approval.
- Stop ends CODESYS and everything it started. Nothing is retried; after an interrupted download, start or stop the runtime state is unknown until you log in again.

## Limits

- Windows only, standard CODESYS distribution only; OEM editions are not searched.
- Only lab soft PLCs (CODESYS Control Win or Control for Linux SL).
- Imported objects are added to the application; an object with an existing name is refused unless you ask to replace it. Adopting the imported copy as your project is your step.
- A build is not a test and not a safety validation.
- Before the first runtime call, connect to the runtime once in CODESYS yourself (add the gateway, trust the certificate, create the device user), then store that device user in this plugin's Configuration. A runtime call receives it on its input, and the agent can read it with `credential_get` when a task needs it. VERA never creates gateways or users.
