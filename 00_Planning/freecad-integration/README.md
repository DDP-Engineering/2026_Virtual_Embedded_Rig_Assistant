# Epic Generic FreeCAD integration: see, model and work in the open document (#464)

## Outcome

VERA works with FreeCAD on **any mechanical component**: a plate, a shaft, a gear, a clamp, a housing, a sheet part or an assembly. The plugin knows FreeCAD, not one kind of product, and it does not depend on any other plugin.

1. The agent **models any component** with a Python script that the user approves. A script with parameters can be used again for a variant.
2. It **looks at pictures** of each model it makes or changes, and corrects visible mistakes before it reports.
3. It checks how **any components fit together**: overlaps, distances and aligned holes.
4. The user opens a CAD file **in FreeCAD** with one click from Files or the chat.
5. Models that link other files or hold objects of FreeCAD add-ons can be inspected, exported and compared.
6. With FreeCAD open, the agent sees the **active document, the selection and the view**, and puts an approved change into it as one Undo step.

## Today

- The plugin can make only two things, from built-in templates: an enclosure for a circuit board and an L bracket. `modify` changes existing values; it cannot add a hole, a chamfer or a rib.
- The operation `fit` checks only a KiCad board in an enclosure, and needs result folders of the KiCad plugin.
- The skill, the help and the plugin's description present it mainly as an enclosure tool.
- The plugin writes only SVG views, and `view_image` accepts only raster pictures. The agent judges geometry from numbers alone.
- VERA shows a FreeCAD model only as raw file content, and offers no way to open it in FreeCAD.
- VERA does not know whether a document is open in FreeCAD. FreeCAD writes no lock file, so saving there can overwrite a change that VERA applied.
- Documents with links to other files or with add-on objects are refused, even for reading.
- The plugin accepts FreeCAD 26.3 but is proven only with 1.1.4.

## Architecture

```
 agent -- run_program --> freecad-tool (host part, no FreeCAD)
                            |                          |
             copies, staging, run folder          local pipe
                            |                          |
                  freecadcmd --safe-mode       VERA Link add-on
                  worker scripts               in the user's open FreeCAD
                  + approved user script       (Undo step, never saves)
                            |                          |
                       candidate                 open document
                            |
                  apply_candidate (approval) --> file in the workbench
```

A change is always proven on a copy first. The same proven run is then either applied to the file or to the open document.

## Decisions

| Decision | Reason |
|---|---|
| The plugin has no knowledge of a product type. The two templates are removed. | A template serves one kind of part, and each new kind would need its own code, rules and checks. |
| The plugin is independent. The check of a KiCad board and every use of KiCad results are removed. CAD-06 (#471) judges the fit of any components instead. | It works alone, with any CAD file, whatever program made it. |
| Free modelling is a Python script against FreeCAD's own interface, not a list of operations defined by VERA. | It covers every FreeCAD feature at once and does not fall behind new FreeCAD versions. |
| The script operation comes before the removal of the templates. | The plugin can make parts after every ticket. |
| A script asks for approval in Ask and Auto-edit mode. | Safe mode does not confine Python: a script can do whatever the user can. The approval must say so. |
| Keep the path copy, checks, candidate, approval for everything new. | It already protects the user's model, and scripts and live changes gain the same checks. |
| Pictures are made without a window, by the same console run. | It works while the user works in FreeCAD, and in the command-line program. |
| Add-on objects are removed from the staged copy; their code never runs. The operations then use the saved shapes. | Reading needs no foreign code and no extra question. Operations that recompute stay refused, because the result would be wrong. |
| The connection to the open FreeCAD is VERA's own small add-on on a local pipe. | No network port, only the same user can connect, and it can be handled in FreeCAD's main thread. |
| The user installs the add-on by an explicit request. VERA never saves the open document. | It changes the user's FreeCAD. The user stays in control of the file. |
| Supported FreeCAD versions are the ones the plugin's tests passed on. The pinned Windows download stays 1.1.4. | A version that is accepted but unproven gives wrong confidence. |

These are defaults. The user can change any of them before the ticket that uses it starts.

## Sub-tickets

Implement in this order. One ticket is one local commit, and each leaves a working product.

- [ ] CAD-00 (#465) Spike: prove pictures, scripts, the link and FreeCAD 26.3
- [ ] CAD-01 (#466) Support exactly the FreeCAD versions that are proven
- [ ] CAD-02 (#467) Pictures of the model for the agent
- [ ] CAD-03 (#468) Open CAD files in FreeCAD
- [ ] CAD-04 (#469) Model any component with an approved script
- [ ] CAD-05 (#470) Remove the templates and the KiCad board fit
- [ ] CAD-06 (#471) Check how components fit together
- [ ] CAD-07 (#472) Read documents with linked files and add-on objects
- [ ] CAD-08 (#473) See the open FreeCAD document
- [ ] CAD-09 (#474) Put a proven change into the open document
- [ ] CAD-10 (#475) Acceptance with a real model and final verification

CAD-00 (#465) to CAD-05 (#470) give the generic plugin. After that, CAD-06 (#471) with CAD-07 (#472), and CAD-08 (#473) with CAD-09 (#474), are independent lines. Either can be dropped.

## Not in this epic

| Left out | Why |
|---|---|
| Templates, generators or rules for a kind of product | The plugin is generic. A user who often needs one kind of part keeps a script with parameters in the workbench. |
| Any link to KiCad or to another plugin | The plugin is independent. It still opens a STEP file from any program. |
| A 3D viewer inside VERA | Pictures and opening in FreeCAD cover the need. It would add a large rendering dependency. |
| Toolpaths, G-code and printer control | They move machines and need their own safety design. |
| Colour pictures of strength and heat results | Useful, but independent. Possible once CAD-02 (#467) proves pictures without a window. |
| Running the code of FreeCAD add-ons | Reading works without it. |
| PDF drawings, dimensions on drawings beyond the overall size | No request yet. |

## Risks

| Risk | Handling |
|---|---|
| Pictures without a window fail on some graphics drivers or without a display | The pictures are drawn from the shape's triangles without graphics driver and display. A failed picture never fails the run. |
| Ubuntu is not measured in CAD-00 (#465): the spike had FreeCAD for Windows only | Each ticket is proven on Windows. CAD-10 (#475) lists every Ubuntu condition as open until it has run there. |
| A script gives a valid but wrong part. The templates had independent checks; a free part has none. | Pictures, declared dimensions as checks, and a report that says which dimensions were not checked |
| Small on-premises models write poor FreeCAD scripts | Tested examples in the skill, errors with the script's line number, and measurement in CAD-10 (#475) |
| The open document changes between the check and the change | The add-on compares the document's state with the checked snapshot and refuses a difference |
| FreeCAD changes its Python interface | CAD-01 (#466) names the proven versions; the plugin's tests run on each of them |

## Integrated acceptance

- [ ] Three components of different kinds are made by script, checked against the user's dimensions and written to the workbench after approval.
- [ ] A variant of one of them is made from the same script with other parameters.
- [ ] The agent notices and corrects a planted visible mistake by looking at the picture.
- [ ] The fit of two components is judged with distances and overlaps.
- [ ] With FreeCAD open, "make this hole 4.3 mm" on a selected hole changes the open document, and one Undo takes it back.
- [ ] The plugin's code, texts and tests name no product type and no other plugin.
- [ ] All of this works on Windows and Ubuntu with every supported FreeCAD version, or the exception is written down.
