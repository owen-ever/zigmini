# task-23 fail-first probes (scratch, before any test file of todo 23)

Probe file (scratch, not a committed test): task-23/scratch-probe.test.ts.txt. It used the real Store, Hub (no engine), AgentCollaboration with the
294 authority provider, and DecisionService from test/unit/agent-collaboration-tool-permission.guards.ts `build` (exported for this; no assertion changed).
Command (clean env): `bun test test/unit/zz-t23-probe.test.ts` in the worktree.

## D1. A 294 answer after an independent request ran on the same agent (G06, 292 N6)
Input: card asked in execution R1 on `target`, R1 settled, independent request R2 main->target admitted (rebinds `target`), owner allows via POST /api/decisions/:id/answer.
- HEAD 39973947: continuations [] ; blocked [{code: permission_outcome_conflict}] ; R1 stays waiting_owner (stuck, never continued). FAIL.
- Cause (confirmed by code flow): CollaborationAdmission.permission passed `store.agentBinding(targetConv)` (the conversation's CURRENT binding, R2's)
  and Store.assertCollaborationPermission required `activation.binding` deep-equal to it plus assertAgentBinding (current binding). N6 says re-read
  decision/revision/link/request/input/activation/policy, not the current binding.
- After fix: continuations [queued] ; blocked [] . PASS.

## D3. Final publish without the executing agent's authority epoch check (plan: check accessState/authorityEpoch at start and final publish)
Input: request X main->target (recipientAuthorityEpoch 1) consumed, result prepared and intent recorded, then authority epoch 1->2 with access open
(revoke-all then reopen), settle, finalizeAgentActivation.
- HEAD 39973947: result "X DONE" committed, request completed. FAIL.
- Cause (confirmed by code flow): commitAgentResult -> checkAgentAccess checks accessState and lifecycle only; claimAgentActivation checks the epoch at start only.
  Also on HEAD any refusal thrown inside commitAgentResult escapes finalizeCollaboration -> settleMainTurn before completeTurn (request stays result_preparing).
- After fix: no result, request interrupted (code authority_epoch_mismatch, result-less reply to the requester). PASS.

## D1-steer (consequence of the D1 fix; open decision Q1)
Input: as D1, then an owner message on `target` (owner binding recorded), then the allow, then a later request main->target.
- With the D1 fix: R2 interrupted (owner_input, existing rule); R1 waiting_owner; R1 continuation queued; admission refused (conversation_busy while
  the owner input is open; after it, permission_outcome_conflict by the existing owner-revision check, as Q07-T12 shows); nextAgentInput(target)
  head = R1's continuation -> later inputs to `target` wait behind a continuation that can never be admitted.
- On HEAD the same input leaves R1 stuck in waiting_owner with no continuation (no head-of-line block).

## Committed-candidate guards: test/unit/agent-isolation-t23.{guards,test}.ts (7 guards)
Fail-first run: the same guards against a scratch copy of src/ + host/omo-bridge whose 4 changed files were `git show HEAD:<file>` of 39973947
(scratch ~/Developer/zigmini-gateway-wt/.t23-scratch-headsrc, removed after the run).
| guard | HEAD 39973947 | fixed tree |
| --- | --- | --- |
| T23-D1 independent request before the allow: one continuation, no refusal | FAIL (0 continuations) | pass |
| T23-D1 continuation admitted after the independent run ends | FAIL (no continuation) | pass |
| T23-D1 rotated native session refused (sentinel) | pass | pass |
| T23-D1 earlier lifecycle refused (sentinel) | pass | pass |
| T23-D3 unchanged epoch publishes once (sentinel) | pass | pass |
| T23-D3 revoke-all + regrant: no publish, interrupted, requester told | FAIL (published) | pass |
| T23-D3 blocked at settle: definite refusal, no throw | FAIL (throws agent_access_blocked out of finalize) | pass |
Command: `bun test test/unit/agent-isolation-t23.test.ts` (clean env) -> 7 pass, 0 fail.

## Q2 and Q1 fail-first through the real engine, bridge and Hub (39973947 + D1/D3 bytes, before any Q1/Q2 change)
Command: `~/Developer/zigmini-gateway-wt/.t23-root/scripts/heavy.sh <worktree> test 2400 ff-q1q2-contract-2 'bun test test/contract/agent-collaboration-read-engine.contract.test.ts
test/contract/agent-collaboration-tool-permission.contract.test.ts -t "T23-"'` (dev slot launcher, clean env, own rev-3 E2 source
~/Developer/zigmini-gateway-wt/.t23-root/e2r3/5.1.79-ec3638df7001773e/omo/5.1.79-zgw.3). Log: .t23-root/logs/ff-q1q2-contract-2.log. exit 1, 0 pass / 2 fail.
- T23-H stage (A stages an owner-sent attachment for B; owner allows): allowed 200 staged; replayed allow 409; resumed false; prompts to A after
  the allow 0; stage inputs 0; A's request none; artifact staged and unbound; A's next owner input -> stage invalidated. FAIL (as Q2 detail step 7 said).
- T23-P (B's peer request R waits on a 294 card; the owner writes to B; then allows): after the owner's turn R = interrupted, card pending;
  allow 200 (replay 200); resumed false; final interrupted; continuations []; blocked [request_blocked]. FAIL (today the owner input ends R).
- Correction (after the first implementation run): the "replay 409" above came from my test, whose second answer re-read the decision
  revision and so sent a different body (Store: submission_conflict, correct). A true replay (identical body) also answers 409 on HEAD, by
  code flow only (not run): answerAgentStage returns the stored "ready" receipt, answerTransfer re-runs AgentArtifacts.stage, and
  claimAgentStage refuses with stage_conflict. Fixed with Q2 (a replayed allow of a sealed stage returns that sealed stage); the contract
  case now replays the identical body.
