# Task10 Android live lane - done claim

## Outcome

PASS for the assigned Android lane. `./android/build.sh test-live` now uses task-owned ephemeral ports, FIFO readiness, bounded waits, an isolated HOME/auth/DB/session tree, the approved OMO candidate, and explicit teardown acknowledgement. It executes the shipped `GatewayApi` and `GatewaySocket`; supplied live env runs one JUnit test containing seven scenarios with zero skips.

No product Kotlin, web, server, shared peer fixture, version, deployment, or global setting was changed.

## Changed files

- `android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt`
- `android/build.sh` (`test-live` preparation only, plus passing its test-owned env)
- `test/fixtures/android-inbox-live.ts`
- Evidence under `.omo/evidence/work-routing-confirmation-inbox/task-10/android-live/`

## Exact commands and results

1. `ZGW_TEST_EVIDENCE_DIR="$PWD/.omo/evidence/work-routing-confirmation-inbox/task-10/android-live" ./android/build.sh test-live`
   - Exit 0.
   - JUnit: 1 test, 0 skipped, 0 failures, 0 errors.
   - Internal scenario count: 7 executed, 0 skipped.
   - Log: `android-live.log`; retained XML: `junit-live.xml`.
2. `./android/build.sh test`
   - Exit 0 after correcting the live-only environment gate.
   - 37 passed, 1 explicitly skipped live-only test, 0 failures.
   - Log: `core-regression.log`.
   - An earlier regression attempt failed because the test required live env during class construction; that harness-only defect was corrected before these final results. It is not represented as a passing run.
3. `bun run typecheck`
   - Exit 0 (`tsc --noEmit`).
4. `bash -n android/build.sh`
   - Exit 0.
5. Dedicated LSP diagnostics
   - Unavailable: the diagnostics interface could not find `typescript-language-server` or `kotlin-lsp`. No host/global installation was made. Repository `tsc --noEmit` and containerized Kotlin compilation passed.
6. Owned-resource verification
   - Exit 0; final fixture archive ID `5qSh3e` and prior retained run IDs have no live process/root, and no `zigmini-android-toolchain` container remains.

## HTTP and WebSocket assertions executed

- LAN auth: memo before pairing is 401; device request is 200/pending with a four-digit code and credential; trusted approval changes LAN status to approved.
- Inbox: app LAN HTTP and trusted web HTTP return the same three seeded IDs. Global counters are unresolved=3 and required=3. `limit=1` has a cursor and the next page contains a different decision.
- Chat/memo regression: actual WS history, `message.user`, missing-action error, HTTP memo write/read, and WS `memo.updated`.
- CAS: Android POST accepts expected revision and submission ID. An identical retry returns the same submission. A trusted HTTP POST with a different submission against the old revision returns Kotlin `Conflict` (HTTP 409 mapping) with the latest accepted submission. The already-subscribed socket sees `decision.updated` and native command receipt changes status to delivered.
- Logical command count: retained final native JSONL contains exactly one `ZGW_DECISION_COMMAND` with operation `answer` for the accepted submission. See `event-order.json`.
- Expired permission: request contains mode `request_permission` and no response/old approval. A distinct native `zgw.native_permission_asked` event and fresh pending permission decision appear. The old answer remains null/submitted and is not marked superseded merely on ACK.
- Restart: listener exists before trigger; it observes CLOSED, OPEN, then `state.snapshot`. HTTP still lists the durable old and fresh permission decisions.
- Revocation: trusted DELETE succeeds; active app socket reaches UNAUTHORIZED; LAN status becomes none.

## Seed/native truth boundary

- `seed-inbox.ts` creates the three list/paging records only in a new temporary DB before gateway startup. Their initial existence is seed-only display evidence, not proof that OMO received them.
- The expired ordinary answer is stronger: after the Android POST, the final native transcript contains exactly one answer command and the fake model's actual native response. This proves native admission/receipt, not independent quality of downstream work.
- The expired permission path creates a real, distinct native permission request. The retained transcript later records a system reject during restart/teardown. That is **not** claimed as user approval, successful permission receipt, delivered work, or executed write. No successful receipt was faked.

## Coverage limit / parent combination

This lane does not own or claim the peer's ten-worker latch/admission, main responsiveness, ACK/host-interruption, or actual worker report scenarios in `test/e2e/work-inbox.test.ts`. The parent must combine this Android evidence with the native peer's evidence for full Task10. The Android lane did not edit `test/e2e/work-inbox.test.ts`, `test/contract/harness.ts`, or `test/fixtures/fake-model.ts`.

## Cleanup

The fixture closes the gateway, RPC observer links, OMO sessions/bridge/fake model, test control server, and disposable roots. The shell waits for `CLEANED {"ok":true}`, waits for the fixture PID, closes the FIFO, removes its shell temp root, and propagates test or cleanup failure. Peer and production processes were not touched.
