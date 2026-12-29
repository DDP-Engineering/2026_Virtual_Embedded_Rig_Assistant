# TASK-d83fad62 - Keep the tools of plugins installed from the bundled catalog after an app update

stage: done
type: fix
interaction: autopilot
requirements: REQ-SEC-3122193c
parent:
branch: master
base: 115a0aadedb56c3cbfd37da04f207d95bcc04e01
opened: 2026-12-29

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [x] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [x] knowledge pages of changed components current with the reviewed code
- [x] project and environment context reconciled with the candidate
- [x] requirements re-read: status, prose, verification, paths and links true
- [x] manual or inspection verification recorded where applicable
- [x] explicit review approved, when enabled
- [x] final `check --strict --run` result logged truthfully after the last edit
- [x] remaining warnings and pre-existing failures explained
- [x] `report` appended

## Frame

Problem: [observed] plugin tools run in VERA's main process, so a tool module loads only when the
running app's bundled `index.json` lists its package or a signed proof for it is stored. A remote install
stores the proof; an install from the bundled catalog stores none. After an app update that bundles a newer
version of the plugin, the installed package is in no list and has no proof, so its tools are not offered;
only a log line says so. [observed] The shipped 0.16.0 ZIP holds no signature either: `npm run package`
rebuilds the catalog and deletes the signatures, and `delivery:plugins` signs only its own copy.
Desired outcome: [stated] finding C-7 of `00_Planning/2026-12-28_VERA_Review.md` is repaired ("repair C7
after this", 2026-12-29).
Actors: a user who installs plugins offline and updates VERA; the maintainer who builds a delivery.
Primary scenario: install electrical-model from the bundled catalog, update VERA, open a session: the
electrical tools are still offered.
Examples: signed bundled catalog -> proof stored, tools stay. Unsigned bundled catalog -> the plugin
installs and works as before, without a proof.
Counterexamples: signature of another key, changed index, another channel's index -> no proof.
In scope: the bundled install, the signatures in a packaged app, a warning when they are missing.
Out of scope: plugins already installed without a proof (pre-release policy: update or reinstall them);
telling the user in the interface that a tool module is not trusted.
Constraints: local commit on `master`, no push; an unsigned marker is no proof, since any program can write it.
Success signals: the tests named in REQ-SEC-3122193c; both reviews approved.
Evidence: `plugins/tool-module-trust.ts`, `plugins/catalog.ts` installKept, `02_Tools/release/package.mjs`,
`02_Tools/delivery/build-vera-installers.mjs`; the failing test written first.
Assumptions: [observed] `index-pre-release.json` lists every plugin of `index.json`.
Unknowns: a real update between two packaged installers was not run.
Decision-blocking questions: none.
Proposed behaviors: REQ-SEC-3122193c.

## Requirement coverage

| Behavior | Requirement | Design element | Proof |
|---|---|---|---|
| A bundled install stores a signed proof | REQ-SEC-3122193c (new) | `PluginCatalog.bundledProof` | catalog test: trusted after the bundle is replaced |
| Nothing unsigned or wrongly signed becomes a proof | same | `readIndex` with the channel | catalog test, four damaged catalogs |
| Installers carry the signatures | same | `copyCatalogRelease`, `delivery:vera` | packaging test; inspection of the script |
| An unsigned catalog in an installer is reported | same | `catalogSigned`, `deliveryWarnings` | packaging and delivery tests |

## Design

**Approach.** `readIndex` verifies any channel index of an origin, so the bundled install reads
`index-pre-release.json` through the same check as a remote read and stores the result with
`writeCatalogProof`. The loader is unchanged. `delivery:vera` packages the `plugins/` part of the same clean
commit, so the private key is used once and the installer holds the catalog that is published.
Rejected: an unsigned "from the bundle" marker (any program could write it); signing again in
`delivery:vera` (needs the private key on the Linux host too); failing the build without signatures
(development and test packages have none).

**Risks.** A plugin installed from an unsigned build still loses its tools at the next update that brings
another package; the build warns. A delivery part from another commit or a changed tree is not reused.

## Log

- 2026-12-29 frame: journal opened
- 2026-12-29 frame: red: catalog.test.ts 'keeps the tools of a plugin from the bundled catalog after an app update' fails on 115a0aad (expected false to be true)
- 2026-12-29 frame: completed; next specify
- 2026-12-29 specify: completed; next design
- 2026-12-29 design: completed; next build
- 2026-12-29 build: correction: the first red run was invalid - its plugin declared no tools, so it was not trusted even before the update. With a tool module in the test plugin the original code fails only at the assertion after the update; the repaired code passes; signature check off fails 2 cases, channel check off fails 1
- 2026-12-29 build: green: 577 plugin and packaging tests (6 skipped), prepare-plugins.test.ts, typecheck, lint, check:release-notes exit 0. Trial with the signed 0.16.0 release and the pinned key: electrical-model and parts-search installed without network stay trusted after a simulated update, and not without the key; 07_Delivery/plugins is unsigned. test:plugins stopped at a 500 s limit set by the caller, rerun pending
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: returned to build - Specification review round 1: delivery guide order, catalog-release sentence and delivery-parts page contradict the new behavior; release note overstates the fix
- 2026-12-29 build: review round 1: quality approved (5 of 5 mutations caught); specification requested document changes only. Corrected: publishing order in 07_Delivery/README.md and Releases.md, bundled folder and key rotation in catalog-release.md, delivery-parts.md, requirement names tool modules, release note and changelog say to reinstall earlier plugins once, one more assertion with another key. Not taken up: channel check in catalogSigned and a tested reuse function, because the scripts cannot produce the first and the condition is one line
- 2026-12-29 build: completed; next validate
- 2026-12-29 validate: review round 2: both approved. After it only the ro, de and fr release note changed, to say that a VERA update is meant (specification reviewer's remark); check:release-notes exit 0. DEVIATION validate: no third round for this wording - no code, test or requirement changed
- 2026-12-29 validate: plugin suite in three parallel parts: 1512 passed, 376 skipped. opcua, modbus and commissioning cannot start without asyncua, pymodbus and pyserial on this host; firmware-supply-chain 'no tool process when generate is stopped' failed once under that load and passed 3 of 3 alone (5 s limit in the test). package:test with the signed 0.16.0 plugins part exit 0: pluginCatalogSigned true, both .sig files in the unpacked app and the ZIP
- 2026-12-29 validate: final: python .agentic/aegis.py check --task TASK-d83fad62 --strict --run exit 0, errors=0; typecheck, lint and check:release-notes exit 0. Remaining warnings are the usual layout and documentation ones. Not run: delivery:vera, Linux, an update between two installers, three plugin test files without their Python packages
- 2026-12-29 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-d83fad62.md
changed:
evidence: check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-29)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-SEC-3122193c - Keep a signed proof for plugins installed from the bundled catalog
- deviations: 1 recorded
  - validate: no third round for this wording - no code, test or requirement changed
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 115a0aa: 20 file(s) changed, 362 line(s) added
- checks: errors=0 warnings=42 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
