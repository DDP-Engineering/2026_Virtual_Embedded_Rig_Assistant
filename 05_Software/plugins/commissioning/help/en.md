# Commissioning (FAT/SAT)

The commissioning plugin lets the agent run factory and site acceptance tests from a plan. Each step is tied to requirements, devices, terminals, IO tags and the application, documentation and HMI versions under test. Automatic steps run through the Modbus or OPC UA plugin, and their results are kept as evidence. Inspections, measurements and operator confirmations are recorded as you state them. Results go to `electrical-automation-results/<run-id>/` in the workbench.

## What it needs

- **commissioning-tool**: a script installed by **Install dependencies** on the plugin page.
- A plan and its input files in the workbench: the IO list, the application identity and, optionally, the HMI tag list. Examples ship with the plugin.
- For automatic steps: the Modbus or OPC UA plugin, the devices in `lab/resources.json` (parameter `lab-resources`) and their profiles, whose points carry the IO tags.

## How to use it

- "Write a FAT plan for the pump station from the IO list and the requirements in docs/." (skill `commissioning-plans`)
- "Check the plan and start the FAT run." (skill `commissioning-runs`)
- "Run the next step."
- "The wiring check passed; record it as the FAT inspector."
- "Write the FAT report."

## Risk and approvals

- Every commissioning command is safe: it checks the plan, keeps the run folder and prints device commands, but never contacts a device.
- Each device command is run through the Modbus or OPC UA plugin and needs that plugin's approval. Before a write with a physical effect (it starts a motor, opens a valve), the agent tells you the effect.
- Confirmations and sign-offs are recorded only as you state them. They are not signatures.

## Limits

- A stimulus only writes software tags (commands and setpoints). Inputs and outputs are never forced.
- After a write whose answer was lost, the point stays in an unknown state until it is read back. No write is repeated by itself, and nothing restarts after Stop.
- The report is not a certificate or a declaration of conformity. Open nonconformities stay visible.
- Verified only with a local Modbus simulator. No real plant or PLC yet.
