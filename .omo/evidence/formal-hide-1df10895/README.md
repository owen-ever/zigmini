# Work 1df10895: bug 377, hide the formal verification settings group

Numbering: this bug was first recorded as 370, then 374; both numbers were taken by other works, so it is bug 377 (improvement 375 kept). Logs below keep the test names of the run (they say "bug 374"). Commit ids below are from the earlier branch builds; the final branch is two commits on dev b7bb8e1c.

Branch fix/formal-hide-1df10895. Commits a3c07aac (change), 2f982636 (merge of origin/dev 6d9a1dba), 59f1f8b0 (Android screen tests).

| Check | Command | Result | Evidence |
| --- | --- | --- | --- |
| Fail first | bun test formal-verification + settings-i18n-web (before the fix) | 3 new tests failed | session record |
| Unit (web) | same files after the fix | 54 pass, 0 fail | session record |
| Types | tsc --noEmit | exit 0 | session record |
| Mutation | bun run heavy mutation -- bun run test:mutation settings-i18n-web | seed 562006580, killed 12/12 of 55 candidates | mutation/ |
| New guard regions | runMutant on the 2 mutants of the new regions (not in that sample) | killed 2/2 | mutation/new-regions-check.txt |
| test:all | bun run heavy test -- bun run test:all (change + dev cbb0f5e5) | unit shared 5126/0; private-strings failed | test-all.raw.txt |
| Android | bun run heavy android -- ./android/build.sh test | run 1: 5 SecuritySettingsScreenTest failures (tests drew the hidden group); run 2 after the test fix: BUILD SUCCESSFUL | android-test-run1-failed.txt, android-test.raw.txt |
| Security tests on merged tree | bun test test/unit/private-strings.test.ts | 2 fail, only private-term findings from origin/dev line 364 (work 7ea9f7de, commit a0f21bd1) and blobs carrying it | private-strings-merged.txt |
| zigmini scan | zigmini scan <worktree> | exit 0 | zigmini-scan.txt |
| Web screens | Aside CLI repl, own tab, desktop 1280 and mobile 390, light and dark | group hidden (display none, height 0), security check shown; one dark theme so light and dark look the same | screens/web-checks.json (PNGs stay local, gitignored) |

New tests: 3 bun tests (2 are mutation-watched guards) and 2 Android tests (screen hides the group; tool switch on the kept group). Mutation-watched share: 2 of 5 = 40%.

## Rebuilt on the cleaned dev (main command 4 and 5)

The remote dev history was cleaned to 795fa7c7. The branch was reset to it and only this work's commits were cherry-picked (49070885, 1bee1016, 92a03645); the merge of the old dev (2f982636) was dropped. 6d9a1dba, a0f21bd1, 25073663 and 2f982636 are not ancestors of the branch.

The new dev differs from the tested base cbb0f5e5 only in docs (CHANGELOG, patch notes, bug 370 evidence), and the branch's web, src, android, test and scripts files equal the tested commit c75d190c, so the unit, Android and mutation results above are reused.

| Check | Result | Evidence |
| --- | --- | --- |
| bun test test/unit/private-strings.test.ts (rebuilt tree) | 28 pass, 0 fail | private-strings-rebuilt.txt |
| ~/.bun/bin/zigmini scan <worktree> | first run: exit 3, baseline_probe_failed (didScan false); second run: exit 0, didScan true, total 0 | zigmini-scan.txt |

## Merged with dev b7bb8e1c (bug 368, code change)

dev moved to b7bb8e1c just before the merge (src/hub.ts, src/work.ts, src/main-question-guard.ts and their tests). Merge 9c0f50a8 keeps both CHANGELOG entries.

| Check | Result | Evidence |
| --- | --- | --- |
| test:all on 9c0f50a8 | unit: shared 308 files and 4 alone files pass; contract: shared 287 pass, 1 skip, 0 fail; alone: update-restart-continuity failed once in "bug 118: a restarted gateway waits out ..." with kill() ESRCH (same place and error as bug 344, rpc host stall 707ms in the same run) | test-all-merged-summary.txt |
| update-restart-continuity alone, same tree, same contract engine | 2 pass, 0 fail | update-restart-continuity-rerun.raw.txt |
