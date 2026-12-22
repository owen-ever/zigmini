# Real-engine reproductions of bugs 669, 670 and 673 (work 29415ff1, lane b)

Base: branch `test/stall-watch-realengine-b-29415ff1` at `4e9304c32` (the base code, with the bugs).

## Files

| File | State | What it is |
|---|---|---|
| `test/contract/work-watch-retest-b.contract.test.ts` | uncommitted, for the parent to copy | 4 scenarios on the real gateway (`src/main.ts`), the real bridge and the real engine |
| `test/fixtures/work-watch-retest-b-model.ts` | uncommitted, for the parent to copy | scripted model (`modelFixture`); gate control copied from `test/fixtures/fake-model.ts` |
| `real-engine-b-before-fix.txt` | committed | output of the final file on the base code |
| `real-engine-b-probe-run2.txt` | committed | an earlier run, kept as evidence for the two variants the real engine does not produce (see 669) |

No gateway entry of my own was needed. 673 N uses `test/fixtures/watch-short-gateway.ts` for `slotGraceMs`. `test/fixtures/inbox-server.ts` and `test/fixtures/fake-model.ts` are unchanged.

## Engine

- Version that ran: build `5.1.79-zgw.21` (`omo --version`: omo 5.1.79, senpi 2026.11.18-3). The test prints it in its first line (`[engine] ...`).
- How it is selected (confirmed, code): `omoUnderTest()` (`test/fixtures/contract-engine.ts:122`) gives `ZGW_OMO_BIN` when it is set. Otherwise it gives the built contract engine in the user cache folder, keyed by `src/engine/compat.json` (`omo: 5.1.79`) and the patch manifest revision (`contract-engine.ts:110-119`). The heavy `--clean-env` run does not set `ZGW_OMO_BIN`. The bridge gets the same binary (`test/contract/harness.ts:437`, `:446`). Nothing under `~/.zigmini/omo` was used or changed.

## How each scenario fails on the base code

Run: `bun run heavy test --clean-env -- perl -e 'alarm shift; exec @ARGV' 1500 bun test test/contract/work-watch-retest-b.contract.test.ts`. Result: 1 pass (the control) and 3 fail, all for their bug reasons, in 171 s. Typecheck: `bun run heavy test --clean-env -- bunx tsc --noEmit` exits 0.

### Bug 669

Thresholds: unresponsive 4 s, broken after 3 s, status request 8 s, request response 5 s (15 s in A1).

Sequence: the work's first model call is held. It becomes broken with `no_activity`, which brings alert `watch:broken:<work>:1` and card 1. The operator answers "Keep waiting" and main receives the answer. The work's model replies and the turn ends with no report. The watcher's status request starts a turn of the work, and that turn also ends with no report.

| Scenario | Asserts | Base code |
|---|---|---|
| `669 A0 control` | an alert `watch:broken:<work>:2` and a new open card `2:pending/status_request_unanswered` | **pass** (alert `:2` and card 2 came) |
| `669 A1` | the same, with a gateway restart after the work's turn on the status request and before the verdict | **fail**: `Expected to contain: "watch:broken:<work>:2"`. Received only `watch:broken:<work>:1` and two `reconcile_confirm_no_report` alerts. Open cards: `[]` |

Cause (confirmed by this run against the code): after the restart, the new connection has no `lastStepAt` (`src/work-watch.ts:811`, `:820`), and the work has no report. So `alive()` (`:1270`) is false, `covers()` (`:1221`) is true, and `breakage()` (`:1211`) keys the verdict on command 1, whose alert already exists.

**Differences from the bug note (found with the real engine):**

1. **The reconnect must come after the status-request turn.** On the real engine the status request starts a turn of the work, and its `agent_start` and `message_*` events are run steps (`RUN_STEPS`, `src/work-watch.ts:378`, `:839`). They count as life after the answer. When the reconnect comes before the status request, as in the note ("125분에 엔진이 다시 연결됩니다", then the request), the base code sends alert `:2` and the new card. `real-engine-b-probe-run2.txt`, `[669 A1]` restarts at +7870 ms, the request follows, and the test passes. The hunt's A1 received the status request without a turn, which the real engine does not do. So the real trigger is a reconnect between the work's turn on the status request and the broken verdict (`reportResponseMs`, 10 minutes by default). I suggest the parent updates the 669 reproduction text in this way.
2. **A3 (main gets the answer late) is not reproducible.** I tried holding main's model call (the alert turn) while the operator answered. The gateway sends the decision command as a `steer` prompt (`src/hub.ts:3501`) and records main's receipt as soon as the engine accepts that prompt (`src/hub.ts:3570-3578` `ackMainInput`). The card's `updatedAt` therefore moves at once, before the work runs. Evidence: `real-engine-b-probe-run2.txt`, `[669 A3]` fails its precondition `main has not received the answer while its turn is held` (status `delivered` about 100 ms after the answer). I did not find another real path that delays the receipt past the work's steps. A rotation in progress (`src/hub.ts` `if (rt.rotating) return`) is an unexplored candidate. I did not try it, and it is estimated only. The A3 scenario was removed from the file.

Also observed (fact, not judged): in A0, with no restart, two `reconcile_confirm_no_report` alerts reach main, one after each silent stop.

### Bug 670

Thresholds: status request and response 60 s (kept out of the way).

| Scenario | Asserts | Base code |
|---|---|---|
| `670` | the open `work_broken` card closes as `work_broken_recovered` after the restart | **fail**: `Expected ["closed","work_broken_recovered"]`, received `["pending","report_only"]` |

Sequence (all real engine paths): the work reports `waiting` and starts a background shell command (`bash` with `run_in_background`, through the engine's `eval` tool when `bash` is not offered directly). Its next model call gets HTTP 400 `fixture-no-retry: ...`, which the engine does not retry. The work becomes broken with `model_error` and gets card 1 and its alert. The gateway then stops. The test creates the flag file, the background command ends, the engine wakes the work (`custom:engine-turn-start`) and the model replies normally. The gateway starts again. The verdict becomes `waiting` (`Report: Waiting for the background command`), but the card stays open.

Cause (confirmed): `entriesRead()` (`src/work-watch.ts:886`) ends the kept error but leaves no evidence of life. `recovered()` (`:1255`) looks only at `alive()` (`:1270`).

### Bug 673

| Scenario | Asserts | Base code |
|---|---|---|
| `673 N` | the parent is broken within `unresponsiveMs + brokenAfterMs` (5 s + 5 s, plus a 6 s tolerance) of its own last event, while its child's slot runs repeat | **fail**: `Expected: <= 16000, Received: 70813` |

Sequence: the parent's model call is held, so its turn runs with no events. The test writes heavy slot records of a child, as `host/heavy-slot.ts` writes them (`test-1/` with `pid`, `info.json` with `root` = the parent's session id, and `run.json`, followed by an end record). Each run lasts 4 s, for 15 runs over 60 s, into `<isolated home>/heavy-slots`. The card shows the child's runs as the parent's (precondition holds). Observed times after the parent's last event: unresponsive at 65.7 s, broken alert at 70.8 s. The expected times are about 5 s and 10 s. Cause (confirmed): `heavyEnd()` (`src/work-watch.ts:430`) and the running slot's `until` both move `quietFrom` and `unresponsiveAt` (`:599`, `:606`) without telling the parent's runs from the child's.

**673 (1), hunt-table G, is not reproducible with the real engine.** The case needs the engine's wait to end with no session record. I tried a background shell command, the engine wait the 670 scenario uses. When it ended, the engine wrote `custom:engine-turn-start` and started a model turn. The session lines after the error in `real-engine-b-before-fix.txt`, `[670]`, show `custom:engine-turn-start`, then `custom_message`, then `message:assistant`. Both kinds are activity for the watcher (`src/engine/session-activity.ts:22` and `message`), so the record time moves with every end of the wait and the stall window starts again from a real record. A child task (senpi-task) wait is estimated, not tested, to behave the same way: its completion is delivered to the parent and wakes it. No synthetic engine frames were used. The case stays a design gap that only the fake-engine hunt shows.

## Cleanup

Every server came from `startInboxServer`, whose `stop()` throws if its temp root survives. No run reported a retained root. The heavy-slot records of 673 N live under that root. The scratch logs `/tmp/retest-b-*.log` were removed. No production gateway, DB or `~/.zigmini` file was touched.
