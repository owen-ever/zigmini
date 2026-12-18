# Bug 630 evidence (work bef29f90)

Bug 630: with no nickname in the gateway profile, the Android app's Korean screens showed "Me" and "Zig" instead of "나" and "지그".

## Before the fix (branch commit with only the new tests, base origin/dev 2441827f)

- `before-fix-gradle.txt`: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android --clean-env -- ./android/build.sh app-test 'dev.zigmini.app.ProfileL*'`. 5 tests, 4 failed (exit 1).
- `before-fix-results.txt`: failure messages. The Korean guard got `ProfileLook(agentName=Zig, userName=Me)`; the Korean chat had no "나"; the Korean gateway row had no picture described as "지그". The English chat test passed.
- `before-chat-ko.png`: the Korean chat before the fix (user row "Me", agent row "Zig").

## After the fix

The Android test ran on tree 470f1745 (this fix merged with branch fix/thinking-reset-empty-reopen-b2521145, as a merge notice asked). That work then went back to preparing and was not merged to dev, so this work moved its two commits onto origin/dev 2441827f (branch fix/user-name-lang-630-bef29f90-dev, tree 331374fd) and ran `test:all` again there. `git diff 470f1745 331374fd -- android` is empty, so the Android result applies to the final tree.

- `after-fix-results.txt`, `final-android-test-summary.txt`: `./android/build.sh test` (CI android job tasks) in the android slot with `--clean-env`, exit 0. Core 221 tests (1 skipped) and every app test passed; 0 failures. The 5 new tests and `StringsCoverageTest` pass.
- `after-chat-ko.png`: the Korean chat after the fix (user row "나", agent row "지그").
- `test-all-summary.txt`: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun run test:all` on tree 331374fd, exit 0, unit and contract `failed=none`, tree check clean. The same command also passed on tree 470f1745.

## Mutation (new random seeds, android slot)

`.omo/evidence/mutation/android-*-20261218-17*.txt`, from `./android/build.sh mutation '' <filter>`:

- `android-profile-look-...-seed582364378194247.txt`: `profileLook` (Profile.kt), 1 of 1 mutant killed.
- `android-agent-profile-...-seed582363195450164.txt`: AgentProfile.kt, 20 chosen of 44 candidates, 20 killed, 0 survived (7 equivalent exclusions listed in the file).
- `android-status-gateways-...-seed582385281168299.txt`: StatusGateways.kt pure functions, 10 of 14 chosen, 10 killed, 0 survived.

New tests: 5 regular tests and 1 mutation run. The mutation-watched guard tests are `ProfileLookGuardTest` (2 tests) plus the run `ProfileLookMutationTest`: 3 of 6 new tests (50%).

## Runs not used

- A first `test:all` without `--clean-env` was stopped by the work on the main session's notice (the session environment can leak `ZGW_LAN_PORT`). Its result is not used.
- A second `test:all` with `--clean-env` hit this work's own 90-minute time limit before the contract stage ended. In it, `test/contract/forced-takeover.contract.test.ts` failed once at `:133` (a process named `FT_LATE_BG` was still listed). This file is the subject of bug 633; another work's `test:all` ran on the same Mac at that time. The two later runs (trees 470f1745 and 331374fd) passed this test. The result of the second run is not used.
