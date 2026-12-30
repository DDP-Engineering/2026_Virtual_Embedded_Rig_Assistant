# freecad plugin fixtures

Inputs for `tests/plugins/freecad.test.ts`. Lengths in mm.

- `two-parts.py` and `two-parts.json` - a `freecad-tool script` that makes a model of two parts driven by a sheet
  `Parameters`: `Holder`, a 60 x 40 x 5 plate with a boss of 12 in diameter that rises 15 above it and a through bore of 6,
  and `Cap`, a 60 x 40 x 3 plate with the same bore that lies on the boss. The alias `seat` is a formula.
- `draft-wire.FCStd` - a document with a Draft wire (proxy module `draftobjects.wire`) and a spreadsheet: accepted by
  the document rules; the tests derive the hostile variants from it.
- `conflict-sketch.FCStd` - a sketch with one line and two contradictory horizontal distances (10 and 12).
- `beam.FCStd` - a 100 x 10 x 10 bar for the finite element tests.

The three FCStd files are written by FreeCAD 1.1.4 from `tests/support/make-freecad-fixtures.py`
(`freecadcmd --safe-mode make-freecad-fixtures.py` with `VERA_FIXTURE_DIR` set to this folder).

## Hand values

- Holder volume = 60 x 40 x 5 + pi 6^2 x 15 - pi 3^2 x 20 = 12000 + 1696.46 - 565.49 = 13130.97 mm^3; box [0, 0, 0, 60, 40, 20].
- Cap volume = 60 x 40 x 3 - pi 3^2 x 3 = 7115.18 mm^3; box [0, 0, 20, 60, 40, 23].
- A boss that is 5 higher adds pi (6^2 - 3^2) x 5 = 424.12 mm^3 to the Holder and lifts the Cap by 5.
