# PLC application tests

The PLC application tests plugin checks what the PLC program from the PLC engineering plugin does. A test plan describes scenarios: which inputs change, how long to wait and which outputs or states you expect. The plan is bound to one version of the program and I/O list, runs on a built-in scan simulator or on a CODESYS lab soft PLC, and produces JSON, JUnit and Markdown reports traced to your requirements. Results go to `electrical-automation-results/<run-id>/` in the workbench.

## What it needs

- **plc-test-tool**: a script installed by **Install dependencies** on the plugin page.
- A run of the PLC engineering plugin (its program, tag table and I/O list), or a folder of your own Structured Text (`program/*.st`).
- A test plan in the workbench. The agent writes it with you; an example for the two-pump station ships with the plugin.
- For runs on a soft PLC: the CODESYS plugin, a passing build and a lab soft PLC without field I/O that you declared for tests.

## How to use it

- "Write test scenarios for the pump station: automatic and manual mode, alternation, a broken level sensor and a pump that does not confirm running." (skill `plc-test-plans`)
- "Prepare the test plan against the latest PLC design and run it in the simulator."
- "Which requirement is not tested yet?"
- "Write unit tests for my conveyor program in conveyor/program and run them."
- "Run the prepared plan on the lab soft PLC and give me the JUnit report."

## Risk and approvals

- Every plc-test-tool command is safe: it reads files and writes only its own run folders. It never contacts a PLC.
- Tests write only inputs and software commands. Outputs are never written or forced.
- A run on a soft PLC is the CODESYS plugin's own call, approved separately because it changes the soft PLC.

## Limits

- The simulator is a simplified model of the generated Structured Text. A pass there is not a timing test on a real PLC.
- When the program, tags or I/O list change, a prepared plan is stale and must be prepared again.
- Stopped, timed-out or skipped scenarios are reported as incomplete or skipped, never as passed.
- The soft PLC path is verified on a stand-in only; TIA Portal and TwinCAT are not supported yet.
