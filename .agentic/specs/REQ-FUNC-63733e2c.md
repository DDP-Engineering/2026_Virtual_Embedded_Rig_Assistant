# Steering during a session turn

Queued text joins the next model call and shows a pending transcript marker.

Contract: Existing session.send returns the active turnId and a new messageId for a durable message.queued {messageId,text,images?,timestamp} event. Admission returns INVALID for a message with blank text and zero images; read-only workbench as DENIED; stopping/finishing/failed/deleting/closing turns and pending approval as BUSY. Model changes remain idle-only. Queue events are durable before publication; provider messages remain separate until admission.

INFERRED recovery: Undelivered messages stay pending in event-backed transcript after a context limit or process restart, and join the next normal request. A stop or a turn ending in error withdraws the user's undelivered messages with one message.withdrawn event; a parent agent's undelivered instructions stay pending. Recovered instructions precede the newly submitted idle instruction in the provider view. Accepted event records and full stored pi messages remain intact; no automatic new turn is started at stop/limit.

Request boundary: Runtime snapshots the durable FIFO queue at the next normal request, after all source-order tool results exist. It captures the original turn history boundary; all current instructions and steering stay outside historical compaction. Messages arriving while the historical-summary passes await are appended to the prospective normal view, then pass the mandatory current model capabilities/output reserve/safety margin check. Images are budgeted in the projected provider request shape before queue admission. These arrivals start no further summary pass. If the final view cannot fit, no normal dispatch or delivered transition occurs and queued messages remain pending.

For a fitting request, runtime appends admitted user messages to its full transcript and emits one message.delivered {messageIds} batch. SessionService atomically synchronizes full messages and records that delivery before host gateway dispatch can pass its persistence barrier. This marks admission to the bounded request; it does not promise provider success. Messages arriving after request preparation remain queued for the following request. Normal assistant completion continues the same turn if messages arrived while streaming; abort and limits preserve their existing terminal outcomes.

Projection: Pending, timestamp and image paths are optional user fields. message.queued adds one user item; message.delivered clears pending idempotently on listed IDs. message.withdrawn removes the listed items. A limit and recovery retain undelivered markers. en/ro/de/fr localize the visible status. Existing strict IPC/session subscription transport and authorization carry the new event variants without a new channel.

Verification: integration/tool-order, runtime summary/budget/recovery (agent/steering.test.ts, sessions/service.test.ts), shared projection, renderer and native E2E scenarios.
