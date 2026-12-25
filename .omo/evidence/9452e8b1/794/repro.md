# Bug 794: reproduction on the unchanged source (98d0431b5)

Command (from the worktree, heavy slot), full output in `red.txt`:

    env -u ZIGMINI_HOME -u ZGW_HOME bun host/heavy-slot.ts run test --clean-env -- bun test ./test/unit/decision-turn-end.test.ts ./test/unit/scratch-794-get.test.ts

Result: `10 pass, 11 fail, Ran 21 tests across 2 files` (17 tests of the new file: 6 pass, 11 fail; 4 scratch tests: they print, they judge nothing).
Rig: real Store, Hub, WorkRouter and DecisionService, joined by the text of onSettled in src/main.ts. Only the engine is fake. The test holds
the session read open, sends the answer, then lets the read finish. No sleeps.

## Failing lines

- main, main-delegated, work: "an answer sent after the turn-end signal waits for its receipt": expected `submitted`, got `needs_review` for every kind.
- main, work: "one turn end judges the answer sent just before it and not the one sent just after": the later one is also `needs_review`.
- main, work: "a late answer ... at the end of the next turn" and "... when the receipt time is over": already `needs_review` after the first turn end.
- main, work: "a recheck sent after the turn-end signal ...": expected `submitted/recheck_requested`, got `needs_review/recheck_incomplete`.

## Claims (line numbers of the unchanged source)

| Claim | State | Proof |
|---|---|---|
| A work's turn end is judged after a session read | confirmed | src/work.ts:1874-1876; reproduced |
| Main's turn end is judged after a read, for a turn no user started also after get_state | confirmed | src/hub.ts:4529, 4543-4544; reproduced ("main", "main-delegated") |
| Every submitted live answer of the scope is judged, whenever it was sent | confirmed | src/decisions.ts:794-796; reproduced |
| The recheck branch has the same gap | confirmed | src/decisions.ts:792-793; reproduced in main and in a work |
| An answer sent before the turn end without a receipt goes into review | confirmed, stays | passes before the change |

## Kinds of cards

| Card | Gap | Proof |
|---|---|---|
| Question, in main and in a work | yes | reproduced |
| select, confirm, input, editor, native permission in a work | yes | reproduced |
| The same dialogs in main, turn started by a user or a work update | no | src/hub.ts:4539 ends them in the same step as the signal; test "a dialog of a turn the user started takes no answer ..." |
| The same dialogs in main, any other turn | yes, during the get_state wait | src/hub.ts:4529 comes before 4539; reproduced ("main-delegated") |
| Required main question (released wait) | not for its answer, yes for its recheck | its answer goes as a follow-up command, and src/decisions.ts:795 judges only `live_response`; the recheck is reproduced |
| Security card, collaboration stage | no | src/decisions.ts:752 skips them |
| Tool purpose | no | src/decisions.ts:752-753 skips it; the answer closes the card in one transaction, src/store.ts:4827-4846 |
| Scheduled run proposal | no | src/decisions.ts:753 skips it; the answer closes the card in one transaction, src/store.ts:4885-4914 |

## GET /api/decisions/:id (bug 802, fixed in this change)

The scratch test showed that an answer sent while `ports.reconcile` runs is swept into review when that read fails, and not when it succeeds.
The parent then opened bug 802 for it. Reproduction with guards, both ways the read can fail, and the resent stored answers: `../802/repro.md`.

    SCRATCH_GET place=work read=failed answered=needs_review/receipt_unknown told=pending>submitted>needs_review errors=1
    SCRATCH_GET place=work read=ok answered=submitted/null told=pending>submitted errors=0
    SCRATCH_GET place=main read=failed answered=needs_review/receipt_unknown told=pending>submitted>needs_review errors=1
    SCRATCH_GET place=main read=ok answered=submitted/null told=pending>submitted errors=0
