# Task 18 attempt 4 progress

Input: verify-attempt-3.json (F-STRAND, high). Scope: F-STRAND only.

## Log
- read findings; started.
- Cause by code flow (src/hub.ts reconcileMainUsers 2111-2190): the steer cleared by the Stop is neither in the ledger nor queued, so it is 'consumption unknown' and stays in mainTurn; dispatchCollaboration returns while mainTurn is non-null (no notice); it is released only after 2 carried turns (main.input.handled unconsumed_released) inside reconcileMainUsers, which calls no dispatchCollaboration afterwards (confirmed by code flow: no dispatch call on that path).
- New contract: agent-stop-evidence 'T18-F (attempt 4) steer, owner Stop, peer request[, gateway restart], owner speaks'.
- Fail-first (attempt-3 bytes, logs ff-strand): both cases fail: turnOpenAfterStop true, told 0, after the owner's turn the request stays queued (requestRuns 0), with and without restart. Second half of the cause (nothing re-dispatches after the release) confirmed by this reproduction.
- Fix: engine interruptRunningTurn answers `cancelledInputs` (client ids from holdForUserStop's clearQueue) whenever the Stop ran the hold; Hub.stopSession settles exactly those main inputs as main.input.handled (reason cancelled_by_stop) and dispatches the conversation once (settleCancelledInputs).
- Post-fix: agent-stop-evidence 5/5 (both strand cases: turn closed, told 1, ownerTurns 1, requestRuns 1, completed), work-stop-evidence 6/6, t18 units 19/0. Last code edit done; final gates next.
- First final gate pass found 2 mutation survivors (the stopSession call, and the id mapping in agent-session.js which no guard loads) and a stale attempt-3 engine region. Guard extended to drive stopSession; the id mapping moved into interruptRunningTurn (guarded); holdForUserStop returns the cleared inputs. Product bytes changed, so every final gate is rerun on these bytes.
- Final gates on the final bytes done (doneclaim.json); scratch removed; scan below.
