# Managed PDF downloads

## Routing

Select for web_download, WebDownloads, PDF and file transfer from public or local-network hosts, .vera/downloads, download approvals or Open PDF cards/history. Start under 05_Software/src/libraries at core/src/web/{download-transfer,downloads}.ts and core/src/tools/web-download.ts. Focused proofs are web/{download-transfer,downloads}.test.ts, sessions/downloads.test.ts, shared/downloads.test.ts and tests/e2e/pdf-download.spec.ts. [Web access](web-search.md) owns global authorization/search credentials, [documents](document-viewer.md) owns the local PDF viewer, and [ingest](knowledge-ingest.md) owns RAG.

## Purpose and boundaries

Download a file from a public or local-network host independently of search-provider credentials and preserve exact bytes and provenance in the workbench-owned .vera/downloads namespace. PDFs open in VERA and other files can be shown in the file manager. There is no browser login, cookie use or automatic RAG indexing; the only login is a user name and password written in the URL. Completed downloads belong to the workbench.

## Public interface

- web_download({url,filename?}) is a prepared write tool for any file type from any http(s) host; filename may use any extension. It returns only {download: metadata}, never binary/base64 or extracted PDF text.
- WebDownloads.allocate assigns a UUID and a portable name (safe URL basename or download.bin) without network I/O. Save streams to an owned staging file with incremental SHA-256, validates PDFs from the open file in the worker, then publishes through the host write queue. List/open are offline reads and close cancels and drains owned work.
- Metadata contains downloadId, name/path, sourceUrl/finalUrl, sessionId/callId, mime, bytes, SHA-256, createdAt and, for application/pdf only, page count. Files live at .vera/downloads/<UUID>/<name> with strict `.vera-download.json` provenance beside them.
- ConfiguredWebProvider.withAccess leases global authorization without consulting search-provider keys/capabilities. Its live assertion and cancellation are checked around publication.
- downloads.list({workbenchId}) returns validated records newest first. downloads.open({workbenchId,downloadId}) accepts only PDF records and validates current workbench identity and exact bytes before returning existing PDF ViewerContent. downloads.reveal({downloadId}) shows a stored download of the open workbench in the file manager; main resolves the path.
- createDownloadPdfExtractor uses the existing disposable PDF worker with the default Download time limit (120 s) as deadline, overridden per save by the Document extraction time limit, and a 256 MiB old-generation heap limit; ordinary ingest defaults are unchanged.

## Invariants

Every source and redirect passes `webUrl(url, true)` (web/provider.ts): http(s), at most 4096 characters, user information allowed; any host is reached, public, private, loopback, link-local or a local name (REQ-FUNC-933f607c). VERA does not resolve names: the connector does, with the platform's address selection (Node `autoSelectFamily`, Chromium's own), so an unrouted IPv6 address falls back to IPv4. A hop's user name and password leave its URL and travel as `Authorization: Basic` (percent-decoded, UTF-8) to that origin only; a same-origin redirect keeps them, another origin gets none unless its Location names its own (REQ-SEC-740f01ff). Desktop sends HTTPS through an anonymous in-memory Electron session set to the system's proxy configuration (`createDesktopDownloadTransfer`, desktop main download-transfer.ts), so Chromium verifies TLS with the OS store and reaches the network as VERA's other requests do; connections are closed before a session is reused (REQ-SEC-e857b89c). The CLI and plain HTTP use the Node connector `connectDownload`, which opens a connection of its own with the proxy configuration of the process: the proxy variables in vera-cli (REQ-PLAT-f930cdf0), none on Desktop. Source and final URLs are recorded as written, user information included. An unexpected Content-Encoding is stored as sent by the Node connector and decoded by Chromium for HTTPS on Desktop, and a missing or malformed content type becomes application/octet-stream. Source hosts receive only GET, `Accept: */*`, identity encoding, VERA user-agent and, for a URL with user information, Authorization headers; provider credentials and cookies are absent. A device with a self-signed HTTPS certificate fails TLS verification.

A download detected or named as a PDF requires a PDF signature and worker validation. Transfer has at most five redirects, the approved size (default 100 MiB, range 10–1000 MiB, REQ-FUNC-8a1eea8b) and the configured Download time limit (default 120 s). The PDF validator uses the Document extraction time limit as its base (REQ-FUNC-aa35b135). Connector and body waits are cancellable, including late-response cleanup. Invalid, oversized, failed or revoked attempts publish nothing.

Read-only and per-workbench exclusions hide the tool. Ask and protected Auto-edit require source/destination/budget approval before network; Bypass uses the existing approval gate. A mode change revokes captured Bypass execution authority. Global Web access disable/reconfiguration cancels pending transfers, while saved PDFs remain readable offline.

Publication exclusively writes and fsyncs a UUID staging directory, verifies ordinary managed parents and live authority, then renames and checks authority again. Failed acceptance removes only the exact owned unpublished files/directory. Linked parents/files, malformed IDs/names, identity mismatches and changed hashes are rejected. Metadata and PDF reads use bounded asynchronous I/O with file identity checks. No overwrite or user docs folder creation; .vera remains excluded from ingest.

## Key behaviors

The successful transcript tool shows a compact localized saved status and an Open PDF card with name/source/date. Technical result JSON stays expandable. Completed download approval details collapse to their decision. The right panel's Artifacts tab of every session of the workbench lists the same local history under Downloaded files, below the session artifacts; the Files tab does not. Downloads open in a document tab of the chat area. en/ro/de/fr translations cover new UI and tool descriptions. Host disclosure drops records that fail the download schema while preserving binary PDFs through the existing viewer boundary.

## Files

- shared/src/{downloads,ipc,tools,events,session-state}.ts: metadata/IPC/catalog/approval contracts.
- core/src/web/{download-transfer,downloads,configured-provider,provider}.ts: wire/storage/authorization/URL syntax checks.
- core/src/tools/{web-download,registry,context,changes}.ts, sessions/service.ts, agent/approvals.ts: prepared permission and session lifetime.
- desktop main/{index,sessions,document-viewer,download-transfer}.ts and cli/{run,approval-prompt}.ts: host composition, Chromium HTTPS transfer and disclosure.
- renderer/components/documents/{downloads,viewer-context,pdf-viewer}, session/{transcript,approval-card,artifacts-tab}, workbench-tools and locales: UI.

## Change map

Network/redirect/authentication/deadline changes attach to download-transfer.test.ts, including local-network hosts, Basic authentication per origin, a real loopback server, header/stream caps, noncooperative stalls and redirects; the desktop session to desktop main download-transfer.test.ts. Storage/provenance/cleanup/parser changes attach to downloads.test.ts (real PDF worker, including a URL with user information), permissions/lifetime to sessions/downloads.test.ts, IPC and the download URL schema (user information allowed) to shared/downloads.test.ts and existing preload/router checks. Native pdf-download.spec.ts checks approval, exact bytes, page rendering, centering, translations, no RAG, failure/revocation, restart/offline and stale scopes using a source-host-to-owned-loopback fixture; its network guard rejects all other outbound calls. A separate manual public W3C sample smoke verifies the real HTTPS connector without credentials or LLM spend.
