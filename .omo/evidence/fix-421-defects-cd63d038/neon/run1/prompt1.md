# Task: fix two defects of the bug 421 provider-retry code (zigmini-gateway)

You work in ONE git worktree: the directory you were given with --add-dir (branch `fix/421-defects-cd63d038`, based on dev `693ebcbe`).
All paths below are relative to that worktree. Fix the ROOT CAUSE of both defects in the product code. A change that only hides the symptom (for example, a test-only branch, a special case for the fixture, a longer timeout, or removing a check) is not accepted.

## Hard rules

1. Edit only product code under `src/` (and `host/omo-bridge/` only if you can show it is needed). Do NOT edit anything under `test/`, and do NOT edit `CHANGELOG.md`, `docs/`, `AGENTS.md`, `package.json`, `bun.lock` or `.omo/`.
2. Do NOT run any git command that changes state: no commit, add, stash, checkout, switch, reset, restore, branch, merge, rebase, push, clean, worktree. Read-only git (status, diff, log, show) is fine.
3. Do NOT create, edit or delete any file outside this worktree.
4. Commands you may run (from the worktree root):
   - `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/provider-retry.test.ts`
   - `./node_modules/.bin/tsc --noEmit`
   Do NOT run contract tests (`test/contract/...`), `bun run test:all`, mutation tests, or start any gateway, bridge or engine. The reviewer runs the contract tests.
5. Keep the existing code style (tabs, short comments that say why, no dead code, no new dependencies).

## Background

Bug 421 added a gateway-side retry: when a provider limit ends a turn with a retry time (`retryAtMs`), the gateway sends one native `zgw.provider_retry` request after that time, for main (`src/hub.ts`) and for work sessions (`src/work.ts`). The shared queue is `ProviderRetryQueue` in `src/engine/provider-retry.ts`. `claimDispatch()` is the point that uses up ("consumes") a failed run: it records the runId in `attempted` right before the native send, so a lost reply or a reconnect can never send the same run twice. That fence must stay.

## Defect 1 (bug 555): an attempt that never reached the native send still uses up the run

Cause (confirmed by code flow and a queue-level reproduction):
- `src/engine/provider-retry.ts:90-95`: the `.finally()` after `deliver(retry)` records `attempted.set(id, retry.runId)` and clears the schedule for EVERY finished attempt, also when `deliver` returned before `claimDispatch` (a `blocked()` condition at the due instant, `src/hub.ts:3329-3336`, or `mayRetryProvider` false in `src/work.ts:1166`) or threw (the `get_state` RPC failed, `src/hub.ts:3338`, `src/work.ts:1168`).
- `:78`: `observe()` then ignores the same runId forever, so the session never resumes.
- `clear()` reports `changed(id, null)`. For a work, `src/work.ts:314` passes that to `onProviderRetry(null)`, the watcher drops `providerRetry`, and `src/work-watch.ts` judges the old provider error as broken ("Retry failed"), so the work card turns broken and an alert goes out.
- The comment at `:66` already says the run must be consumed at the native send, not before. The code does not do that.

Required behavior after your fix:
- Only `claimDispatch()` consumes a run. An attempt that ends before it (returned without claiming, or threw) keeps the offer pending: `at(id)` still returns its `retryAtMs`, and the last `changed()` report for it is that time, not `null`.
- The queue tries the pending offer again by itself, with a bounded delay (no busy loop, no unbounded growth). The contract test waits at most 5 s after the reset time for the one provider request.
- A fresh `observe()` of the same pending offer (same runId, input revision and retry time) after a failed attempt delivers promptly (the unit guard waits at most 2 s).
- Unchanged: a claimed run is never delivered again (also after a reconnect or if `extension_request` itself throws after the claim); `clear()`, `cancel()`, `disconnect()`, a different offer and `agent_start` still stop the pending attempt; `cancel()` still consumes the pending run.

## Defect 2 (bug 556): a Stop sent to main while the engine link is down does not cancel the reconnect retry

Cause (confirmed by code flow and an end-to-end reproduction):
1. Disconnect: `src/hub.ts:1518-1519` sets `reconnectProviderRetry` to true and empties the queue (`disconnect()`); `:1533` sets `rt.sessionId` to null.
2. Stop: `src/main.ts:707-708` -> `hub.admitNative(() => hub.interrupt(conv))` -> `src/hub.ts:2951` `providerRetries.cancel("main")`. The queue is empty, so nothing is recorded (`src/engine/provider-retry.ts:115-118`), and with no session no Stop reaches the engine. Only `src/hub.ts:1595` ever sets `reconnectProviderRetry` back to false.
3. Reconnect: `src/hub.ts:1591-1596` reads `get_state` again. The engine has no `lastStop`, so `idleProviderRetry` returns the same failed run, and it is scheduled and sent.

Required behavior after your fix: once the operator sends Stop for main, the gateway never resumes the failed run that was pending at that moment, even when the Stop arrives while the engine link is down, and even if the engine reports that same failed run again after the reconnect (by the reconnect read in `recover()` or by a later `session_lifecycle` frame). A later, different failed run (new runId) may still be retried. The existing connected-Stop behavior must stay.

## Tests that reproduce the defects (already written, do not edit them)

- `test/unit/provider-retry.guards.ts`: the two new guards made by `unsentAttempt(...)` ("(bug 555) ..."). They run through `test/unit/provider-retry.test.ts`. Before your fix both fail with `null !== 2000` at `equal(queue.at("work"), due)`. Log: `.omo/evidence/fix-421-defects-cd63d038/logs/before-unit.log`.
- `test/contract/provider-retry-resume-native.test.ts`: cases "bug 555: work/main still retries once when its state read fails at the retry time" (fixture makes the first `get_state` at or after the reset throw) and "bug 556: a main Stop sent while the engine is disconnected cancels the reconnect retry" (disconnect -> the real Stop path -> reconnect; expects no provider request after the deadline). Before your fix: both 555 cases time out with no second provider request (the work one also raises a broken alert), and the 556 case sends the retry (`statuses [429,200]`, `retryCalls 1`). Log: `.omo/evidence/fix-421-defects-cd63d038/logs/before-contract.log`. You cannot run these; reason about them from the code.
- The existing bug 421 tests in the same files must keep passing (retry once after the reset, a reconnect at the due read sends exactly one request, Stop while connected cancels, a scheduled retry keeps the work waiting).

## What to return

When you finish, reply with:
1. The root cause of each defect in your own words, with file:line.
2. Every file and function you changed and why (the design you chose for the retry-again delay and for remembering a Stop across a disconnect).
3. The output summary of the unit test command and `tsc --noEmit`.
4. Anything you could not do or are unsure about.
