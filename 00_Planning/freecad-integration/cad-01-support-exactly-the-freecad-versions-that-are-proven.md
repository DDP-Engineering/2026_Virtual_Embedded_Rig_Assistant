# CAD-01 Support exactly the FreeCAD versions that are proven (#466)

Parent: #464

Depends on: CAD-00 (#465)

## Goal

The plugin accepts the FreeCAD versions its tests passed on, and says clearly why it refuses another one.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `plugin.yaml` accepts `>=1.1,<27`, and `engine.py` repeats the limits in `MINIMUM` and `BELOW`. The tests ran only with 1.1.4.
- FreeCAD 26.3 follows 1.1. It uses a newer geometry kernel and a reworked CalculiX solver object by default. `vera_fea` creates the older solver object explicitly.
- Both version patterns need three numbers. A version printed as `26.3` would not be recognized.
- `candidates()` sorts the names of the install folders as text. With 1.1 and 26.3 installed, it takes 26.3 first.

## Changes

1. **Make the plugin's tests pass with 26.3**, on Windows and Ubuntu. Fix differences in the worker without a second code path where one call works in both versions. Leave out the operations `generate` and `fit`, which CAD-05 (#470) removes: note a difference there and do not repair it.
2. **Limit the range** to 1.1 and 26.3, with their patch releases. If 26.3 cannot be made to pass here, limit it to 1.1 and record what is missing.
3. **Compare versions as numbers** when several FreeCAD installations are found, and take the newest supported one. An unsupported newer version must not hide a supported older one. Do the same in the plugin's program search, if it has the same fault.
4. **One place for the limits**, or a test that compares `plugin.yaml` with `engine.py`.
5. The refusal names the found version, the supported ones, and what the user can do.

The pinned Windows download stays 1.1.4.

## Watch out

- Volumes and face counts can differ slightly between geometry kernels. Widen a tolerance only with a measured reason, and never the tolerance against hand-calculated values.
- Strength and heat results must agree with the hand-calculated values in both versions.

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

- The plugin's test file with each supported version, on both systems.
- Version search without FreeCAD: several installations, two- and three-part versions, only an unsupported one.

## Documentation

- Existing requirement to revise: installing and finding FreeCAD.
- Plugin README with the proven versions and systems; help pages; component description of the mechanical plugin.

## Done when

- [ ] Every accepted version has a recorded, passing test run on Windows and Ubuntu, except for tests of `generate` and `fit` that are named as failing.
- [ ] With 1.1.4 and an unsupported version installed, the plugin uses 1.1.4.
- [ ] With only an unsupported version, the message names it and the supported ones.
