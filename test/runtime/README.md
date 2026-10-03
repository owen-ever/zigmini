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
| `session-continuity-gateway` | pass (3/3). The "compaction failure" test now accepts OMO 5.1 behavior: fewer permission prompts during setup, and a deterministic fallback instead of a failed compaction. |
| `recovery-receipts` | Operator rehearsal. Needs explicit baseline and evidence roots; it stops at setup without them. It uses `parking-log/fixture.ts`. |

Removed on 2026-10-04 as finished one-off rehearsals: `parking-log/rehearsal.test.ts`,
the `continuity-cutover/` suite, and the OMO 5.0.1 task7 manifest and patch.
`continuity-cutover/actual_events.ts` and `actual_process.ts` remain only
because `host/omo-check/account-cutover-runtime.ts` imports them.

The tests cover input identity, cold reopen, concurrent atomic resume, stale
epochs, permission source correlation, dialogs, permission choices and
denial feedback, legacy input preservation, rotation deferral, permission
expiry and re-request, and worker completion through authenticated HTTP and
WebSocket clients. `test/e2e/work-inbox.test.ts` imports the three `task7-*`
files.
