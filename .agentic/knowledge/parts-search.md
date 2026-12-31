# Supplier parts search

## Routing

Select for parts_search, supplier catalogs (Mouser, DigiKey, TME, Farnell, Rutronik), the parts search form in the parts-search plugin's Configuration,
supplier credentials or the parts.access.* channels. Start at 05_Software/plugins/parts-search/src/
(configured.ts, suppliers.ts, provider.ts, http.ts, tool.ts) and 05_Software/src/libraries/core/src/plugins/parts-port.ts, with spec
.agentic/specs/REQ-DATA-9fd50acb.md. Tests: parts.test.ts and parts-access.test.ts there, desktop main/parts-access.test.ts,
renderer components/parts-access.test.ts, cli/src/parts-env.test.ts. The offline comparison program parts-compare
belongs to [official plugins](official-plugins-electronics.md); general web search belongs to [web search](web-search.md).

## Purpose and boundaries

The tool module of the official `parts-search` plugin: the plugin's programs never receive the supplier credentials,
so authenticated supplier search runs in this module inside VERA and reaches the agent only as the read-class tool
`parts_search`. It searches, normalizes and groups; requests to one supplier start at least 250 ms apart, waiting at most 2 s; it never orders, never stores a supplier result (Farnell, TME and
DigiKey terms forbid or restrict it) and never sends anything but the query or part number, the manufacturer, the limit, the in-stock
wish and the region, language and currency. No generic proxy, no endpoint for scripts, no automatic upload of schematics or BOMs.

## Public interface

- The profile terminal sets a supplier credential through `PartsAccessService.saveKey`. This operation validates the supplier and credential pair and uses the same queue and revocation as a Desktop save. It leaves supplier preferences untouched.

- Tool `parts_search` {query 2..200 | mpn 2..64 printable ASCII without `|`, supplier id or `all`, limit 1..20,
  default 5, quantity? 1..1e9 (each offer gets `pricing` at that quantity by the plugin's rule: MOQ, multiple, buying
  up to a cheaper break), inStock? (DigiKey/Mouser in-stock option, then offers with zero stock dropped),
  manufacturer? <=80 (Mouser `manufacturerName`, then every supplier filtered by the normalized maker), alternates?
  (with an mpn: DigiKey `GET /products/v4/search/{mpn}/substitutions`; a failure keeps the result with a note)}.
  Result `parts-search-result`: search, retrievedAt, suppliers[{supplier, status, retrievedAt?, items,
  message?, notice?}], devices[{manufacturer, mpn, package, description, lifecycle (every supplier's text), lifecycleStatus
  (active|nrnd|eol|obsolete|unknown, the worst wins), datasheetUrl, parameters,
  offers[{supplier, sku, packaging, stock, moq, multiple, leadTime, currency, region, productUrl, priceBreaks
  [{quantity, unitPrice, text}], retrievedAt}]}], truncated, notes. Unknown values are null; datasheetUrl and
  productUrl keep an absolute http(s) link as written, user name and password included, and are null otherwise. Devices take each
  supplier's items in turn; the result is fitted under 30 000 characters (parameters, then price breaks - keeping
  the three around the searched quantity - then devices from the end) and says so. TME cuts a query over 40
  characters at a word boundary and keeps products without prices when its price call fails (both `partial`);
  DigiKey `limit` counts products, not packaging variants, and a Digi-Reel offer notes the reeling fee; Farnell
  offers take the currency of the store from a table (unknown stores stay null); a price like `$1,234` reads 1234.
- Supplier statuses: ok, partial, failed (errors only, or an answer not in the documented shape:
  `unexpected-answer`), key-required, auth, rate-limited, timeout, unavailable.
- IPC parts.access.get / save {preferences, supplier?, credential? {secret, id?}} / removeKey /
  test {testId, supplier} / cancel. Settings `partsSearch` is optional; readers apply `partsSearchDefaults`
  (every supplier off, US, en, USD, uk.farnell.com).
- Core exports configuredPartsProvider, PartsAccessBlocked, unavailablePartsTools, officialPartsPlugin,
  PartsProvider, PartsProviderHost and PartsSearcher (the ToolContext/SessionHost port `parts`); ConfiguredPartsProvider,
  partsAdapters and partsJson belong to the plugin's module.

## Invariants

- Gate: Web access enabled AND the workbench has `parts-search` loaded with record tier `official` AND a supplier
  enabled; the tool is hidden otherwise (disabledTools) and every call rechecks Web access and revocation before
  and after the credential read and the plugin gate once more after it.
- Fixed endpoints only (exact origin and path), redirect error, 30 s per request, 4 MiB body; one retry after 429
  bounded to 5 s; fixed messages per failure, never a body, URL or credential.
- Credentials in `parts:<id>` slots (`api_key`, `env.id` for DigiKey client id and TME token); snapshot shows only
  keyConfigured/storage and, for a key that cannot be read, keyUnreadable; without OS encryption a key is saved unprotected, with no prompt; save and removeKey revoke calls in flight and drop tokens; a
  Web access change revokes too. Supplier answers are returned as sent, unredacted, also when they echo a key.
- Tokens (DigiKey, TME): one request at a time per supplier and credential, reused until 60 s before expiry on
  the provider's clock, refreshed once on 401/403.
- Grouping: offers of one MPN (case-insensitive) whose manufacturers normalize to the same name form one device
  (accents and company suffixes dropped, alias table TI, onsemi, ST, Würth, ADI/Maxim ...; the same table in
  the plugin's src/provider.ts and scripts/parts_support/names.py). The DigiKey substitutions and in-stock
  options, Mouser manufacturerName/InStock and the Farnell store currencies are tested on mocked HTTP only; no
  supplier mapping has been checked against a live API (REQ-TEST-d3aeb7d8 open).

## Key behaviors

REQ-DATA-9fd50acb contract; REQ-FUNC-7b42ac37 search and normalization; REQ-FUNC-c5cb293b grouping;
REQ-SEC-1518625d gate; REQ-REL-d9f0b8da revocation; REQ-SEC-2ccecd75 secrets; REQ-SEC-597d9e43 endpoints;
REQ-REL-ee71e2b0 auth; REQ-REL-94d8d0ca 429; REQ-REL-a953f579 timeout; REQ-REL-51a2423d partial;
REQ-REL-375c4622 cancel; REQ-FUNC-244f9aef tokens; REQ-FUNC-e6ac90ad key-required; REQ-FUNC-cec25871 notices;
REQ-UX-664afc86 plugin Configuration form; REQ-SEC-ddb16bb1 unprotected save; REQ-FUNC-fd5a2a7b test; REQ-FUNC-2ed99e46 CLI env;
REQ-TEST-d3aeb7d8 live probes (open until the user enters keys).

## Change map

| Change | Start | Verification |
|---|---|---|
| A supplier's request or field mapping | plugins/parts-search/src/suppliers.ts | parts.test.ts fixtures; live probe (REQ-TEST-d3aeb7d8) |
| Transport, limits, retry | plugins/parts-search/src/http.ts | parts.test.ts transport block |
| Gate, tokens, revocation | plugins/parts-search/src/configured.ts; core/src/plugins/parts-port.ts; main/sessions.ts; cli/session-host.ts | parts.test.ts access block; parts-env.test.ts |
| Preferences, credentials, test (form in the parts-search plugin's Configuration) | main/parts-access.ts; renderer/components/parts-access.tsx, plugin-configuration.tsx; locales | parts-access.test.ts (main and renderer); check:i18n |
| Contracts and IPC | shared/src/parts-search.ts, settings.ts, ipc.ts, tools.ts | ipc-router.test.ts; bridge.test.ts; typecheck |

## Files

Under 05_Software/src: libraries/shared/src/{parts-search,settings,ipc,tools,index}.ts;
libraries/core/src/plugins/{parts-port,tool-modules}.ts, tools/context.ts,
sessions/service.ts, index.ts; apps/desktop/src/main/{parts-access,sessions,index}.ts;
apps/desktop/src/renderer/components/{parts-access,plugin-configuration,workbench-tools}.tsx, mocks/mockApi.ts,
locales/{en,ro,de,fr}.json; apps/cli/src/{parts-env,session-host}.ts. The search itself: 05_Software/plugins/parts-search/src/
{index,tool,configured,provider,suppliers,http}.ts.
