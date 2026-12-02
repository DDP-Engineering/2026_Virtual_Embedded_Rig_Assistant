# A 3D-printable enclosure in VERA sessions (freecad) — 2026-12-01

How an embedded developer gets a printable case for a board through VERA. VERA reads the board from KiCad, generates a
two-piece enclosure in FreeCAD, checks that the board fits and exports STL files. The board is KiCad's
`royalblue54L_feather` demo, a 58.42 × 22.86 mm nRF54L15 Feather with USB-C. These are the first real VERA sessions of
the plugin. It was tested before by running freecad-tool directly.

**Verdict:** the path worked without a question: board size, mounting holes and the USB-C model came from KiCad, and
the enclosure was generated and fitted. It took 773 s and five shell commands, though, for three reasons:
- the fit check failed on eight "mounting holes" that were DNP resistors, pin headers, a logo, a test point, a
  jumper and a Tag-Connect footprint;
- both STL exports had the same file name;
- nothing said whether the meshes were printable, so the model checked edges and orientation in PowerShell and copied
  the files.

With the three fixes the confirmation turn needed no shell command. It took 586 s, of which the fit check took 217 s.
The fit's remaining fail was real: the board overlapped the base by 0.46 mm³ at nominal seating.

During this review the user asked for the file links in VERA's answers to work. They do now: a click opens or shows
the file, and a right click offers the Files actions.

## Setup

| Item | Value |
|---|---|
| Host | Windows 11 Enterprise 10.0.26300, KiCad 10.0.8 |
| Plugins | `freecad` 0.3.0 → 0.3.1 with FreeCAD 1.1.4 (the pinned official 7z, 418 MB, downloaded by Install dependencies), `kicad` 0.4.1 |
| Board | `hardware/royalblue54L_feather` (KiCad demo): four M2 mounting holes H1–H4, USB-C J3 with its 3D model |
| Model | `chatgpt/gpt-6.2-sol` through the ChatGPT subscription; mode Ask |
| Workbench | "ESP32 ESP-IDF" with freecad and kicad enabled; a new session per turn |
| Driver | Playwright `_electron`; it approved writes; a person approved the shell commands the model asked for |

## The evaluation path

Both turns had the same prompt: "I need a 3D-printable enclosure for my board in hardware/royalblue54L_feather, with
an opening for its USB-C connector. Make it, check that the board actually fits, and give me STL files to print."

| # | VERA | Result |
|---|---|---|
| 1 | kicad-tool `inspect` and `export --kind step`; freecad-tool `inspect` of the board STEP (29 s) and of the USB-C model; `generate` with board size, holes and a USB-C cutout; `fit` (162 s): verdict fail with 8 hole failures (FC-1); STL exports of Base and Lid, both `RoyalBlue54L-Feather-Enclosure.stl` (FC-2); 5 shell commands: a mesh edge check and a copy into `mechanical/…/print` (FC-3), reading the reports and the `.kicad_pcb`; a second `generate` and `fit` with more clearance | Two-piece case 64.42 × 28.86 × 17.60 mm, a 14 × 7 mm USB-C opening; the answer explained away the 8 "failures" and suggested 0.2 mm shims — 773 s |
| 2 | (after the fixes) the same kicad-tool and freecad-tool steps, `generate`, `fit` (217 s), STL exports of Base and Lid | Case 66.02 × 30.46 × 17.60 mm, a 15 × 8 mm opening; **H1–H4 aligned, no other hole checks**; a real 0.46 mm³ board-to-base overlap at nominal seating, gone at +0.05 mm; both STLs named after their part and passing `stl-closed`, `stl-manifold`, `stl-oriented`, `stl-volume` — 586 s, no shell command |

Checked by hand: the DNP resistors R2/R3, the logo, J1/J2/J8, JP1 and TP4 that turn 1 checked as holes are all "excluded
from the BOM" in the KiCad inspect. The STL of turn 1's base, exported again with 0.3.1, is named `case-Base.stl` and
passes the four mesh checks (FreeCAD's Mesh module).

## Findings

| # | Finding | Fix |
|---|---|---|
| FC-1 | `fit` took every footprint left out of the BOM and without a 3D model for a mounting hole, so DNP parts, pin headers, logos and test points failed alignment with the case's screw posts and the verdict was fail for a board that fit | 0.3.1: a mounting hole is a `MountingHole` library footprint or a reference `H<n>` / `MH<n>` (spec REQ-DATA-e160bb28); the real-FreeCAD test asserts only H1–H4 are checked. Proven in turn 2 |
| FC-2 | An export of `--object Base` and one of `--object Lid` wrote files of the same name, so the model renamed them with a shell command | The file is named after its objects (`…-Base.stl`) (spec REQ-DATA-10208140) |
| FC-3 | An STL export said nothing about printability (verdict not-evaluated), so the model parsed the binary STL in PowerShell to check closed edges and orientation | An STL export checks the mesh with FreeCAD's Mesh module - closed, manifold, uniformly oriented, volume within 1 % of the solid - and its verdict is pass or fail; the skill says to give the file and its checks without a shell. Proven in turn 2 |
| UI-1 | (asked by the user) Links in an answer to workbench files - "Base STL", "Editable FreeCAD model" - were underlined but did nothing: VERA kept every non-web link inert | A link to a workbench file (relative, no `..`, no drive or scheme) is a button: an allowlisted document opens in its default application, any other file is shown selected in Explorer, both through the Files tree's checked channels; a refused file marks the link. Its right-click menu holds the Files actions (Attach as context, Open in, Show in Explorer, Copy, Properties), and links read as links (REQ-UX-442043ad, spec REQ-UX-4bea0001). Proven in the app on turn 2's answer |

## What is not covered

- `modify`, `compare`, `fea`, the bracket template, `apply_candidate`, Linux.
- A printed part: the fit is FreeCAD's geometry of the KiCad models; 40 footprints had no 3D model.

## Proposals

| # | Proposal | Effort |
|---|---|---|
| 1 | A faster fit: the board STEP is imported twice (inspect 30 s, fit 160–220 s); reuse the inspect's import or simplify the copper | medium |
| 2 | A seating rule in `generate`: put the standoff tops at the board's lowest underside point, so the nominal fit does not overlap by a fraction of a cubic millimetre | small |
| 3 | Snap-fit or screw lids in the enclosure template, the first thing a user asks after a flat cover | medium |
| 4 | Fit checks for the connectors the user names, from their own 3D models, when the board's are missing | medium |

## Data

| Path | Content |
|---|---|
| [`data/vera-session/turn*.json`](data/vera-session/) | Per turn: prompt, final answer, every tool call with arguments, status and duration, approvals, wall time |
| [`data/vera-session/screenshots/`](data/vera-session/screenshots/) | Each turn, the file links and their right-click menu |
| [`data/files/`](data/files/) | Both fit reports (8 false hole failures, then H1–H4 only), the STL report, the two STLs and the drawing of turn 2 |

## Repeating the evaluation

1. Copy KiCad 10's `demos/royalblue54L_feather` into `hardware/`; install freecad (and kicad) and enable them.
2. In Ask mode send the prompt above in a new session.
3. Check: no shell command; hole checks only for H1–H4; STLs named Base and Lid with four passing mesh checks; the
   links in the answer open the STL's folder and offer the Files menu on right click.
