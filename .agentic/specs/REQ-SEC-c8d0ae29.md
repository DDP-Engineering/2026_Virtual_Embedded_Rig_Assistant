# Curated provider routing and credentials

A curated connection carries the preset and binding IDs and a canonical HTTPS base URL.
The registry owns that base and the independent catalog URL or manual strategy. Main
matches the selected binding and exact base before saving or reading a saved key.
Changing a binding requires a fresh connection. Its reference remains custom:<slug>/<model>,
and the connection's generated slug persists across edits. The model suffix preserves
the complete ID, including slashes.

The credential slot uses the slug and a digest over the preset ID, binding ID, protocol,
authentication and the registered routes. The credential file owns values and projects only
bounded metadata to Settings. For an authenticated call the gateway resolves an exact route
and a connection-scoped key, then applies that key only to that request. The Chat Completions
adapter accepts POST at the exact bound inference path. Catalog lookup sends GET to its
independently registered URL and accepts a saved ID only for the requested preset and binding.
Catalog lookup may instead take an explicitly entered draft key. Fetch refuses redirects.

Discovery returns discovered model IDs, a manual-entry reason, or a structured failure.
Catalog data is bounded and validated. Inference diagnostics and stream output pass as the
provider sent them, and tool calls keep their existing execution semantics. (The known-secret ID
check, output scrubbing and the request-key tool-call refusal were removed 2026-12-20, TASK-8f46140f.)
