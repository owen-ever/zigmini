# Bugs 668 to 676: work stall watch fixes (work 29415ff1)

Branch `fix/stall-watch-668-676-29415ff1`, base origin/dev `3f19abde8`. The bugs were found by the isolated retest of 2.6.2-beta
(work 06eaa8a4). "Confirmed" means shown by a failing test or by the traced code flow; "estimated" means not traced.

## Per bug

| Bug | Cause | Fix | Unit guards (fail before, pass after) | Real engine |
| --- | --- | --- | --- | --- |
| 668 | Confirmed: the status-request verdict counted from the request, not from the end of a question or wait that came after it. | `47cc6fa64` | 3 guards (`watcher-before-fix.txt`) | Not reproduced on the base code. The receipt comes about 120 ms before the next `agent_start` (`668-order.md`). The broken card came 15051 ms after the receipt (window 15000 ms); estimated reason: the engine's `session_lifecycle` frame after the answer makes the watcher wait first. |
| 669 | Confirmed: "life again" was counted from main's receipt (`card.updatedAt`), and the run steps that showed life were lost at a reconnect. Each state read reads only the entries after the one before, so a reconnect read cannot stand in for them. | `602b5a866`, `4096058ce` (model replies in the session file) | 3 guards; the restart guard reads the work after its turn, as the real router does | Restart case fails before, passes after; control passes on both. The late-receipt case does not occur: the gateway records main's receipt about 100 ms after the answer (`src/hub.ts` `ackMainInput`). |
| 670 | Confirmed: a reconciliation ended the kept error but left no evidence of life, and the card closes only on life. | `4096058ce` | 3 guards (1 bug, 2 controls) | Fails before, passes after. |
| 671 | Confirmed (code flow): an engine disconnect overwrote `waiting_input` with `omo_disconnected`, though the wait depends on the gateway's decision. | `304688feb` | 3 guards | Not reproduced: after the restart the question was rebound live and the engine reported the work running. |
| 672 | Confirmed (unit, engine reconnect with the gateway up): a command still to be sent counted its confirmation time from its making, so an outage over 10 minutes made it overdue at the reconnect. | `3b5de0571` | 2 guards | Not reproduced: the command was sent at the reconnect with no alert. |
| 673 | Confirmed: (1) every end of an engine wait gave a new window; (2) a sub-task's heavy runs moved the quiet start of a parent whose model call was quiet. | `25cd26a8e` | 4 guards | (2) fails before, passes after. (1) does not occur: the engine writes `engine-turn-start` when the wait ends. |
| 674 | Confirmed: three recovery cases after the 30 s bound (`674.md`). | `558f4b03b` | 8 guards in `work-recovery.guards.ts` | R1, R2 and R3 fail before, pass after; both controls pass. |
| 675 | Confirmed (code flow): a git guard card closed as expired by a recheck did not end the work's wait for input. | `0010b8e68` | 1 guard | No scenario: the gateway's 120 s deadline closes the card before the report. |
| 676 | Confirmed: a command waiting behind one whose receipt is unknown stayed `command_sending` with no wake time. | `fd8ac87a7` | 2 guards | Fails before, passes after. |

Design: `docs/work-watcher-design.md` (`19918f8be`, wording in `ae96b3d33`). Mutation anchors moved with the changed lines: `d2d483759`.

## Real-engine runs

- Tests: `test/e2e/work-watch-retest-a.test.ts` (668, 671, 672, 674, 676) and `test/e2e/work-watch-retest-b.test.ts` (669, 670, 673),
  on the real gateway, bridge and contract engine; run on demand, not in `test:all`.
- Base code (engine `5.1.79-zgw.21`): `real-engine-a-before-fix.txt`, `real-engine-b-before-fix.txt`, reports `real-engine-a.md`, `real-engine-b.md`.
- Fixed code: `real-engine-b-after-fix.txt` (4 pass, 0 fail, engine `5.1.79-zgw.21`); `real-engine-a-after-fix.txt` (13 pass, 0 fail,
  engine `5.1.79-zgw.22` after origin/dev `07d5b1369` was merged).

## Tests and mutation

- New tests: 21 watcher guards (`test/unit/work-watch-retest.guards.ts`) and 8 recovery guards. Every one is a mutation guard (100 %).
- Recovery mutation run of the sub-task: seed 1375571272, 16 of 16 killed (`674-mutation.md`).

## Final gate

- `test:all` at c76674105 (origin/dev cb891beec + this work): exit 0, 8195 pass, 0 fail (`test-all-c76674105.txt`).
- Mutation run before the merge, selection seed 1223417319: 105 files, 104 passed. One survivor in the bug 113 file
  (`decision-reconcile`, seed 139392871) on the bug 671 line; a new guard in `test/unit/decision-reconcile.guards.ts` kills it
  (same seed 16/16, new seed 718668830 16/16). Details: `mutation.md`, raw records: `mutation/`.
- `test:all` at a313c4958 (c76674105 + the guard fix + origin/dev f44e3bd5e, Sonnet 5.6): exit 1, 8198 pass, 3 fail, all of them
  assertions that count processes on the whole Mac by a fixed name (`processesNaming`): agent-terminal-handles QA-T13-H restore
  (:206), QA-T13-F abort (:218), forced-takeover :133. Work 679's `test:all` ran the same contract files 34 s later
  (`test-all-a313c4958.txt`). Checks at a313c4958 (main commands 44 to 46): both files pass alone; two runs at once bring the
  agent-terminal-handles failures back (`qa-t13-forced-takeover-check.txt`); forced-takeover passes 5 of 5 alone and fails at :133 in
  the first of two runs started 10, 20 and 30 s apart (`forced-takeover-offset-check.txt`). Main accepted these failures as
  interference between runs; the test isolation defect is recorded and fixed in a separate work.
