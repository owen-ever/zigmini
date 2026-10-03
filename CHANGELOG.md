# Changelog

## Unreleased

- Work status observations (agent_start, streaming_state, runtime_not_running, ...) no longer wake main: they count as delivered when recorded and are left out of the unreported updates. Reports, failures and questions still wake main with `zgw.work_update`.
- A work that waits between turns on its sub-tasks (running <-> unknown/runtime_not_running) shows as one "하위 작업 대기" state (`state: "waiting"`, `waitingFor: "children"`); runs shorter than 30 seconds inside that wait are ignored.
- The chat line for a finished main answer now reads "응답 완료" instead of "작업 종료: completed" (other end states keep their status).
- Show work status as six work slots around the Zig hub on the web and in the app. The gateway assigns and keeps the slots (`slots`, `queued` in `workStatus`/`work.status`, settings key `workStatus.slots`), so both clients show the same board. A new work takes the lowest empty slot in start order; when all six are full it waits and the clients show `+N 대기`. Clicking (web) or tapping (app) a finished card clears its slot through `POST /api/work-status/dismiss`; running, waiting and asking works cannot be cleared (409). Hovering (web) or long-pressing (app) a card shows its full name.
- The top card of the work status drawing is now the user's card ("나 / 사용자"); the ZIG hub is the main session and shows its state by motion only (the ring turns while main works and stands still otherwise). Signals: Zig sends a round dot to each running card (turns taken across cards); when main publishes a work's report to the user, a warm diamond travels from that work's card (or from below for a work waiting for a slot) into Zig; when the user sends main a message, a light chevron travels from the user card into Zig. Work status items of kind `work` carry `reported`, the event seq of the latest report main published (status observations excluded). Reduced motion turns the signals off on the web.
- Remove the web's left rail (it held only the "Z" logo) and give its 72px to the sidebar (312px). The work status drawing is about 200px taller; the conversation list keeps at least 140px.
- Simplify updates. Container releases are `dev` `test:all` -> `main` merge -> `./deploy.sh` with no maintenance lease; `deploy.sh` reports when bridge code differs from the running bridge, and `host/omo-bridge/restart.sh` (moved into the repository) applies bridge code and OMO versions, refusing while the gateway is busy unless `--force`.
- Nightly OMO maintenance no longer refuses because retained work sessions are open (each must be idle) or because inbox decisions are unresolved (they persist in SQLite). Transient native reasons are retried until 06:30.
- Remove the unused peer-preserving account cutover path (`/internal/cutover`, `src/cutover.ts`, `host/omo-check/account-cutover*`) and the finished one-off runtime rehearsals.

- Build the gateway OMO as `~/.zigmini-gateway/omo/<version>-zgw` from the untouched stock install plus the repository patches, checked against the patch manifest hashes. `host/omo-check/check.ts` tests and pins that build, so `omo/current` is the only runtime selector; production startup no longer sets `ZGW_OMO_BIN`. The OMO 5.1.10 gateway patches and manifest are now in `host/omo-check/patches`.
- Open gateway OMO sessions with the `full-access` permission preset. OMO 5.1 enforces the session preset, and `read-only` asked for permission on every non-read tool call.

- Verify the gateway-owned OMO 5.1.10 / senpi 2026.10.1-3 compatibility pair with the existing patched unbundled runtime. Gateway startup selects this runtime separately from the user's global CLI; no root npm dependency or gateway release version changes.

- Record native session parking receipts on gateway stdout before main/work dispatch, with bounded source and connection identifiers and hashed session paths. These operational records do not open sessions or change UI delivery.

- Preserve existing native session model, thinking, and auto-compaction controls when a gateway restart or subsequent command reattaches a conversation or work. Fresh sessions still receive gateway defaults, and explicit model selection remains effective.
- Apply saved model defaults through native creation-only options so persisted conversations and works retain their model and thinking after idle eviction. Recovery keeps native's effective auto-compaction setting. Native 5.0.1 does not persist a session-only compaction override, so an override lost during native eviction cannot be restored by the gateway.
- Synchronize the session-controls regression with the native onboarding bootstrap turn instead of racing its delayed provider request in CI.
