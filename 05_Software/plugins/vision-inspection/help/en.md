# Visual inspection

This plugin lets the agent inspect parts in camera images with a recipe: regions of interest, how to find the objects in them, and a rule for each measurement - area, count, diameter, angle, position, distance or mean grey level. With a camera calibration and a reference image of a chessboard on the fixture, measurements are in millimetres on the fixture plane. Each criterion is pass, fail or unknown, and unknown is never counted as a pass. On a labelled set of images it reports the confusion matrix and the false-accept and false-reject rates with 95 % intervals. Results go to `vision-results/`.

## What it needs

- **vision-inspect**, a Python script with OpenCV that VERA installs itself with **Install dependencies**.
- **Images** of the parts, from files or from a capture of the vision-camera plugin.
- For millimetres: a **calibration** of the camera (vision-camera plugin) and a **reference image** of a chessboard lying on the fixture, taken with the same fixed camera.
- For error rates: a **dataset file** that labels each image good or defect and puts it in the tune or test split.

## How to use it

The agent uses the `visual-inspection` skill.

- "Write a recipe that checks the four 8 mm holes of the plate in image a.png."
- "Check the recipe, then evaluate it on good.png and bad.png and show me the overlay."
- "Evaluate the recipe on the tune images of dataset.json."
- "Now evaluate it once on the test split and give me the false-accept rate."
- "Compare the two recipe runs."

## Risk and approvals

- **Safe** (runs without asking): every operation. The plugin only reads images and files in the workbench and writes a new results folder.

It drives no camera, machine, ejector or actuator.

## Limits

- Windows x64 and Linux x64.
- Measurements are on one plane: no height or depth. A part that does not lie flat on the fixture is measured wrongly.
- Accuracy depends on the pixel scale; check it on parts of known size.
- If the test images are evaluated again after the recipe was changed, the result is marked `test-reused`: those numbers are no longer independent.
- Not provided: trained models (planned in a separate plugin), colour checks, and machine actions on a verdict.
