# freecad plugin fixtures

Inputs for `tests/plugins/freecad.test.ts`. Lengths in mm.

- `enclosure.json` - `freecad-tool generate` request: a 60 x 40 x 1.6 mm board with four 3.5 mm-inset holes,
  clearance 1, wall 2, floor 2, lid 2, standoffs 5 high and 6 in diameter with 2.5 pilot holes, components 12 high,
  outer corner radius 3, a 9.5 x 3.5 USB-C cutout on the front wall (board x 30, 2 above the board) and a 3 mm round
  LED hole in the lid (board x 50, y 30).
- `bracket.json` - an L bracket, legs 40 (A) and 30 (B), width 20, thickness 3, inner bend radius 2, two 4.3 holes on
  leg A (25 and 35 from the outer corner) and two 3.2 holes on leg B (20 up, 5 either side of the centre line).
- `draft-wire.FCStd` - a document with a Draft wire (proxy module `draftobjects.wire`) and a spreadsheet: accepted by
  the document rules; the tests derive the hostile variants from it.
- `conflict-sketch.FCStd` - a sketch with one line and two contradictory horizontal distances (10 and 12).

The two FCStd files are written by FreeCAD 1.1.4 from `tests/support/make-freecad-fixtures.py`
(`freecadcmd --safe-mode make-freecad-fixtures.py` with `VERA_FIXTURE_DIR` set to this folder).

## Hand values

Rounded rectangle area: A(L, W, r) = L W - (4 - pi) r^2.

Enclosure: inner 62 x 42, outer 66 x 46; inner height 5 + 1.6 + 12 = 18.6; base height 2 + 18.6 = 20.6; lid on top,
total height 22.6. Outer radius 3, inner radius 3 - 2 = 1. Board lower-left corner at (3, 3, 7).

- Base volume = A(66, 46, 3) x 20.6 - A(62, 42, 1) x 18.6 + 4 pi 3^2 x 5 - 4 pi 1.25^2 x 5 - 9.5 x 3.5 x 2
  = 14364.83 mm^3.
- Lid volume = A(66, 46, 3) x 2 - pi 1.5^2 x 2 = 6042.41 mm^3.
- USB opening centre (33, 0..2, 10.6); LED hole axis (53, 33); standoff axes (6.5, 6.5), (59.5, 6.5), (6.5, 39.5),
  (59.5, 39.5); board to inner wall 1 on every side.

Bracket: legs 3 x 20 x (40 + 30 - 3) = 4020; outer corner rounding (R = 5) removes (25 - 25 pi / 4) x 20 = 107.30;
inner fillet (r = 2) adds (4 - pi) x 20 = 17.17; holes remove 2 pi 2.15^2 x 3 + 2 pi 1.6^2 x 3 = 135.38.
Volume = 3794.49 mm^3; bounding box 40 x 20 x 30. Hole axes: leg A (25, 10), (35, 10) along Z; leg B (z 20, y 5) and
(z 20, y 15) along X.
