# Bug 624: a failed work card stays on the work status board (work 573cc52e)

Follow-up to bug 597 (broken cards stay). Operator instruction, 2026-12-17: "실패도 삭제 안돼게 수정해".

## Cause (confirmed in code)

Bug 597 took only `broken` out of the cards the user can clear. `failed` stayed in the clearable group with `completed` and
`cancelled`:

| Part | Before | After |
| --- | --- | --- |
| Gateway `src/work-status.ts` `dismiss` | cleared `completed`, `failed`, `cancelled` (`FINISHED`) | clears `completed`, `cancelled` (`CLEARABLE`); a failed work answers 409 `failed` |
| Web `web/workstatus.js` | `finished: FINISHED.has(state)` made a failed card a button | `clearable: CLEARABLE.has(state)`; a failed card is `role="img"` with no clear hint |
| Android `AppModel.dismissWorkSlot`, `WorkStatus.kt` | a failed slot was sent to the gateway and drawn faded with "Tap to clear" | a failed slot is not sent and is drawn like a broken one |

The view field `finished` (web) and the function `finished()` (Android) were renamed to `clearable` first, with no behavior
change, because a failed card is finished but no longer clearable.

## How a failed card leaves its slot (confirmed in code, guarded by tests)

A failed work does not move on by itself. The card leaves only when main acts:

1. main's `zgw_work_cancel` or `zgw_work_send` reaches a finished work: the work router does not refuse it (`src/work.ts`
   send and cancel handling, `transmit`).
2. A new instruction sets the work back to `submitted` and clears its status reason (`src/store.ts` `insertWorkCommand`).
3. A cancelled or completed report on that newer command replaces `failed` (`src/store.ts` `recordWorkUpdate`,
   `command.seq > lastTerminal`). A late success on the command that failed does not.

There is no code that deletes a work row. Guards 2 and 3 in `test/unit/work-failed-card.guards.ts` run this path through
the real store and board.

Slot rule kept on purpose: a failed card an older gateway let the user clear does not come back (old failures would fill
the six slots); a work that fails while it waits in the queue still takes the next free slot and shows its failure
(existing queue behavior, guard 4).

## Before and after: unit (`bun test`, clean env)

- `unit/unit-before-fix.txt`: origin/dev 54f267f3 code with the new tests. Guards 1, 2, 4, 5 fail (failed card cleared,
  `Missing expected exception`; web `clearable` true for failed); guard 3 (exit path) passes; `work-status-web.test.ts`
  slot flags fail. 34 pass, 5 fail.
- `unit/unit-after-fix.txt`: same 5 files after the fix: 49 pass, 0 fail. `tsc --noEmit` exit 0.

## Before and after: Android (`./android/build.sh app-test 'dev.zigmini.app.*Test.*Slot*'`, android heavy slot)

- `android/before/`: 5 tests, 2 failed: `AppModelTest` "a failed slot is not cleared (bug 624)" (the app sent the
  dismiss), `WorkStatusScreenTest` "a failed card is not cleared by a tap" (`expected [done] but was [done, failed]`).
  Capture `work-status-mixed-390x844.png` (local only, gitignored): the failed card is faded with "Tap to clear".
- `android/after/`: 5 tests, 0 failed, BUILD SUCCESSFUL. The capture shows the failed card with a red dot, full frame and
  no clear hint; the completed card keeps "Tap to clear".
- `android/after/app-test-after-fix-attempt1-test-bug.txt`: the first after run failed one assertion of the new
  `AppModelTest` case (`expected [done, stopped] but was [done]`). Cause: the test's one canned reply had no cancelled
  slot, and the app applies the reply at once, so the second tap found no slot. The test now answers each dismiss with its
  own board; it still fails on the old code at the failed-slot assertion.

## Before and after: web (isolated test gateway, Aside CLI)

Test gateway: `test/fixtures/failed-card-web-qa.ts` (temp home, own ports, contract engine, fake model; three ended works
in the slots: failed "Release build", completed "Docs translation", cancelled "STT latency check", each ended by a report
through the store). Browser: Aside CLI `aside repl` (rank 1). Each step opened its own tab and closed it (`LEFTOVER 0`).
The first-run tour shade covers the page in a new home, so each step presses the tour's Skip first.

- Before (`web/dom-states.json` `before-*`): the failed card is `role="button"` with "Select to clear"; one mouse click
  removed it (`/api/work-status` slot 0 became `null`). An earlier attempt on another test gateway also cleared it with Enter.
- After (`after-*`): the failed card is `role="img"` with no hint; a mouse click, Enter and Space leave it in place, and
  `/api/work-status` still lists it. `web/curl-after-failed-dismiss.txt`: `POST /api/work-status/dismiss` for the failed
  work answers `HTTP/1.1 409 Conflict {"error":"failed"}`. A click on the completed card removes it as before. At
  390x844 (opened with "Show work status") a tap on the failed card leaves it.
- Captures (local only, gitignored, JPEG data from Aside): `web/shots/before-*.png`, `web/shots/after-*.png`.

## Mutation (local, fresh seeds)

- `mutation/all-candidates-seed733185129.txt`: the bug 624 guards against all 17 code mutants of their regions, 17/17
  killed. The first attempt (`mutation/attempt1-control-failed-no-web-copy.txt`, seed 22302769) failed its unmutated
  control because the mutant copy held only `src/` while the guards import `web/workstatus.js`; the spec now copies `src`
  and `web`. The web line `clearable: CLEARABLE.has(item.state)` yields no mutant (no operator applies); guard 5 checks it.
- `mutation/final-changed-files.txt`: `bun run test:mutation` on the tree merged with origin/dev ea3916b6, selection by
  changed files: 6 files passed, 0 survived (bug 624 guards seed 818258246 14/14, work-broken-card 1300590619 14/14,
  work-model 765562039 24/24, work-heavy-web 1503191989 24/24, web-card-lines 1566070100 16/16, accounts-api 1825895954
  133/0 survived).
- `mutation/android-work-status-kt.txt`: Android mutation tests that mutate `dev.zigmini.app.ui.WorkStatusKt`:
  `WorkStatusLayoutMutationTest` seed 496457171840348 20/20 killed, `HeavySlotMutationTest` seed 496480853616775 8/8
  killed. No Android mutation test mutates `AppModel.kt`.

## Final gates on b0287001 (tree merged with origin/dev ea3916b6)

- `test:all` (`env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all`): exit 0, unit
  shared 421 + alone 5 failed=none, contract shared 151 + alone 3 failed=none, tree clean (`testall-b0287001-summary.txt`).
- `./android/build.sh test` (android heavy slot): BUILD SUCCESSFUL, core 203 tests and app 709 tests, 0 failures.
- `zigmini scan` on the worktree: exit 0, `didScan: true`, total 0, baseline revision 6.
