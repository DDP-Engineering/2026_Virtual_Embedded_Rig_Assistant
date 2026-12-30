# CAD-10 Acceptance with a real model and final verification (#475)

Parent: #464

Depends on: CAD-01 (#466), CAD-02 (#467), CAD-03 (#468), CAD-04 (#469), CAD-05 (#470), CAD-06 (#471), CAD-07 (#472), CAD-08 (#473), CAD-09 (#474)

## Goal

The whole integration is checked in the real application, and the epic can be closed.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- The earlier tickets ran only their focused tests. The skill's behavior with a real model was tried once, in CAD-02 (#467).
- The plugin serves on-premises models too. They are weaker at writing scripts and may not accept images.

## Work

1. **Scenarios with a real model**, on Windows and Ubuntu, in new sessions with ordinary user prompts. Ask the user first which models to use, because the runs cost tokens. Use one online model and one on-premises model.

| # | Scenario |
|---|---|
| A1 | Three components of different kinds, each from a description with dimensions: a turned part, a flat part with holes, and one the user chooses |
| A2 | A model with a planted visible mistake: the agent looks, names it and corrects it |
| A3 | A variant of a part from A1 in another size, with the same script |
| A4 | Two holes added to a model the user drew in FreeCAD |
| A5 | An assembly with linked files: inspect, export, one question about its size |
| A6 | FreeCAD open: a question about the selected face, then a change of the selected hole, then Undo |
| A7 | FreeCAD open with unsaved changes while the agent applies a candidate to the same file |
| A8 | A strength analysis of a part from A1 |
| A9 | One part of A1 with a model that does not accept images |
| A10 | Two components that should fit together, one of them too large |

2. **Record** for each: model, FreeCAD version, result, number of calls and approvals, and where the agent went wrong. Improve the skill or the messages, not the prompt, and repeat only the affected scenario.
3. **Full verification**, once, for the final commit: `npm run verify:all` and `npm run test:e2e`, on Windows and on Ubuntu, with the plugin's FreeCAD tests running and not skipped.
4. **Read the texts as one story:** help pages, skill, plugin description, changelog and release notes.

## Watch out

- Fix a defect found here in this ticket, with a test that fails without the fix.
- Open the results in FreeCAD and look at them. A passing verdict is not enough for a part made by script.
- Use a temporary application data folder, temporary workbenches and a temporary FreeCAD user folder.
- Publishing a release is not part of this ticket.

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

## Done when

- [ ] Every scenario has a recorded result on both systems, and what could not be run is named as open.
- [ ] Defects are fixed or have their own ticket.
- [ ] The complete suites pass once on both systems for the final commit.
- [ ] Help, changelog and release notes describe what the application does.
- [ ] The integrated acceptance list of the epic is checked off.
