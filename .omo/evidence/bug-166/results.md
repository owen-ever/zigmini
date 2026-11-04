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
