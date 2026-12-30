# CAD-06 Check how components fit together (#471)

Parent: #464

Depends on: CAD-05 (#470)

## Goal

The agent can say whether any components fit: whether they overlap, how far apart they are, and whether their holes are in line.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `compare` finds the difference between two versions of the same model. It does not place models or judge distances.
- `inspect` lists sizes and positions of objects, but nothing about their relation.
- CAD-05 (#470) removed a check that did this for one special case only.

## Changes

1. **Command:** `freecad-tool clearance --model FILE [--model FILE]... [--json TEXT | --input FILE]`, risk `safe`. It accepts one document with several bodies, or up to 16 models in any supported format.
2. **Request**, all optional: a position and rotation for each model, the required distance, a tolerance, the pairs or objects to judge or to leave out, and pairs that are meant to touch.
3. **Checks for each pair of solids:**
   - overlap, with its volume and where it is;
   - smallest distance against the required one, with the two nearest points; inside the tolerance the result is unknown;
   - for a pair that is meant to touch: contact without overlap.
4. **Aligned holes**, for faces that the request names by position or by name: difference of axis position and direction, and both diameters.
5. **Result:** the components in one assembly file, pictures, and a list ordered from the worst pair to the best.
6. `freshness` covers all models of the run.
7. **Skill:** when to use it, and that the user states where each component sits. The agent never guesses a position.

## Watch out

- The number of pairs grows quickly. Skip pairs whose bounding boxes are farther apart than the required distance, and count them in the result as judged that way.
- A thread, a press fit or a part modelled as solid instead of hollow gives an overlap that is intended. Report it, and let the request declare it.
- An open or invalid shape has no reliable overlap. The pair is unknown, with the reason.
- The command knows bodies and faces only. It has no words for housings, boards, screws or connectors.

## Rules

- The user's model is never changed without approval. Existing operations keep working on copies.
- Checks that could not run are reported as unknown, never as passed. A picture is not proof of a dimension.
- Stored formats stay at version 1 and change in place. No migration and no fallback for earlier runs.
- Automated tests reach no real model and no host outside loopback. Tests that need FreeCAD run when `VERA_TEST_FREECAD` names `freecadcmd`; a skipped test is not a pass.
- Add no security or privacy feature beyond what this ticket states.
- User-facing text exists in English, Romanian, German and French. Code, comments and commit messages are in English.
- A changed plugin raises its version. A notable change adds a changelog line, and a visible one a release note.
- One ticket is one local commit on `master`, without a push. Run the focused tests named here plus typecheck and lint, and get one independent review of the behavior and one of the code. The complete suites run only in CAD-10 (#475).
- If the code contradicts this ticket, trust the code: write the difference as a comment here, then continue.

## Tests

- Simple solids with hand-calculated overlap, distance and axis offset: apart, touching, overlapping, one inside the other, rotated.
- The tolerance range, pairs that are left out, pairs meant to touch, an invalid shape, and one model given twice at two positions.
- A document with several bodies, and a mix of FCStd and STEP.

## Documentation

- New requirements: distance and overlap, aligned holes. The format description of the request and the result.
- Skill, help pages, plugin README, component description.

## Done when

- [ ] A shaft in a bore is judged with the right gap, and a shaft that is too thick with the right overlap.
- [ ] Two plates with one shifted hole give the offset of that hole.
- [ ] A pair that could not be judged is unknown and named.
