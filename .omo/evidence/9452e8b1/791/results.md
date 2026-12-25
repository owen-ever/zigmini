# Bug 791: results of parts A and B

## Part A (src/work-watch.ts, commit ca49e4ed9)
- Before the fix: 87 pass, 18 fail (before-fix.txt). After: 479 pass, 0 fail (after-fix.txt); after the last edits 212 pass, 0 fail (after-fix-final.txt). Typecheck exit 0.
- Mutation: seed 1352667186, killed 25/25, no EQUIVALENT entry (mutation.txt). Again with the alert text of part B: seed 1931873549, killed 25/25 (part-b-mutation.txt).

## Part B (src/work.ts)
- Before the fix: 6 pass, 12 fail, 18 tests (part-b-before-fix.txt). 11 guards failed because no further try came. The guard of the ended work failed in its own setup (unresolved_work_commands). Its setup was corrected, and it was not run again on the old source.
- After the fix, on a tree that also held the staged changes of bugs 794 and 802: 895 pass, 0 fail, 895 tests across 42 files (part-b-after-fix.txt). These are the work, work-watch, reconcile, decision-reconcile and housekeeping unit tests.
- Mutation, first run: seed 1931873549, killed 11/12 (part-b-mutation.txt). Survivor: the deletion of `this.refused.delete(workId);` in readEvidence, a line this change did not touch but whose region it is in. A guard was added for it: a try that opens the session but whose read is refused for now.
- With that guard: 19 pass, 0 fail (part-b-after-guard.txt), typecheck exit 0 (part-b-typecheck.txt), mutation seed 425117411, all 12 candidates, killed 12/12, no EQUIVALENT entry (part-b-mutation-2.txt). src/ did not change between the 895 run and this one.
- Not run here, by the parent's decision: the mutation files work-recovery and reconcile-work, whose regions overlap the changed lines. Their anchors and EQUIVALENT entries still match (text search over all suites: 256 anchors, 17 entries).

| Point | Guard in work-admission-resend.guards.ts |
|---|---|
| 1. A refusal that can pass arms a try, one for good does not | the three "the session opens again" guards; kept: "a refusal for good is not tried again by time" |
| 2. The delay grows and is not reset | "the delay doubles", "a new command that is refused while a try waits", "after a good read ended the wait", "after a late refusal for good ended the wait" |
| 3. retry_after_ms | "a time the engine asked for is kept", "a time ... longer than 30 seconds is the first delay" |
| 4. In order, no second prompt, ended work, disconnect, stop | the three "once and in order" guards, "commands that went out by another try", "a try that opens the session but whose read is refused", "an ended work"; kept: "a disconnect ends the tries", "a stopped router tries nothing" |
| 7. Router and watcher together | "the card and main over the whole story" |
