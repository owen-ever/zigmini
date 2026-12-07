# 2.3.0-beta release checks

Release commit on dev 24653282. The first release commit a8849114 (on dev f57dcd50) was rebuilt here because its full
mutation run found bugs 559-561 and its later `test:all` runs found bug 562. Results reused or rerun:

| Check | Commit | Result | File |
|---|---|---|---|
| `test:all` | a8849114 | pass: unit 368/5, contract 114/3, tree clean | test-all-a8849114-summary.txt |
| `./android/build.sh test` | a8849114 | BUILD SUCCESSFUL; `android/` is the same in this release commit (`git diff --stat a8849114 -- android/` empty) | android-build-test-a8849114.txt |
| full `test:mutation` | a8849114 | 298/301; the 3 failures were bugs 559, 560, 561 | mutation-full-a8849114.txt |
| 559-561 guard fixes, before and after | fix/mutation-guards-559-561 | see ../../mutation-guards-559-561/README.md | - |
| `test:all` (dev merge of 559-561, 562 and 565) | 9e2d1c93 | pass: unit 370/5, contract 114/3 (reopened-rotation passed), tree clean | test-all-9e2d1c93-summary.txt |
| bug 562 fix | dev 5fd23c26 | engine revision 12 `5.1.79-zgw.12`, test:all 1cbf2c83 exit 0, mutation seed 902266226 6/6 | ../../bug562-d668c6ab/ |
| `test:all` (release commit) | b13b9f0c | pass: unit 370/5, contract 114/3 (reopened-rotation passed), tree clean | test-all-b13b9f0c-summary.txt |
| `test:mutation` of the 4 files whose inputs changed since a8849114 (import closure of every mutation file checked against `git diff --name-only a8849114`; the other 3 are 559-561) | b13b9f0c | agent-tool-packaging 1927679658 16/16, engine-5151-failover 468424710 19/19, engine-5179-session-held-reopen 483340848 6/6, omo-check-version 902434118 10/10; the other 297 files reuse a8849114 | mutation-rerun-b13b9f0c-summary.txt, mutation-rerun/ |
| zigmini scan | 9e2d1c93 | exit 0, didScan true, total 0, revision 6 | - |

Home folder is written as `~` in the copied logs. The `test:all` files are the TEST_SPLIT, TREE_CHECK and pass/fail count lines only: the full logs print test fixture values that the Git security check refuses, so they stay out of the repository.
