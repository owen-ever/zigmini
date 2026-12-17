# Gate review: improvement 477 todo 2 (bug 621, default time zone follows the Mac's system zone)

Task st_01a2827d. Reviewed commit c3017010 against base 940f7f2e in worktree ~/Developer/zgw-wt/feat-scheduled-runs-477-4bbda703-t2.
The report sits outside the repository because the assignment said not to edit anything in it. The agent toolkit returned no `currentAttemptDir`.

## recommendation
APPROVE (AdversarialVerify verdict: confirmed, failure_class none, confidence 0.95)

## blockers
None.

## originalIntent
On an install whose `ZGW_TIMEZONE` is unset, the time zone was fixed at `Asia/Seoul`. Installs in other countries would get reminders, transcripts and schedule CLI times in the wrong zone. The fix: use `ZGW_TIMEZONE` when it is non-empty, otherwise `Intl.DateTimeFormat().resolvedOptions().timeZone`, otherwise `UTC`, and apply the same rule in `host/schedule/cli.ts`. This comes from plan todo 2 and the "시간대" decision row.

## desiredOutcome
- On a Mac whose system zone is not Seoul and with no `ZGW_TIMEZONE`, the gateway and the schedule CLI use that Mac's zone.
- An explicit `ZGW_TIMEZONE` still wins.
- An empty `ZGW_TIMEZONE` falls back to the system zone.
- Both operator docs describe the setting.
- `host/omo-check/check.ts` is unchanged.
- The plan requires evidence that the test failed before the fix.

## userOutcomeReview
Met.
- `src/config.ts` adds `timeZoneSetting()`, which uses the existing `env()` helper. That helper treats both unset and `""` as missing, so the rule matches the plan exactly. `loadConfig().timeZone` uses the new function.
- `host/schedule/cli.ts` now uses the same function. Its old `??` returned `""` when the variable was set but empty, so that case is fixed too.
- The header comment in `cli.ts` is updated.
- Consumers (`src/main.ts:116,168,637`) receive the value through config, so no consumer changed.
- `host/omo-check/check.ts` and `src/omo-check-policy.ts` still say Asia/Seoul. The plan requires this ("반복 알림·omo-check 동작을 바꾸지 않는다").

## Checks run (own TMPDIR from mktemp -d, removed at the end)
1. Diff scope (`git diff 940f7f2e c3017010`): six files changed: config.ts, cli.ts, the new test, operator.md, operator.ko.md and the evidence file. No other behavior changed.
   - The operator.md row is English only and the operator.ko.md row is Korean. Both are in the same commit.
   - `git show c3017010 | grep -n '/Users/'` printed nothing (grep exit 1).
2. Tests:
   - `env -i ... TZ=America/New_York bun test test/unit/config-timezone.test.ts test/unit/schedule.test.ts` exited 0 (19 pass, 0 fail).
   - The same command without TZ exited 0 (19/0).
   - `bunx tsc --noEmit` exited 0.
3. Base tree (git archive 940f7f2e, node_modules symlinked, only the new test copied in), TZ=America/New_York: exit 1, 1 pass and 2 fail. Both failures show "Expected: America/New_York, Received: Asia/Seoul", which matches the executor's evidence.
4. Adversarial probes:
   - stale_state: config is read once per process at startup (`main.ts:116`), and `cli.ts` reads it as a module constant in a one-shot CLI. This is unchanged from before. The test runs a fresh child process for each case, so a cached value from the test runner cannot hide the bug.
   - dirty_worktree: `git status --short` is empty.
   - misleading_success_output: the test asserts the exact zone string, empty stderr and exit code 0.
   - malformed input: test case 2 covers an empty `ZGW_TIMEZONE`. Invalid zone names are not validated, the same as before and outside the todo.
   - flaky: no sleep or setTimeout in the test (grep exit 1). The child env is fully explicit, and the tests passed under both TZ settings.
5. remove-ai-slops / programming pass: no blockers.
   - The three tests check the three branches of the stated rule. None is tautological, none only checks a deletion, and none mirrors the implementation; they check observable config output.
   - The extracted `timeZoneSetting()` is justified because it has two callers (config and cli) that must agree.
   - The one doc comment is short and states the reason for the change.

## Notes (not blockers)
- `zigmini scan` (claimed total 0) was not re-run here because it was not in the assigned check list. The dev merge gate (`test:all` privacy scan) will cover it.
- The commit author is the repository's GitHub noreply commit account, which matches the plan's commit-account rule. No home path or operator name appears in the diff content.
- Follow-up remains as the plan states: the fixed Asia/Seoul in `host/omo-check/check.ts` and `src/omo-check-policy.ts`.
- A system zone change takes effect only after the gateway restarts. This behaves as before and the todo did not name it.
- No separate code review report or manual QA matrix was provided. The executor's evidence file includes its own manual QA, and my direct checks above replace both.

## Checked artifact paths
- worktree diff 940f7f2e..c3017010: src/config.ts, host/schedule/cli.ts, test/unit/config-timezone.test.ts, docs/operator.md, docs/operator.ko.md
- .omo/evidence/improvement-477/task-2-improvement-477-scheduled-runs.md
- .omo/plans/improvement-477-scheduled-runs.md (todo 2, Must NOT have, decision row "시간대")

## Exact evidence gaps
- No independent `zigmini scan` run in this review.
- No code review report or QA matrix artifact was supplied, so their coverage of the skill-perspective check could not be confirmed. This review's own pass is recorded above.

## Model route
PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-5
