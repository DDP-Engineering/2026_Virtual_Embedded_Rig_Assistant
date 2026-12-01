# UPS and battery sizing

This plugin lets the agent work out how long a UPS or battery bank carries your loads: it builds the load profile from the loads of your electrical model, reads the battery manufacturer's discharge tables with the sectional method, checks the battery against the UPS (DC voltage, cut-off, peak power and current, charger, temperatures), sizes and ranks candidate batteries from your project or an industrial catalog, and compares systems. Results go to `electrical-automation-results/`, next to the other electrical results, and turn stale when the loads, the project or the catalog change.

## What it needs

- **ups-sizing**, a Python script with no extra packages that VERA installs itself with **Install dependencies**.
- **A sizing project file** (`vera-ups-project`): the load steps, the required autonomy, the ambient temperature, state of health and design margin, the battery and UPS values from their datasheets with their source, and the systems or candidates to evaluate.
- **The battery's discharge table** (watts or amperes per block or cell for each duration to an end voltage). Without it the estimate is only preliminary.

## How to use it

The agent uses the `ups-sizing` skill.

- "How long does the server room UPS last with two strings?"
- "How many strings of these 12 V batteries do I need for 15 minutes?"
- "Which battery of our catalog fits the 384 V UPS?"
- "Compare one and two strings."

## Risk and approvals

- **Safe** (runs without asking): every operation. The plugin reads files of the workbench and writes a new results folder; it never changes the project, the model or a catalog, and it charges, discharges or commands nothing.

## Limits

The numbers are engineering estimates from the data you give, not a guaranteed autonomy. Missing curves, efficiency or temperature data make the estimate preliminary and a pass "unknown". The plugin does not design the BMS, the battery protection or the charging installation.
