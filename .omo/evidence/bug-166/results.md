# Bug 166 evidence (work 2f69182f)

Base: origin/dev a8e5baf8. Branch: fix/bug-166-inbox-notification.

## Reproduction before the fix

Command: `bun run heavy android -- ./android/build.sh app-test 'dev.zigmini.app.InboxNotificationTest'` (test file only, product code unchanged).

Result: 4 tests, 4 failed, BUILD FAILED.

| Test | Failed at | Meaning |
| --- | --- | --- |
| aTapThatStartsTheAppShowsConnectingThenTheTappedQuestion | `inbox-connecting` not shown | a fresh start shows the connection-lost text |
| aTapWhileReconnectingKeepsTheFocusUntilTheNewListArrives | `inbox-connecting` not shown | a reconnect shows the connection-lost text |
| aTapOfTheOtherGatewaySwitchesAndShowsItsQuestionOnceConnected | `inbox-connecting` not shown | a gateway switch shows the connection-lost text |
| aFailedFirstListIsRequestedAgainOnTheGatewaysNextFrame | `calls` 1, expected 2 | a failed first list is not requested again |

## After the fix

Command: `bun run heavy android -- ./android/build.sh app-test 'dev.zigmini.app.Inbox*'`.

Result: InboxNotificationTest 4/4 pass, InboxRulesGuardTest 2/2 pass, BUILD SUCCESSFUL. Robolectric captures (local only):
`android/app/build/screenshots/bug166-launch-connecting.png`, `bug166-reconnect-connecting.png`, `bug166-switch-connecting.png`.

## Mutation

Command: `bun run heavy mutation -- ./android/build.sh mutation "" 'dev.zigmini.app.InboxRulesMutationTest'` (fresh random seed).

Result: seed 3474649346440524, 18 mutants, 0 excluded, 12 chosen, 12 killed, 0 survived. Log: `android-inbox-rules-20261105-015609-seed3474649346440524.txt`.
Replay: `ZGW_MUTATION_SEED=3474649346440524`.

New test cases: 7 (4 InboxNotificationTest, 2 InboxRulesGuardTest, 1 InboxRulesMutationTest). Mutation watch tests: 2 guard tests (29%).

## Pre-merge verification (branch e17ae060 = origin/dev a8e5baf8 + bug 166; dev did not move)

Clean environment for every run: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8`.

- Android: `bun run heavy android -- ./android/build.sh test` exit 0. `:core:test :app:testDebugUnitTest :app:assembleDebug`: 667 tests, 0 failures, 0 errors, 1 skipped.
- test:all: `ZGW_OMO_BIN=~/.zigmini-gateway/omo/5.1.51-zgw.4/node_modules/.bin/omo bun run heavy test -- bun run test:all` exit 1.
  - tsc pass. Unit: shared 3647 pass 0 fail; alone files 8 + 9 + 28 + 21 pass, 0 fail.
  - Contract: shared 185 pass 0 fail (62 files); alone files 2 pass, 13 pass, and `update-restart-continuity.contract.test.ts` 1 pass 1 fail.
  - The failure: "bug 118: a restarted gateway waits out the previous OMO host's session claim instead of failing the turn", `old bridge exit did not complete within 30000ms` (32.4 s). Known bug 264 (timing-sensitive list, bugs 264 and 270).
  - A first test:all without `ZGW_OMO_BIN` failed 7 contract tests with "requires an explicit ... ZGW_OMO_BIN candidate"; that was the run environment, not code, and the run above replaces it.
- Base comparison for the failing file, run alone with the same engine and clean environment:

| Tree | Run | Result |
| --- | --- | --- |
| branch worktree (with Android build output), e17ae060 | 1 | bug 118 fail (33.8 s), other pass |
| clean detached worktree, e17ae060 | 1 | bug 118 fail (33.9 s), other pass |
| clean detached worktree, base a8e5baf8 | 1 | 2 pass (bug 118 18.1 s) |
| clean detached worktree, base a8e5baf8 | 2 | bug 118 fail (33.2 s), other pass |

  The base commit fails the same way, and the branch changes no TypeScript, gateway, web or asset file. New failures: 0.
- Security check: `zigmini scan <worktree>` exit 0.
- Production home: the top-level listing of `~/.zigmini` was the same before and after the runs.
- Cleanup: the two temporary detached worktrees went to the macOS Trash and `git worktree prune` removed their entries. No contract test process was left.
