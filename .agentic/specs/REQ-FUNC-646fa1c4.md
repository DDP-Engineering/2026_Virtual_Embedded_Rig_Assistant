# International MiniMax M Plan quota

STATED — Gitea #417 fixes `GET https://api.minimax.io/backend/account/token_plan/remains_percent` and Bearer authentication with the saved international M Plan key. Require HTTP success, numeric `base_resp.status_code = 0`, and one `model_remains` row with `model_name = "general"`.

| Window | Used | Status | Reset (Unix milliseconds) |
|---|---|---|---|
| Five-hour | `current_interval_used_percent` | `current_interval_status` | `end_time` |
| Weekly | `current_weekly_used_percent` | `current_weekly_status` | `weekly_end_time` |

STATED — `1` means active, `2` exhausted, `3` no limit. Percentages are percent strings, for example `8%`. Do not infer use or reset values from status, nor exhaustion from use. No-limit windows carry neither use nor reset in IPC. For active/exhausted windows validate percentages in 0–100 and positive safe-integer timestamps representable by Date independently; an unknown status makes the window unavailable. Neither no limit nor unavailable is zero.

INFERRED from the failure and privacy criteria — invalid envelope, ambiguous/absent general pool or a remote error produces a generic retryable failure; field-level unknowns remain unavailable. Redirects are disabled. IPC carries only normalized typed values, never body text or credentials.

UNKNOWN — no authenticated live payload is asserted by this task.
