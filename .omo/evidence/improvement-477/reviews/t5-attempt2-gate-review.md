# Gate review: improvement 477, todo 5 (scheduled script runner), fix 9dead05e

recommendation: REJECT (AdversarialVerify verdict: needs-fix, failure_class: product)

## originalIntent
Plan row "스크립트 실행 방식" / IS-10: when a scheduled script hits a limit (timeout, output cap, stop), end the whole process
group, and report the limit as the failure reason (script_timeout / output_too_large / script_stopped). No exception may
escape a timer callback in the gateway process.

## desiredOutcome
After a limit fires, no group member survives (including SIGTERM-ignoring members that left the pipes), the result carries
the limit's reason, and the tests prove it reliably (no flakes).

## userOutcomeReview
The orphan bug is fixed: my own repro with production limits (5 s grace) shows the grandchild gone (`kill -0` exit 1) right
after the result returns, for timeout, output_too_large and stopAllScheduleScripts. The 4 new tests fail on 4fba3574 and pass
on 9dead05e. But the fix adds a regression: on macOS, SIGTERM to a group whose members are all unreaped zombies fails with
EPERM, and signalGroup() now turns that into the failure reason `script_kill:EPERM`. A script that exceeds 16 KiB and exits
before the runner signals its group is reported as `script_kill:EPERM` instead of `output_too_large`. This happened once in my
first full-file run (existing test "more than 16 KiB of output fails as output_too_large").

## blockers
1. violatedCriterion: IS-10 / plan row "스크립트 실행 방식" (a limit is reported as its END_REASON) + adversarial class flaky_tests.
   Observation: `output_too_large` returned as `{ kind: "failed", reason: "script_kill:EPERM" }` (1 failure out of 15 full-file
   runs on 9dead05e; 0 of 200 isolated reruns, so it depends on timing).
   evidencePointer: first `env -i ... bun test test/unit/scheduled-runs-script.test.ts` run, test.ts:177:84,
   `- "reason": "output_too_large" + "reason": "script_kill:EPERM"`; root cause shown with perl: fork a child into its own group,
   leave it unreaped (STAT Z) -> `kill TERM -pgid` errno=1 EPERM, `kill 0 -pgid` EPERM, after waitpid `kill 0` errno=3 ESRCH.
   Code: src/schedule/script-runner.ts endGroup() returns `termError` even when groupGone() is true; signalGroup() only maps
   ESRCH to success. groupExists() already documents that macOS answers EPERM for zombie members, and the executor's own evidence
   file records the same, but signalGroup() does not apply it.
   Fix direction (not prescriptive): report a signal error only when the group is still present afterwards (e.g. EPERM followed
   by groupGone -> no error); the injected-EPERM test then needs a group that stays alive to keep checking the error path.

## Checked and passing
- Tests: run 2 exit 0 (23/23), 12 more full-file runs 0 fail, `--rerun-each 100` of both output_too_large tests 200/200.
  `bunx tsc --noEmit` exit 0.
- Repro (production limits): timeout -> script_timeout (6032 ms), output_too_large -> output_too_large (5037 ms), stop ->
  script_stopped (5027 ms); grandchild `kill -0` exit 1 in all three. The runner's temp dirs are gone (only my cwd dirs remained under TMPDIR).
- Delta read: endGroup/groupGone/groupExists/signalGroup catch all signal errors; errorCode() cannot throw; Bun.sleep does not
  reject, so the `done` promise cannot reject unhandled. Polling is bounded by killGraceMs + reapWaitMs (10 ms steps). Finally
  blocks still clear the timer, delete the runningGroups entry, and rm the temp dir. No fixed sleeps in the new tests.
- Mutation: the 9dead05e test file on the 4fba3574 tree: 19 pass, 4 fail (exactly the 4 new tests).
- Privacy: `git show 9dead05e | grep /Users/` is empty. Worktree `git status --short` is empty.
- No `sleep 1000` processes were left after my probes (a transient pid 51277 seen during a parallel run was already gone; I killed none).

## Notes (not blockers)
- `alive()` in the tests treats any kill error (including EPERM) as dead. That is fine because the runner waits for ESRCH first.
- After the leader is reaped, pid/pgid reuse during the 10 ms polling is theoretically possible but needs a new process to
  become a group leader with the same id. Negligible.
- slop/overfit pass: the new tests check real behaviour (killing a real process, the reason contract); the ScriptKill injection exists
  only to reach the error path. No tautological or deletion-only tests.

## Evidence gaps
- The executor's "23/23 three times" was true for those runs but hides a timing-dependent failure. The EPERM race has no
  deterministic test.
- I had no agentToolkit eval, so the ulw attempt dir was not resolved. This report uses the fallback path in the main checkout
  so the reviewed worktree stays clean.
