# TASK-624ff6c3 - Let plugin Python installs trust the system certificate store

stage: done
type: fix
interaction: autopilot
requirements: REQ-PLAT-286d7937, REQ-SEC-e0567486, REQ-UX-02ffdb6a
parent:
branch: master
base: 3fbdcd4af37a3f42a804e8fc59ede91d219292ce
opened: 2026-12-30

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

Problem: finding D-2 of 00_Planning/2026-12-28_VERA_Review.md. VERA runs uv without a certificate option and removes
the user's UV_* variables, and uv 0.13.17 then trusts only its bundled Mozilla roots (OBSERVED, provisioning.ts and
`uv help`). Behind TLS inspection every pip and script install of a plugin fails.
Desired outcome: uv also trusts the authorities of the operating system's certificate store.
Actors: an engineer in a company network that inspects TLS.
Primary scenario: install a plugin with a pip or script program.
Examples: OBSERVED 2026-12-30 on Windows with VERA's uv: an index on settings-win.data.microsoft.com, whose authority
is in the Windows store only, fails with UnknownIssuer today and is reached with `system,bundled`.
Counterexamples: pypi.org is reached with either list.
In scope: the environment VERA gives uv; the help on proxies in four languages.
Out of scope: following the system's proxy settings in uv, and an interface for plugins.proxy and plugins.index;
`vera catalog kit`, which already passes the maintainer's own UV_* variables.
Constraints: STATED "Repară D-2", "work on master but do not push". No certificate is installed on this machine
for a test. On the default branch by the repository's rule.
Success signals: the requirements below.
Evidence: uv documentation on certificates: a store selection replaces the list; `system` alone does not fall back to
the bundled roots on a Linux without a CA store; SSL_CERT_FILE and SSL_CERT_DIR override the selection.
Assumptions: none.
Unknowns: Linux not run here.
Decision-blocking questions: none.
Proposed behaviors: accepted by the request; recorded as requirements.

## Requirement coverage

| Behavior | Requirement | Design |
|---|---|---|
| uv trusts the system store besides its bundled roots | REQ-PLAT-286d7937 | uvEnvironment |
| Exact uv variable set | REQ-SEC-e0567486 (revised) | uvEnvironment |
| Help names the certificate store and the package index setting | REQ-UX-02ffdb6a (revised) | troubleshooting.md |

## Design

**Approach**: `UV_TLS_CA_STORE=system,bundled` in `uvEnvironment`. `system` alone (UV_SYSTEM_CERTS) was rejected: it
drops the bundled roots, so an install that works today could fail on a system without a CA store.
**Interfaces and data**: no setting and no stored data. SSL_CERT_FILE and SSL_CERT_DIR of the user still win in uv.
**Files and test seams**: provisioning.ts, provisioning.test.ts (scripted process host).
**Risks and open decisions**: a root the user removed from the system store stays trusted through the bundled list, as today.
**Requirement map**: each requirement has its row above.

## Log

- 2026-12-30 frame: journal opened
- 2026-12-30 frame: completed; next specify - scope recorded
- 2026-12-30 specify: completed; next design - scope recorded
- 2026-12-30 design: completed; next build - scope recorded
- 2026-12-30 build: red: vitest run provisioning.test.ts exit 1 - 2 failures: UV_TLS_CA_STORE missing (REQ-PLAT-286d7937, REQ-SEC-e0567486)
- 2026-12-30 build: green: vitest run provisioning.test.ts runner.test.ts exit 0 (142 passed); typecheck, lint, help, release-notes exit 0 (REQ-PLAT-286d7937, REQ-SEC-e0567486)
- 2026-12-30 build: manual: pinned uv 0.13.17 on Windows, index settings-win.data.microsoft.com: UnknownIssuer without the variable, reached with system,bundled; pypi.org reached both ways (REQ-PLAT-286d7937); four help sections re-read against the code (REQ-UX-02ffdb6a)
- 2026-12-30 build: completed; next validate
- 2026-12-30 validate: ruling basis: local commit on master authorized by AGENTS.md and by the user (no push)
- 2026-12-30 validate: final: aegis check --task TASK-624ff6c3 --strict --run exit 0; plugin suite in three shards 1,513 passed, 376 skipped, 3 files need asyncua, pymodbus or pyserial; both reviewers approved in round 2; warnings are earlier records' stale paths; not run: full suite, Linux
- 2026-12-30 validate: completed; next done

## Rulings


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-624ff6c3.md
changed:
evidence: check --strict --run exit 0
issues:
spec_compliance: approved
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-30)

- stage: validate; type: fix; branch: master
- requirements:
  - REQ-PLAT-286d7937 - Trust the system certificate store when uv installs plugin packages
  - REQ-SEC-e0567486 - Run uv only inside the VERA plugin runtime
  - REQ-UX-02ffdb6a - Explain in the help how VERA reaches the network behind a proxy
- deviations: none recorded
- explicit review: enabled; spec_compliance=approved; implementation_quality=approved; review_round=2
- diff vs task base 3fbdcd4: 14 file(s) changed, 146 line(s) added
- checks: errors=0 warnings=45 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
