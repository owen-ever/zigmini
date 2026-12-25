# Report: bug 791, part A fixed, part B reproduced only

Files: src/work-watch.ts, docs/work-watcher-design.md (5.2: row 13, 3 bullets), test/unit/work-watch-admission.guards.ts and .test.ts (new), test/mutation/work-watch-admission.test.ts (new), test/unit/work-watch-verdict.guards.ts (shared world: refused open, dispatch), test/unit/work-watch.test.ts (state of 2 assertions and their names), test/unit/work-admission-resend.guards.ts (new, part B, not wired). src/work.ts is unchanged.

Required behavior and the guard that proves it (work-watch-admission.guards.ts)
1. Failure shown, state unresponsive + stopped: "whatever waits behind it" (nothing, instruct, merge notice, cancel), "a merge notice that failed when an instruction waits behind it".
2. Cause in the note: "the note says why".
3. Normal again after the resend: "when the resend succeeds".
4. Ten minutes from the first failure: "the ten minutes count from the first failure", "sent and comes back between its failures", "wait for a running summary", "before a gateway restart".
5. One notice per command: "one notice per stuck command" (newer command, reconnect, restart, no session file, then a new failure).
6. No second notice: "a refusal reconcile told main about" and its pair; "a failed merge notice main was told of (bug 648)".
7. Text: "the notice names the command, the cause and the time". The wording itself was only read, not tested.
8. Next judgement: "the ten minutes count from the first failure"; the shared world also checks after every evaluation that it is ahead.

Results
- Before the fix: 87 pass, 18 fail, 105 tests across 5 files (before-fix.txt, repro.md).
- After the fix: 479 pass, 0 fail, 479 tests across 17 files (after-fix.txt).
- After the last edits: 212 pass, 0 fail, 212 tests across 9 files (after-fix-final.txt). The reconcile, work-status, work-broken-card and work suites ran only in the 479 run; the source edit after it only split the sourceKey line in wakeMain.
- bun run typecheck: exit 0 (typecheck.txt). The first run failed with 3 type errors in the new guards file, now fixed.
- Mutation: seed 1352667186, all 25 candidates, killed 25/25, no EQUIVALENT entry (mutation.txt).
- Anchors and EQUIVALENT ids of all suites for src/work-watch.ts: one anchor (work-watch-merge-wait) had gone stale by my edit; the line is restored. Checked by text search; the other mutation suites were not run.
- Part B: the 3 GUARDS fail as claimed (opens 2 instead of 3, both commands pending); the 4 KEPT_GUARDS pass.

Points to know
- Deviation from point 1: when the judged command was accepted and only a later merge notice or no-report instruct failed, the card still follows the judged command. The existing bug 648 guard requires stall_unconfirmed there, and a failed notice would otherwise hide a running or broken work. That alert now uses the same key per command.
- verdict() alone gives next Infinity until the first evaluation saw the failure; the evaluation follows each change of a command.
- Two guards were added after the before-fix run and not run on the old source: "a cancel that fails is told although..." and "pair: a notice whose receipt is unknown...". The mutation run used both.
- Who reads the old state: src/work-status.ts takes state and stopped as they are; the sort rank goes from 3 to 2, and slot order and clearing do not change. flagged() is now true for it, so each event of the work judges it again. The verdict key holds state, reason and note, so a new cause refreshes the board. src/housekeeping does not read the verdict. work-refused-resend.guards.ts compares reasons only. web/DESIGN.md stays true and is unchanged.
- The notice says what starts another try today. When part B adds a timed retry the text stays true but incomplete.
