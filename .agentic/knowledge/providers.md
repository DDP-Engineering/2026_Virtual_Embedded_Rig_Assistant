# Credentials and provider settings

## Routing

Select for credentials.json, CredentialStore, safeStorage, the unencrypted-storage notice, diagnostics secret values,
providers.list/save/remove and Settings Providers. Connection tests route to [LLM gateway](llm-gateway.md). Start with main credentials.ts and
provider-settings.ts under `05_Software/src/apps/desktop/src`. Configuration schemas live in shared providers.ts.
[Application data](app-data.md) owns settings validation/atomic ports; [IPC boundary](ipc-boundary.md)
owns sender/schema transport; [renderer foundation](renderer-foundation.md) owns shell/accessibility.
[LLM gateway](llm-gateway.md) owns model requests, capabilities and connection tests. Desktop and profile-backed terminal chat share the same ChatgptAuth instance and credentials. A terminal sign-in uses secure storage when available and saves unencrypted when it is not. The terminal-providers adapter binds manual redirects and cancellation to the owner of the login attempt. Its profile actions route provider edits to ProviderSettings and discovery and connection tests to ProviderGateway. Keys and manual codes use hidden input. A browser callback can still complete while the manual fallback is visible. The host writes a first session model only after success. ProviderSettings checks terminal endpoint changes in its write queue to prevent a stale editor from reusing a key for another URL. ChatgptAuth owns the Desktop OAuth lifecycle; token refresh writes through the same credential file.

## Purpose and boundaries

Desktop main owns all stored credential values, safeStorage and provider operations. Core exposes
the structural pi-ai 1.10.0 port and `credentialSecretValues` (diagnostics/sanitize.ts). Shared owns non-secret configurations and
strict public projections. Renderer holds a password draft until save/cancel and reads metadata through Query.

## Public interface

- Shared provider-presets.ts supplies the Provider dropdown choices and curated service and endpoint
  definitions. A saved curated connection keeps its preset and binding, reserves a fresh model-reference
  slug, and gives the key a separate route-scoped slot. OpenCode Console and OpenCode Go are
  separate presets. A Console workspace key can be saved in both if the workspace has both
  billing entitlements. QwenCloud Standard and Token Plan use separate international routes,
  store their keys separately, and accept explicit model IDs. DeepSeek, Moonshot AI and Kimi
  For Coding have separate fixed routes and key slots. A curated connection may store `modelLimits`, the context
  and output limits of single models. The first two support catalog discovery.
  Kimi For Coding uses explicit model entry and the Kimi Code Console key. International MiniMax API
  and M Plan use separate keys on one Messages base. VERA validates the documented MiniMax key class
  before saving or inference. Z.AI API and GLM Coding Plan use separate
  keys and Chat Completions routes. Their bindings offer explicit model selection and documented profiles.
- Alibaba Cloud Model Studio and Coding Plan are distinct from QwenCloud Standard and Token Plan.
  Model Studio derives the host from a valid console workspace ID and one of six regional bindings.
  Alibaba Coding Plan has a fixed Singapore binding. Xiaomi MiMo has a global API binding and
  separate China, Singapore and Europe Token Plan bindings. Main checks documented key classes.
  Editing and saved-key discovery preserve the region and workspace as well as the plan.
- Fireworks AI, Together AI, Groq and Cerebras are separately bound API-key presets. Each
  accepts a full manual model ID and has its own registered catalog and inference routes.
  Hosted connection tests exercise the saved model and report the observed steps. Persistent
  model capability metadata comes from catalog attributes and documented exact IDs.
- Hugging Face Inference Providers, NVIDIA NIM and Vercel AI Gateway have separate fixed
  bearer-key bindings. The Settings editor accepts complete model IDs including a manually
  chosen Hugging Face route suffix or gated model. Discovery does not change the saved ID.
- providers.presets.discover accepts a preset/binding, optional local draft key and optional matching
  saved connection. It returns discovered IDs and available catalog profiles, a manual-entry outcome or
  a structured failure. The key
  stays in main or the editor draft. Editing keeps the saved service binding immutable.
- ChatgptAuth login/cancel/status/logout owns one ten-minute OAuth attempt, prompt identity and callback/manual cleanup. Login uses VERA and the installationId; success selects a subscription only when the serialized current app default is null. Cancellation drains the underlying OAuth method and releases its callback port before another attempt. Stale browser failures/prompts are ignored. Logout drains pending login, removes chatgpt and clears only subscription defaults.
- providers.chatgpt.login accepts {} (start) or manualCode/promptId; status projects connected, ISO expiry, idle/pending/manual/error and stable localized errors. Busy1455 names the Codex CLI. The Sign in click authorizes the pinned OpenAI auth page through validated app.openExternal; the auth URL stays in main.
- Weak-storage login asks nothing: tokens go to credentials.json marked unprotected, and token refresh writes there too (REQ-SEC-2361cc1e). Renderer uses imperative invoke for redirect drafts and clears them on submission, cancellation, callback and unmount; Query holds metadata only.

- CredentialStore read/list/modify/delete accepts optional AbortSignal. modify callback undefined
  preserves the credential and callback rejection propagates unchanged; mutations and delete share a global store mutex.
- CredentialFile load/read/list/modify/delete/checkpoint/close supplies schema1 encrypted base64 records and
  secretValues() for the diagnostics sanitizer. storage returns encrypted/unprotected/null; secureStorage identifies
  an available non-basic_text backend. Main starts load() at app ready beside the settings load; a load whose file read fails
  rejects that read/list/modify without rewriting the file, and the next call reads the file again; close() still resolves so shutdown
  goes on to settings and logs. A damaged file does not fail the load (see Invariants). Without OS encryption a write is saved as an unprotected entry, with no storage choice (REQ-SEC-47e726a7). Main-only checkpoint returns an undo operation that restores the exact encoded entry, value and location without re-encryption.
- ProviderSettings list/save/remove/enableModels/recordToolSupport/close serializes provider edits and supplies configured/hint metadata.
- providers.list({}) returns OpenAI, ChatGPT-subscription ticks and custom configurations and secureStorage. Public schemas
  select known non-secret fields. providers.save returns saved; remove returns{}.
- `providers.minimaxQuota({id, observationId})` reads only a saved international MiniMax M Plan binding and its scoped key.
  Main uses a fixed redirect-free GET, bounds response time and size, serializes reads for each connection, coalescing only the same observation,
  and rechecks the credential scope before publishing only normalized windows or a generic failure. A saved key
  change or connection removal emits `provider.quota.changed` with the connection ID, never with credentials.
- ProviderSettings owns in-memory native OpenAI observations by exact model. Native key saves and
  removal clear every model entry and suspend observation through commit or rollback. The renderer
  reads a normalized snapshot via `providers.openaiRateLimits` (REQ-REL-489a902f).
  Inference does not use this channel.
- Settings > Providers lists each connected provider (the ChatGPT subscription when signed in, OpenAI
  when configured, each custom connection) beside Add provider; the detail panel of the selected one shows its
  name, Edit, Test, Remove and its `providers.models` catalog as checkboxes with a Default radio per ticked model (filter and pager above ten). Ticks and default are a page draft: the header Save sends them in one
  `providers.models.enable {providers:[{id, models|null}], defaultModel?}` write (ids `chatgpt`, `openai`, `custom:<slug>`;
  `null` removes a list; at least one provider or a defaultModel). A defaultModel must name a known provider and,
  when it has a list, a ticked model (else INVALID); unticking the current default without naming another clears it. They are stored as `enabledModels` on `providers.openai`, `providers.chatgpt` and each
  custom entry (unique, whitespace-free, at most 10000); a provider without a list offers its whole catalog. Saving a
  new custom connection or a first OpenAI model stores `[model]`, and a save that names a model sets it as the app
  `defaultModel` when none is set; an edit keeps the list, appends a changed active
  model to an existing list and leaves an absent list absent (REQ-DATA-ccf2e8cb, REQ-FUNC-9e37b9f0).
  `providers.models.enable` maps a failed write to INTERNAL. Add provider opens a modal dialog with one Provider dropdown
  (ChatGPT subscription, OpenAI, LM Studio, Ollama, Other, curated presets) and the provider's editor; the page is
  rendered only while selected (REQ-UX-fe31a037). `useModelCatalog` offers only ticked models in the composer
  picker and the workbench default list (REQ-FUNC-701b5178).
- Settings > Providers stores the Accepts images switch by exact model ID within each custom
  connection. The enabled IDs are saved and returned as imageModels. An absent or empty list leaves
  every model off. After an LM Studio discovery `proposedImageModels` (shared providers.ts) adds the models that LM
  Studio newly reports as accepting images (`capabilities.vision`, kept in the profile as `supportsImages`), in the
  Desktop editor and the terminal editor; a model the connection already knew as such keeps the user's choice, and
  the Desktop editor remembers the choices per address while it is open
  (REQ-FUNC-e361a8ea). LM Studio rediscovery preserves the saved choices by ID. A discovered model without
  saved settings is proposed `proposedContextWindow` (shared providers.ts): its loaded context, else its maximum
  capped at 32,768 (REQ-FUNC-44736978), in the Desktop editor and the terminal editor. The Desktop editor remembers which limits are
  still its proposal and proposes the two limits again on the next Test, keeping temperature and reasoning,
  until the user changes a limit or saves the connection.
- A connection added with the Ollama choice stores `protocol: "ollama"`. For it and for LM Studio, the Desktop
  `ProviderGateway` reads the loaded context in the background when the model is selected or answers
  (`ollama-running.ts` over `/api/ps`; LM Studio discovery) and only ever lowers the saved window
  (REQ-FUNC-09ab55e0). Other custom servers are never asked; vera-cli reads no loaded context.
- Custom and LM Studio editors offer a required Response timeout (s) field, prefilled with the saved value or
  300, and save it as integer responseTimeoutSeconds 10-3600; the schema refuses other values. A configuration
  without the field (CLI, older files) means 300 s in core (REQ-FUNC-f19cac5e, REQ-UX-2ccfac13).
- OpenAI model omission retains it, empty string clears it; credential omission retains, empty clears.
  OpenAI remove clears the key while keeping model configuration; custom remove clears configuration/key. Remove
  also clears an app `defaultModel` that references the removed provider.
- Exact formats, defaults, limits and recovery: [credentials spec](../specs/REQ-SEC-fe4d5c4c.md).

## Invariants

- Electron uses sandbox/CSP/vera://app/preload/import boundaries. Core imports no Electron.
- Each persisted credential is encrypted JSON then base64 when safeStorage is available. Unavailable
  safeStorage saves the credential as plain base64 without asking, and Linux basic_text saves it through safeStorage; both are marked weak and reported as unprotected, because they supply no
  confidentiality. Settings pages show the unencrypted-storage notice then (REQ-UX-99837616).
- credentials.json has schemaVersion 1. At load, a file that is not JSON, has another version or has
  no entries object is copied to `credentials.json.damaged`, logged as `credentials.file.damaged`, and
  the store starts empty so keys can be entered again; the next save replaces the file. A single entry
  that is malformed or cannot be decrypted is skipped (`credentials.entries.skipped`) and the other
  entries stay usable. Failed atomic saves retain source bytes. Accepted queues drain before logs.
- Credential ids: `openai`, `chatgpt`, `custom:<slug>`, `preset:<slug>:<sha256 of preset/binding/protocol/auth/routes>`, `web:<provider>`, `parts:<supplier>`,
  `mqtt:<ref>` and `wokwi:<ref>`.
- `secretValues()` lists every string field of 16 characters or more of the stored credentials for the
  diagnostics sanitizer, except
  the credential type, the public identifier fields `username`, `user` and `id`, and the six published OAuth
  scopes openid/profile/email/offline_access/resource.invoke/chatgpt.tokens.use.direct. Unknown scopes,
  extension metadata and all access/refresh values are listed. Logs, IPC and events carry values as given.
- Public metadata contains no credential value. Keys up to7 Unicode characters have null hints;
  longer keys disclose first3/last4 with at least one hidden character; a hint equal to its key is null.
- Strict provider writes validate unique names/slugs, HTTP(S)/v1 URLs without credentials/query/fragment,
  positive safe integer budgets with max(1024,ceil(context*0.05)) safety margin, and secret-free fields.
- Image-enabled model IDs are bounded, unique and free of whitespace. An explicit empty list clears the choices.
- Provider settings are strict: unknown keys are invalid. Settings failure restores the exact encoded entry and prior credential/location, retaining the previous encrypted/unprotected location across crypto availability changes. Two-file crash atomicity is not claimed.
- UI saves avoid Query mutation caches for key-bearing requests and clear password drafts on success/cancel.
  Without secure storage the page shows a StorageNotice note instead of a storage dialog. Per-endpoint edit/remove/test accessible names include endpoint identity; loading and result states are textual. Controls use en/ro/de/fr and WP04 layouts/focus.

## Change map

| Change | Start | Focused tests |
|---|---|---|
| Crypto/mutex/unprotected storage | main credentials.ts | credentials.test.ts |
| Curated presets and scoped discovery | shared provider-presets.ts, core llm preset-connection.ts | opencode-presets.test.ts; qwencloud-presets.test.ts; tests/e2e/providers-layout.spec.ts |
| CRUD/rollback/hints | main provider-settings.ts | provider-settings.test.ts |
| MiniMax M Plan quota | main minimax-quota.ts and provider-settings.ts | minimax-quota.test.ts; renderer workspace.test.ts |
| Configuration/IPC shape | shared providers.ts/ipc.ts | provider-settings and bridge/router tests |
| Settings format | shared settings.ts; core settings/service.ts | service.test.ts |
| Diagnostics secret values | core diagnostics/sanitize.ts; main credentials.ts | sanitize.test.ts; credentials.test.ts |
| Subscription lifecycle/refresh | main chatgpt-auth; renderer chatgpt | chatgpt-auth.test.ts; chatgpt.test.ts; tests/e2e/chatgpt.spec.ts |
| Masked/localized forms | renderer components/providers.tsx | tests/e2e/providers.spec.ts and mock.spec.ts |
| Per-model image opt-in | renderer components/{provider-image-switch,lmstudio-editor,providers}.tsx | provider-settings.test.ts and tests/e2e/{providers,providers-layout}.spec.ts |

## Key behaviors

- REQ-FUNC-2d36afc2/46e99b33/7da240db — login lifecycle, guarded manual redirect and sign-out.
- REQ-SEC-2361cc1e — OAuth secrets kept in the main credential host, saved unencrypted without a choice on weak storage.
- REQ-UX-a5037b51 — localized subscription controls and composer models.
- REQ-FUNC-fd4f7d07 — ordinary release subscription sessions across application restart and sign-out.

- REQ-SEC-fe4d5c4c — atomic encrypted persistence and pi-ai structural contract.
- REQ-SEC-47e726a7 — save without encryption when the system offers none.
- REQ-UX-99837616 — the unencrypted-storage notice on the settings pages.
- REQ-FUNC-f19cac5e — validated configuration CRUD/defaults and rollback.
- REQ-SEC-0b898261 — public metadata and bounded/short hints.
- REQ-FUNC-6c666347 — validated provider IPC boundary.
- REQ-UX-fb4b9424 — masked localized and accessible provider editor.
- REQ-UX-1eb152b7 and REQ-FUNC-8446181d — localized per-model image opt-in, settings persistence and invalid ID rejection.
- REQ-UX-fe31a037 — provider list with a detail panel and model ticks, header Save/Cancel and the add/edit dialog.
- REQ-DATA-ccf2e8cb and REQ-FUNC-9e37b9f0 — stored ticks per provider; a new connection ticks its chosen model.
- REQ-FUNC-701b5178 — model choices offer only ticked models.

## Files

Paths relative to `05_Software`.

- src/libraries/core/src/ports.ts and diagnostics/sanitize.ts — structural store contract and credential secret values.
- src/libraries/shared/src/{providers,settings,ipc,index}.ts — config formats and transport.
- src/apps/desktop/src/main/{chatgpt-auth,open-external}.ts and tests — main-owned OAuth, token refresh and confirmed external opening.
- src/libraries/shared/src/chatgpt.ts; renderer components/{chatgpt,storage-notice}.tsx and chatgpt.test.ts, storage-notice.test.ts; tests/e2e/chatgpt.spec.ts — strict metadata and native/browser controls.
- src/apps/desktop/src/main/{credentials,provider-settings}.ts — crypto persistence and coordinated operations.
- src/apps/desktop/src/renderer/components/provider-image-switch.tsx — model-specific switch shared by both custom editors.
- src/apps/desktop/src/main/{index,ipc-router,events}.ts — startup/drain, handlers and the settled credential load gate.
- src/apps/desktop/src/renderer/components/{providers,settings}.tsx, provider-models.tsx, provider-preset-selector.tsx, {openai-provider,custom-provider,lmstudio}-editor.tsx, providers.css and providers.test.ts — provider list and detail panel, model ticks and default, add/edit dialog, masked forms and the unencrypted-storage notice.
- src/apps/desktop/src/renderer/components/model-catalog.ts and model-catalog.test.ts — picker catalogs filtered by ticks.
- src/apps/desktop/src/renderer/mocks/mockApi.ts — metadata-only provider fixtures.
- src/apps/desktop/src/renderer/locales/{en,ro,de,fr}.json and styles.css — translations and rem/layout.
- Main credentials/provider-settings tests, core sanitize/settings tests, bridge/router/mock regressions,
  tests/e2e/{providers,mock,shell}.spec.ts — deterministic fictional secrets and native/browser regressions.

Desktop main registers the exact-pinned pi-ai public standalone OAuth entrypoint before composing authentication and gateway services, so login, refresh and token conversion are available in compiled Electron bundles. Core remains platform-independent. Focused native acceptance starts the actual bundled OAuth callback/prompt and cancels without opening a browser or exchanging tokens; scripted persistence and real personal acceptance remain separate.

Exa/Tavily/Brave search access is separate from AI providers: Settings > Web access owns provider-specific access and separate web:<provider> credentials. It reuses CredentialFile encryption and the unencrypted-storage notice, without joining LLM provider/model selection. See [web access](web-search.md).
