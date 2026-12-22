# Mutation run before the dev merge (work 29415ff1)

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env --limit 170 -- bun run test:mutation` at c76674105
(branch fix/stall-watch-668-676-29415ff1-r2 = origin/dev cb891beec + the 21 commits of this work), 2026-12-22 15:48 to 16:02 KST.

- MUTATION_SELECT base=cb891beec19e503761b8d9071d322064c675fe31 changed=39 files=372 selected=92 unknown=1 pathOnly=13
- MUTATION_TARGETS_UNKNOWN count=1 files=accounts-api.test.ts
- MUTATION_ANCHORS checked=3397 missing=0 unchecked=46
- Files run: 105; passed 104, failed 1.
- Sampled mutants: 1075 killed of 1076 (files that print killed=x/y).

## The one survivor and its fix

- test/mutation/decision-reconcile.test.ts, seed 139392871: 15/16. Survivor: src/work.ts:1543 equality-flip, `unresolvedWorkDecisions(work.id) === 0` to `!== 0`.
- Cause (confirmed, code): the line is the bug 671 change inside the bug 113 disconnect region. No guard of that file had a work that waits for input, so neither branch of the new condition was observed. Not an equivalent mutant: it brings bug 671 back.
- Fix: a new guard in test/unit/decision-reconcile.guards.ts (bug 671: a disconnect keeps a work that waits for the answer to its open question waiting, and cuts off a running one with an open question). It passes on the fixed code (11 pass, 0 fail) and fails on the src of origin/dev cb891beec, before the 671 fix (the waiting work becomes unknown/omo_disconnected). The first version of the guard set a waiting work without a decision through observeWork, which only takes running or unknown (tsc error TS2345); no store path reaches that state (a question report needs a decision, bug 24), so the second case is now a running work with an open question. bunx tsc --noEmit exits 0 after the change.
- Reruns of that file only, with the final guard (main command 42; the other files passed and were not run again):
  - MUTATION_RESULT seed=139392871 killed=16/16 (the same seed as the failing run; the seed is passed after `--`, since --clean-env drops ZGW_MUTATION_SEED)
  - MUTATION_RESULT seed=718668830 killed=16/16 (new seed)
  - In both runs the equality-flip `=== 0` to `!== 0` of src/work.ts:1543 is killed by the new bug 671 guard.
  - Earlier reruns with the first guard version: seeds 139392871, 162906583, 1389117371, all 16/16 (records kept in mutation/).

## Per file (seed and result as printed)

- test/mutation/accounts-api.test.ts: seed=1223417319 -> seed=1223417319 mutants=133 survived=0
- test/mutation/agent-isolation-f1-rows.test.ts: seed=1244459790 sample=12 candidates=13 excluded=0 -> seed=1244459790 killed=12/12 ms=2232
- test/mutation/agent-isolation-t02.test.ts: seed=1641104906 suite=engine sample=12 candidates=80 excluded=0 -> seed=1641104906 killed=32/32 ms=6917
- test/mutation/agent-isolation-t03.test.ts: seed=1152968404 sample=16 candidates=139 excluded=0 -> seed=1152968404 killed=16/16 ms=2808
- test/mutation/agent-isolation-t10.test.ts: seed=1115970043 sample=24 candidates=58+25 -> seed=1115970043 killed=24/24
- test/mutation/agent-isolation-t16.test.ts: seed=886933293 suite=engine sample=20 candidates=103 excluded=0 -> seed=886933293 killed=33/33 ms=8201
- test/mutation/agent-isolation-t18.test.ts: seed=1948654554 suite=engine sample=12 candidates=25 excluded=4 -> seed=1948654554 killed=36/36 ms=10748
- test/mutation/agent-isolation-t23.test.ts: seed=1589992583 sample=16 candidates=237 excluded=0 -> seed=1589992583 killed=16/16 ms=11874
- test/mutation/agent-isolation-t24.test.ts: seed=1989344983 sample=16 candidates=88 excluded=0 -> seed=1989344983 killed=16/16 ms=5469
- test/mutation/agent-tool-continuation-action.test.ts: seed=1376186579 sample=20 candidates=54 excluded=0 -> seed=1376186579 killed=20/20 ms=4681
- test/mutation/agent-tool-edit.test.ts: seed=1334510842 sample=20 candidates=92 excluded=0 -> seed=1334510842 killed=20/20 ms=3395
- test/mutation/agent-tool-migration.test.ts: seed=866196902 sample=20 candidates=47 excluded=1 -> seed=866196902 killed=20/20 ms=3436
- test/mutation/agent-tool-permissions-ledger.test.ts: seed=706872582 sample=16 candidates=152 excluded=2 -> seed=706872582 killed=16/16 ms=3199
- test/mutation/agent-tool-request.test.ts: seed=1452359517 sample=20 candidates=47 excluded=1 -> seed=1452359517 killed=20/20 ms=3792
- test/mutation/blocked-main-question.test.ts: seed=1561147980 sample=12 candidates=71 excluded=0 -> seed=1561147980 killed=12/12 ms=2189
- test/mutation/compaction-notices.test.ts: seed=1181030368 sample=8 candidates=42 excluded=0 -> seed=1181030368 killed=8/8 ms=2031
- test/mutation/compaction-original-input.test.ts: seed=1265931550 sample=8 candidates=77 excluded=1 -> seed=1265931550 killed=8/8 ms=2433
- test/mutation/decision-recheck-answer.test.ts: seed=608789460 sample=16 candidates=92 excluded=1 -> seed=608789460 killed=16/16 ms=3790
- test/mutation/decision-reconcile.test.ts: seed=139392871 sample=16 candidates=21 excluded=0 -> seed=139392871 killed=15/16 ms=3594
- test/mutation/device-list-refresh.test.ts: seed=378993155 sample=7 candidates=7 -> seed=378993155 killed=7/7 ms=1203
- test/mutation/dialog-reopen.test.ts: seed=100778522 sample=10 candidates=18 excluded=0 -> seed=100778522 killed=10/10 ms=2237
- test/mutation/engine-5148-compaction.test.ts: seed=1915102061 sample=2 candidates=2 -> seed=1915102061 killed=2/2
- test/mutation/engine-compaction-preservation.test.ts: seed=3878495440 sample=8 candidates=46 -> seed=3878495440 killed=8/8
- test/mutation/enroll.test.ts: seed=2128133848 sample=16 candidates=158 excluded=2 -> seed=2128133848 killed=16/16 ms=3460
- test/mutation/event-type-index.test.ts: seed=673220672 sample=5 candidates=5 excluded=0 -> seed=673220672 killed=5/5 ms=1047
- test/mutation/forced-rotation.test.ts: seed=1129780562 sample=16 candidates=53 excluded=5 -> seed=1129780562 killed=16/16 ms=3879
- test/mutation/git-guard-allow.test.ts: seed=547024858 sample=10 candidates=14 excluded=0 -> seed=547024858 killed=10/10 ms=2241
- test/mutation/git-guard-recheck.test.ts: seed=2061401694 sample=16 candidates=106 excluded=3 -> seed=2061401694 killed=16/16 ms=3578
- test/mutation/hub-text.test.ts: seed=1832584178 sample=8 candidates=18 excluded=0 -> seed=1832584178 killed=8/8 ms=1849
- test/mutation/main-question-release.test.ts: seed=197643749 sample=12 candidates=47 excluded=0 -> seed=197643749 killed=12/12 ms=2174
- test/mutation/manual-compact.test.ts: seed=1234913395 sample=24 candidates=58 excluded=0 -> seed=1234913395 killed=24/24 ms=10630
- test/mutation/merge-notice-decision.test.ts: seed=165275722 sample=12 candidates=16 excluded=0 -> seed=165275722 killed=12/12 ms=2134
- test/mutation/misc-text.test.ts: seed=1217063968 sample=8 candidates=18 excluded=0 -> seed=1217063968 killed=8/8 ms=1238
- test/mutation/notification-server.test.ts: seed=914058249 sample=16 candidates=37 excluded=0 -> seed=914058249 killed=16/16
- test/mutation/pending-main-users.test.ts: seed=1502084575 sample=10 candidates=10 excluded=0 -> seed=1502084575 killed=10/10 ms=1686
- test/mutation/provider-retry.test.ts: seed=1122196097 sample=25 candidates=32 excluded=0 -> seed=1122196097 killed=25/25
- test/mutation/question-deadlock.test.ts: seed=436247078 sample=12 candidates=52 excluded=0 -> seed=436247078 killed=12/12 ms=2124
- test/mutation/question-rebind.test.ts: seed=1289190546 sample=16 candidates=55 excluded=0 -> seed=1289190546 killed=16/16 ms=2776
- test/mutation/reconcile-stall.test.ts: seed=2029860872 sample=20 candidates=75 excluded=2 -> seed=2029860872 killed=20/20 ms=4498
- test/mutation/reconcile-store.test.ts: seed=581945661 sample=20 candidates=23 excluded=1 -> seed=581945661 killed=20/20 ms=3334
- test/mutation/reconcile-work.test.ts: seed=1527322413 sample=20 candidates=190 excluded=0 -> seed=1527322413 killed=20/20 ms=5532
- test/mutation/replacement-question-ids.test.ts: seed=700052801 sample=12 candidates=18 excluded=0 -> seed=700052801 killed=12/12 ms=1860
- test/mutation/rotation-hold.test.ts: seed=802811831 sample=16 candidates=34 excluded=2 -> seed=802811831 killed=16/16 ms=3524
- test/mutation/scheduled-runs.test.ts: seed=2090673732 sample=24 candidates=521 excluded=15 -> seed=2090673732 killed=24/24 survivors=0 ms=36444
- test/mutation/security-baseline.test.ts: seed=638219948 sample=20 candidates=182 excluded=0 -> seed=638219948 killed=20/20 ms=4098
- test/mutation/security-check.test.ts: seed=1518526402 sample=16 candidates=290 excluded=13 -> seed=1518526402 killed=16/16 ms=13485
- test/mutation/security-scan-cli.test.ts: seed=1715712410 sample=32 candidates=316 excluded=1 -> seed=1715712410 killed=32/32 ms=10851
- test/mutation/session-activity.test.ts: seed=2127747543 sample=16 candidates=43 excluded=1 -> seed=2127747543 killed=16/16 ms=1637
- test/mutation/session-entries.test.ts: seed=1045477079 sample=20 candidates=108 excluded=0 -> seed=1045477079 killed=20/20 ms=14500
- test/mutation/settings-text.test.ts: seed=858505132 sample=8 candidates=26 excluded=0 -> seed=858505132 killed=8/8 ms=1846
- test/mutation/stale-report.test.ts: seed=703611829 sample=12 candidates=19 excluded=0 -> seed=703611829 killed=12/12 ms=1994
- test/mutation/thinking-scope.test.ts: bug 369 work start level (src/work.ts, src/thinking-scope.ts) seed=894297978 sample=12 candidates=15 -> bug 369 work start level (src/work.ts, src/thinking-scope.ts) seed=894297978 killed=12/12 ms=2698
- test/mutation/thinking-scope.test.ts: bug 369 rotation level carry (src/hub.ts, src/thinking-scope.ts) seed=226185669 sample=12 candidates=20 -> bug 369 rotation level carry (src/hub.ts, src/thinking-scope.ts) seed=226185669 killed=12/12 ms=3015
- test/mutation/thinking-scope.test.ts: bug 369 level readers (src/thinking-scope.ts) seed=471531868 sample=12 candidates=23 -> bug 369 level readers (src/thinking-scope.ts) seed=471531868 killed=12/12 ms=2533
- test/mutation/thinking-scope.test.ts: bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts) seed=1810291903 sample=2 candidates=2 -> bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts) seed=1810291903 killed=2/2 ms=684
- test/mutation/turn-stats.test.ts: seed=805326660 sample=12 candidates=62 -> seed=805326660 killed=12/12
- test/mutation/work-bounds.test.ts: seed=232302640 sample=20 candidates=90 excluded=1 -> seed=232302640 killed=20/20 ms=3946
- test/mutation/work-broken-card.test.ts: seed=1456119579 sample=14 candidates=70 excluded=1 -> seed=1456119579 killed=14/14 ms=2677
- test/mutation/work-failed-card.test.ts: seed=796316502 sample=14 candidates=17 excluded=0 -> seed=796316502 killed=14/14 ms=2607
- test/mutation/work-model.test.ts: seed=362069142 sample=24 candidates=149 excluded=5 -> seed=362069142 killed=24/24 ms=5325
- test/mutation/work-notice.test.ts: seed=1738542657 sample=9 candidates=9 excluded=0 -> seed=1738542657 killed=9/9 ms=1475
- test/mutation/work-question-handoff.test.ts: seed=1601564771 sample=16 candidates=170 excluded=0 -> seed=1601564771 killed=16/16 ms=4696
- test/mutation/work-question-release.test.ts: seed=1266291173 sample=12 candidates=37 excluded=0 -> seed=1266291173 killed=12/12 ms=2029
- test/mutation/work-reconnect.test.ts: seed=1503822746 sample=12 candidates=14 excluded=0 -> seed=1503822746 killed=12/12 ms=2607
- test/mutation/work-recovery.test.ts: seed=46936299 sample=16 candidates=65 excluded=2 -> seed=46936299 killed=16/16 ms=12292
- test/mutation/work-retitle.test.ts: seed=1693126012 sample=20 candidates=22 excluded=0 -> seed=1693126012 killed=20/20 ms=3981
- test/mutation/work-watch-compaction-log.test.ts: seed=619841754 sample=8 candidates=28 excluded=2 -> seed=619841754 killed=8/8 ms=1813
- test/mutation/work-watch-interrupt.test.ts: seed=971947428 sample=3 candidates=3 excluded=0 -> seed=971947428 killed=3/3 ms=401
- test/mutation/work-watch-retest.test.ts: seed=1518369601 sample=16 candidates=35 excluded=1 -> seed=1518369601 killed=16/16 ms=6594
- test/mutation/work-watch-stall.test.ts: seed=379693739 sample=16 candidates=73 excluded=0 -> seed=379693739 killed=16/16 ms=2299
- test/mutation/work-watch-verdict.test.ts: seed=603754195 sample=16 candidates=80 excluded=0 -> seed=603754195 killed=16/16 ms=6672

Files that print no MUTATION_RESULT line report through their own test names; all of them passed. Raw JSON records of this run: mutation/.
