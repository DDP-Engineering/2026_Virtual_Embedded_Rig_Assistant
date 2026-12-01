# Edge model evaluation (ONNX)

This plugin lets the agent check and evaluate an ONNX image classifier on your computer's CPU: what the model contains, whether its preprocessing is right (on examples with known outputs), how often it accepts a defect or rejects a good part on a labelled image set, how fast it runs, and how an int8 version compares. It uses the same image sets and error rates as the Visual inspection plugin, so a model can be compared with a recipe. Results go to `vision-results/`.

## What it needs

- **edge-infer**, a Python script with ONNX Runtime that VERA installs itself with **Install dependencies**.
- **The model** as a self-contained `.onnx` file, and a **model spec** that says how an image becomes the model's input and what its outputs mean.
- For the preprocessing check: a few images with the outputs your training tool produced for them.
- For error rates: a **dataset file** that labels images good or defect and splits them into tune and test.

## How to use it

The agent uses the `model-evaluation` skill.

- "Inspect model.onnx and tell me its inputs and outputs."
- "Check the spec with the examples in examples.json."
- "Run the model once on the test split of dataset.json and give me the false-accept rate."
- "Compare the model's run with the recipe's run."
- "Benchmark the model with one thread, then make an int8 candidate and compare it."

## Risk and approvals

- **Safe** (runs without asking): every operation. The plugin reads files in the workbench, runs the model on the CPU and writes a new results folder; a quantized candidate is saved there.

It trains nothing, downloads nothing and drives no camera, machine or actuator.

## Limits

- Windows x64 and Linux x64; CPU only (no GPU or NPU).
- Image classifiers only; detection and segmentation models are not supported yet.
- Models that keep weights in separate files or use custom operators are refused.
- A benchmark describes this computer, not a Raspberry Pi or another target device.
