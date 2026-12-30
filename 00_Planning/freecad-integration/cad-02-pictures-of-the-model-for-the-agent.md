# CAD-02 Pictures of the model for the agent (#467)

Parent: #464

Depends on: CAD-00 (#465), CAD-01 (#466)

## Goal

The agent sees what it made. It compares the picture with the request before it reports.

## Context

VERA is a desktop assistant for embedded engineering: an Electron app with a main process and a React renderer, written in TypeScript. A **workbench** is a project folder opened in VERA. **Plugins** add programs, rules and skills. A rule gives each command a risk: `safe` runs at once, `device-write` asks the user in Ask and Auto-edit mode, `blocked` never runs.

The official plugin `freecad` gives the agent the program `freecad-tool`. Its host part (`freecad_support`, standard-library Python) checks the request, copies the model to a staging folder and starts FreeCAD's console program `freecadcmd` in safe mode with the plugin's own **worker** scripts. Each call publishes one **run folder** with `result.json`, `report.md` and, for a new or changed model, a **candidate**. The tool `apply_candidate` writes a passing candidate into the workbench after approval.

Code is named here by function, module, command or file name. Search the source for the name.

## Starting point

- `vera_drawing` writes `drawing.svg` and `views/{front,top,right,iso}.svg` for each new or changed candidate, for `inspect --views` and for an SVG export.
- `view_image` accepts PNG, JPEG and a few other raster formats, and refuses SVG. It is offered only to models that accept images.
- The skill `mechanical-cad` tells the agent to point the user to the SVG files. The agent itself never looks.

## Changes

1. **PNG views** beside the SVG ones, about 1024 x 768, on a white background with visible edges, drawn with `numpy` from the triangles and edges of the shape, as CAD-00 (#465) proved:
   - `views/iso.png` and `views/iso-back.png`, from opposite corners, so that every outer side is on one of them; `views/top.png`;
   - one isometric picture for each result object, when there are two to six. One component can hide another otherwise.
2. **Before and after.** `modify` also writes the source with the same cameras and scale.
3. The printed summary lists the pictures separately from other files, with what each one shows.
4. **A failed picture** gives a warning diagnostic. It never changes the verdict and never fails the run.
5. **Skill.** After each new or changed model: look at the pictures, compare them with the request (missing or misplaced features, a feature on the wrong side, wrong proportions, parts that float or overlap), correct, and only then report. If the model cannot see images, say that nobody looked at the shape.

## Watch out

- FreeCAD's own renderer is not usable: 1.1 needs a Qt application, and 26.3 has lost the function that gives an object's scene.
- The drawing time grows with the number of triangles. Limit it, and coarsen the triangles of a large model.
- Pictures use tokens. The skill names the one or two worth looking at for each operation.
- Dimensions come from the checks. The skill must forbid measuring in a picture.
- The operations `generate` and `fit` are removed by CAD-05 (#470). Pictures belong to the shared path of candidates; write nothing special for these two.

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

- The plugin's tests: each picture exists, has the expected size, and is neither empty nor of one colour; the part's silhouette fills a sensible part of it.
- A forced picture failure leaves a passing run with a warning.
- The skill in a real session of the application is part of CAD-10 (#475).

## Documentation

- New requirement: raster views for the agent, and the behavior when they cannot be made.
- Existing requirements to extend: drawing, parameter change. The format description of the run folder.
- Skill, plugin README, help pages, component description.

## Done when

- [ ] A new candidate, `modify` and `inspect --views` write the pictures on Windows and Ubuntu with every supported version.
- [ ] Without a display, the run still passes, with pictures or with the warning.
- [ ] In one real session, the agent opens the picture before it reports the result.
