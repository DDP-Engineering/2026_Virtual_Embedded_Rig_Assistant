# PLC engineering and I/O

The PLC engineering plugin turns your PLC requirements into an engineering candidate: an I/O list checked against the electrical project model, a CPU, I/O module and power supply selection from your industrial catalog, a tag table, IEC 61131-3 Structured Text and a PLCopen XML file. Results go to `electrical-automation-results/<run-id>/` in the workbench, together with the IO list that the commissioning plugin reads.

## What it needs

- **plc-tool**: a script installed by **Install dependencies** on the plugin page.
- The electrical project model (`electrical-automation-model.json`) with the PLC, its io objects, terminals, field devices and tags.
- An industrial catalog with the PLC CPUs, I/O modules and power supplies you may use (categories `plc-cpu`, `plc-io-module`, `plc-power-supply`), with confirmed values.
- A design request in the workbench. The agent writes it with you; an example ships with the plugin.

## How to use it

- "Draft a PLC design request for the two-pump station from the requirements in docs/." (skill `plc-design`)
- "Run the PLC design and show me the I/O list and the module selection."
- "Why was no analog input module selected?"
- "I changed prg_main.st; check it again."
- "Check the Structured Text I wrote in conveyor/program." (no model or catalog needed; nothing is written)
- "Read this PLCopen export from the vendor tool and tell me what would be lost."
- "I approve the candidate as the controls engineer."

## Risk and approvals

- Every plc-tool command is safe: it reads files and writes only its own run folder in the workbench. It never contacts a PLC.
- An approval is recorded only as you state it, for files that passed the check unchanged. It is not a signature.

## Limits

- Only Structured Text in the IEC 61131-3 dialect is generated. Ladder, FBD and SFC are not generated.
- The static check is not a vendor compilation and does not validate safety functions. Code outside its parser is reported as unparsed, never passed.
- PLCopen XML covers a mapped subset: data types, POUs with ST bodies, global variables and one task. Everything else is listed as unmapped.
- Only confirmed catalog values decide a selection. The example catalog is fictional.
- Not yet compiled or tested in a vendor tool or a soft PLC.
