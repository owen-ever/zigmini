# Changelog

## Unreleased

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
