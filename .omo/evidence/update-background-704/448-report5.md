# Bug 448, part 5: state at the stop order (20:15)

## 1. In short

- **A, running child: no defect on the unfixed engine.** An update through the gateway does not move a running child; it finishes on its old host. Part 2 of the fix is therefore not built.
- **Stuck record: the blocker is proven, and the fix is ready but not run.** With the official engine 6 of 11 uninstrumented tries failed. Wherever the child's holds were recorded, every failure has an extra `unattended` hold and no pass has it.
- **Fix: part 1 only**, one place in `agent-session.js`, in `/private/tmp/z704/engine448c`. Unit checks pass. No contract test has run on it.

## 2. CONFIRMED

### Running child (code and runs)

- The gateway's engine is itself a host process, and `decideEnsureAction` (`host-ensure-client.js`) never upgrades another host from such a process. With an engine of a higher upstream version (`2026.11.18-4`), no new task host appeared within 60 s (`448-r5-moved-24.log`, `448-r5-moved-24b.log`).
- In `448-r5-running-24b.log` all four cases pass on the unfixed engine: model answering, tool running, between two steps, and the parent pausing the child. Each step ran exactly once, the result reached the parent once, no hold was left, and `task_send` was accepted.
- **So the version bump you mention does not replace the host here.** I found no way for a gateway update to hand a working child to a new host, except the cleanup in section 3.
- **Correction:** I said earlier that a higher upstream version moves a running child. That holds only when the asking process is not a host, for example `omo` in a terminal.

### Stuck record (runs)

| Log | Try | Child's holds at generation 3 | Record |
| --- | --- | --- | --- |
| `448-r5-healed-24b` | detached, all 24, detached, attached | no `unattended` | `completed` |
| `448-r5-healed-24b` | attached, all 24 | **`unattended`** | `held_by_user`, still paused |
| `448-r4-diag2` | detached | no `unattended` | `completed` |
| `448-r4-diag2` | all 24 | **`unattended`** | `held_by_user`, still paused |
| `448-r4-healed` | all three | not recorded | `held_by_user`, still paused |

- Attached, detached and all 24 have each failed at least once and passed at least once, so the case is not what decides.
- The old task host ends because its owner is gone: the host log says `owner_gone shutdown`. This happens only while the child is quiet, which is the case for a stuck record.
- In both failures of `448-r5-healed-24b` the hold is written while the new host opens the child, before the parent's pause arrives. The parent's Resume then releases only its own hold.

### Not valid as evidence

- `448-r5-healed-24.log` (6 passes): my extension pressed a Stop by mistake. The extension is fixed. The log is used only for the `owner_gone` line.
- `448-r5-running-24.log`: 3 of 4 cases failed because my test sent `task_send` before the result could arrive. The rerun waits for it.

## 3. ESTIMATED or open

- **Why the new host opens the child by itself.** Only a host that reopens a parked session opens it unattended. Such a park record needs a host that was draining, but by code `owner_gone` is a plain stop and leaves none. I have not found who writes the record. The fix does not depend on the answer.
- **The old-host cleanup could stop a working child.** `rpc-host-gc.ts stop` runs during an update. By code its rule checks the version, the parent process and connected clients, **not** whether a child is working. If the parent of a working child has not been reopened yet, its host has no client and could be stopped. Not reproduced. This is the one place where `interrupted-run` could matter.
- **Side effect:** a parent that has been through one pause pass starts another on the next reopen (CONFIRMED earlier). Whether that cuts a running tool call is not measured yet.

## 4. The fix

```diff
--- a/core/agent-session.js
+++ b/core/agent-session.js
@@ -7107,6 +7107,10 @@
             this._runResumeTurn = undefined;
         if (!released.released || released.otherHoldLive)
             return released;
+        // zigmini bug 448: `unattended` only says that a host reopened this child before anybody attached. The owner of the run asks for it
+        // to go on, which attends it as a person's resume does. A user's Stop and a newer pause have answered above and still hold it.
+        this._engineTurnHold.attend();
+        this._engineTurnHold.release(["unattended"], "run_resume");
         if (this._engineTurnHold.isHeld())
             return { ...released, otherHoldLive: true };
         // A person resumed the child since: its own turn runs or has ended, so the repeat starts no second one.
```

Unit checks with the real `resumeForRun` and hold classes; only the start of the turn is a stand-in:

| Case | Official 24 | With the fix |
| --- | --- | --- |
| Reopened unattended, then the parent resumes | no turn | one turn |
| The same Resume twice | no turn | still one turn |
| User's Stop after the pause | blocked | blocked |
| Newer pause of the parent | blocked | blocked |

## 5. Runs still needed

| Run | Minutes in the slot | Based on |
| --- | --- | --- |
| Three healed cases on the fix, two tries each | 15 | same run without the fix: 14.8 (another took 11.6) |
| The same again, for 12 tries in all | 15 | same |
| Five sequences of handoff-paused-child on the fix | 2 | 1.9 |
| Side effect, attended and unattended | 3 | estimate, never run |
| **Total** | **35** | |

- **Waiting for a slot comes on top.** So far it was between 0 and 10 minutes per run.
- 12 tries are enough: with the failure rate seen so far, 12 passes in a row by chance are practically impossible.
- **Optional, 15 minutes:** one more healed run without the fix, to find out who writes the park record.
- **User's Stop before and after the move:** there is no move to test, so this is covered only by the unit check above. A contract test for a Stop on a stuck child would need new test code and about 4 more minutes.
- When you merge the fix, the patch, the manifest and the engine build in your worktree need your usual checks. They are not in these numbers.

### Time used so far in part 5

| Log | Test minutes |
| --- | --- |
| `448-r5-moved-24` | 8.4 |
| `448-r5-moved-24b` | 1.5 |
| `448-r5-running-24` | 1.7 |
| `448-r5-running-24b` | 2.7 |
| `448-r5-healed-24` | 11.6 |
| `448-r5-healed-24b` | 14.8 |

## 6. Safety

- None of my commands is running or queued.
- Production: gateway 30039 and bridge 2681 were unchanged in every run. The old bridge 49006 ended during `448-r5-running-24`, as you expected; that is why it ends with exit 90.
- Nothing was committed. Your worktree and the built engine were only read.
- Removed: `engine448c-next` and `engine448next`. Kept for the owed runs: `engine448c`, `engine448off` and the `zz-*` tests in my worktree.
