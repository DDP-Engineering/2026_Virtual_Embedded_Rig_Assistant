# General web search and reading

## Routing

Select for web_search, web_read, WebProvider, Exa MCP, Web access settings or source links. Start at core/src/web/{provider,exa}.ts and tools/web.ts under05_Software. Tests: web/exa.test.ts,tools/registry.test.ts,renderer session/markdown.test.ts and tests/e2e/web-search.spec.ts. Local retrieval belongs to [document search](document-search.md); execution belongs to [file tools](file-tools.md).

## Purpose and boundaries

Direct PDF downloads route to [managed PDF downloads](pdf-downloads.md). web_download is a separate prepared-write transport; it shares global Web access cancellation/authorization without requiring Exa/Tavily/Brave credentials, and remains available with Brave when globally enabled.


WebProvider is the vendor-neutral search/read port. ConfiguredWebProvider selects Exa MCP, Tavily REST or Brave Search REST; main and CLI inject it into sessions. Tavily supports anonymous keyless or keyed search/extraction. Brave requires a key and is explicitly search-only: new model definitions omit web_read and already-bound calls reject it locally. No startup egress, generic MCP configuration, OAuth, account provisioning, browser automation or automatic provider fallback.

## Public interface

- web_search: query1..2000, optional objective1..4096, limit1..8; the session's Web search results (default 5) is the count when none is given and the ceiling (REQ-FUNC-b1a2db33). Result: provider,retrievedAt,sources[{title,url,content}],truncated. Search content is capped3500 characters per source; registry JSON cap32000 applies.
- web_read: one HTTP(S) URL<=4096 characters without user name or password (`webUrl`, WEB_URL_REQUIRED); any host passes the check, and the provider, which fetches from the internet, fails on a local-network one; maxCharacters1..16000; the session's Web read size (default 12000) is the size when none is given and the ceiling (REQ-FUNC-9455436f); the tool description points to web_download for a device on the local network, and a provider limit reached without a key names adding one; optional offset0..4000000 selects a later window. A result cut before the page's end has truncated,nextOffset and, when the provider returned the whole page, totalCharacters; the tool adds the window's offset when it is not 0. Providers ask for the page up to WEB_PAGE_CHARACTERS (4000000, below Exa's own maximum of 6000000; reply limit WEB_PAGE_BYTES, 16 MiB, for every Exa reply and Tavily extraction; Tavily and Brave search replies keep 1 MiB) and `pageWindow` in web/provider.ts cuts the window, because Exa has no start position and its text can end short of the size asked for. The Exa read header is the title and URL lines plus any lines (Published, Author, which can span lines) up to the first blank line. When the registry shortens a web_read result, nextOffset becomes the end of the text it kept. Exa remotely extracts content, including provider-accessible documents. No local PDF download or OCR guarantee.
- WebProvider.search/read receive AbortSignal. Exa normalizes the current MCP Title/URL/Highlights search blocks and fetch title/URL header. Invalid/empty/unusable responses are actionable errors, not invented results.
- Exa reuses one idle connection within an agent turn. Stop and Web access changes revoke live calls, and a reused session rejected as expired can reconnect once within the same request deadline.
- Workbench tools.disabled denies both read-class tools through the canonical catalog. Existing execution/activity events persist the calls/results.
- Markdown HTTP(S) source buttons open on one click through app.openExternal with confirmed=true. Only a failed open shows a translated dialog in a body portal that opens again (Open) or cancels; cancel/Escape restore focus without invoking IPC. Relative workbench links and local file links open through file buttons (session/chat-file-link.tsx); script and credential links and remote images stay inert.

## Invariants

Fixed destinations are https://mcp.exa.ai/mcp, https://api.tavily.com/search and /extract, and https://api.search.brave.com/res/v1/web/search. Redirects are denied; calls have the application Web request timeout (host `timeoutMs()`, default 30 s, passed to the vendor constructors and `create(provider, key, options)`, REQ-FUNC-5e129df5) as deadline and a streamed response cap (1 MiB for Tavily/Brave search, 16 MiB for Exa and Tavily extraction) with cancellation through fetch/body reads. Exa anonymous has no auth; Tavily anonymous sends X-Tavily-Access-Mode:keyless. Keyed requests use only the selected key in x-api-key, Authorization:Bearer or X-Subscription-Token respectively. No credentials in URLs/body, roots, sampling or server instructions. Only explicit tool arguments leave the process; no automatic project/context upload. A URL that is not http(s), is too long or carries user information is rejected before remote extraction; search results keep only http(s) source URLs without user information; returned content remains untrusted and cited with public source links. Anonymous limits are external; missing keys fail closed with no automatic fallback. Brave queries reject its400-character/50-word limit rather than silently truncating.

## Global access and credentials

Shared-profile terminal settings use `apps/desktop/src/main/terminal-web.ts` and the private `web` calls in `libraries/shared/src/terminal-web.ts`. The client reads metadata, submits masked key edits for the selected provider (a save replaces a stored key without a confirmation) and confirms immediate removal. Browser switches go through the profile and the bound workbench config service. WebAccessService checks a process-local revision inside its write queue to reject stale edits. A terminal connection owns its test cancellation, including disconnect. Test results contain status and elapsed time only. See `profile-terminal.test.ts`, `web-access.test.ts` and CLI `terminal-web.test.ts`.

Settings > Web access persists enabled/provider/authentication, default enabled anonymous Exa. The registry lists Exa/Tavily/Brave names and anonymous/read capabilities. Dedicated strict web.access.get/save/removeKey/test/cancel own authority; generic settings patches cannot write it. Main serializes metadata and writes, using isolated web:<provider> credential slots with existing encryption/unprotected storage without a prompt/rollback. Snapshot keys:{exa,tavily,brave} exposes only keyConfigured, storage and, for a key that cannot be decrypted, keyUnreadable per provider, plus secureStorage. Test/remove require provider id and results identify the tested provider. Switching clears draft passwords; inactive keys remain. Removing active Exa/Tavily key selects anonymous; removing active Brave key disables web without fallback. Tests use fixed public queries, never save drafts or echo raw errors, and cancel by UUID. The translated centered dialog restores focus after cancellation settles.

Global Web access also gates [parts search](parts-search.md): turning it off hides parts_search, and any Web access
change revokes supplier calls in flight. ConfiguredWebProvider enforces the current global gate before and after credential resolution, revokes active calls when configuration changes and drains on shutdown. Workbench restrictions remain effective. CLI uses explicit EXA_API_KEY/TAVILY_API_KEY/BRAVE_SEARCH_API_KEY in isolated memory slots without decrypting desktop keys. Focused http-providers/configured-provider/main/UI/shared tests and native web-access acceptance cover provider routing, key isolation, unsupported-read denial, rollback, password clearing, cancellation, restart and translations. Separate live Tavily anonymous search/extraction succeeded; no real private account keys were supplied.

## Key behaviors

REQ-FUNC-957a5ff0 selects independent adapters/capabilities; REQ-SEC-3f814549 isolates credentials/bounded egress; REQ-UX-9a97f953 governs provider selection/test metadata; REQ-REL-08ad7b8e governs revocation/rollback and retained inactive keys.

REQ-FUNC-39dc23b2 anonymous general search; REQ-FUNC-a0ed7785 reading through the provider; REQ-REL-ee363d68 bounded/recoverable calls; REQ-SEC-6cf2d0e1 egress/untrusted content; REQ-UX-442043ad tool selection/confirmed sources.

## Change map

| Change | Start | Verification |
|---|---|---|
| Settings/credentials/UI | main/web-access.ts; renderer/components/web-access.tsx | main/renderer web-access.test.ts; native web-access.spec.ts |
| Global runtime gate | web/configured-provider.ts; main/sessions.ts; cli/run.ts | configured-provider.test.ts; native web-access.spec.ts |
| MCP/errors/normalization | web/exa.ts | web/exa.test.ts; manual live anonymous search/read |
| Vendor-neutral schema/URL syntax rule | web/provider.ts; tools/web.ts | exa.test.ts; http-providers.test.ts; registry.test.ts |
| Host lifetime/exposure | main/sessions.ts; cli/run.ts; sessions/service.ts | native web-search.spec.ts; typecheck |
| Sources/tool selection | session/external-source-link.tsx; workbench-tools.tsx | markdown.test.ts; native web-search/workbench-tools |

## Files

Under05_Software: core/src/web,tools/web.ts,tools/{registry,context}.ts,sessions/service.ts,index.ts,core/package.json; shared/src/tools.ts; desktop/main/sessions.ts,renderer/components/{workbench-tools,session/markdown,session/external-source-link}.tsx,locales/{en,ro,de,fr}.json; cli/src/run.ts; tests/e2e/{web-search,workbench-tools,workbench-navigation}.spec.ts; package-lock.json. Architecture01 §8 and03 §4 govern egress/tools.
