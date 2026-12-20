# TASK-3f3cd56a - Let web tools reach the bench network

stage: done
type: change
interaction: autopilot
requirements: REQ-FUNC-933f607c, REQ-SEC-740f01ff, REQ-FUNC-8eb72418, REQ-SEC-1ae1db7c, REQ-SEC-6c43bda5, REQ-SEC-e857b89c, REQ-SEC-0bc97768, REQ-SEC-6cf2d0e1, REQ-FUNC-a0ed7785, REQ-FUNC-b975a8b5, REQ-SEC-39c979a5, REQ-SEC-84b7927e, REQ-FUNC-9fceeea6, REQ-DATA-e444904d, REQ-DATA-9fd50acb, REQ-REL-45112294, REQ-FUNC-072acfac, REQ-FUNC-957a5ff0
parent:
branch: master
base: 231d579193c426d7f55378e2d56e3e8802a6bb39
opened: 2026-12-20

Edit Frame, Requirement coverage and Design directly. Write State, Log and
Rulings with `python .agentic/aegis.py` (advance, pause, log, ruling, verdict);
end each session with `advance` or `pause`.

## Done checklist (current stage)

- [ ] diff reviewed against scope, requirements, design, error paths,
      portability, security and unrequested work
- [ ] knowledge pages of changed components current with the reviewed code
- [ ] project and environment context reconciled with the candidate
- [ ] requirements re-read: status, prose, verification, paths and links true
- [ ] manual or inspection verification recorded where applicable
- [ ] explicit review approved, when enabled
- [ ] final `check --strict --run` result logged truthfully after the last edit
- [ ] remaining warnings and pre-existing failures explained
- [ ] `report` appended

## Frame

Problem: `web_download` and the agent browser refuse private, loopback and link-local addresses and local names (10/8, 172.16/12, 192.168/16, `*.local`, `*.lan`, single-label hosts) through `publicWebUrl` and a DNS public-address check whose answer is pinned to the connection (OBSERVED `core/src/web/provider.ts:38-96`, `core/src/web/download-transfer.ts:43-114`, desktop `main/download-transfer.ts` CONNECT tunnel, desktop `main/browser/network.ts` `resolveBrowserAddress` and special-purpose blocklist). `web_download` refuses `user:pass@` URLs (OBSERVED `publicWebUrl`). The plugin settings refuse an index or proxy URL with credentials (OBSERVED `shared/src/settings.ts:37-41`, REQ-SEC-0bc97768); arduino-tool refuses `--index-url` with credentials (OBSERVED `arduino_support/cli.py:319-322`, `environment.py` `HTTPS_URL`); parts-search drops datasheet and product links with a user name or password (OBSERVED `plugins/parts-search/src/provider.ts:157-167`). A device's web UI or REST API is reachable only through `run_command` with curl (STATED plan 2.4).
Desired outcome: `web_download` accepts any http(s) URL of at most 4096 characters, local network and `user:pass@` included, and connects through the platform's own name resolution; the agent browser forwards requests to any origin the user granted, local ones included; `web_search` and `web_read` keep one URL syntax check (http(s), length, no credentials) and a LAN URL fails at the provider; plugin index and proxy settings, arduino-tool `--index-url` and parts-search links accept credentials (STATED brief, plan WP5, D4).
Actors: the model calling `web_download`, `web_read` and browser tools; the user granting browser origins, approving downloads and editing plugin settings.
Primary scenario: The agent downloads `http://192.168.1.50/log.csv` from a bench device's web server after the user approves; the file is saved under `.vera/downloads` (STATED plan 2.4 and WP5; the address is an example).
Examples: `web_download` of `https://admin:<password>@device.local/config.json` sends HTTP Basic authentication to that host (INFERRED from "Allow `user:pass@` in URLs given to `web_download`"; Basic is how curl and browsers use URL user information); the user grants `http://192.168.1.20:8080` in Chat and the agent opens its status page (STATED D4); `plugins.proxy = "http://user:pw@proxy:3128"` saves (STATED brief); `arduino-tool install index --index-url https://user:pw@mirror.example/package_x_index.json` runs (STATED brief).
Counterexamples: `web_read` of `https://user:pw@example.org/` is still refused by the syntax check (INFERRED: the brief keeps "one simple URL syntax check" there and allows credentials only for `web_download`); the agent browser stays GET/HEAD-only, strips `set-cookie`, has no form input and still refuses a credentialed origin (STATED brief "Not in scope"); provider route and key binding and no redirects for provider requests stay (STATED brief, plan section 4); arduino-tool `--index-url` stays https-only (INFERRED: the brief names only the credential refusal); the parts-search supplier transport keeps refusing a credentialed endpoint URL (OBSERVED `parts.test.ts:129`, provider route binding, plan section 4); the catalog URL rule REQ-SEC-a3c31442 stays (INFERRED: the plan names only index and proxy).
In scope: core `web/provider.ts` (URL checks, hint texts), `web/download-transfer.ts` (no DNS check, no pinning, credentials as Basic authentication), `web/downloads.ts`, `tools/web-download.ts`, `tools/web.ts` and `tools/browser.ts` descriptions, `web/brave.ts`, `exa.ts`, `tavily.ts` renames; desktop `main/download-transfer.ts` (tunnel removed), `main/browser/network.ts`, `proxy.ts`, `fixture.ts`, `failure.ts`; e2e `browser-runtime.spec.ts` private-DNS probe; shared `settings.ts`; arduino-cli `cli.py`, `environment.py`, version 0.4.0 -> 0.4.1; parts-search `provider.ts`, version 0.5.0 -> 0.5.1; their tests; requirements SEC-1ae1db7c, SEC-e857b89c, SEC-6c43bda5, SEC-0bc97768, SEC-6cf2d0e1 and those the grep found (FUNC-a0ed7785, FUNC-b975a8b5, SEC-39c979a5, SEC-84b7927e, REL-45112294, DATA-9fd50acb, spec pdf-downloads); knowledge `system-runtime.md`, `pdf-downloads.md`, `web-search.md`, `browser-runtime.md`, `app-data.md`, `official-plugins.md` versions; help (en, ro, de, fr) `settings.md`, `documents-and-search.md`; locale lines naming a public origin; CHANGELOG and release notes (STATED brief).
Out of scope: browser form input and cookies (STATED D8); TLS of self-signed device certificates (INFERRED: not named; certificate checks stay); catalog URL rules; WP6 and WP7 (STATED plan).
Constraints: branch master, shared checkout; no git state changes; foreign uncommitted work (safeStorage files, TASK-b61ff9ae files) left intact, exact-line edits only in shared files (CHANGELOG, unreleased.yaml, locales); targeted tests only; pre-release, no migration (STATED brief); no new security features (STATED CLAUDE.md Security posture).
Success signals: core and desktop download tests show local addresses, local names and credential URLs transferred with Basic authentication and no DNS port; browser policy tests grant and forward local origins; settings, arduino-cli and parts-search tests accept credentials; typecheck passes; both reviews approve; `check --task --strict --run` passes.
Evidence: plan sections 1, 2.4, 3 (WP5), 4, 5; CLAUDE.md Security posture; OBSERVED source named under Problem; grep of `.agentic/requirements` for private, public, loopback, credential-free and DNS terms.
Assumptions: Node 24 and Chromium try every address of a host themselves (Happy Eyeballs, `autoSelectFamily` on by default since Node 20), so dropping VERA's own resolution keeps the IPv6-to-IPv4 fallback (INFERRED from the Node documentation; Chromium has done so for years).
Unknowns: none blocking.
Decision-blocking questions: none; the user accepted D1-D8, D4 = LAN access for both `web_download` and the agent browser (STATED brief).
Proposed behaviors: (design choice, not user-accepted) URL user information of a `web_download` hop is sent as an `Authorization: Basic` header and only to that hop's origin: a redirect to another origin drops it, a same-origin redirect keeps it.

## Requirement coverage

| Behavior | Requirement | Change |
|---|---|---|
| web_download reaches public and local-network hosts through the platform's name resolution | REQ-FUNC-933f607c | created |
| A download URL's user name and password go as Basic authentication to its own origin only; no other credentials | REQ-SEC-740f01ff | created |
| The agent browser forwards granted local-network origins through the OS name resolution | REQ-FUNC-8eb72418 | created |
| Browser requests pinned to vetted public addresses | REQ-SEC-1ae1db7c | retired (plan WP5) |
| Credential-free public download destinations pinned to public DNS answers | REQ-SEC-6c43bda5 | retired (plan WP5) |
| Desktop HTTPS downloads through a direct anonymous Chromium session | REQ-SEC-e857b89c | revised (plan said retire; anonymous session, no cookies/cache, reuse after closing connections and abort stay true) |
| Plugin index and proxy: http(s) only, credentials accepted | REQ-SEC-0bc97768 | revised (plan said retire; the http(s)-only rule stays true) |
| web_search / web_read: provider-only egress, one URL syntax check, untrusted content | REQ-SEC-6cf2d0e1 | revised (plan WP5 amend) |
| web_read of an http(s) URL the provider can reach | REQ-FUNC-a0ed7785 | revised (wording: no "public") |
| web_download saves an approved http(s) file | REQ-FUNC-b975a8b5 | revised (wording: no "public") |
| Browser origin grant from an owned chat | REQ-SEC-39c979a5 | revised (wording: no "public") |
| Browser grant scope: exact origin, one session | REQ-SEC-84b7927e | revised (wording: no "public") |
| arduino-tool install index accepts https index URLs with user:password@ | REQ-FUNC-9fceeea6 | revised |
| arduino-tool environment.json index URLs (spec) | REQ-DATA-e444904d | revised (spec sentence) |
| parts-search keeps datasheet and product links with credentials (spec) | REQ-DATA-9fd50acb | revised (spec sentence) |
| Bounded, cancellable downloads | REQ-REL-45112294 | reviewed, prose unchanged; linked test renamed in build (no DNS step) |
| Rendered browser page reading and citation | REQ-FUNC-072acfac | revised in review round 1 (wording: authorized page, granted-origin redirect and proxy) |
| Tavily/Brave adapters normalize result URLs | REQ-FUNC-957a5ff0 | revised in review round 1 (verification wording: URL syntax rule instead of public) |

## Design

**Approach**: delete the address checks and the resolution VERA does for them; connectors use the platform's own name resolution (REQ-FUNC-933f607c, REQ-FUNC-8eb72418).
- `core/web/provider.ts`: `publicWebUrl`, the private-address block lists, `LOCAL_NETWORK_HINT` and `PUBLIC_URL_REQUIRED` become `webUrl(value, credentials = false)`: an `http:`/`https:` URL of at most 4096 characters, user information only when `credentials` is true; messages `WEB_URL_REQUIRED` and `DOWNLOAD_URL_REQUIRED`. web_read, the `webReadSchema` and the search-result filters of Exa, Tavily and Brave use `webUrl(v)` (REQ-SEC-6cf2d0e1); web_download, `downloads.ts` and `transferFile` use `webUrl(v, true)`.
- `core/web/download-transfer.ts`: the `resolve` port, `publicDownloadAddress`, `PublicAddress`, `firstReachable` and `CONNECT_PATIENCE_MS` go; `connect(url, headers, signal)` receives the hop URL without user information. `connectDownload` is a plain Node `http(s).request` with `agent: false`; Node 24's default `autoSelectFamily` tries every address (named constraint: Happy Eyeballs replaces VERA's own address loop). User information becomes `Authorization: Basic` (percent-decoded, UTF-8) for that hop; a redirect keeps it for the same origin only (REQ-SEC-740f01ff). Rejected: keeping VERA's resolution for the IPv6 fallback - it is the pinning the plan removes, and Chromium re-resolves anyway.
- Desktop `main/download-transfer.ts`: the CONNECT tunnel goes; the anonymous partition is set to `{mode: "direct"}` before use, HTTPS keeps `session.fetch` with `credentials: "omit"`, `redirect: "manual"`, `cache: "no-store"` and the headers core gives, HTTP keeps `connectDownload` (REQ-SEC-e857b89c).
- Desktop `main/browser/network.ts`: `browserUrl` keeps http(s), no user information, no trailing dot (grant canonicalization, REQ-SEC-84b7927e) and drops the special-purpose and public-address checks; `resolveBrowserAddress`, `resolveHost` and the `resolve` port go; `browserNetwork.request(url, method, headers, signal)` dials the URL's host with Node's resolution and default TLS host verification. `proxy.ts` drops the resolve step and its second authorize. GET/HEAD-only, `set-cookie` stripping and the `<-loopback>` proxy bypass rule stay (out of scope).
- `shared/settings.ts`: `plainUrl` keeps http(s) and 2048 characters, drops the `@` refusal (REQ-SEC-0bc97768).
- arduino-cli: `HTTPS_URL` accepts optional `user:password@` user information; `_install` drops the credential clause; 0.4.1 (REQ-FUNC-9fceeea6, REQ-DATA-e444904d). parts-search: `link()` keeps user information; 0.5.1 (REQ-DATA-9fd50acb).
- Texts: tool descriptions of web_download, web_read and browser_open; browser failure recoveries; the `destination-denied`, `policy-denied` and origin-label locale lines; help `settings.md` and `documents-and-search.md` in 4 languages.

**Interfaces and data**: core exports lose `publicWebUrl`, `PUBLIC_URL_REQUIRED`, `LOCAL_NETWORK_HINT`, `publicDownloadAddress`, `PublicAddress`, `CONNECT_PATIENCE_MS`; they gain `webUrl`, `WEB_URL_REQUIRED`, `DOWNLOAD_URL_REQUIRED`. `DownloadTransferPorts.connect` loses its address parameter and `resolve` goes. `BrowserNetworkPorts` keeps only `request(url, method, headers, signal)`. Download records keep `sourceUrl`/`finalUrl` as written, user information included (Security posture: VERA hides nothing). Pre-release, no compatibility code.

**Files and test seams**: core `web/provider.ts`, `download-transfer.ts` (+test), `downloads.ts`, `exa.ts`, `tavily.ts`, `brave.ts`, `exa.test.ts`, `http-providers.test.ts`, `tools/web-download.ts`, `tools/web.ts`, `tools/browser.ts`; desktop `main/download-transfer.ts` (+test), `browser/network.ts` (+test), `proxy.ts`, `failure.ts`, `fixture.ts`, `browser-policy.test.ts`; e2e `browser-runtime.spec.ts`; shared `settings.ts` + `plugin-provisioning.test.ts`; arduino-cli `cli.py`, `environment.py`, `__init__.py`, `plugin.yaml` + `tests/plugins/arduino-cli.test.ts`, `tests/packaging/prepare-plugins.test.ts` if it pins it; parts-search `provider.ts`, `plugin.yaml`, `parts_support/__init__.py` + `parts.test.ts`, `tests/plugins/parts-search.test.ts`.

**Risks and open decisions**: Electron `session.fetch` must send an explicit Authorization header with `credentials: "omit"` (Fetch semantics; unit-tested with a scripted session only, live check left as manual). HTTPS device servers with self-signed certificates still fail TLS verification (out of scope). Shared files edited by exact lines only: locales (TASK-b61ff9ae), CHANGELOG, release notes.

**Requirement map**: REQ-FUNC-933f607c `webUrl(v,true)`, no resolve port, direct Chromium session - core and desktop transfer tests; REQ-SEC-740f01ff Basic header per origin - core transfer tests, desktop header test; REQ-FUNC-8eb72418 `browserUrl`, `browserNetwork.request` - browser-policy and network tests; REQ-SEC-1ae1db7c, REQ-SEC-6c43bda5 retired, their tests inverted; REQ-SEC-e857b89c desktop transfer test; REQ-SEC-0bc97768 settings schema test; REQ-SEC-6cf2d0e1 exa and Tavily tests; REQ-FUNC-a0ed7785, REQ-FUNC-b975a8b5, REQ-SEC-39c979a5, REQ-SEC-84b7927e no design impact (wording); REQ-FUNC-9fceeea6, REQ-DATA-e444904d arduino-cli test; REQ-DATA-9fd50acb parts test; REQ-REL-45112294 linked test renamed.

## Log

- 2026-12-20 frame: journal opened
- 2026-12-20 frame: completed; next specify (7 Done checklist item(s) left unticked)
- 2026-12-20 specify: DEVIATION specify: retired REQ-SEC-1ae1db7c and REQ-SEC-6c43bda5 per plan WP5; REQ-SEC-e857b89c and REQ-SEC-0bc97768 revised instead of retired - the anonymous direct Chromium session and the http(s)-only index/proxy rule stay true, only the public-address and credential clauses go
- 2026-12-20 specify: completed; next design (7 Done checklist item(s) left unticked)
- 2026-12-20 design: completed; next build (6 Done checklist item(s) left unticked)
- 2026-12-20 build: DEVIATION design: no diagrams drawn - the design removes the resolution and pinning paths and adds no component, interface or state; the note's file list carries the structure
- 2026-12-20 build: red: npmw.py exec vitest run src/libraries/core/src/web/download-transfer.test.ts exit 1, 29 failed 8 passed - transferFile still resolves names itself, refuses private addresses, local names and user:pass URLs and sends no Basic header (REQ-FUNC-933f607c, REQ-SEC-740f01ff)
- 2026-12-20 build: green: npmw.py exec vitest run src/libraries/core/src/web/download-transfer.test.ts exit 0, 38 passed, including a real loopback server reached through localhost with Basic authentication (REQ-FUNC-933f607c, REQ-SEC-740f01ff, REQ-REL-45112294)
- 2026-12-20 build: green: npmw.py exec vitest run core web/exa.test.ts web/http-providers.test.ts web/downloads.test.ts tools/web-download.test.ts web/configured-provider.test.ts exit 0, 77 passed (REQ-SEC-6cf2d0e1, REQ-FUNC-a0ed7785, REQ-FUNC-b975a8b5)
- 2026-12-20 build: DEVIATION build: the exa and Tavily test changes were written after webUrl replaced publicWebUrl, so no red run exists for the local-network pass-through case; its red is the former publicWebUrl refusal that the replaced tests asserted
- 2026-12-20 build: red: npmw.py exec vitest run src/apps/desktop/src/main/download-transfer.test.ts exit 1, 3 failed - the desktop transfer still pins through the CONNECT tunnel and its public-address check, so no direct session fetch with the Basic header happens (REQ-SEC-e857b89c, REQ-FUNC-933f607c, REQ-SEC-740f01ff)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/desktop/src/main/download-transfer.test.ts exit 0, 3 passed (REQ-SEC-e857b89c, REQ-FUNC-933f607c, REQ-SEC-740f01ff)
- 2026-12-20 build: red: npmw.py exec vitest run desktop browser/browser-policy.test.ts browser/network.test.ts exit 1, 22 failed - grants of local origins refused and the proxy still asks a resolver port and pins the address (REQ-FUNC-8eb72418)
- 2026-12-20 build: green: npmw.py exec vitest run src/apps/desktop/src/main/browser exit 0, 6 files 74 passed (REQ-FUNC-8eb72418, REQ-SEC-84b7927e, REQ-SEC-1ae1db7c retired)
- 2026-12-20 build: red: npmw.py exec vitest run src/libraries/shared/src/plugin-provisioning.test.ts -t 'index and proxy' exit 1 - index https://u@mirror and proxy http://user:pw@proxy refused (REQ-SEC-0bc97768)
- 2026-12-20 build: green: npmw.py exec vitest run src/libraries/shared/src/plugin-provisioning.test.ts exit 0, 8 passed (REQ-SEC-0bc97768)
- 2026-12-20 build: red: npmw.py exec -- vitest run --project plugins tests/plugins/arduino-cli.test.ts -t installs exit 1, 1 failed - install index refuses an https --index-url with user:password@ (REQ-FUNC-9fceeea6, REQ-DATA-e444904d)
- 2026-12-20 build: red: npmw.py exec -- vitest run --project plugins plugins/parts-search/src/parts.test.ts -t 'user name and password' exit 1 - datasheetUrl with user:pw@ became null (REQ-DATA-9fd50acb)
- 2026-12-20 build: green: npmw.py exec -- vitest run --project plugins tests/plugins/arduino-cli.test.ts plugins/parts-search/src/parts.test.ts tests/plugins/parts-search.test.ts tests/plugins/helper-versions.test.ts exit 0, 94 passed 11 skipped (REQ-FUNC-9fceeea6, REQ-DATA-e444904d, REQ-DATA-9fd50acb); arduino-cli 0.4.1, parts-search 0.5.1; docs:plugins regenerated, check:plugin-catalogue, check:help, check:i18n, check:release-notes exit 0; typecheck exit 0; biome check of the changed TS files clean
- 2026-12-20 build: DEVIATION build: npmw.py exec swallows vitest/biome flags unless they follow '--'; the earlier plugin runs with --project and -t hung and were stopped, and the shared settings run with -t ran the whole file (8 tests) - the plugin red and green runs logged here used '--'
- 2026-12-20 build: green: npmw.py exec -- vitest run core web/{download-transfer,downloads,exa,http-providers}.test.ts sessions/downloads.test.ts tools/registry.test.ts, desktop main/download-transfer.test.ts and main/browser/, shared plugin-provisioning.test.ts exit 0, 14 files 219 passed (REQ-FUNC-933f607c, REQ-SEC-740f01ff, REQ-FUNC-8eb72418, REQ-SEC-e857b89c, REQ-SEC-0bc97768, REQ-SEC-6cf2d0e1, REQ-REL-45112294)
- 2026-12-20 build: check: errors=0; the 164 warnings and 39 notes are pre-existing in other requirements (ticket-ref, manual-verification); none names this task's requirements
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 1 findings: (1) shared/src/downloads.ts downloadUrlSchema refuses user info, so a credentialed web_download fails its approval event and its record after transfer (both reviewers); (2) REQ-FUNC-072acfac and its spec still say public page/public-origin redirect/public-only proxy; nits: REQ-FUNC-933f607c verification attribution, REQ-DATA-9fd50acb updated date, REQ-FUNC-957a5ff0 'public result normalization', REQ-SEC-0bc97768 verification omits >2048, desktop transfer finally pushes the session only if closeAllConnections resolves
- 2026-12-20 validate: returned to build - review round 1: credentialed download URL refused by shared downloadUrlSchema; stale public wording in REQ-FUNC-072acfac
- 2026-12-20 build: red: npmw.py exec -- vitest run shared/src/downloads.test.ts core/src/web/downloads.test.ts exit 1, 2 failed - credentialed approval URL refused and save() throws ZodError on a user:pw@ sourceUrl (REQ-SEC-740f01ff, review round 1 finding 1)
- 2026-12-20 build: green: shared downloadUrlSchema allows user information before the host; REQ-FUNC-072acfac/spec, REQ-FUNC-957a5ff0, REQ-SEC-0bc97768, REQ-FUNC-933f607c, REQ-DATA-9fd50acb wording/dates fixed; npmw.py exec -- vitest run 16 files (shared downloads, core web/{download-transfer,downloads,exa,http-providers}, sessions/downloads, tools/registry, desktop download-transfer, document-viewer, main/browser/, shared plugin-provisioning) exit 0, 229 passed; typecheck exit 0; nit N4 (closeAllConnections failure) left as is: a session whose connections did not close must not be reused (REQ-SEC-e857b89c)
- 2026-12-20 build: completed; next validate (6 Done checklist item(s) left unticked)
- 2026-12-20 validate: review round 2: quality approved; spec found (1) REQ-FUNC-933f607c verification credited a desktop http test that does not exist, (2) REQ-FUNC-17f34e4b tag displaced in core downloads.test.ts - both fixed (verification now says the desktop test fetches a local-network https URL through the Chromium session; tag moved back)
- 2026-12-20 validate: DEVIATION validate: the two round-2 spec findings (requirement verification text, a test comment) were fixed without a third review round, because the brief caps review at 2 rounds; neither changes product code
- 2026-12-20 validate: final: python .agentic/aegis.py check --task TASK-3f3cd56a --strict --run exit 0; ran lint, typecheck, i18n, help (all ok); errors=0, 162 warnings, 39 notes: secret-in-diff on this task's files are false positives (target.password = "" in download-transfer.ts, fake fixture credentials in tests); outside-layout for help pages, uncovered-source, context-size, journal-header and ticket-ref are pre-existing or about other tasks' files. Targeted tests (not run by --run, per verification policy): 16 core/desktop/shared files 229 passed, downloads.test.ts 30 passed after the last edit, plugins 94 passed. E2E specs edited but not run (need the Chromium archive)
- 2026-12-20 validate: completed; next done (9 Done checklist item(s) left unticked; review verdicts not both approved)

## Rulings

- RULING-001 | date=2026-12-20 | decision=Implement WP5 of the 2026-12-20 Security and Privacy Reduction Plan: web_download and origins the user grants in the agent browser reach private, loopback and link-local addresses and local names (D4); remove the DNS public-address check and the IP pinning that exists only for it; web_download accepts user:pass@ URLs; web_search and web_read keep one URL syntax check; plugin index and proxy settings, arduino-tool --index-url (0.4.0 -> 0.4.1) and parts-search links (0.5.0 -> 0.5.1) accept credentials; the browser stays GET/HEAD-only, strips set-cookie and has no form input; provider route/key binding, Electron isolation and integrity checks stay; autopilot; no git state changes by the implementation agent | reason=The user accepted the plan's decisions D1-D8 on 2026-12-20 and assigned WP5; Security posture: security and privacy are not VERA features | source=user | supersedes=none


## State

status: done
reported: validate - completed
next: implementation guidance complete; commit, push and integration belong to the developer
must_read: .agentic/tasks/TASK-3f3cd56a.md
changed: 3 created, 11 revised, 2 retired
evidence: python .agentic/aegis.py check --task TASK-3f3cd56a --strict --run exit 0
issues:
spec_compliance: changes_required
implementation_quality: approved
review_round: 2

## Delivery report (2026-12-20)

- stage: validate; type: change; branch: master
- requirements:
  - REQ-FUNC-933f607c - Download from public and local-network hosts through the platform's name resolution
  - REQ-SEC-740f01ff - Send a download URL's user name and password only to its own origin
  - REQ-FUNC-8eb72418 - Forward agent browser requests to granted local-network origins
  - REQ-SEC-1ae1db7c - Pin browser requests to public addresses
  - REQ-SEC-6c43bda5 - Validate and pin public download destinations
  - REQ-SEC-e857b89c - Fetch approved HTTPS downloads through a direct anonymous Chromium session
  - REQ-SEC-0bc97768 - Refuse plugin index and proxy settings that are not http(s) URLs
  - REQ-SEC-6cf2d0e1 - Confine web egress and treat retrieved content as untrusted data
  - REQ-FUNC-a0ed7785 - Read web pages through the web provider
  - REQ-FUNC-b975a8b5 - Download an approved file into managed storage
  - REQ-SEC-39c979a5 - Grant origins from an owned chat
  - REQ-SEC-84b7927e - Scope browser grants to one session
  - REQ-FUNC-9fceeea6 - Install indexes, cores and libraries on an explicit install, in the latest or a named version
  - REQ-DATA-e444904d - Define the arduino-tool operations, VERA Arduino environment, run folder and result documents
  - REQ-DATA-9fd50acb - Define the parts search result contract and supplier mapping
  - REQ-REL-45112294 - Bound and cancel PDF transfers without partial publication
  - REQ-FUNC-072acfac - Read and cite rendered browser pages
  - REQ-FUNC-957a5ff0 - Select and execute Tavily and Brave web providers
- deviations: 5 recorded
  - specify: retired REQ-SEC-1ae1db7c and REQ-SEC-6c43bda5 per plan WP5; REQ-SEC-e857b89c and REQ-SEC-0bc97768 revised instead of retired - the anonymous direct Chromium session and the http(s)-only index/proxy rule stay true, only the public-address and credential clauses go
  - design: no diagrams drawn - the design removes the resolution and pinning paths and adds no component, interface or state; the note's file list carries the structure
  - build: the exa and Tavily test changes were written after webUrl replaced publicWebUrl, so no red run exists for the local-network pass-through case; its red is the former publicWebUrl refusal that the replaced tests asserted
  - build: npmw.py exec swallows vitest/biome flags unless they follow '--'; the earlier plugin runs with --project and -t hung and were stopped, and the shared settings run with -t ran the whole file (8 tests) - the plugin red and green runs logged here used '--'
  - validate: the two round-2 spec findings (requirement verification text, a test comment) were fixed without a third review round, because the brief caps review at 2 rounds; neither changes product code
- explicit review: enabled; spec_compliance=changes_required; implementation_quality=approved; review_round=2
- diff vs task base 231d579: 263 file(s) changed, 4047 line(s) added
- checks: errors=0 warnings=163 notes=39
- checklist: 0/9 done; open: diff reviewed against scope, requirements, design, error paths, portability, security and unrequested work; knowledge pages of changed components current with the reviewed code; project and environment context reconciled with the candidate; requirements re-read: status, prose, verification, paths and links true; manual or inspection verification recorded where applicable; explicit review approved, when enabled; final `check --strict --run` result logged truthfully after the last edit; remaining warnings and pre-existing failures explained; `report` appended
