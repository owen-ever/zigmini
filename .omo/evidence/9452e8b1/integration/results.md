# Checks of the merged tree (work 9452e8b1)

The tree holds bugs 791, 794, 800 and 802 and dev c3ef7cfdb. All heavy commands ran in the heavy slot with a clean environment.

| Check | Result | File |
|---|---|---|
| Typecheck, 5417c8fde | exit 0 | typecheck.txt |
| 68 related unit test files, 5417c8fde | 1395 pass, 0 fail | related.txt |
| bun run test:mutation (the files that watch a changed line), 5417c8fde | 39 of 40 files passed. All 485 mutation tests still find their code (unknown=0). | mutation.txt, mutation/ |
| bun run test:all, ea967d697 | failed: 1 test of 8613 | test-all-1-failed.txt |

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
