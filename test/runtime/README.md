# Runtime tests against the production OMO build

These tests start a real bridge and a real native OMO with a fake model. They
are not part of `test:contract` or CI. Run them against the gateway's
production OMO build (`~/.zigmini-gateway/omo/current`, currently
`5.1.10-zgw`; see `host/omo-check/patches/README.md`).

```sh
ZGW_OMO_BIN="$HOME/.zigmini-gateway/omo/current/node_modules/.bin/omo" \
  bun test test/runtime/task7-runtime.test.ts test/runtime/task7-permission.test.ts \
  test/runtime/task7-gateway.test.ts test/runtime/bridge-continuity.test.ts \
  test/runtime/session-continuity-gateway.test.ts test/runtime/session-continuity-protection.test.ts
```

The harness archives owned logs and sessions before it removes temporary test
roots. Check that `pgrep -f zgw-contract-` is empty after a run.

## Status on 2026-10-04 (5.1.10-zgw)

| Test file | Result |
| --- | --- |
| `task7-runtime`, `task7-permission`, `task7-gateway` | pass |
| `bridge-continuity` | pass |
| `session-continuity-protection` | pass |
| `session-continuity-gateway` | 2 pass, 1 fail. "compaction failure and restart" waits for a `compaction-failed` event. OMO 5.1 falls back to deterministic compaction when summarization fails, so that event no longer arrives. The test premise is OMO 5.0.1 behavior. |
| `recovery-receipts` | Operator rehearsal. Needs explicit baseline and evidence roots; it stops at setup without them. |
| `parking-log/rehearsal` | One-off rehearsal for work 09740f57. Its fixture bridge does not start. |
| `continuity-cutover/` | One-off 2026-10-01 migration rehearsal pinned to OMO 5.0.1 and a legacy bridge. Not run. |

The tests cover input identity, cold reopen, concurrent atomic resume, stale
epochs, permission source correlation, dialogs, permission choices and
denial feedback, legacy input preservation, rotation deferral, permission
expiry and re-request, and worker completion through authenticated HTTP and
WebSocket clients. `test/e2e/work-inbox.test.ts` imports the three `task7-*`
files.
