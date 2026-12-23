# Bug 448, follow-up: seq3, "healed" and the trimmed test

## 1. Verdict

- **Final file: accepted on both engines.** All 7 tests pass on the fixed engine in one run. On the unfixed engine seq1p fails with the bug's symptom.
- **seq3 is repaired, and it exposed a second engine defect.** The fix ends the pause, but the child's record ends as `interrupted` instead of `completed`, and the parent does not get the answer. The unfixed engine has the same defect.
- **healed: both variants recover.** No repair action is needed for a record that is already stuck; the next update handoff repairs it. That also works without the fix (tested with the task host alive).

**Decision for you:** should the second defect be fixed together with bug 448? Until it is, a child that was compacting between two runs when the parent paused it still loses its result. The final file does not fail on this; seq3 checks only that the pause ends and `task_send` works.

## 2. Results

Unfixed is the contract engine 5.1.79-zgw.23. Fixed is `/private/tmp/z704/engine448`; its three patched files had the same hash before and after every run. All children had execution_mode `process`. Logs are in `/private/tmp/z704/logs/`.

| Sequence | Engine | Parent record | Result reached the parent | task_send | Log |
| --- | --- | --- | --- | --- | --- |
| seq3 | unfixed | stays `paused` | no | "... is paused and can no longer be continued" | `448-seq3-unfixed.log` |
| seq3 | fixed | **`interrupted`** | **no** | "Revived" | `448-seq3-fixed.log`, `448-final-fixed4.log` |
| healed, task host alive | a, b unfixed; third fixed | stuck, then `completed` | yes | "Revived" | `448-final-fixed4.log`, trace in `448-healed-alive.log` |
| healed, task host stopped | a, b unfixed; third fixed | stuck, then `completed` | yes | "Revived" | `448-final-fixed4.log` |
| healed, task host alive | all three unfixed | stuck, then `completed` | yes | "Revived" | `448-final-unfixed.log` |
| seq1, seq1p, seq2, seq4 | fixed | `completed` | yes | "Revived" | `448-final-fixed4.log` |
| seq1p | unfixed | stays `paused` | no | "... is paused and can no longer be continued" | `448-final-unfixed3.log` |

`448-healed-stopped.log` is not evidence for the stopped variant: the new generation had already reopened the parent when I stopped the task host. In the final file the task host is gone before that generation starts.

## 3. seq3

**Setup.** After the blocked call, the model now refuses the child's next request as too long, so the engine compacts inside the turn. The test asserts, after slot a has exited, that the child is still `running` and that its summary request is still held.

**The second defect**

- **CONFIRMED (code, and the class run on its own in both engines):** in `core/agent-abort-provenance.js`, an abort that arrives just after a run ended sets the "aborted by user" mark after the point that clears it. The next run's `agent_end` then carries `aborted: true, abortSource: "user"`, even if that run finished normally.
- **CONFIRMED (code and run):** `omo-task.js` (`$G`) turns such an `agent_end` into `interrupted`. In `448-seq3-fixed.log` the child gives its last answer at 06:34:20.549 and the record becomes `interrupted` at 06:34:20.578.
- **ESTIMATED:** the first fact causes the second in seq3. The order and the code match, but I did not capture the child's `agent_end` event itself.
- **Effect:** `task_send` still works and the answer is in the child's session file.
- **Proposed change (words only, not tested):** clear the abort mark when the boundary after a run closes, so that it cannot reach the next run.

## 4. healed

- **CONFIRMED (run and code): why it recovers.** The next drain adds a newer `unattended` hold to the parent. On the reopen the hold is newer than the pause registry, so a new pause and resume pass starts and includes records that are still `paused`. The child has finished compacting, so it answers in time.
- **CONFIRMED (run): task host stopped.** The new generation starts a new task host and continues the child from its session file.
- **CONFIRMED (run): the child runs one more turn** and answers again. That is one extra model request per stuck record.
- **CONFIRMED (run): the result waits for input.** It is kept as a notice until the parent gets its next input.
- **Not tested:** a restart without a drain, a parent that never gets another update, and a child whose session file is gone.

## 5. Final files

Both are uncommitted in `~/Developer/zigmini-gateway-wt/bug448-repro-704112bc`:

- `test/contract/handoff-paused-child.contract.test.ts` (219 lines)
- `test/fixtures/handoff-paused-child-model.ts` (101 lines)

After the last runs I removed only comment and blank lines from the test. The compiled code is identical, and the type check passes.

Commands (use a new label for each run):

```
/private/tmp/z704/labrun.sh "$HOME/Developer/zigmini-gateway-wt/bug448-repro-704112bc" 448-<label> 900 env ZGW_OMO_BIN=/private/tmp/z704/engine448/node_modules/.bin/omo bun test ./test/contract/handoff-paused-child.contract.test.ts --timeout 300000
/private/tmp/z704/labrun.sh "$HOME/Developer/zigmini-gateway-wt/bug448-repro-704112bc" 448-<label> 900 bun test ./test/contract/handoff-paused-child.contract.test.ts --timeout 300000 -t '^seq1p '
```

**Before you merge the test**

- **healed needs an engine without the fix.** It takes the contract engine of the checkout. Once the patch manifest contains the fix, no record gets stuck and both healed tests fail at their first check. They then need another source for the old engine, or have to be removed.
- **Time:** the whole file takes about 6 minutes, over half of it in the two healed tests.

**Failed runs on the way.** The whole file failed three times on the fixed engine before it passed. All causes were in my trimmed test:

| Log | Cause | Check after the repair |
| --- | --- | --- |
| `448-final-fixed.log` | It waited for the wrong idle event, and wrote a slot registry with no active slot. | `448-final-part.log` passes |
| `448-final-fixed2.log` | Folder watchers were reopened for each wait and lost a change (4 of 80 tries). | One standing watcher: 0 of 160 lost |
| `448-final-fixed3.log` | Slot a was sometimes drained before the parent was detached, so nothing was paused. | seq4 passes 20 of 20 |

The whole file has passed once in its final form.

## 6. Safety and cleanup

- The production process list was the same before and after every run, with no LAB_PROD_CHANGED or LAB_REFUSED. Nothing was committed and no engine file was changed.
- No process from my runs is left. The test processes still running started after my last run ended, or belong to another worktree.
- **Correction to the first report:** the engine's task host leaves a small `/private/tmp/omo-rpc-<hash>` folder behind for each harness, and the harness does not remove it. 297 such folders have appeared since 15:05, from my runs and other work together. I removed the two that my logs prove are mine and left the rest.
- `/private/tmp/z704/tmp` also holds small shared folders (`omo-host-warmup-*`, `zgw-test-no-tailscale-*` and similar). I could not tell which are mine, so I left them.
