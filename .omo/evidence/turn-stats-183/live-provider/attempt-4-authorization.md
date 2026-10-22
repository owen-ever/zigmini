# One additional subscription attempt

On October 22, 2026 KST, the required confirmation
`tps_extra_live_attempt` returned `1회 추가 실행 (Recommended)`.

The question explicitly stated that all three original reservations were used,
and that attempt 3 reported 644 output tokens against the 512-token bound.
The user authorized exactly one additional isolated subscription call:

- Immutable candidate `5.1.35-zgw.8`.
- One SDK query, one SDK turn, no tools, no fallback or retry.
- 120-second request deadline; requested and accepted output bound 512 tokens.
- Explicit SDK thinking disabled, already implemented and tested offline.
- Stop after attempt 4, whether it succeeds or fails. No fifth attempt is allowed.
- Keep attempts 1-3 and their failure evidence unchanged.

Only the probe's accepted reservation range and recorded maximum change from
three to four. Exclusive receipt creation still prevents reuse. Existing native
authentication remains read-only and memory-backed; there is no login or token
change. The thinking option gap is not a proven explanation of the old 644-token
usage, and the new call must satisfy the original output acceptance assertion.
