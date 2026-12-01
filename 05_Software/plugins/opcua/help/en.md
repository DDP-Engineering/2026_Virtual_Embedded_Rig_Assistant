# OPC UA client

The OPC UA client lets the agent work with a PLC, SCADA server or softPLC over OPC UA. It lists the server's endpoints and certificates, browses below the roots a profile declares, reads variables with their type, status and timestamps, records their changes over time into a CSV with statistics, writes a writable variable within its limits with one readback, and calls a declared method. Results go to `electrical-automation-results/<run-id>/` in the workbench.

## What it needs

- **opcua-tool**: a script installed by **Install dependencies** on the plugin page.
- `lab/resources.json` in the workbench (parameter `lab-resources`): an `opcua-server` entry with the alias and the `opc.tcp://` endpoint. The plugin page's **Configuration** section shows whether the file is valid.
- A profile in the workbench that declares the server's application URI, the security policy and mode, the pinned server certificate and the client certificate and key files, and the variables and methods by namespace URI with types, units, limits and physical effects. An example ships with the plugin.

## How to use it

- "List the endpoints of skid and show me the certificate thumbprints." (skill `opcua-servers`)
- "Write an OPC UA profile for the pump skid from the tag list in docs/skid-tags.xlsx." (skill `opcua-profiles`)
- "Browse the pump object on skid."
- "Read the speed and running state of pump 1."
- "Record the tank level every second for two minutes."
- "Set the pump speed to 25 Hz and confirm it."

## Risk and approvals

- Safe, runs without asking: describing the backend and a profile, and VERA's cleanup.
- Device-read: listing endpoints, browsing, reading and subscribing (nothing is written).
- Device-write: writing a variable and calling a method. A variable or method with a declared physical effect (it starts a motor, opens a valve) is used only after the agent told you the effect.

In Ask and Auto-edit modes VERA asks before every device-read and device-write command.

## Limits

- Windows x64 and Linux x64. Verified only against a local test server; no real server yet.
- Anonymous identity only; user name and user certificate logins are not supported yet. The client key is a file in the workbench: keep it out of version control.
- A new server certificate is never accepted by itself, and a missing secure endpoint is never replaced by a weaker one.
- A write or method call is sent once: when its answer is lost, it may have been applied and is not repeated. A subscription runs for at most 3500 s.
- Reference: https://reference.opcfoundation.org/
