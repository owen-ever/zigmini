# Todo 23 verify attempt 1: code-path notes (summary in ../verify-attempt-1.json)

## Bytes and trees
- The 15 files of doneclaim.json: sha256 equal in the worktree (checked one by one). Scratch `final` = git clone at 39973947 + those 15 files;
  `diff -rq` against the worktree (without .git, node_modules, .omo) is empty. `head` = pristine 39973947. `pre` = HEAD product bytes + the
  final test bytes (src/ and host/ diff against HEAD: 0 lines). `post` / `prepost` = final / pre + the verifier probes. `qa` = final + the
  todo-16 verify-attempt-5 probes + scratch/rederive.ts. node_modules: APFS clone of a same-lock install (bun.lock and package.json sha256
  equal to the worktree's).
- Engines built from the read-only shared stock: rev-3 E2 source key ec3638df7001773e (fixture baseline manifest), rev-7 contract engine key
  a08207ad32a97e5e: the same keys as the executor's.

## D1 (294 answer after an independent request) - fixed at the cause
- CollaborationAdmission.permission now takes the blocked activation's stored binding, and assertCollaborationPermission re-reads session
  (threadId) and lifecycle of that binding instead of requiring it to be the conversation's current binding. All other stored-value checks
  (decision revision, purpose, link, origin input, epoch, policy revision, access) are unchanged. Guard T23-D1 x2 fail on HEAD, pass on final.

## D3 (final publish after an authority-epoch change) - fixed at the cause
- commitAgentResult compares the executing agent's current authorityEpoch with request.recipientAuthorityEpoch (the epoch claimed at start);
  finalizeAgentActivation turns a definite refusal into interrupted + one result-less reply instead of throwing out of the settle. A
  non-authority refusal (binding_conflict) still throws (T23-D3 binding race guard). recipientAuthorityEpoch exists on origin/main already.

## Q2 (stage resume) - matches decision A
- answerAgentStage no longer appends the intent; dispatchCollaborationStage allocates it once (CAS key stage-dispatch/transfer/decision
  revision/continuation) when the stage outcome is final and the asking run is quiesced. Execution stage -> owner_answer activation (same
  294 path); owner-turn stage -> queued intent read by nextStageInput, admitted only by admitStageInput under a fresh binding of the same
  session/lifecycle that names the stage.
- Real engine: T23-H stage fails on `pre` (resumed false, 0 prompts, stage invalidated by the next input) and passes on `final`.
- Replay: probe E4 (late identical replay after everything finished) -> 200 with the same committed artifact, 1 intent, 1 stage input,
  1 stage turn, 1 request from A; a different submission for the same revision -> 409. No double resume, no second export.
- The executor's claim "an identical replay answers 409 on HEAD" is wrong: on `pre` the T23-H row shows replay [200, true]
  (AgentArtifacts.stage already returns the sealed artifact when the stage is staged, src/agent/artifacts.ts:65). The new early return in
  answerTransfer is therefore redundant with that line (harmless).

## Q1 (park, then resume on allow)
- recordAgentBinding no longer ends a request held on its own 294 card (waiting_owner + linked card pending, or an answered card whose
  owner_answer continuation is still queued). The admission refusal on an overtaken owner revision is removed; conversation_busy admits the
  continuation only after the owner's turn settled.
- Real engine: E1 (allow while the owner's turn is parked in the model, then a second owner message) -> owner turns ONE and TWO run first,
  then the permission turn once, R completed, main told once. On `prepost`: R interrupted at the owner input, allow refused. T23-P likewise.
- E2 (deny while parked): R interrupted, main told once, card closed, a later request to B is admitted and runs. On `prepost`: R already
  ended at the owner input.
- ACK loss (U2): the resumed parked continuation becomes unknown, R unresolved_delivery, nothing re-queued, a replayed answer adds nothing.
- Rotation while parked (U3): permission_outcome_conflict at the dispatcher, R interrupted, one reply, nothing queued.
- Cancel while parked (U7): R interrupted once.
- Duplicate deny with a new submission while parked (U5): decision_conflict, one end, one reply.

### Deviations from the binding decision
- F1 revoke while parked (U4, U4c): revoke-all closes the pending 294 card with no outcome (tool-permissions.ts revokeAll sets
  decisions.status='closed', reason agent_access_revoked) and never calls the toolAnswered listener. Parked R stays waiting_owner forever and
  its requester is never told, with access blocked (U4c) or reopened (U4). On HEAD the owner input had already ended R with a reply
  (U4c passes on `prepost`). The decision says revoke ends R only and tells the requester once. Regression introduced by the park rule.
  The same hang exists on HEAD for a request waiting on its card with no owner input (U4b, both trees): pre-existing, follow-up.
- F3 deny answered before the owner's message (U1): the deny continuation is queued (not parked yet), then the owner writes; R is kept
  (held on permission because its owner_answer continuation is queued) and after the owner's turn the denied continuation is admitted and R
  runs again (final state running). The decision: "Deny/cancel on the card ... end R only". Whether the deny or the owner message comes first
  changes whether R ends or resumes after the owner's newer input. endParkedPermission only runs when the deny arrives after the owner input.
- F4 Stop while parked (E3): R stays waiting_owner with the card pending; the later allow queues the continuation; it does not run while the
  Stop stands and runs after the owner's next message. The decision lists "owner Stop (todo-18 semantics stay unchanged)" among the events
  that end R. The executor recorded "Stop works as before" and a guard pinning "leaves it parked". Needs the orchestrator's ruling: either
  Stop ends a parked R (code change), or the decision's Stop clause is confirmed to mean "todo-18 Stop only ends an executing request".

## Q2 head-of-line (F2)
- E5 (real engine, message guard with a fixture marker rule): an owner-turn stage whose attachment name carries a guarded marker. The allow
  seals it; the stage continuation body (payload.name) is refused by checkCollaborationText before the bind
  (collaboration_security_review_required, twice). The intent stays first in nextStageInput because the binding that staged it is still
  current, so dispatchCollaboration picks it every time. main's later request to A stayed `queued` for 90 s and never ran. Only an owner
  input to A (a rebind) releases it. The execution-stage path does not have this (a definite refusal rejects the activation). Breaks
  "never holds the queue" (Store comment of nextStageInput) and the plan's "never block B's queue".

## Stage continuation bind (F5)
- Bridge: stageContinuationId is accepted only with a reservation on a client_entry bind, never beside a read continuation, and stays
  writable (executor guard; code read). Without inputEvidence (native_event path) it is accepted without a reservation, the same as
  readContinuationId on HEAD.
- Store (U6): admitAgentInput for an ordinary agent_collaboration input whose binding carries another request's stageContinuationId is
  admitted; recordAgentBinding then keeps R's staged file, and acceptAgentRequest from request X's execution commits R's sealed artifact into
  X's child request (artifact committed, bound to a request that is neither R nor its child). Control without the field: stage invalidated,
  send refused transfer_scope_changed. The Hub only sets the field from a collaboration_stage intent, so this needs a gateway bug to reach;
  the Store boundary should refuse a stageContinuationId on any intent that is not that stage's (defence in depth for QA-T23-A).

## Other
- No restart re-dispatch: continueCollaborationStage runs only after answerTransfer and at the asking run's settle (code read). A crash after
  the stage is sealed and the asking run settled, before the dispatcher allocates the continuation, leaves it unallocated. The 294 path has
  the same shape (continueCollaborationPermission). Not run; follow-up.
- Changed tests: Q07-T12's new assertion (admitted, request running) is what the Q1 decision requires and stays strict (state checks, not
  only no-throw). security-check inventory: the third `body` is the stage continuation prompt; it runs through the same authored branch
  (`if (authored)` -> checkCollaborationText(body) before bind), whose regex assertions are unchanged. Both changes are required.

## F9 (found in the todo 17-19/22 gate): the owner's next turn races an owner-turn stage continuation
- Gate `g-t17-19-22` on final: T22-A failed (results[3..5] = `binding_missing` instead of collaboration_http_410/410/404); the executor's run
  of the same gate was 76/0. The shared t22 world's observations show the order `B:Q22A_FOREIGN#0, A:stage#0, A:Q22A_LAUNDER#0..6`:
  the stage continuation that todo 23 queued for A after T22-H's allowed stage ran just before A's owner turn, and every collaboration
  call in the owner's own turn then had no binding. On HEAD there is no stage continuation, so this cannot happen (T22-A passed in the
  todo-22 verification). The outcome depends on when the continuation is dispatched relative to the owner's message (timing), so the
  executor's single pass does not show it is safe. Reruns are listed in verify-attempt-1.json (g-t22a-rerun-*).
