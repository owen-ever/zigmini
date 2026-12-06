# Round 2: revise your bug 555/556 fix (zigmini-gateway)

Same worktree, same hard rules as round 1 (edit only `src/`, no test edits, no state-changing git, nothing outside the worktree, only the unit test command and `./node_modules/.bin/tsc --noEmit`). Your round 1 diff is still in the worktree (`git diff -- src`). Revise it; do not start over unless that is simpler.

The reviewer accepted the queue part of defect 1 (only `claimDispatch()` consumes a run, bounded backoff, prompt delivery on a fresh `observe()`). Three problems remain.

## Problem A (defect 2, correctness gap): a Stop after the reconnect but before `recoverConversation()` starts is lost for a failure the gateway has not seen yet

Your `mainStoppedBeforeRecovery` is set only when `omoStatus !== "ready"`, and `mainStopRevision` is captured at the start of `recoverConversation()` (and of the reconnect read in `recover()`). Take a main run that failed during the engine link outage, so the queue never had its runId. The link comes back (`omoStatus` is "ready"), and the operator sends Stop before `recover()` reaches main's `recoverConversation()`. Then `interrupt("main")` finds no session (`rt.sessionId` is null until `ensureSession`), so no abort reaches the engine; the queue has nothing to cancel; the flag is not set (status is ready); and the revision is captured after the Stop, so it looks unchanged. `recoverConversation()` then reads the failed run and schedules the retry: the stopped session starts again.

## Problem B (duplicate mechanisms for one rule)

Defect 2 is now handled by four overlapping pieces: the queue's `disconnected` map with `cancel(id, runId?)` fallback, `reconnectProviderRetry = false` in `interrupt()`, `mainStoppedBeforeRecovery`, and `mainStopRevision` with checks copied into `recover()` and `recoverConversation()` and a reset at the end of `recover()` and in the pending-user branch. Keep ONE mechanism that covers every case, and remove the others.

Recommended design (use it unless you find a concrete hole in it, and then explain the hole):
- The rule: a main Stop that did not abort a running native turn (`!rt.sessionId || !rt.running` in `interrupt()`, so no Stop reached the engine) marks main as stopped. The mark ends at the next `agent_start` of main (a new turn). While the mark is set, the first provider retry the gateway observes for main is consumed with `providerRetries.cancel("main", retry.runId)` instead of being scheduled, and the mark ends.
- Check the mark in ONE place: `observeMainProviderRetry()`. Every path that can offer a main retry (the `session_lifecycle` frame, the reconnect read in `recover()`, and `recoverConversation()`) already goes through it, so `recover()` and `recoverConversation()` need no copies of the check.
- Then the queue's `disconnected` map, the `runId` fallback in `cancel()` that only served it, `mainStopRevision`, the end-of-`recover()` reset and the pending-user reset are no longer needed. Remove them. Keep `cancel(id, runId?)` only if `observeMainProviderRetry()` needs it for the explicit runId.
- A Stop that aborted a running turn needs no mark: the engine records `lastStop`, and `providerRetry()` already refuses such a lifecycle.
- Note: a test now in `test/unit/provider-retry.guards.ts` named "(bug 556) a Stop while the engine is disconnected uses up the run that was pending, not a later one" asserts the queue-level `disconnected` behavior. If you remove that map, that guard will fail; that is expected, the reviewer will remove or replace that guard. Say clearly in your reply whether you removed the map.

## Problem C (duplicate logic in `src/work.ts`)

`workEndedForProviderRetry()` repeats the "latest non-merge-notice command" query and the terminal-status check of `workAllowsProviderRetry()`. Fold them into one function (for example one that returns "allowed" | "held" | "ended") so the rule lives in one place, and use it from `observeProviderRetry()`, `mayRetryProvider()` and `retryProvider()`.

## New end-to-end tests you can read (you cannot run them)

`test/contract/provider-retry-resume-native.test.ts` now also has:
- "bug 556: a main Stop sent during an outage cancels a failure the gateway first sees after the reconnect" (the gateway sees none of the native frames during the outage; Stop while disconnected; the run fails during the outage; reconnect).
- "bug 556: a main Stop sent while the reconnect reads the unseen failure cancels its retry" (same, but the Stop arrives while the first `get_state` after the reconnect is held).
Both expect no provider request after the deadline. The other cases are unchanged, and all of them must keep passing.

## What to return

1. What you changed in this round, per problem (A, B, C), with file:line.
2. Confirm which of the round 1 pieces you removed.
3. The output summary of the unit test command (one guard named above may fail if you removed the queue map; report it) and `tsc --noEmit`.
4. Anything you are unsure about.
