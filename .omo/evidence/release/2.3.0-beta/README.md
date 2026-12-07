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
| zigmini scan | 9e2d1c93 | exit 0, didScan true, total 0, revision 6 | - |

Home folder is written as `~` in the copied logs. The `test:all` files are the TEST_SPLIT, TREE_CHECK and pass/fail count lines only: the full logs print test fixture values that the Git security check refuses, so they stay out of the repository.
