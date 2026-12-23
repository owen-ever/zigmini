# Improvement 514 F2 part A (slot engine) - gate review

Reviewer: omo-native-gate-reviewer (Claude Opus 5.5), read only. Tree ~/Developer/zigmini-gateway-wt/hs514-qa1-e41deb71 at f8d18b2fd, base 9bcd4e1b0. No test was run, no file in that tree changed. No ulw-loop attempt dir exists (agentToolkit status: none), so this file is the fallback location.

## recommendation

REJECT (one BLOCKER, three MAJOR).

## originalIntent

Several agents on one Mac share one heavy-slot folder: a gateway-published total, fair waiting order (request order, significantly shorter first with an overtake limit), owner-only cancel that ends the whole command tree, an input-changed marker, and bilingual texts, without breaking copies from bef
ore 514.

## desiredOutcome

No interleaving lets new copies exceed the total or a kind cap; nobody waits for ever; a stop or cancel ends exactly the caller's own command and leaves no files; a sub-task or session can stop only its own commands; texts in both languages; exit status of the wrapped command always returned (IS-17)
.

## blockers

1. BLOCKER - violatedCriterion: plan todo 8 "Without a pid: every holding or waiting command of the caller's session" and Must NOT "cancel never touches another session's commands".
   evidencePointer: src/heavy-cancel.ts:66-69 (owns) with :92 (`target === null ? owns(caller, command)`).
   Sequence: sub-tasks S1 and S2 of the same main session both run `zigmini heavy test -- ...`; both slot records carry `root: R` (src/heavy-slots.ts:146-150). S1 runs `zigmini heavy cancel` without a pid. readSessionHeader gives S1 `root = R`; owns() is true for S2's run through `target.root === ca
ller.root`; a cancel file is written for S2's pid and S2's test run is stopped (exit 143). No test covers a bare cancel from a sub-task with a sibling running (heavy-cancel.guards.ts "without a pid a session cancels all its own..." uses top-level sessions only).
   Smallest fix: for `target === null` select `command.session === caller.file || (caller.root === null && command.root === caller.id)`; keep owns() for an explicit pid. Add the sibling case to that guard.

2. MAJOR - violatedCriterion: IS-17 (the wrapper always returns the wrapped command's own exit status); brief point 5.
   evidencePointer: src/heavy-slot.ts:847 (writeEnd in the finally) and :1039-1044 (writeEnd has no catch).
   Sequence: the command exits 0 while the disk is full (the very state 514 reports as disk_blocked); writeFileSync of `.end-*.tmp` throws ENOSPC; the exception replaces `return outcome.status`, the history line is skipped, the slot is released, main() rejects and the process exits 1 with a stack. T
he history write has the same risk and is handled (historyFailed); the end record is not.
   Fix: wrap writeEnd in try/catch, notice a bilingual `HEAVY_END_FAILED` line, keep the status; one guard like "a history line that cannot be written...".

3. MAJOR - violatedCriterion: brief point 3 "a git that never answers holds nothing"; src/heavy-input.ts header claims the git is "left to end".
   evidencePointer: src/heavy-input.ts:37-41 and :61-77, src/runtime/tree-state.ts:47-55 (Bun.spawn with no timeout).
   Sequence: git hangs (stuck fsmonitor or network folder). boundedState resolves null after 10 s and `running` is cleared in finally, so each INPUT_CHECK_MS (30 s) tick spawns a new `git rev-parse` + `git status` pair that never ends: about 2 processes per 30 s for the whole run (360 for a 90-minut
e test:all), all left behind after the run. changedFiles uses runGit with `timeout` + SIGKILL (heavy-turn.ts:100-104); the input watch uses a second git runner without one.
   Fix: give tree-state git an optional limit (Bun.spawn `timeout`, `killSignal: "SIGKILL"`) and pass GIT_LIMIT_MS from inputState, or keep `running` set until the spawned git has exited.

4. MAJOR (test gap) - violatedCriterion: brief point 6 "texts for ... cancel ... with tests in both languages"; plan todo 8 acceptance names the Korean texts ("처리하지 않음", "헤비슬롯 명령의 주인이 아닙니다.").
   evidencePointer: test/unit/heavy-cancel.guards.ts:118-190 pass `notice: () => {}` or only check that the line contains the pid; test/unit/heavy-cancel.test.ts:111,114 check the pid and the English `HEAVY_CANCELLED` prefix only. No test in the repository contains any of the five cancel texts of sr
c/heavy-cancel.ts:24-41 or the Korean `cancelled` text of src/heavy-slot.ts, in either language.
   Fix: one guard that runs needPid/none/notOwner/taken/oldCopy with lang ko and en and compares the lines (and that the en lines hold no Hangul).

## Notes (MINOR, not blocking)

- src/heavy-schedule.ts:275 + src/heavy-slot.ts:301: a sidecar temp `.wait-<pid>.order.tmp` left by a failed rename or a kill during writeRunOrder matches no reap pattern and is not removed by acquire's finally (it removes only the sidecar). Proved from the regex. Fix: add `order\.tmp` to the reap r
egex and `rmSync(temp)` in publish's catch.
- src/heavy-input.ts:76-77 and src/heavy-slot.ts:819-824 (suspected, depends on Bun's unhandled-rejection exit): a write error of input-changed.json in a `void check()` timer, or a non-ENOENT error of takeCancel in the cancel interval, is thrown outside any await; if it ends the runner, the detached
 command group runs on without a slot and without an end record. Catch both and notice.
- src/heavy-cancel.ts:103-110: a 514 runner that ends within one poll after the cancel file was written never reads it; the canceller reports "older copy" and exits 1. Wording only.
- Duplicates: the old-exclusive rule `total-1 && total-2` is in exclusiveHolder (heavy-slot.ts:375-378) and again in slotUsable (:563-564); `estimateBySize(...) ?? estimate(...)` is in rank (heavy-schedule.ts:176) and holderOf (heavy-queue.ts:50); the owner predicate of cancel (heavy-cancel.ts:66) d
iffers from heavyOwned (heavy-slots.ts:400) by the sibling-root clause.
- Overtake counting (heavy-turn.ts:73-87) counts every later-requested holder, also one that started for another reason (other kind, backfill); this only makes a long waiter reach its limit sooner (conservative).

## userOutcomeReview

Claims, order, stop path, and wait line meet the goal from the code: I found no interleaving that breaks I1, and the five-short-commands limit is correct and tested. The user-visible defect is cancel scope. A sub-task that uses the documented `zigmini heavy cancel` (the common rule tells agents to) 
can stop a sibling work's run. A full disk also turns a green run into exit 1.

## Checked and found right

1. Claims: attempt() claims and then recounts all live `total-*` and `<kind>-*` owners (heavy-slot.ts:403-409, 482-488). Higher names left from a larger total are counted, and a shrinking total only makes new claims step back (guards 899-920). Exclusive claims total-1..max(total,2) and needs no othe
r total owner. The old-exclusive pattern blocks new claims. Backfill skips only another pid's exclusive-wait (blocked(), :387-389) and is bounded by the holders' window (heavy-turn.ts:95-98). Reap re-checks the owner under a claimed guard. A reused pid keeps a slot (fewer starts, never more). A coll
ision sets restart and jitter, and turn() orders the retries by rank. Waiters below an unusable first-ranked waiter claim after r seconds. Exclusive and non-exclusive waiters cannot deadlock: with no holders the window is 0 and the exclusive waiter is usable.
2. Order: one rank() and one schedule(), used by both the engine and the cards (heavyQueue in heavy-slot.ts:676 and work-status.ts:358). Per-pass `moves` caps overtakes. The guard "five short commands at once: only four go ahead of a long one" (heavy-schedule.guards.ts:104-107) expects [2,3,4,5,1,6]
, and without `moves` the result is [2,3,4,5,6,1], so the guard fails. The acquire-loop variant is in heavy-slot-order.guards.ts:182. Broken or missing order, history, and sidecar files mean request order. An unreadable file reports once, and an unwritable sidecar reports once and the wait goes on (
guards 266, 384, 399). Capacity falls back to 2.
3. Stopping: stopGroup collects only the descendants of this process's own child and signals each pid while its lstart is unchanged. It signals the group only while the leader is the collected one or members remain (process-tree.ts, heavy-slot.ts:997-1036, guards 342-363). A stop during the wait or 
the gate is kept by first.signal and checked after the gate, with no await before spawn+bind. The acquire, cancel, and untilGone loops each await a real sleep. changedFiles is bounded and killed. Exit statuses: 124 for the limit, 128+n for a signal, 143 for a cancel, 2/3/5 for refusals.
4. Cancel: the removed file is the answer. An older copy gets file removal and exit 1. A caller without a session needs a pid. A non-owner gets exit 4 and no file. Reap removes the cancel files of dead pids. The blocker above is the sibling scope of a bare cancel.
5. Files: the acquire finally removes the marker, temp, sidecar, and exclusive-wait. The slot is released after the end record. End and claim temp files are reaped once their writer is dead. The exceptions are the `.order.tmp` note and blocker 2.
6. Texts: usage, the refusals (nested, rules, disk), the limit line, and the wait line are in both languages with tests (heavy-slot.guards.ts:1102-1123, heavy-slot-order.guards.ts:339-354, 414-420). Earlier blocker 4 (the wait line) is resolved. The cancel texts are untested (blocker 4).
7. Slop and overfit: guards compare behavior through real files and seeded race schedules, not implementation text. The constants-pin guard is a decided-values check (task-4-values.md) and acceptable. The duplicates are listed under Notes. Comments match the code except heavy-input.ts "left to end" 
(blocker 3).

## Evidence gaps

- No code-review report or executor evidence was handed to this review, so I could not confirm the skill-perspective (remove-ai-slops / programming) coverage of a code-review report. My own pass is above.
- Bun's behavior on an unhandled rejection in a timer callback was not reproduced (read-only brief). That note stays suspected.
- Test results come from the queued run on this tree, not from this review.
