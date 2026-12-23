# Bug 448: reproduction across a generation handoff

## 1. Verdict: REPRODUCED

Sequence 1 (the incident order) shows all three parts of the symptom once the parent has one earlier user Stop in its history. Two unchanged runs gave the same result. The child was released, compacted and gave its last answer, but the parent's record stayed `paused`. `task_send` was refused with "Task ... is paused and can no longer be continued", and the parent got no completion.

Without the earlier Stop, the same order does not reproduce it, because the reopened parent never pauses the child.

"Stays paused" was observed for 45 s after the child's last answer, through every retry in that time. Section 3 explains why later retries cannot repair it.

## 2. Runs

Worktree branch `test/bug448-handoff-repro-704112bc` at `b91e1e436`, contract engine 5.1.79-zgw.23, fake model only. Logs are in `/private/tmp/z704/logs/`.

| Sequence | execution_mode | Child state | Parent record | task_send answer | Log |
| --- | --- | --- | --- | --- | --- |
| 1, parent never stopped before | process | never paused, last answer given | `completed` | "Revived ... (run epoch 3)." | `448-seq1b.log` |
| 1, parent stopped and released once before (**reproduces**) | process | paused, released, compacted, last answer given | `running` + `paused: true` | "... is paused and can no longer be continued. ..." | `448-seq1p.log` |
| The same again, unchanged | process | same | same | same | `448-seq1p-again.log` |
| 2, 3 and 4 | - | **not run** | - | - | - |

- Sequences 2, 3 and 4 were not run. The task said to repeat a reproducing sequence once and then stop trying others. They are written in the test file.
- `448-seq1.log` is not evidence. My test looked in the wrong state folder, so all four tests in it failed before the handoff.
- Change to the setup: I added the earlier Stop. The incident parent's session file shows five user Stops before the update (pauseSeq 1 to 10).

## 3. What leaves the record `paused`

### Event order (UTC, `448-seq1p.log`)

| Time | Event |
| --- | --- |
| 06:11:43.9 | The parent is stopped and released. It now owns a pause registry (pauseSeq 1, `resumed`). |
| 06:11:47.547 | Slot a drains with no client attached to the parent. It writes the `unattended` hold (pauseSeq 2) and parks the parent. |
| 06:11:49.4 | Slot b reopens the parent. The registry is older than the hold, so a new pause pass starts. The record becomes `paused` and the run fence is added (pauseSeq 3). |
| 06:11:50.482 / .502 | The child gets the inherited hold, then loses it (`run_resume`), 20 ms apart. |
| 06:11:50.514 | The child's compaction starts before its resume turn. The test holds the summary. |
| **06:12:20.560** | **First failure:** `lost`, "resume failed: request_rejected", 30.06 s after the release. |
| 06:12:20.59 | The summary is released and the child gives its last answer. |
| 06:12:25.566 | The 5 s retry fails with "refused the run Resume: not_held". This overwrites the first reason. |
| 06:13:05.678 | The parent's next input triggers another retry: `not_held` again. `task_send` is then refused. |

The second run has the same order. Its first failure came 30.07 s after the release.

### Cause

- **CONFIRMED (run and code): the first failure is a 30 s client timeout.**
  - The child's `resumeForRun` (senpi `core/agent-session.js:6987`) releases the hold first, then waits for the resume turn to start. That turn waits behind the compaction.
  - The parent's RPC client gives every command except `abort`, `prompt` and `open_session` a fixed 30 s (`REQUEST_DEADLINE_MS`, `modes/rpc/rpc-request-deadline.js`). Only `prompt` gets more time during a compaction (`modes/rpc/rpc-client.js`, `send`).
  - `omo-task.js` (`DA`, then `$E`) turns the timeout into `request_rejected`. `resumePausedTask` therefore throws before its `unpause` step.
  - Slot b also logged "dropped response with no pending request": an answer arrived after its request had expired.
- **CONFIRMED (run and code): retries cannot repair it.** The child no longer has a hold, so `releaseInherited` (`core/run-holds.js:69`) answers `not_held`, and the parent treats that as a refusal.
- **CONFIRMED (code only): the final clean-up does not end the record either.** After retries at 5, 30 and 120 s the engine calls `endLostPausedTask`, which returns without acting while the parent has a live handle to the child. The runs did not last that long.
- **CONFIRMED (run and code): where the incident's holds come from.**
  - `unattended`: `holdUnattendedTurns` (`modes/rpc/session-drain-hold.js`), called by the draining old host for a session with no client attached.
  - Run fence: the pause pass started by `restore` and `reconciled` in `omo-task.js` on the reopen. `restore` returns early if the parent has no pause registry and no live Stop.
- **ESTIMATED: the incident had the same first failure.** Its order matches: five earlier Stops, `unattended` at 11, fences at 12 to 14, a release followed at once by a compaction, and a final `not_held`. Its first failure reason was never saved.

### Smallest engine change (words only, not built or tested)

Give `resume_for_run` the longer compaction deadline that `prompt` already has, so the parent is still listening when the resume turn starts.

That does not cover a lost connection at the same moment. For that, the child should remember the last resume it accepted and answer a repeat of the same `resumeId` with the same result instead of `not_held`. An answer without a turn id is not enough, because the parent reads it as "another hold is live" and keeps the record `paused`.

## 4. Remaining differences from the incident

- **Timing.** The notes place the incident's `not_held` at 07:39:03.45, about 5 s after the release, which does not fit a 30 s timeout. In my runs the registry's `at` value did not change when a participant became `lost`, so that time may not be when the failure was written (ESTIMATED). The incident's task records are no longer in the main checkout, so I could not check.
- **Engine versions.** The incident had 5.1.79-zgw children under a 5.1.79-zgw.3 parent. My runs used 5.1.79-zgw.23 for both.
- **Compaction length.** The test holds the summary until the resume fails, about 30 s. In the incident the compaction was cancelled once and took about 80 s. I did not test one shorter than 30 s; by the code it should recover.
- **Second child and second open.** The incident had both. Neither is needed to reproduce the symptom.

The slow `open_session` answer from the other incident did not appear: slot b answered in 1.4 to 1.5 s.

## 5. Files and command

Both files are uncommitted in `~/Developer/zigmini-gateway-wt/bug448-repro-704112bc`:

- `test/contract/handoff-paused-child.contract.test.ts`
- `test/fixtures/handoff-paused-child-model.ts`

The test fails while the bug exists. Use a new label for each run:

```
/private/tmp/z704/labrun.sh "$HOME/Developer/zigmini-gateway-wt/bug448-repro-704112bc" 448-<new-label> 900 bun test ./test/contract/handoff-paused-child.contract.test.ts --timeout 300000 -t '^seq1p '
```

I added `-t` to the prescribed command so that one sequence runs at a time.

**Safety:** the production process list was the same before and after all four runs, with no LAB_PROD_CHANGED or LAB_REFUSED. No process or `zgw-contract-*` folder from my runs is left. Nothing was committed, and no engine file was changed.
