# task-23 attempt 2 progress (resume point)

Orchestrator brief (attempt 2 of 3): verifier st_01a239d5 needs-fix. Inputs: task-23/verify-attempt-1.json, verify-attempt-1/ (notes.md,
task-23-manual-qa.md, probes/, logs/). Reuse its probes as fail-first inputs on the attempt-1 bytes; keep everything it confirmed.
Run root: ~/Developer/zigmini-gateway-wt/.t23-root (heavy.sh, logs/). Rebuild engines (e2r3 rev-3 source, rev-7 contract engine) and a
node_modules clone (from agent-isolation-8a5b5044-int, same bun.lock) as in attempt 1 (scripts/build-engine.ts); remove after gates.

## Items
- [ ] F9 T22-A binding_missing: queued owner-turn stage continuation runs before A's own owner turn (fix ordering/binding; repeated runs)
- [ ] F1 revoke-all while R parked -> R waiting_owner forever (end R only, notify once); check F7 (revoke-all, card waiting, not parked)
- [ ] F2 message-guard refusal of owner-turn stage continuation blocks B's queue head (definite refusal ends it, requester told once)
- [ ] F3 deny before the owner's message must end R regardless of order
- [ ] F4 owner Stop ends a parked R (requester notified once); change the one guard pinning the opposite (record why)
- [ ] F5 Store refuses another stage's continuation id on an ordinary input; guard
- [ ] F6 remove duplicated early return in answerTransfer if HEAD already returns the sealed stage; correct the 409 claim
- [ ] F8 confirm/refute by code flow only (no fix): no re-dispatch of stage/permission continuations after restart
- [ ] Full gate list once on final bytes; attempt-2/doneclaim.json, H/F/A/mutation/cleanup; report; no commit.

## Verifier findings (verify-attempt-1.json) - short
- F9 high/blocking: T22-A fails 2/2 on final bytes; A:stage#0 (owner-turn stage continuation) runs right before A's owner turn and calls in
  that owner turn get binding_missing (timing-dependent). Fix ordering/binding at the cause.
- F1 high/blocking: revokeAll closes the pending 294 card without an outcome, never reaches the dispatcher; park keeps R alive -> hang.
- F2 blocking: collaboration_security_review_required before bind leaves the stage intent first in nextStageInput while the staging
  binding is current -> peer FIFO held.
- F3 blocking: deny queued before the owner input keeps R held, admitted after the owner turn; endParkedPermission only runs when the deny
  arrives after the owner input.
- F4 decided: owner Stop ends a parked R (requester told once); change the guard "T23-Q1 the owner's Stop while the request is parked ..." (record why).
- F5: admitAgentInput should refuse stageContinuationId unless the intent is that stage's (U6 probe).
- F6: HEAD replay was 200 (AgentArtifacts.stage line 65 returns the staged stage); remove my early return in answerTransfer; fix the 409 claim.
- F7 pre-existing (U4b): revoke-all while waiting on the card (not parked) hangs; fix with F1 if same rule.
- F8 code-read only.
Probes (verify-attempt-1/probes/): zz-v23-probe.test.ts.txt (unit probes U*), zz-v23-engine.probe.test.ts.txt (engine), zz-v23-t22-guard.ts.txt,
chain-*.sh.txt (how it ran), heavy.sh.txt, build-engine.ts.txt, rederive.ts.txt.
Next step: read zz-v23-probe.test.ts.txt names (grep '^test(' / 'name:'), place probes into the worktree as test/unit/zz-v23-probe.test.ts
(scratch, removed later), run on current bytes = attempt-1 bytes (fail-first record), then fix.

## Probe -> finding map (verifier probes, reuse as fail-first inputs)
- unit (zz-v23-probe.test.ts.txt, 207 lines): U1 deny before owner message (F3); U2 ACK loss; U3 rotation while parked; U4 revoke-all+reopen
  before allow; U5 duplicate deny; U4b revoke-all+reopen not parked (F7); U4c revoke-all blocked while parked, no allow (F1); U7 cancel parked.
  U6 (F5, foreign stageContinuationId) is not in this file: check zz-v23-t22-guard.ts.txt / notes.md.
- engine (zz-v23-engine.probe.test.ts.txt): E1 allow during owner turn; E2 deny parked; E3 Stop while parked (F4); E4 late replay; E5 guard-refused
  owner-turn stage (F2). F9 = existing T22-A in test/contract/agent-collaboration-api.contract.test.ts (+ zz-v23-t22-guard.ts.txt).
Plan: copy probes into the worktree as scratch test files (test/unit/zz-v23-probe.test.ts, test/contract/zz-v23-engine.probe.test.ts),
run on attempt-1 bytes (fail-first), fix, rerun, then fold the meaningful ones into t23 guards/contract and delete the scratch probes.

## Fail-first, unit probes on attempt-1 bytes (log: attempt-2/ff-unit-probes-attempt1.txt; probe copied to test/unit/zz-v23-probe.test.ts as scratch)
- U1 (F3): deny before owner msg -> final "running", replies 0 (WRONG: should end R). Probe passes only because it records, not asserts.
- U4b (F7): revoke-all+reopen not parked -> request waiting_owner, card closed, outcome null, replies 0 (hang).
- U4c (F1): revoke-all blocked while parked -> waiting_owner, replies 0 (FAIL asserted).
- U6-with (F5): X with the stage's continuation id commits R's staged file into "other" request (FAIL asserted).
- U2, U3, U5, U7: hold (confirmed by verifier, keep).
Root of F1/F7: revokeAll closes the pending 294 card with no stored outcome (outcome null), so neither the dispatcher nor the park path runs.
Next: read revokeAll in src/agent/tool-permissions.ts (~line 1108) and design: on revoke, the Hub/Store ends every request held on a
294 card of that agent (refuseHeldAgentRequest code agent_access_blocked), requester told once.

## F1/F7 cause (confirmed by code flow) and fix design
- src/agent/tool-permissions.ts:1108-1131 revokeAll cancels every pending agent_tool_request and closes its decision (reason
  agent_access_revoked, no stored outcome) and returns closedDecisions. No collaboration code runs: the request linked to a closed 294
  collaboration card stays waiting_owner forever (parked or not: F1 and F7 are the same cause).
- Fix (one rule): after revokeAll commits, the caller ends every collaboration request whose 294 card was just closed this way
  (Store.refuseHeldAgentRequest(requestId, "agent_access_blocked") -> interrupted, requester told once via replyWithoutResult) and the Hub
  wakes replies. Find the revoke route: grep "deps.ledger.revokeAll" (tool-permissions.ts ~1573) and how it reaches the Store/Hub
  (deps.changed / decisions.refresh). Prefer a Store method that takes the closed decision ids and finds linked requests via
  agent_tool_requests.collaboration_request_id, so other callers of revokeAll get the same rule.

- Revoke route: src/agent/tool-permissions.ts:1573 `deps.ledger.revokeAll(...)` then deps.changed(); deps.policyChanged?.(...).
  Wiring plan: add optional deps hook (e.g. `accessRevoked?: (closedDecisions: string[]) => void`) called after revokeAll; main.ts wires it to a
  Hub method that, for each closed decision linked to agent_tool_requests.collaboration_request_id, calls store.refuseHeldAgentRequest(
  requestId, "agent_access_blocked") and then wakeCollaborationReplies(). Check every other revokeAll caller (grep) gets the same rule;
  check the gaps rig / test wiring of agentToolHttp deps (test/fixtures/agent-collaboration-gaps-rig.ts builds no HTTP route for revoke;
  unit probes call store.toolPermissions.revokeAll directly) -> the Store-level path must also be reachable from a unit guard: expose
  Store.endCollaborationOnRevoke(closedDecisions) and call it from the Hub method.

- revokeAll has exactly one caller (tool-permissions.ts:1573). Refined design (preferred, reachable from unit probes that call
  store.toolPermissions.revokeAll directly): the Store gives its ledger a hook at construction; revokeAll calls it inside the same
  transaction with the closed decision ids; the Store ends each linked collaboration request (agent_tool_requests.collaboration_request_id,
  not terminal/cancel_requested) via refuseAgentRequest(request, "agent_access_blocked") -> interrupted + replyWithoutResult (requester told
  once). Then check how the Hub is woken: grep "onCollaborationEvents" (store.ts queueCollaborationEvent microtask -> hub) - the requester's
  reply dispatch needs wakeCollaborationReplies; if the flush only publishes, have the revoke route's deps.changed path or the flush wake replies.
- Then F3 (deny before owner msg), F2 (guard refusal of owner-turn stage), F9 (T22-A ordering), F4 (Stop ends parked R), F5, F6.

- Locations: store.ts:769 `this.toolPermissions = new AgentToolPermissionStore(this.db)`; tool-permissions.ts:376 constructor(db);
  hub.ts:679 `store.onCollaborationEvents = () => this.publishCollaborationEvents()` (publishes only, does not dispatch replies).
- F1/F7 implementation plan: (1) AgentToolPermissionStore gets an optional field `onCardsClosed?: (decisionIds: string[]) => void`, called
  in revokeAll inside the transaction with the closed pending decision ids; (2) Store sets it after construction to a private method that
  ends each linked collaboration request (agent_tool_requests.collaboration_request_id) not terminal/cancel_requested via
  refuseAgentRequest(request, "agent_access_blocked"); (3) the revoke route (tool-permissions.ts:1573) calls a new optional deps hook after
  commit, wired in main.ts to hub.wakeCollaborationReplies() so the requester's reply is dispatched. Unit guard: revokeAll directly -> R
  interrupted, replies 1 (parked and not parked).

## Progress
- F1/F7 steps (1)(2) DONE (uncommitted): tool-permissions.ts onCardsClosed hook called in revokeAll; store.ts sets it to
  endRevokedCardRequests (refuseAgentRequest "agent_access_blocked"). Step (3) (route deps hook -> main.ts -> hub.wakeCollaborationReplies) TODO.
- After F1/F7 steps (1)(2): probes U4 (requestAfterRevoke interrupted), U4b (interrupted, replies 1), U4c (interrupted, replies 1) now
  correct; U6-with (F5) still fails (expected, next). 9 pass / 1 fail.
- Next: F1 step (3) route hook + main.ts wake; F5 (admitAgentInput: a binding with stageContinuationId must be for a collaboration_stage
  intent of that stage, else input_source_mismatch; also acceptAgentRequest? U6 path = X admitted with R's stageContinuationId then sends);
  F3; F2; F9; F4; F6.
- F5 DONE (store.ts admitAgentInput: stageContinuationId only for its collaboration_stage intent -> input_source_mismatch).
- After F5: probes 10/10 pass (U6-with admitted input_source_mismatch), t23 guards 42/0.
- F3 plan: in Store.recordAgentBinding owner-input branch (where agentRequestHeldOnPermission keeps R parked), if R's queued owner_answer
  continuation carries an agent_tool_permission intent whose outcome is not "allowed", end R now: reject that queued activation
  (state rejected, quiesced) and refuseAgentRequest(R, `permission_${outcome}`) (requester told once). Same end state as endParkedPermission.
  Probe U1 must then show final interrupted, replies 1.
- F3 DONE (store.ts recordAgentBinding owner-input branch -> endRefusedParkedContinuation): probe U1 row now afterOwner interrupted,
  final interrupted, replies 1, queued deny never admitted (activation_revision_conflict). The probe's own assertion pinned the attempt-1
  behaviour (it "fails" now by design); the t23 guard for F3 must assert the new end state. t23 guards 42/0 still.
- Remaining: F1 step (3) route hook + main.ts wake; F2; F9; F4; F6; then fold probes into t23 guards (U1/U4b/U4c/U6 as guards), delete
  test/unit/zz-v23-probe.test.ts (scratch), mutation regions for new code, full gates.
- F1/F7 step (3) DONE: tool-permissions.ts deps.accessRevoked?.() after revoke-all; main.ts wires it to hub.wakeCollaborationReplies() (main.ts is on the call path).
- F4 DONE in code: store.ts endHeldOnOwnerStop(conv); hub.ts interrupt() calls it after OWNER_STOP. TODO: change guard 'T23-Q1 the owner's Stop while the request is parked...' to the decided end state (record why).
- F4 guard changed (reason in the guard text: operator Q1 decision quote; attempt 1 pinned the opposite). t23 guards 42/0; probe U1 fails only on its attempt-1 pin.
- F6 DONE: removed the early return in collaboration.ts answerTransfer; AgentArtifacts.stage (src/agent/artifacts.ts:65) already returns the
  sealed stage for a replayed allow (verifier: HEAD replay 200 with the same file). Correction to attempt-1 progress.md/fail-first.md: the
  claim that a true identical replay answered 409 on HEAD (by code flow) was wrong; artifacts.ts:65 returns before claimAgentStage.

## Next: F9 and F2 (Hub owner-turn stage path) - plan
- F9 hypothesis (estimated, verify by code flow + verifier log verify-attempt-1/logs and notes.md F9): the owner-turn stage continuation is
  dispatched while A is idle; the owner's next message arrives while that continuation's prompt is in flight and is sent with
  streamingBehavior "steer" into the continuation's turn, or its bind replaces the continuation's binding mid-turn -> the owner's calls see
  binding_missing. Compare with how the activation path keeps an owner message from steering into a peer turn (grep in hub.ts prompt():
  rt.admitting, pendingMainUsers, "A queued peer never steers", sendText owner path while rt.running / collaboration authored turn).
  Fix at the cause so the owner input is never merged into an authored stage turn and the stage path uses the same admission as peer inputs.
  Prove with T22-A repeated runs (>= 3) on the real engine (contract file test/contract/agent-collaboration-api.contract.test.ts -t "T22-").
- F2: prompt() for a stage calls checkCollaborationText(body) before bind -> throws collaboration_security_review_required -> stage catch only
  emits blocked; nextStageInput keeps returning it while the staging binding is current. Fix: on a definite refusal (COLLABORATION_DEFINITE_REFUSALS)
  of a stage continuation, record it as ended so nextStageInput skips it (e.g. a Store method rejectStageInput(transferId, code) that appends
  "agent.collaboration.stage.rejected" and nextStageInput skips stages with that event) and, for an execution stage, the activation path
  already rejects via rejectQueuedAgentInput. Requester told once: owner-turn stage has no requester (owner's own turn) -> emit blocked once.
  Verifier probe E5 (zz-v23-engine.probe.test.ts.txt) is the fail-first input.
- After F2/F9: fold U1/U4b/U4c/U6 into t23 guards, update MUTATION_REGIONS for new code, delete scratch test/unit/zz-v23-probe.test.ts,
  rebuild engines + node_modules clone, full gates, reports in attempt-2/.

## F9 lead (verifier notes.md): order B:Q22A_FOREIGN#0, A:stage#0, A:Q22A_LAUNDER#0..6 -> the stage continuation turn ran BEFORE A's owner
turn (sequential, not overlapping), then every collaboration call in A's owner turn got binding_missing. So the owner's own bind after a
stage continuation fails or is retired. Next: (1) grep verify-attempt-1/logs for "agent.collaboration.blocked" / "collaboration_native_unavailable"
/ "binding" around T22-A to get the refusal code; (2) read hub.ts prompt() owner path `this.collaboration?.bind(convId, inputId)` catch
(retire + blocked), collaboration-session.ts bind (reservation/unclaimed logic with stageContinuationId), and bridge bind/reservation
(retiredClientInputs, reservation states "reserved" never armed?). Suspect: the stage continuation's reservation is armed/consumed but its
bound peer state (retiredPeer / reservation) is not released after its turn, so the next owner bind or capture refuses.
Reproduce deterministically: an owner-turn stage continuation turn completes, then an owner turn calls zgw_agent_files (T22-A shape),
on the real engine (heavy.sh; engines must be rebuilt first: .t23-root/e2r3 and zgw-contract-engine were removed in attempt-1 cleanup).
- Verifier logs (g-t17-19-22.log, g-t22a-rerun-final-1.log) show only `Received: "binding_missing"` and GAPS_OBSERVATIONS; no
  agent.collaboration.blocked code is printed. Next: deterministic repro in the T22 world (real engine): stage (owner turn) -> allow ->
  wait for A's stage continuation turn to END (exact signal: agent_end for A's session after the continuation prompt; rig.prompts entry with
  collaboration true) -> owner turn calling zgw_agent_files stage -> expect a real collaboration answer, not binding_missing. Print the
  store events of A (agent.collaboration.blocked codes, agent.collaboration.binding sequence) to find which bind is refused.
- a2-build-e2r3 first try: waited 1800 s for a test slot held by others (26322, 52935), alarm exit 142, nothing built. Retrying with alarm 3200.
- Rev-3 rebuilt (a2-build-e2r3-2). Added contract case T23-B (read-engine file) = deterministic F9 repro; running on current bytes.
- T23-B (sequential: stage turn ended, then owner turn) PASSES on current bytes (log a2-ff-t23b): F9 is not the sequential order.
  Hypothesis (estimated): the owner's input is bound (prompt() owner bind) while A's stage-continuation turn is still open; when that turn
  ends, the bridge's settle()/revoke() (host/omo-bridge/agent-collaboration.ts settle -> revoke) retires the owner's fresh binding, so the owner
  turn's calls get binding_missing. Check: hub prompt() owner path vs dispatchCollaboration available() race; bridge input()/settle()
  for client_entry bindings. Next input: verify-attempt-1/probes/zz-v23-t22-guard.ts.txt (verifier's T22-A guard) + T22-A itself repeated.
  T23-B stays as a regression case (sequential order).
- Added a diagnostic t.record (case T22-A-order) inside T22-A (assertions unchanged) to see A's input/binding order; running T22-* twice.

## F9 fail-first (confirmed by run): T22-A fails 2/2 on current bytes (logs a2-ff-t22-1, a2-ff-t22-2), with the diagnostic order row:
  ...[104 binding <x>:stage][105 main.input collaboration_stage][113 main.input.consumed][118 main.input user][120 binding <owner>][121 turn.completed]...
  -> the owner's input is admitted and bound (118/120) BEFORE the stage continuation turn completes (121). Completing that authored turn after
  the owner bind most likely retires/revokes the owner's fresh binding (estimated until the code line is found).
  Next: grep hub.ts for `collaboration?.retire(` / `retire(conv` and the bridge settle()/revoke() triggers (agent_end / turn end) and check
  they act only when the current binding is the settled input's binding (inputId match). Fix there (retire/revoke only the settled input's own
  binding), rerun T22-A x3 + T23-B. Remove the T22-A-order diagnostic record line before the final gates (or keep as a harmless record).
- F9 cause (confirmed by code flow + run order): host/omo-bridge/agent-control.ts:1281 `pi.on("agent_settled", () => collaboration?.settle())`
  and agent-collaboration.ts:246 `settle(): void { this.revoke(); }` revoke whatever is bound, including the owner's client_entry binding
  made for a prompt queued behind the finishing stage run (bound at 120, the stage run settles at 121). Fix: settle keeps a client_entry
  binding whose input has not been consumed yet (it belongs to the next run). Then rerun T22-A x3, T23-B, bridge units.
- After the bridge settle fix: T22-A still fails 3/3 (a2-fix-t22-1..3) but now with collaboration_http_403 instead of binding_missing
  (bridge keeps the owner binding; the gateway refuses). T23-H stage and T23-B pass (a2-fix-t23b). Same order row (owner bind 120 before
  stage turn.completed 121). Next suspect: a Hub `this.collaboration?.retire(conv)` at the stage turn's completion (hub.ts ~1972/3536/3566)
  deletes the owner's gateway session bound at 120 -> CollaborationSessions.authenticate rejects (403). Fix: retire only the settled
  input's own session (compare inputId), same rule as the bridge settle.
- F9 Hub cause (confirmed by code flow; matches the 403): hub.ts:3536 on an authored turn's settle calls this.collaboration?.retire(conv)
  after get_state shows pendingMessageCount 0. prompt() binds the owner's input BEFORE sending its prompt RPC, so a get_state between the
  owner bind and the prompt send sees 0 pending and the retire deletes the owner's fresh gateway session -> authenticate rejects (403).
  Fix: CollaborationSessions.retire(conv, inputId) retires only when the session's binding.inputId is the settled input's; hub.ts:3536
  passes the settled turn's input id. Keep the bridge settle fix (same rule on the bridge side).
- F9 Hub fix applied (uncommitted): hub.ts agent_settled captures the settled turn's input ids before the awaits and retires only a session bound for one of them; collaboration-session.ts retire(conv, inputs); collaboration.ts wiring. Next: tsc in a copy with node_modules + T22-A x3.
- F9: after the Hub fix (variable renamed settledTurn), T22-H/A/F pass (a2-fix2-t22-1c). Repeating x2 more.
- F9 after the Hub retire fix: pass, pass, FAIL (a2-fix2-t22-1c, -2, -3); run 3 again collaboration_http_403 -> another path still
  retires/invalidates the owner's gateway session. Order tail of run 3: turn.completed",""],[104,"agent.collaboration.binding","2d6dc0dd:stage"],[105,"main.input","collaboration_stage"],[113,"main.input.consumed",""],[118,"main.input","user"],[120,"agent.collaboration.binding","09ba9236:"],[121,"turn.completed",""],[124,"main.input.consumed",""],[139,"turn.completed",""]]}
  Next suspects (hub.ts): line ~1637 `this.collaboration?.retire()` (all convs), ~1972 injectWorkUpdates retire(convId), prompt() owner path
  ~3018/3021 retire on a refused bind; and CollaborationSessions.assertCurrent conditions (Store agentBinding deep-equal; lease.current():
  rt.rotating, incarnation, lastSeq message.user). Find which by adding a temporary console.info in CollaborationSessions.retire with
  (conv, inputs, caller stack top) and in reject() codes during one failing T22 run; remove after.
- TEMP DIAGNOSTICS added in src/agent/collaboration-session.ts (2 lines tagged ZGW_T23_DIAG): MUST be removed before the gates.
- F9 second path (confirmed by diagnostics, run a2-diag-t22-1): the settle retire at hub.ts agent_settled ran with no filter because the owner's
  input had joined the stage turn (turn source "user"), and removed the owner's session bound for that not-yet-run input -> 3x binding_mismatch.
  Final rule: the settle retires only a session bound for an input this settle already consumed (store.mainInputConsumed). Temporary
  diagnostics removed; reject line restored as in HEAD.
- F9 DONE: T22-H/A/F pass 3/3 (a2-fix3-t22-1..3) on the consumed-input rule (before: 2/2 fail a2-ff-t22-1..2; after the first
  partial fix 1 fail in 3). Files: hub.ts agent_settled (consumedInputs), collaboration-session.ts retire(conv, inputs),
  collaboration.ts wiring, bridge agent-collaboration.ts settle() keeps a not-yet-consumed client_entry binding.
- Next F2 (guard-refused owner-turn stage continuation holds the queue): fail-first input = verifier engine probe E5
  (zz-v23-engine.probe.test.ts.txt + zz-v23-t22-guard.ts.txt fixture with a MessageGuard).
- F2 code DONE: store.ts rejectStageInput + nextStageInput skips rejected; hub.ts prompt() stage catch records definite refusals. Next: run verifier E5 probe (scratch copies of zz-v23-engine.probe.test.ts + fixtures/zz-v23-t22-guard.ts), then remove scratch.
- SCRATCH (remove before gates): test/contract/zz-v23-engine.probe.test.ts, test/fixtures/zz-v23-t22-guard.ts, test/unit/zz-v23-probe.test.ts.
- Engine probes on current bytes (a2-engine-probes, exit 0): E1 allow during owner turn -> resumes once after it (holds); E2 deny parked
  -> R ends, main told once (holds); E3 Stop while parked -> R interrupted, main told once, later allow does not resume (F4 DONE on the real
  engine); E4 late identical stage replay -> no second resume/export (holds, F6 path); E5 guard-refused owner-turn stage -> blocked once,
  nextStage false, the later peer request to A completed (F2 DONE). Fail-first for E5/E3 = verifier rows in verify-attempt-1 (E5 later
  request queued, nextStage true; E3 R stayed parked).
- Remaining: F8 code-flow note; fold U1/U4b/U4c/U6 + F2/F4/F9 rules into t23 guards; mutation regions for new code; remove scratch probes
  and the T22-A diagnostic record line; rebuild rev-7 engine + node_modules clone; full gates; attempt-2 reports.

## F8 (code flow only, not fixed by decision): CONFIRMED by code flow (no run)
The continuation allocators are called only from: hub.ts:845-846 (finalizeCollaboration, at the asking execution's settle), hub.ts:983
(DecisionService useToolAnswered listener, right after a 294 answer commits) and collaboration.ts:434 (answerTransfer finally, after the
stage answer/export). No startup or reconnect path calls continueCollaborationPermission/continueCollaborationStage. So if the gateway dies
after the owner's answer commits but before the allocation (or the asking run settled while the gateway was down), the answered outcome is
never allocated after restart until some later settle of that same activation, which will not come. Allocation itself is CAS-idempotent
(Store keys permission-dispatch / stage-dispatch), so a startup sweep over answered-but-unallocated outcomes would be safe. Same shape as
the pre-existing 294 path (also estimated by the verifier). Follow-up for the orchestrator.
- F8 DONE (note only).
- t23 guards: attempt-2 guards added (F1, F3, F5, F7, F9 retire+bridge settle in Q1_GUARDS; F2 in Q2_GUARDS); F4 guard changed.

## Pre-gate mutation (a2-mutation-pre, seed 1026111601): 217/228, 11 survivors -> planned guards
1. store endHeldOnOwnerStop queued owner_answer rejection (line ~2482, 3 mutants): guard Stop after a queued ALLOW continuation
   (card, settle, allow -> queued, ownerInput, interrupt) -> continuation state rejected, R interrupted, replies 1.
2. store F3 else-if (~1026, 2 mutants): guard deny queued, owner cancels R (cancelAgentRequestAsOwner), then owner input -> replies unchanged, state stays cancelled/cancel_requested.
3. hub Stop `> 0` -> `>= 0` (~3129): simplify code to call endHeldOnOwnerStop then wakeCollaborationReplies unconditionally for an agent Stop (wake is idempotent).
4. store endRevokedCardRequests flips (~2467, 2): guard revoke-all after R already ended (cancelled with card pending) -> no second reply.
5. store endRefusedParkedContinuation quiesced flip (~2499): assert the rejected continuation is quiesced in the F3 guard.
6. bridge settle flip (~251): guard a non-client_entry peer binding that never consumed its input is still revoked by settle.
7. 11th survivor: read the log a2-mutation-pre.log (MUTANT lines with killedBy null) to see it.
Then: rerun t23 guards; remove scratch probes; rebuild rev-7 engine + node_modules clone; full gates; reports.
7. (resolved) 11th survivor: store endRefusedParkedContinuation filter `direction !== "owner_answer" || state !== "queued"` -> `&&` (~2496).
   Guard: card 1 denied -> its deny continuation admitted (state attempted/consumed, R running); R asks card 2 (held again, waiting_owner);
   owner input -> R stays parked (waiting_owner, replies 0); the old deny continuation keeps its state. Second card: createCollaborationToolRequest
   with a different logicalCallId/sourceToolCallId on the continuation's binding (current execution).
- Survivor guards added (F4 queued-allow Stop, cancelled-request no-repeat, consumed-deny not taken, F3 quiesced, bridge lone peer settle); hub Stop wake unconditional for agents. t23 guards 51/0. Rerunning mutation.
- Duplicated refusal conditions removed (both sites use refuseHeldAgentRequest); consumed-deny guard also checks Stop. 51/0. Mutation rerun.

## Resume point: code final candidate; mutation pre-check 219/219 (a2-mutation-pre3). Scratch probes removed from the worktree.
Worktree changes now:
 M host/omo-bridge/agent-collaboration.ts
 M src/agent/collaboration-admission.ts
 M src/agent/collaboration-session.ts
 M src/agent/collaboration-types.ts
 M src/agent/collaboration.ts
 M src/agent/tool-permissions.ts
 M src/hub.ts
 M src/main.ts
 M src/store.ts
 M test/contract/agent-collaboration-read-engine.contract.test.ts
 M test/contract/agent-collaboration-tool-permission.contract.test.ts
 M test/fixtures/agent-collaboration-gaps-model.ts
 M test/unit/agent-collaboration-tool-permission.guards.ts
 M test/unit/security-check.test.ts
?? test/mutation/agent-isolation-t23.test.ts
?? test/unit/agent-isolation-t23.guards.ts
?? test/unit/agent-isolation-t23.test.ts

Next: build rev-7 contract engine (.t23-root/zgw-contract-engine via scripts/build-engine.ts with this tree's patches), clone node_modules
from agent-isolation-8a5b5044-int into .t23-root/node_modules and link it as the worktree's node_modules (untracked, remove at cleanup),
fresh copy .t23-root/qa (rsync, node_modules link, scratch/rederive.ts from verify-attempt-1/probes/rederive.ts.txt), pristine HEAD tree
.t23-root/head-tree (git archive) for agent-tool-engine and T12 comparisons; then the full gate list (see attempt-1 doneclaim gates).
- GATES started on final bytes. a2-g-tsc: exit 0, 0 lines (node_modules clone linked). rev-7 engine built (a2-build-rev7).

## GATE FINDING (a2-g-units): my F9 bridge settle change breaks the existing guard "settle rejects late client binding and execute"
(test/unit/agent-collaboration-api.guards.ts:173-183): an unconsumed client binding must die at settle (deliberate rule). Decision: revert
the bridge settle change (never weaken that rule) and fix F9 ordering on the Hub side: do not bind/prompt an owner input while the agent's
previous run is finishing (between agent_end and agent_settled); bind it after that run settles. Gates restart after this change.
- Bridge settle narrowed (agent-collaboration.ts): keep only an unconsumed client binding whose input has NOT reached the session yet;
  a late client binding for an input that already ran is still revoked (existing guard "settle rejects late client binding" passes again,
  agent-collaboration-api.test.ts + t23 + extension 107/0). Re-proving F9 on the real engine (T22 x3) before restarting the gates.
- F9 final: narrowed bridge rule + Hub consumed-input retire -> T22-H/A/F pass 3/3 (a2-fix4-t22-1..3); late-binding guard passes. Gate a2-g-units (before the narrowing) is void; gates restart.
- FINAL BYTES reached (bridge entered-check sentinel added; t23 51/0). GATES RESTART now; earlier a2-g-* logs are void.
- a2-g-tsc-final exit 0; a2-g-units-final 6214/1 (T12 known pre-existing). Next collab-1.
- a2-g-collab-1: 17/4 (4 known Q-10). Next collab-2.
- a2-g-collab-2: 20/0. Next t17-19+22, att-api.
- a2-g-t17-19-22: 76/0 (T22-A passes); a2-g-att-api: 35/0. Next att-engine, rev7.
- a2-g-att-engine: 27/0. a2-g-rev7: alarm 142 (slot wait); rerun a2-g-rev7-b.
- a2-g-rev7-b: 2/0. Next ownership x3.
- a2-g-ownership-x3: 48/0. Next known-19.
- a2-g-known-19: 9/19, exactly the 19 known names. Next affected + HEAD tool-engine compare.
- a2-g-affected: 9 failures (all in agent-tool-engine family per attempt 1); comparing with pristine HEAD.
- a2-g-head-tool-engine: identical 9 failure names on pristine HEAD (pre-existing). Next plan QA, t16 probes, rederive on the fresh copy.
- a2-g-planqa-23: 10/0 (fresh copy); a2-g-t16: 16/0. Next rederive.
- a2-g-rederive: 16 patches, 83 files, 0 unlisted, manifest 06dbcc48... (engine untouched). Next mutation x2.
- a2-g-mutation-1: seed 1393002476, 226/226, 0 survivors.
- a2-g-mutation-2: seed 897204807, 226/226, 0 survivors. ALL GATES DONE. Next cleanup, reports, scan.
- a2-scan-1: exit 0, didScan true, total 0, real index unchanged. Reports written. Final scan 2 next; nothing is written after it.
