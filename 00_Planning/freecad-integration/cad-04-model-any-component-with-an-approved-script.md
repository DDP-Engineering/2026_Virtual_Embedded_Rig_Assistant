# CAD-04 Model any component with an approved script (#469)

Parent: #464

Depends on: CAD-02 (#467)

## Goal

The agent can make or change any component that FreeCAD can model, on a copy, with checks and a candidate.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- The worker offers fixed operations. `generate` makes one of two templates, and `modify` fails when an object is added, removed or renamed.
- Every direct `freecadcmd` command is blocked, and the plugin runs only its own scripts. This ticket changes that rule: an approved script runs too.
- A `run_program` approval stores the hashes of the files that the command names. A file that changes before the start voids the approval.
- `apply_candidate` accepts the operations `generate` and `modify`.

## Changes

1. **Command:** `freecad-tool script --script FILE.py (--new NAME | --model FILE.FCStd) [--json TEXT | --input FILE]`. The script is a file in the workbench.
2. **Run.** The worker opens a copy of the model or a new document, and runs the script with `doc`, `parameters` and the FreeCAD modules. The script does not save. The worker then recomputes and continues as for `modify`: errors, invalid shapes, sketch conflicts, reopening, pictures.
3. **Parameters**, in the optional request: names with numbers, lengths with a unit, texts or booleans. The script reads them from `parameters`. The same script then makes a variant without an edit. The result records them.
4. **Declared dimensions**, in the same request: overall size, volume, number of solids, and holes with diameter, axis and position. Each becomes a check. The report marks them as declared by the agent, and lists what was not checked.
5. **Difference** for a changed model: objects and parameters added, removed and changed, with volume and size.
6. **Errors:** message and line number in the script, and the printed text up to a limit. Nothing is published.
7. **Result:** the run folder keeps a copy of the script. `state.json` has the operation `script`; `apply_candidate` replaces the source, or writes a new file for `--new`.
8. **Rule:** risk `device-write`, with a note that says what is true: the script runs with the user's rights and is not confined to the copy.
9. **Skill** with a reference file of short, tested examples of **modelling techniques**: sketch and pad, pocket, revolution, holes, fillet and chamfer, pattern, sweep or loft, several bodies, a sheet with named parameters, change of an existing body. Each example is a different component.

## Watch out

- The examples teach FreeCAD, not one kind of product. They must not steer the agent to a shape that the user did not ask for.
- The risk level's general description speaks about connected devices, and the plugin's page shows it. The text the user sees for this plugin must fit a script on the computer.
- Faces and edges that are named by number can move after a change. The examples select them by position, direction or size.
- Named parameters in a sheet make the result usable for `modify` and for the user. The skill asks for them.
- The skill asks the user for missing dimensions and never invents one. A dimension that the agent had to choose is named in the report.
- Do not try to restrict Python inside the script. It would not hold, and the approval already tells the user.
- An object whose Python class exists only in the script cannot be opened later. Refuse such a candidate with that reason.
- When a script ends the process, the run fails with a clear reason.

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

- Every example of the skill, with every supported FreeCAD version, against hand-calculated values.
- One script with two sets of parameters; a missing parameter; a length without a unit.
- Refusals and failures: syntax error, error in line n, endless loop with a time limit, script that ends the process, object with its own class, wrong declared dimension.
- The rule in each permission mode, and a script that changed after approval.
- `apply_candidate` for a new and for a changed model.

## Documentation

- New requirements: script operation with parameters, declared dimensions. Existing requirements to revise: only the plugin's own scripts run; applying candidates. The format descriptions of the run folder and of the candidate state.
- Skill, help pages with the risk in plain words, component descriptions.

## Done when

- [ ] A turned part, a plate with a slot and countersunk holes, and a part with a repeated pattern are made by script, pass their declared dimensions and are applied.
- [ ] One of them is made again in another size with the same script.
- [ ] Two holes are added to an existing model; the rest is unchanged in the difference.
- [ ] Ask and Auto-edit mode show an approval that names the script and its rights. Read-only mode refuses.
