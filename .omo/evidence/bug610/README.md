# Bug 610 evidence (work 87ebaa3a)

## Cause (confirmed by code)

- Every Android mutation record must have exactly one `seed=` line. Only a comment stated this rule (`AgentToolPermissionMutationTest.kt`: "build.sh reads the seed from the one line starting with `seed=`").
- `HostPathMutationTest.kt` (commit 09213f7a) ended its record with `seed=<seed> survivors=<n>`. So the record had two `seed=` lines.
- `android/build.sh` (mutation branch) read every `seed=` line with `sed -n` and did not check the count. The two values, joined by a line break, went into the evidence file name.
- Earlier case: three agent-tool-permissions records from 2026-11-11 also have two `seed=` lines (`.omo/evidence/mutation/android-agent-tool-permissions-20261111-*`).

## Fix

1. `HostPathMutationTest.kt`: the summary line is `survivors=<n>`. The seed stays in the first line and in the failure message.
2. `android/build.sh`: a record is copied only when it has exactly one `seed=<number>` line. Otherwise build.sh names the record, does not copy it, and exits 1 (or keeps Gradle's failing code). Valid records beside it are still copied.

Reading only the first line was not chosen: it would keep accepting records that break the rule, with no signal.

## Before / after

- `before-fix-unit.txt`: `test/unit/android-mutation-evidence.test.ts` on origin/dev 34fc8dac. 3 of 4 fail; the evidence name `android-host-path-...-seed13276770816210\n13276770816210.txt` is reproduced.
- `after-fix-unit.txt`: the same tests after the fix, 4 of 4 pass.

## Gates on the merged tree 4c9b78dc (bug 610 23b1a5e0 + bug 611 fddc1007 on origin/dev 34fc8dac)

| Check | Command | Result |
| --- | --- | --- |
| Android test | `bun run heavy android --clean-env -- ./android/build.sh test` | exit 0, BUILD SUCCESSFUL |
| Android mutation (new seeds) | `bun run heavy mutation --clean-env -- ./android/build.sh mutation` | exit 1: 2 survivors in code this work did not change (below). 44 records copied, none refused; host-path record named `android-host-path-20261212-182629-seed67993885390708.txt` |
| TS mutation (files watching changed files) | `bun run heavy mutation --clean-env -- bun run test:mutation` | exit 0, 9 files, 0 survivors; `android-mutation-evidence` seed 299701346 killed 10/10 |

### Android mutation survivors outside this change

- `ManualMutationTest`, seed 67994054112417: `manualResultOf$default@ICONST_4#0:4to5` survived. This is bug 266 (out of scope per the work order). This branch does not change `Manual.kt` or its tests.
- `TurnStatsMutationTest`, seed 68004143135921: `turnStatsDescription@ICONST_0#7:0to1` survived. This branch does not change `TurnStats.kt` or its tests (`git diff 34fc8dac HEAD -- android` lists only `HostPathMutationTest.kt` and `build.sh`). A replay of only this test with the same seed (`./android/build.sh mutation 68004143135921 dev.zigmini.app.TurnStatsMutationTest`, 19:46 KST) shows the same survivor. Recorded as bug 612 in `docs/patch-notes-next.md`.

New tests: 4 unit guards + 1 mutation test = 20 % mutation tests.
