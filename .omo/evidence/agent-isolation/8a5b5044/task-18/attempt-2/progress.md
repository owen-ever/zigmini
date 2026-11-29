# Task 18 attempt 2 progress

Input: verify-attempt-1.json (needs-fix, high) and verify-attempt-1/task-18-manual-qa.md.
Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, branch feat/agent-isolation-8a5b5044-w3-t18, HEAD 56046f7f + uncommitted todo 18.

Scope of this attempt (orchestrator order):
1. F-ABORT (blocking): gaps-race Q-11 and agent-collaboration-stop F2-2 assert one `abort` command. Change them to assert the effect they
   protect (B's run really stopped, its turn ended aborted, the receipt, one terminal transition), so they still fail if the Stop does
   nothing. Run on the candidate engine and on the shipped revision-7 build; gaps-race in full.
2. F-D1 (low): housekeeping close-on-idle must also need the owned stop receipt (reuse the watcher's evidence, no time-based close).
   Fail-first with the verifier's probe inputs (U1), then pass.
3. Pending operator decisions (a) peer request after owner Stop, (b) exit-notice wake after owner Stop, (c) todo-17 restore loop:
   read only, plan below, no edits.
Not in this attempt: final full gates (call-path sweep, mutation, known failures, plan QA, scan) until the decision arrives.

## Log
- 22:5xZ read verifier findings. My scratch root .t18-root was removed in attempt 1, so I rebuild an owned root and engine cache.
- Owned scratch root ~/Developer/zigmini-gateway-wt/.t18-a2 (OWNER marker): my contract-engine cache built from the read-only shared stock
  (revision 3 key 4bd5aba13b689e01, revision 7 key a08207ad32a97e5e), scripts, logs, out. Digests before (find + stat size, sha256 first 16):
  rev3 d01e2a5abc0b4fa3 (31672 files), rev7 5f553e9db1a1fc43 (31672), shared fe02032d9c0e04aa (63344).
- F-D1: fail-first on the unfixed tree: test/unit/housekeeping-guards.test.ts 81 pass / 2 fail (new router guard: a lost cancel with
  lifecycle `paused` and one live terminal session was closed cancelled; new classifier guard: D1 closed with quiet false).
  Fix: the state read carries the watcher's own evidence `quiet` (src/work-watch.ts ownedQuiet); a cancel whose read shows a live owned
  execution is kept (`owned_running`) and D1 closes from an idle read only when that read is quiet; a closed or hard-refused session still
  closes. Post-fix: housekeeping-guards + reconcile-work 132/0 (logs/d1-postfix.log). Bug-475 rows (A2 confirms over a paused session) kept.
- Operator decision arrived (card 57be43e3 q2 "(가) 이번 작업에서 고침"): fix the todo-17 restore re-claim loop. q1 (peer request /
  exit-notice turn after an owner Stop) still undecided: no change.
- Restore loop fail-first on the unfixed tree (verifier probe P2, copied as test/contract/zz-t18a2-restore-spin.contract.test.ts, removed
  afterwards): 20 s unbound window: 413 firing/ events = 10.32 claims/s, host CPU samples up to 471 %, after the bind 1 wake
  (out/restore-spin-pre20.json); a 6 s window showed 1 claim only (the loop starts after the first 15 s retry pass). T17-H/A restore
  --rerun-each 10: 2 pass / 8 fail (logs/restore-x10-pre.log).
- Cause (code flow, reproduced above): live-delivery.js re-plans on every change of pending/; a todo-17 deferral puts the claimed job back
  into pending/ (schedule-runner restorePending), which is the pass's own write, so the watch starts the next pass at once and the armed
  15 s retry never applies. Owner: the t17 patch (it owns live-delivery.js and dispatch.js; t18 touches neither), so the fix is in
  omo-5.1.79-agent-isolation-t17.patch: a pass that deferred records `deferredUntil` (its armed retry), the watch skips a pass while it is
  set, the armed timer still runs it, and an authority change (new dispatch.js onAgentAuthorityChange, called from agentAuthorityChanged,
  which the Hub's policy push reaches) re-plans a deferred session at once so the bind still delivers exactly once without waiting 15 s.
  Patch regenerated with diff -u from staged before/after copies (the generator reproduced the old t17 patch byte for byte first).
  Candidate manifest re-derive: 14 patches, 77 files, original 77/77, patched 77/77, 0 mismatches (logs/rederive-1.json).
- F-ABORT: gaps-race Q-11 (cancel race and steer) and agent-collaboration-stop F2-2 now assert the effect: exactly one stop command the
  engine took (abort or interrupt, refused ones excluded) on B's / A's session and nothing else, one agent_end aborted:true for that
  session, the single terminal transition (kept), and for a session Stop its receipt with failed []. Steer case: no stop at all and no
  aborted turn of B. tsc 0.

## Results after the last edit (2026-11-28 ~00:20Z)
- Restore loop, fixed tree: probe 20 s unbound: 2 firing/ events (one claim plus its 15 s retry) = 0.05 claims/s, 0 wakes before the bind,
  1 wake after it (out/restore-spin-post20.json; the host CPU samples are mixed with the concurrent run's engine and are not used).
  T17-H/A restore --rerun-each 10: 10 pass / 0 fail, 6.5-7.7 s each, so the bind delivers at once (authority change), not after 15 s.
- F-ABORT on the shipped revision-7 build: gaps-race (all 3) + agent-collaboration-stop (3) 6/6 (logs/abort-rev7-2.txt).
  The first revision-7 run of the rewritten F2-2 failed (logs/abort-rev7.txt): A's session got TWO stop commands (the owner's Stop and
  the cancelled collaboration's run Stop). Fixed in src/hub.ts: for an agent the owner's Stop sends one session Stop, and
  interruptCancelledCollaboration skips that conversation (other cancelled children are still stopped on their own sessions).
- F-ABORT on the candidate engine (ZGW_OMO_BIN = t02..t18 clone): 5 pass / 1 fail (logs/abort-cand-2.txt). The stop assertions of F2-2
  pass (one stop, A's turn ended aborted, receipt failed []); F2-2 fails later: A's next owner message never runs.
  NEW FINDING (confirmed by reproduction and code flow, probe logs/f2probe-cand.txt): the engine answered that prompt
  `{disposition: "handled", heldAsNotice: true}`. Cause: attempt 1's stopOwnedExecution stamps the user-Stop hold (`_runHolds.stamp()`) for
  every session that is not a registered agent; connection-handler `holdAutomaticInput` then keeps every prompt of a client without the
  interactive_user role as a notice until `resume_session`, and the gateway never declares that role nor sends resume_session. The rig's
  agents are not managed sessions, so they took the work/main branch. Same code path (presumed, not run): a work stopped by an interrupt
  cancel holds main's next instruct (work.test reconcile (d) "a new instruct reopens it" shows that flow exists). Production agent sessions
  are managed and skip the stamp. Not fixed: the stamp is the only thing that keeps an exit notice from waking a work or main after a Stop,
  which is pending operator decision q1/(b). Options for the decision: (1) drop the stamp (works and main then wake on exit notices like
  agents now); (2) keep it and have the gateway send resume_session before its next prompt to a session it stopped; (3) an engine hold
  released by the next client prompt but not by extension notices.
- D1: see above; work.test reconcile (d) inputs now include the engine's quiet lifecycle (its real get_state has one): light units 266/0.
- Light units (36 files importing the changed modules): 784 pass / 2 fail before the work.test input fix (the two reconcile (d) cases),
  then work + housekeeping-guards + reconcile-work 266/0. tsc 0 (logs/tsc-3.txt).
- Not run yet (orchestrator order): call-path sweep, mutation, known-failure group, plan QA, scan. Mutation regions for the new t17 code
  and the D1 quiet rule still need to be added before the mutation gate.
- Engine digests after: rev3 unchanged d01e2a5abc0b4fa3; rev7 576c15ca47b081b5 (+1 file `.omo-engine-prepared` and a touched rpc-mode.js:
  OMO first-launch preparation of my own build); shared fe02032d9c0e04aa unchanged. Probe files zz-t18a2-* removed; old read clone removed
  (31674 files). Nothing staged; no commit.

## q1 decision "(A) one Stop state" (orchestrator message after the q1 card), started ~00:25Z
Design: task-18/arch-review-stop-turns.md option (e) with the orchestrator's release rule (resume_session right before the owner's own input).
- Fail-first through the real Hub/bridge/candidate engine:
  - attack 2 (peer request runs after an owner Stop): current tree, logs/q1-failfirst-hub: C's request `completed`, B ran a turn, no status
    event (peerWhileStopped {state completed, told 0, bRanATurn true, promptsToB 1}).
  - attack 1 (exit notice wakes a turn): pre-tree (worktree copy with the attempt-2 t18 patch/manifest before this change,
    logs/q1-pre-wake3): B's background shell and command watch were stopped (receipt bash env_1, terminal env_2), lifecycle `done` (not
    held), and B started a turn by itself (turnsBeforeOwner 1; its model call's input ends with the notice). A first try with a direct
    bash call was invalid (the engine offers bash only inside eval: "Tool bash not found").
  - attack 3 (work Stop, next instruct): pre-tree run in progress after a fake-model fix (the model now looks at every user message after
    the last assistant message, since held notices come into the same turn).
- Implementation (uncommitted): engine t18 patch: stopOwnedExecution stamps the hold for every session; new automatic-input-gate
  `stoppedAgentInputRefusal` and connection-handler refusal (`agent_session_stopped`) of non-interactive input to a held registered agent.
  Gateway: Hub durable `agent.owner_stop` marker (owner_input_revision = lastSeq(message.user)) on every agent Stop, idle included (an idle
  agent also gets the session Stop); dispatchCollaboration keeps peer/artifact-read inputs queued while it stands and tells each queued
  requester once (`agent.collaboration.status`, state queued, reason target_owner_stopped); prompt() sends resume_session {mode:"release"}
  right before the owner's own input (human original-input receipt, message written after the Stop; owner native commands included,
  as todo 17 F6/F7 require) and records `agent.owner_stop.lifted`. WorkRouter sends resume_session release right before main's own
  instruct after an interrupt cancel (not for merge notices, watcher status requests or cancels).
- Post-fix (logs/q1-post-1): both Hub contracts pass (peer queued, told 1, 0 prompts to B; after B's owner: ["owner","collaboration"],
  completed; exit notice: lifecycle paused, 0 turns before the owner, 1 turn after, resume_session answered resumed true).
- T17-A Hub contract updated to the decision (peer request waits while the Stop stands, runs once after the owner's message).
- Candidate manifest re-derive after the engine change: 14 patches, 78 files (connection-handler.js already listed; automatic-input-gate.js
  added), original 78/78, patched 78/78, 0 mismatches (logs/rederive-2.json).
- attack 3 fail-first (pre-tree, work router without the release, logs/q1-pre-work4): main's instruct after the Stop was `accepted` but
  never reached the model (held as a notice); post-fix (logs/q1-post-work4) it ran (`ran: true`). Two fake-model defects found and fixed on
  the way (test/fixtures/work-stop-model.ts): it read only the newest user message, and its `WSTOP_AGAIN (\S+)` captured the JSON tail.
  Observed on the way (code flow + run): after the release a command watch's pending "watcher killed" delivery starts its own short turn
  just before the instruct, which then runs next (queued); the notice never wakes a turn while the Stop stands.
- Targeted after the last code edit: F2-2 + gaps-race on rev-7 6/0 (logs/q1-abort-rev7) and on the candidate clone 6/0 (logs/q1-abort-cand);
  todo-17 Hub contract 2/2 incl. F7 owner /goal resume (logs/q1-t17hub-1); t18 units 17/0, t17 units 13/0; tsc 0.
- Risks checked by code flow: reconnect/restart re-dispatch of an owner message written after the Stop carries its human receipt and lifts
  the Stop (it is the owner's own input); auto-continue/recovery prompts without a receipt never lift; peer and artifact-read inputs never
  reach prompt() while the marker stands; a non-owner prompt that still meets a held registered agent is refused (agent_session_stopped).
  Marker durability across a new Hub on the same Store: unit guard.

## Final gates done (~01:40Z); see doneclaim.json, mutation.md, cleanup.md, q1-stop-state.md
