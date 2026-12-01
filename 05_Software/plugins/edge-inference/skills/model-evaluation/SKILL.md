---
name: model-evaluation
description: Evaluate an ONNX image classifier with the edge-inference plugin - check the model, prove its preprocessing on independent examples, measure false accepts and false rejects on a labelled image set without using the test images to tune, benchmark it on this computer and try an int8 candidate against the baseline. Use when the user brings a trained model (good/defect, OK/NOK) for camera images and wants to know whether it is fit for inspection.
---

Use `run_program` with program `edge-infer`. Everything runs on the CPU and offline; nothing trains, downloads models or
acts on a machine.

## 1. Check the model

`edge-infer inspect-model --model m.onnx`: opsets, operators, input and output names and shapes (named dimensions are
dynamic). External tensor data and custom operator domains are refused: ask for a self-contained export.

## 2. Write the model spec - and prove it

The spec (`kind: model-spec`) states how an image becomes the input: optional `crop` [x, y, w, h], `color`
gray|rgb|bgr, `width` x `height`, `scale`, `mean`, `std`, `layout` nchw|nhwc; the output name, `probabilities` or
`logits`, the `labels`; and the decision: the labels that `pass` and `minConfidence` (below it the verdict is unknown).
Ask the user for the preprocessing of the training code - never guess. Then ask for a few images with the outputs the
training framework produced for them (`kind: model-examples`) and run `validate-io`: a wrong colour order, scale or
crop still runs but fails here. Do not go on until it passes.

## 3. Error rates on labelled images

Use the same dataset file as vision-inspection (good/defect, tune/test). `infer-dataset --split test` once for the
final numbers; a model changed and re-run on the same test images is marked `test-reused`. Report the confusion
matrix, false accept (defect judged pass) and false reject with their 95 % intervals, and the unknown images. A
model's confidence is not a measurement uncertainty. `compare --a <recipe run> --b <model run>` shows where a
rule-based recipe and the model disagree.

## 4. Speed and size

`benchmark` gives engine time (`session.run`) and end-to-end time (decode, preprocess, run) with p50/p90/p99 - say the
settings (warm-up, threads, batch) and that these are this PC's numbers, not the target device's (a Raspberry Pi or an
MCU is another machine). `quantize` makes an int8 candidate - static: calibrated on alternate tune images - and compares
it with the baseline on the other tune images (metrics, verdict agreement, sizes, engine latency); it never reads the
test split, because choosing a model is tuning. A smaller model that changes verdicts may not be a gain; evaluate the
model you choose once on test. The candidate is a proposal in the run folder; nothing replaces the model.
