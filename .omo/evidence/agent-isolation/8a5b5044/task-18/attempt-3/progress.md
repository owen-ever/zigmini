# Task 18 attempt 3 progress

Input: verify-attempt-2.json (needs-fix, high). Scope: B1 gc label, B2 work detached-cell notice turn after Stop, B3 pre-Stop steer runs after Stop; strengthen contracts; final gates once.
Low, record only: F-RESUME, provider-process :250 frequency.

## Log
- read verifier findings; started.
- B1: web/i18n/gc.js gc.reason.owned_running (en + ko). 40 unit files reading i18n/gc reasons 830/0 (gc-web included).
- B2/B3 cause, confirmed by code flow (session-control-actions-data.js interruptRunningTurn, t18 patch): for a running turn the session
  Stop awaits stop() first (the gateway sends no intent, so session.abort()), and only then stopOwnedExecution(false) stamps the hold.
  agent-session.js abort()/_abortWithProvenance never clears the queued steering/follow-up messages (clearQueue() does, 7125-7160),
  so (B3) a steer queued before the Stop runs after the abort, and (B2, presumed until reproduced) the "Eval interrupted" notice of the
  cell the abort ends is sent while no hold exists yet. The engine's own user stop() stamps before abort (agent-session stop()).
- Fix plan (one decision, engine t18 patch): a whole-session Stop first holds the session (stamp + refreshLifecycle) and cancels every
  input queued before it (clearQueue({abortWillFollow:true}), plan "사용자 Stop은 미시작 효과를 취소"), then stops the turn, then the owned
  executions; stopOwnedExecution no longer stamps. The owner's next input still releases via resume_session (unchanged).
- Next: rebuild owned engine cache in ~/Developer/zigmini-gateway-wt/.t18-a3 (attempt-2 root was removed), fail-first B2/B3 with the
  verifier's inputs on the current tree, then fix, regenerate t18 patch + manifest, strengthen T18-H/later-instruct + steer contract.
- Fail-first on the pre-fix engine: B2 later-instruct (agent_start count since the Stop) 2 instead of 1 (logs ff-b2-work2); B3 steer: the model was called with the pre-Stop steer Q2T18S_STEER (ff-b3-steer). First B2 form (fake-model log) passed on pre-fix: not a valid observer, replaced.
- Fix: t18 patch interruptRunningTurn calls session.holdForUserStop() (stamp + refreshLifecycle + clearQueue) before stop(); stopOwnedExecution no longer stamps; F-DOC docblock fixed. Manifest hashes of agent-session.js and session-control-actions-data.js updated.
- Post-fix run: agent-stop-evidence 3/3 (steer case steerCalls 0, nextCalls 1); work 5/1: the child-task case regressed (receipt without the task, verdict cancel_owned_running). Presumed cause: the hold now comes before the turn stops, so the background child is paused and the task source only cancelled running/pending. Fix: the task source also cancels paused children.
- Child-task case after the paused fix: 1/0, receipt includes task st_... (logs post-work-task). Cause confirmed by that run.
- Final gates started after the last edit.
- t18 mutation seed 1676019060: 1 survivor, holdForUserStop clearQueue({abortWillFollow:true}). Code flow: on the running path the abort is mid-run (flag ignored), on the idle path no abort follows, so the flag would leak into a later abort. Fixed at the cause: plain clearQueue(). Engine-touching gates rerun after this last edit.
- Final: scan exit 0; scratch roots removed; doneclaim.json written.
