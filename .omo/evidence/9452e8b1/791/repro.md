# Bug 791: reproduction on the unchanged source (98d0431b5)

Command, from the worktree, through the heavy slot. scratch-791.test.ts only ran the guards of work-admission-resend.guards.ts and was removed after the run:

    env -u ZIGMINI_HOME -u ZGW_HOME bun host/heavy-slot.ts run test --clean-env -- bun test ./test/unit/work-watch-admission.test.ts ./test/unit/scratch-791.test.ts ./test/unit/work-watch.test.ts ./test/unit/work-watch-verdict.test.ts ./test/unit/work-watch-retest.test.ts

Result: 87 pass, 18 fail, 105 tests across 5 files. The full output is before-fix.txt.
- 13 fail: every guard of work-watch-admission.guards.ts (part A).
- 2 fail: the two assertions of work-watch.test.ts that now expect the "stopped" display (correction 1 of the parent).
- 3 fail: the resend guards of part B. Their 4 KEPT_GUARDS pass.

## Part A

| Claim | State | Basis |
|---|---|---|
| A new command behind the failed one turns the card into "running/command_sending" | confirmed, reproduced | guards "a merge notice that failed when an instruction waits behind it" and "when the resend succeeds": actual 'running/command_sending' |
| The failed command alone shows "unknown/command_admission_failed" without a cause | confirmed, reproduced | guard "whatever waits behind it", case 0; the note guard finds 1 note for 3 causes |
| Main is never told in either case | confirmed, reproduced | guard "the ten minutes count from the first failure": the next judgement is Infinity and there is no alert |
| Cause: judgeRun reads the error of the newest judged command only | confirmed, code | src/work-watch.ts:711 (command.error), :808 (only "unknown" blockers) |
| The existing alert key uses the time of the last record | confirmed, code | src/work-watch.ts wakeMain, evidence.last_record_at; lastRecord falls back to the connection's times without a session file |

## Part B: the router arms nothing after a refused open_session (src/work.ts is not changed here)

Each guard refuses two dispatches, then lets the engine open the session, and runs every timer up to minute 10.

    test/unit/scratch-791.test.ts:
    119 | /** Not wired into a .test.ts yet: they fail until the router tries again by itself. */
    120 | export const GUARDS: readonly Guard<Modules>[] = PASSING.map((refusal) => ({
    121 | 	name: `${refusal.code}${refusal.data ? " with retry_after_ms" : ""}: the session opens again, so both commands go within ten minutes without anything else happening`,
    122 | 	run: (m) => refused(m, refusal, async (t) => {
    123 | 		await t.until(10);
    124 | 		deepStrictEqual({ opens: t.opens(), deliveries: t.deliveries() }, { opens: 3, deliveries: ["accepted", "accepted"] });
            ^
    AssertionError: Expected values to be strictly deep-equal:
    + actual - expected
    
      {
        deliveries: [
    +     'pending',
    +     'pending'
    -     'accepted',
    -     'accepted'
        ],
    +   opens: 2
    -   opens: 3
      }
    
     generatedMessage: true,
         actual: {
      opens: 2,
      deliveries: [ "pending", "pending" ],
    },
       expected: {
      opens: 3,
      deliveries: [ "accepted", "accepted" ],
    },
       operator: "deepStrictEqual",
           diff: "simple",
           code: "ERR_ASSERTION"

| Claim | State | Basis |
|---|---|---|
| After the refusals no further open_session is sent and both commands stay pending, for host_memory_pressure, session_closing and a code with retry_after_ms | confirmed, reproduced | the 3 GUARDS: opens 2 instead of 3, both "pending" |
| Only the try is missing: the next dispatch opens the session and sends both | confirmed, reproduced | the first 3 KEPT_GUARDS pass |
| A refusal for good is not tried again by time either, and must stay so | confirmed, reproduced | the 4th KEPT_GUARD passes |
| Cause: the catch in transmit stores the error and returns; it calls refuse() but not recheck() | confirmed, code | src/work.ts:1101-1113, comment "no retry timer" |

### Notes for the fix of part B (from the code, not run)
- Timers of the router: rechecks (bug 655, one per work, 30 s doubled up to 10 min), stallTimers (24 h stall check), binding.hold (bug 720, a running summary) and the ack timer in transmit. None is armed by a refused open in transmit.
- readEvidence (src/work.ts:1657) and refusedRead (:1593) call clearTimeout(this.rechecks.get(id)) and leave the map entry. Only the timer itself (:1600) and clearEvidence (:1994) remove it, so "has(workId)" can be true with nothing armed. A check for an armed timer has to delete the entry at those two places first.
- A recovery that fails calls refusedRead, which arms recheck(recheckMs) and also schedules a dispatch. That dispatch fails in transmit too. If transmit armed a recheck with the first delay, it would replace the doubled one, and the delay would never grow.
- A recheck runs recover(), which ends in schedule(workId) after a good read, so it sends the waiting commands as well.
