# Checks of the merged tree (work 9452e8b1)

The tree holds bugs 791, 794, 800 and 802 and dev c3ef7cfdb. All heavy commands ran in the heavy slot with a clean environment.

| Check | Result | File |
|---|---|---|
| Typecheck, 5417c8fde | exit 0 | typecheck.txt |
| 68 related unit test files, 5417c8fde | 1395 pass, 0 fail | related.txt |
| bun run test:mutation (the files that watch a changed line), 5417c8fde | 39 of 40 files passed. All 485 mutation tests still find their code (unknown=0). | mutation.txt, mutation/ |
| bun run test:all, ea967d697 | failed: 1 test of 8613. The run ends after the unit tests then, so the contract tests did not run. | test-all-1-failed.txt |
| bun run test:all, 42d3807ca | passed: exit 0, tree check clean, no new entry in the top folder of ~/.zigmini | test-all-2.txt |
| bun run test:mutation, 42d3807ca, new seeds | 40 of 41 files passed, all 485 mutation tests find their code | mutation-2.txt, mutation-2/ |
| The tests that read what changed after 42d3807ca (one test file, notes, CHANGELOG, evidence), 179e0a4e5 | 535 pass, 0 fail in 17 files. zigmini merge-check gave exit 1 for the test file. The instruction of this work is to run only the affected tests when no code of the program changed after the full run. | affected-tests.txt |
| work-recovery, every mutant, with its region put back and one more guard | seed 1297529365, killed 71/71; typecheck exit 0; 45 unit tests pass | work-recovery-all-mutants-after.txt |

## What the full run found: a read that grows

"the inbox refreshes: 3415 -> 4855 steps" (guard of bugs 445 and 702). Confirmed: the fix of bug 794 caused it. The same test passes with
src/decisions.ts of dev and fails with ours, with the same numbers. To find when a card's answer last went out, every refresh read all
decision.rebound events of the conversation. Fix: the index decision_sent, and one lookup by the card (Store.lastDecisionSend).
After it: 270 pass, 0 fail in 11 files, that guard included; typecheck exit 0 (read-cost-fix.txt).

A cheaper way was looked at and not taken: to look only for cards with the reason reissue_resend. The deadline of the question can
pass after the answer went out again; setDecisionBinding then writes "timeout" over that reason, and the old time would count again.

The index is built once, at the first start after the update. Measured with index-time.ts: 41 ms for 250,000 events (205 MB), 158 ms for
1,000,000 events (821 MB), and less than 0.1 ms at each later start. The file was still in the memory of the Mac; a cold disk was not measured.

## The mutant that survived

test/mutation/git-guard-recheck.test.ts, seed 48320298: a line of DecisionService.release that this work did not change. All 124 mutants of
that suite were then run on both trees (guard-591-all-mutants-before.txt): 7 survived with the code of dev, so the gap is older than this
work. Each one changes behavior, so none went on the EQUIVALENT list. Four guards were added.
With them: seed 947841982, killed 124/124 (guard-591-all-mutants-after.txt).

## The region that had moved (bug 817)

test/mutation/work-recovery.test.ts, seed 1060559624, let two mutants of src/work.ts line 1224 live. That line belongs to bug 768 and has its own
guards (work-ended-hold). The region was meant for the recovery after a reconnect (line 1939). It is found by a text, and commit 4ef5c7ca6 put the
same text earlier in the file. Put back, the 71 mutants of the suite showed one real gap (work-recovery-all-mutants-before.txt, killed 70/71): nothing
checked that a recovery whose connection was replaced while it read its last work does not mark the works as back. The code was right. The
guard "a recovery whose connection was replaced touches nothing of the new one" now covers it.
Other texts that are found twice: anchors-found-twice.txt.
