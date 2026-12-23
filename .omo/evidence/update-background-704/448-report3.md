# Bug 448, part 3: the abort mark, strict sequences on revision 24

**Interim report.** Parts 1 to 4 are done. Part 5 (healed) is written and type-checked but **not run**, because heavy commands are stopped. The owed run is in section 6.

## 1. Verdict

- **The second defect is fixed in the clone** `/private/tmp/z704/engine448b`, in one file. On that engine all five sequences pass with strict assertions, and seq3 passes 5 of 5.
- **Its cause is now CONFIRMED.** The child's real `agent_end` carries `aborted: true, abortSource: "user"` before the fix and no mark after it.
- **seq3 fails on the unmodified revision 24**, as it should: `interrupted`, and the answer does not reach the parent.

## 2. The change

Against the revision 24 file; it is the only file that differs in the clone:

```diff
--- a/core/agent-abort-provenance.js
+++ b/core/agent-abort-provenance.js
@@ -21,7 +21,10 @@
     }
     join(source, isStreaming) {
         if (source === "user" && (this.#agentEndEvent !== undefined || this.#agentEndBoundaryOpen)) {
-            this.#source = "user";
+            // zigmini bug 448: once the run's agent_end is out, its event alone carries this Stop. #source is cleared only by an agent_end,
+            // so set here it marked the next run as aborted by the user: a child that finished after a pause was recorded as interrupted.
+            if (this.#agentEndEvent !== undefined || this.#source !== undefined)
+                this.#source = "user";
             if (!this.#lateUserJoinDelivered)
                 this.#lateUserJoin = true;
             const event = this.#agentEndEvent ?? this.#settlingAgentEndEvent;
```

The second half of the condition keeps today's behaviour for one case: the next run is already being aborted by the system while the boundary is still open. A Stop then still turns that run's mark into `user`.

## 3. Proof that a late Stop still counts for the run it joined

CONFIRMED by code reading, revision 24 line numbers. "Late" means after the run's `agent_end` was sent and before `closeAgentEndBoundary`.

1. **While the boundary is open, `currentSource` still answers `user`.** `endAgentEnd` and `closeAgentEndBoundary` set and clear the settling event together with the open flag. `join` writes `abortSource = "user"` on that event, and `currentSource` falls back to it.
2. **Every reader of `currentSource` reads it before the boundary closes, or belongs to a later run:**

| Reader | When it reads |
| --- | --- |
| `agent-session.js:3200` (abort cause) | at `agent_end`, before the boundary opens |
| `modes/rpc/session-record-stream.js:40` | while `agent_end` is sent |
| `modes/rpc/client-admissions.js:189` (called at :58) | while `agent_end` is sent |
| `modes/rpc/session-relocation.js:41` | while `agent_end` is sent |
| `modes/rpc/session-relocation.js:46` | while `agent_settled` is sent; the close follows in the `finally` block (`agent-session.js:2693`) |
| `modes/interactive/interactive-mode.js:4521` | when the terminal UI draws an aborted message; I did not trace this one further |

   `get_state` does not read it. It reports a copy saved at `agent_end`.
3. **`takeLateUserJoin` is unchanged.** It uses its own flags, so `session_abort` is still sent.
4. **Cancelling a retry or continuation is unchanged.** It depends on `userOwned`, which `join` still returns, and on `_recordUserAbort` (`:9032`, called after `:9039`).

I also ran six orders of calls through both versions of the class. Four give identical results: a Stop during `agent_end` delivery, a Stop of a running run, a Stop that joins a system abort, and the case kept by the second condition. Two change, both only for the next run, which is no longer marked.

**Related finding, not changed (CONFIRMED by code, effect not run).** The same late Stop sets `_suppressQueuedContinuationAfterUserAbort`, which is cleared only at the next `agent_end` (`:3336`). The next run therefore gets no automatic retry or compaction continuation if it fails. That is outside this file and was not needed for these sequences.

## 4. The child's real events in seq3

Recorded inside the child by a test-only extension; no engine file was changed for this. Files: `448-r3-agent-end-r24.jsonl` and `448-r3-agent-end-fixed.jsonl`.

| Child event | Revision 24 | With the fix |
| --- | --- | --- |
| First run ends (context too long) | `error`, not marked | `error`, not marked |
| The parent's pause aborts the compaction | `session_abort` | `session_abort` |
| **Resumed run ends normally (`stop`)** | **`aborted: true, abortSource: "user"`** | **not marked** |
| Parent's record | `interrupted` | `completed` |

## 5. Sequences

Tree: `~/Developer/zigmini-gateway-wt/update-background-704112bc`. Logs: `/private/tmp/z704/logs/`.

| Sequence | Engine | Result | Log |
| --- | --- | --- | --- |
| all five, one run | engine448b | 5 pass | `448-r3-full2.log` |
| seq3, five times | engine448b | 5 pass | `448-r3-seq3x5.log` |
| seq3 | revision 24, unmodified | fails: `interrupted`, answer not delivered | `448-r3-seq3-r24.log` |
| seq1p | revision 24 with the child-side bug 448 fix switched off | fails with the original symptom | `448-r3-seq1p-448off.log` |
| seq3 with event recording (my worktree) | revision 24 / engine448b | fails / passes | `448-r3-agent-end-r24.log`, `448-r3-agent-end-fixed.log` |

The seq1p run on `/private/tmp/z704/engine448off` shows that the adapted file still detects bug 448 itself.

`448-r3-full.log` failed because of my first adaptation. I tried to pause the parent with the gateway's Stop, but `interrupt` with scope "stop" writes no hold.

### What changed in the test, and why

- **How the parent gets paused on slot b.** The revision 24 drain writes no `unattended` hold, so a reopened parent no longer pauses its children in this setup. seq1p to seq4 now open the parent on b with `attended: false`. A successor host does the same when it reopens a parked session. It writes the same hold, and the parent pauses and resumes its children by itself, as in the incident.
- **New assertion:** after the drain, the parent's session file contains no `unattended` hold.
- **Stricter:** every sequence, including seq3, must end `completed`, not paused, with the answer delivered and `task_send` accepted.
- **Removed:** the two healed tests, and the wait for the parent to be detached before the drain. That wait only served the old drain's hold.
- **Not covered:** the parent is idle at the drain and the children run on the task host, so these sequences do not exercise the new move at a step boundary.

The test is 173 lines and the fixture 101. Both type-check and are uncommitted. They are the only files I added there.

## 6. Still owed: healed on three and four generations

Written as `test/contract/zz-healed-generations.contract.test.ts` in my own worktree, type-checked, **never run**. One run, three tests, about 10 minutes (estimate):

```
/private/tmp/z704/labrun.sh "$HOME/Developer/zigmini-gateway-wt/bug448-repro-704112bc" 448-r3-healed 900 env ZGW_OMO_BIN=/private/tmp/z704/engine448b/node_modules/.bin/omo H448_REV24_WITHOUT_FIX=/private/tmp/z704/engine448off/node_modules/.bin/omo H448_TREE="$HOME/Developer/zigmini-gateway-wt/update-background-704112bc" bun test ./test/contract/zz-healed-generations.contract.test.ts --timeout 300000
```

| Test | Generations 1 and 2 | Parent at the drain of generation 2 |
| --- | --- | --- |
| detached | 5.1.79-zgw.23 | no client attached |
| attached | 5.1.79-zgw.23 | client attached |
| all 24 | revision 24 with the child-side bug 448 fix off, so that a record can get stuck | no client attached |

Generation 3 is engine448b in all three. Each test then moves on to a fourth generation, also engine448b, and records the pause registry, the holds and the child's record at every step.

**What I expect from the code (ESTIMATED, not run):**

- **The record recovers in all three cases, even without a new hold.** The run fence that the failed pause added already makes the parent's pause number higher than the registry's, and that alone starts a new pause and resume pass on the reopen.
- **Side effect to watch:** for the same reason, a parent that has been through one pause pass can start another on its next reopen, on revision 24 too. That pass would also pause children that are running normally and cut their current tool call.
- **Possible exception:** two failed passes in a row with no input to the parent in between leave both numbers equal. The engine then only repeats the old resume, which a task host from before the fix refuses.

## 7. Safety and cleanup

- The production process list was the same before and after all seven runs, with no LAB_PROD_CHANGED or LAB_REFUSED. None of my runs is running or waiting for a slot.
- The built revision 24 engine was only read. Nothing was committed.
- Kept for the owed run: `/private/tmp/z704/engine448off` and the healed test. Kept as evidence: `/private/tmp/z704/448-agent-end-ext.ts`, and the `zz-seq3-*` files in my worktree. I will remove `engine448off` after the owed run.
- Not cleaned: `/private/tmp/omo-rpc-*` folders, which the engine leaves behind and which I cannot separate from those of other work.
