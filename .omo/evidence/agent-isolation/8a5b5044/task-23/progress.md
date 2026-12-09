# task-23 progress (resume point)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t23, branch feat/agent-isolation-8a5b5044-w4-t23, base HEAD 39973947.

## Status: STOPPED FOR DECISIONS (Q1, Q2) - reported to the orchestrator
- [x] Read todo 23 plan, 292 N6/N7 (J04/J05), PV-08/25/26, crosswalk T23 rows, task-22 hand-off ("collaboration_stage resume is todo 23").
- [x] Code paths mapped (see fail-first.md).
- [x] Fail-first on HEAD 39973947: D1 and D3 reproduced (fail-first.md).
- [x] D1 and D3 fixed (uncommitted), probes pass, tsc clean (one local run, not yet the gate run).
- [ ] Q1 (steer after independent request) and Q2 (stage resume design): waiting for the decision.
- [x] test/unit/agent-isolation-t23.{guards,test}.ts: 7 guards (D1 x4, D3 x3); HEAD 4 fail / 3 sentinels pass; fixed tree 7 pass (fail-first.md).
- [ ] test/mutation/agent-isolation-t23.test.ts (MUTATION_REGIONS already in the guards file), contract H/F/A, and Q1/Q2 guards after the decisions.
- [ ] Gates on final bytes; reports (doneclaim.json, H/F/A/mutation/cleanup).

## Uncommitted changes so far
- src/store.ts: assertCollaborationPermission checks the asking execution's stored binding (session still the conversation's, lifecycle current)
  instead of requiring it to be the current binding (D1); commitAgentResult checks the executing agent's authorityEpoch against
  request.recipientAuthorityEpoch (D3); finalizeAgentActivation ends a definitely refused result as interrupted (shared refuseAgentRequest, the
  same end state rejectQueuedAgentInput already used) instead of throwing out of the Hub settle.
- src/agent/collaboration-admission.ts (call path of D1): permission() passes the blocked activation's stored binding, not agentBinding(targetConv).
- src/agent/collaboration-types.ts: COLLABORATION_DEFINITE_REFUSALS (the list hub.ts already had inline), used by hub.ts and store.ts.
- src/hub.ts (call path): prompt() catch uses COLLABORATION_DEFINITE_REFUSALS (same six codes, no behavior change).
- test/unit/agent-collaboration-tool-permission.guards.ts: `build` exported for reuse (no assertion changed).
- test/unit/agent-isolation-t23.guards.ts and .test.ts (new).
- Scratch probe parked at task-23/scratch-probe.test.ts.txt (not collected by bun test).

## Resume point
After the decisions: implement Q1/Q2 as decided, write the t23 guards/mutation/contract tests from the probes, then run the gate list once.
No heavy command has been started; no process, monitor or temp folder is open.

## Q2 detail (stage resume after the owner's transfer answer)

Tags: [code] = confirmed by code flow in this tree (the stage path is unchanged from HEAD 39973947); [est] = estimated, not run by me.
Only attachment and scopedArtifact stages wait for the owner; an agent_path stage is ready at once (src/store.ts:1435, 1447).

### 1. What happens today
Example: main asks agent B (request R). B, while executing R, stages a file for agent C (`zgw_agent_files stage {agentId: C, attachmentId}`).
1. B's stage call reaches `stageScoped` (src/agent/collaboration.ts:374), then `Store.beginAgentStage` (src/store.ts:1423). The stage is stored as
   `awaiting_transfer_authority` (1447) with `sourceBinding` = B's current binding and `originRequestId` = R (1441-1443). An owner decision
   "collaboration-transfer" is created in B's conversation (1436-1440) and linked to R (1450). [code]
2. R's state is NOT changed (beginAgentStage writes no `waiting_owner`, unlike linkAgentDecision at 1657). While the card is pending,
   `agentRequestBlocked(R)` is true (1620-1625: pending decision on a linked request). [code]
3. B's model gets HTTP 202 `{state: "awaiting_transfer_authority", transferId, decisionId}` (collaboration.ts:410). It has no artifactId, so it
   cannot attach the file to a request yet. Its turn ends. [code]
4. At B's settle, `finalizeAgentActivation` (store.ts:1716-1737) finds no result intent and R blocked, so it returns with nothing done: R stays
   `running`, all its activations quiesced. [code]
5. The owner answers on the stage route `POST /api/agent-collaboration/transfers/:transferId` (collaboration.ts:141, 164); the generic decision
   answer route refuses it (store.ts `collaboration_stage_endpoint_required`). `answerTransfer` (collaboration.ts:418) calls `answerAgentStage`
   (store.ts:1455): on allow the decision becomes `delivered`, the stage `ready`, and an `agent.collaboration.input {origin: "collaboration_stage"}`
   event is appended to B's conversation (store.ts:1480-1483). Then the real exporter runs: claim (1491) -> export -> seal (1502). The stage
   becomes `staged`, with a new artifact `staged`, `requestId: null`. The owner route returns the sealed metadata to the owner only (collaboration.ts:408, 429). [code]
   Deny/cancel: the stage becomes denied/cancelled, the decision is closed, and no intent is appended (1477-1481). [code]
6. Nothing consumes the intent. `answerTransfer` triggers no Hub dispatch; `nextAgentInput` reads only `agent_activations` (store.ts:1087);
   `nextArtifactReadInput` reads only `collaboration_artifact_read` (2245); if this origin ever reached admission or dispatch it throws
   `input_source_mismatch` (store.ts:1146, hub.ts:915). [code]
7. End state after the allow: [code, not run end to end]
   - Stage `staged`, artifact `staged`, unbound to any request.
   - R: `running`, no runnable input, no new finalize (the only finalize ran at step 4). R stays running until the owner stops or cancels it.
     If the owner writes to B, `recordAgentBinding` interrupts R with `owner_input` (store.ts:1011-1016), provided R's binding is still the current one.
   - B's model: never told. Its next input of any kind rebinds B, and `recordAgentBinding` then invalidates the staged stage, because its artifact
     has no request yet (store.ts:1027-1032). So the allowed file can never be used.
   - The requester (main) sees R `running` with no reply and no notice. The owner sees the transfer card answered, and nothing more.
   - Main as the source (owner's own turn, no activation): the same, minus R. The owner's next message to main rebinds main and invalidates the
     staged stage (1027-1032), so main cannot use it either. [code]
   - The staged artifact has no request, so the housekeeping list (store.ts `agentArtifactCleanupRows` joins on `request_id`) never shows it. [est]

### 2. Options
**A. Typed continuation through the 292 dispatcher (recommended).**
- Changes:
  - store.ts: after the seal, or a definite export failure, the stage outcome is consumed once by CAS (key: transferId + decision revision +
    continuationId), as `dispatchCollaborationPermission` does (store.ts ~2380).
    - Stage with `originRequestId` R: a new `owner_answer` activation on R carries the `collaboration_stage` intent (reuse `newAgentActivation`).
      `admitAgentInput` gets a `collaboration_stage` MainInputSource (today it throws at 1146).
    - Main or owner-turn stage (no request): a continuation like the read one (`nextArtifactReadInput` / `admitArtifactRead`), but writable.
    - Deny, cancel and export failure are delivered the same way, as outcomes, not as terminal states for R.
  - `recordAgentBinding` (1027-1032): keep the stage that the new binding's continuation names, as reads do with `intendedRead` (1020).
  - `acceptAgentRequest` (1268-1322) needs no change for an `owner_answer` continuation: its parent check uses the continuation's own activation.
  - collaboration-types.ts: an optional binding field, for example `stageContinuationId`.
  - collaboration-session.ts `bind`: pass it.
  - hub.ts: a dispatch branch (860-944), a `prompt()` variant (2862-2950) and a settle case (2037-2059).
  - Bridge contract: host/omo-bridge/agent-collaboration.ts `bind` (166-209) must accept and validate the new optional field and keep it in the
    frozen binding. It must stay writable, unlike `readContinuationId`, which is read-only (273, 288, 333). Old bridge code would drop the
    unknown field, so the binding digest would differ (snapshotCapture 294); bridge and gateway ship in one package, so they move together. [est]
- Operator/user observes: after the allow, B gets one new turn ("transfer X staged as artifact Y", or "denied") and can send the file to C. R
  continues to its result, and main gets B's answer.
- Risks: the largest change (Store, Hub, bridge, types); a new continuation kind needs unknown-delivery and restart handling like the others;
  it interacts with Q1 (a steer before the continuation); the main-turn path partly duplicates the read continuation unless that is generalized.
- Plan fit: this is "dispatcher consumes once by CAS" for the stage outcome and matches the todo-22 hand-off line ("todo 23 binds resumes to
  the single dispatcher"). The drain -> seal -> result grant -> final read/release chain is the result path; it is untouched (the stage has its
  own seal before the continuation).

**B. No model resume; keep the staged file valid until used.**
- Changes:
  - recordAgentBinding (1027-1032) stops invalidating `staged` stages on an ordinary rebind. This relaxes a 292 rule that ties a stage to its
    binding, so it is a contract change.
  - A discovery path is needed: `files.list` takes only `{requestId}` (bridge 84, 88) and a staged artifact has no request, so a list-by-transfer
    or a stage status call would be added (bridge spec + collaboration.ts).
  - R must be finalized again after the answer, or it stays `running`.
  - For an agent source the file is still unusable: `assertAgentStage` (1379-1383) and `acceptAgentRequest`'s parent check (1284-1289) need R's
    execution to be running, and nothing runs R again.
- Operator/user observes: the owner must message the source again. For an agent, R still hangs or ends without the file, so main and agent
  sources behave differently.
- Risks: a contract relaxation; it leaves the R hang for agents; it does not resume anything.
- Plan fit: it does not bind the resume to the dispatcher and contradicts the todo-22 hand-off line.

**C. Move stage resume to its own plan item.**
- Changes: none in todo 23. The orchestrator records the gap (plan crosswalk and patch notes) and the step-7 end state as a known bug: R hangs
  `running` after an allowed stage, and the allowed file is unusable.
- Operator/user observes: the same as today.
- Risks: a known hang stays in dev until that item lands.
- Plan fit: todo 23's plan text names no stage. Its QA (H/F/A) is about reads and 294 outcomes, so moving it is defensible, but the todo-22
  hand-off line points here, and the orchestrator must amend that mapping.

### 3. Engine patch or manifest change
None for A, B or C. The continuation is gateway text sent through the existing `prompt` RPC with `clientInputId` (hub.ts:2906-2912). The binding
check is in host/omo-bridge (a gateway file, not an engine patch). The engine patches mention only 294's own standalone resume message
(`[agent_tool_permission]`, host/omo-check/patches/omo-5.1.79-agent-isolation-t03.patch:147, omo-5.1.79-agent-tool-authority.patch:203), not
collaboration origins or binding fields. So the candidate engine manifest is unchanged. [code]

## Q1 detail (owner observation)
Case: main asked B (R1); B's turn asked a 294 card (R1 `waiting_owner`); an independent request R2 then ran on B; the owner sends B a message.
- **Now (D1 fixed, no Q1 rule):** the owner's message interrupts R2 if it is still running (`owner_input`, store.ts:1011-1016), and R1 keeps waiting.
  If the owner later allows the card, R1's continuation is queued, then refused at every dispatch (store.ts:1135-1136), with a block notice on
  B's page each time. Later peer requests to B wait behind it for good, and main sees R1 `waiting_owner` for good.
- **A:** the owner's message also ends R1 at once (`interrupted`, `owner_input`), and main gets R1's result-less reply. R1's card stays in the
  inbox unless A also closes it. A later answer queues nothing, because the request is terminal (store.ts assertCollaborationPermission). [est]
- **B:** nothing changes for R1 at the owner's message. When the owner answers, the continuation is refused at admission and R1 ends
  `interrupted` with `owner_input`; main gets the result-less reply, and B's queue is not blocked. If the owner never answers, R1 waits like any
  unanswered card.
- **C:** after the owner's turn, B resumes R1 with the allowed tool. An older peer task runs after the owner's newer message, which bypasses
  the steer that N6 forbids.

Does B match the existing rule? The existing rule (store.ts:1011-1016) ends the request whose execution is the current binding when an owner
input is bound, as `interrupted` with `owner_input`, and tells the requester (replyWithoutResult). B uses the same end state and code, but at
admission time and only for a held continuation. A matches the rule's timing (the owner's bind) and extends it to held executions.

B needs one choice: admission throws `permission_outcome_conflict` for this check today (store.ts:1135-1136), and Q07-T12
(test/unit/agent-collaboration-tool-permission.guards.ts:293) asserts that code at the Store level. B can keep that Store code and classify it
in the Hub refusal path (hub.ts:3005), or throw a distinct `owner_input` code. A distinct code changes T12's asserted code, which needs the
orchestrator's approval.

## Decisions received (2026-12-03, card 176b8b58 and the re-asked Q1 card)
- Q2 = A (typed stage continuation). Q1 = "park, then resume on allow". After both: the full final gate list once, doneclaim.json, H/F/A/mutation/cleanup.

## Design being implemented (resume point)
Q2 (stage continuation, one dispatcher, CAS once):
- types: CollaborationBinding.stageContinuationId?; intent collaboration_stage {transferId, continuationId, decisionRevision};
  MainInputSource collaboration_stage {transferId, continuationId, activation_id: string|null}.
- store: answerAgentStage no longer appends the intent; dispatchCollaborationStage(transferId, gate) (key ["stage-dispatch", transferId,
  decisionRevision, continuationId]) appends it once when the stage is final (staged/denied/cancelled/unknown) and the asking turn has settled:
  execution stage -> owner_answer activation on R (the 294 path); owner-turn stage -> queued intent read by nextStageInput/admitStageInput.
  admitAgentInput handles collaboration_stage; consumeMainInput/mainTurn/mainInputSource cases; recordAgentBinding keeps the stage the new
  binding's stageContinuationId names; assertAgentStage accepts that continuation binding as the stage's actor.
- hub: dispatchCollaboration picks the earliest of activation / read / stage input; prompt() stage variant; settle and reconcile cases;
  finalizeCollaboration re-triggers the stage outcome of a settled activation; continueCollaborationStage after answerTransfer.
- bridge bind: optional writable stageContinuationId (validated text; reservation required; isPeer).
Q1 (park, then resume on allow):
- parked(R) is derived from stored values: an owner input on B after the asking execution (lastSeq(message.user) > its binding's ownerInputRevision).
- recordAgentBinding: an owner input does not interrupt a request held on a 294 collaboration card (waiting_owner, linked card); it parks.
- admission: the overtaken-owner-revision refusal is removed; the existing conversation_busy check admits the continuation only after the
  owner's turn has settled. Q07-T12's assertion changes for that reason (decided behaviour).
- deny/cancel while parked, and definite refusals (revoke/epoch/lifecycle/rotation/outcome changed) at dispatch or admission, end R only
  (interrupted, requester told once) and never block B's queue.

## Resume point (implementation done, light checks running)
- Q2 + Q1 implemented (store.ts, hub.ts, collaboration.ts, collaboration-admission.ts, collaboration-session.ts, collaboration-types.ts,
  host/omo-bridge/agent-collaboration.ts). tsc clean. 33 call-path unit files 478/2 -> guard setup fixed -> t23 file 26/0.
- Test changes: Q07-T12 assertion changed to the decided Q1 behaviour (reason in the test); my D1 rotation/lifecycle guards updated (they now
  also end the request); gaps model gained the "stage" phase; new contract cases T23-H stage (read-engine file) and T23-P (tool-permission file).
- Run root ~/Developer/zigmini-gateway-wt/.t23-root (heavy.sh, own rev-3 E2 source e2r3/, logs/). Unit runs need ZGW_OMO_BIN=<e2r3 engine>/node_modules/.bin/omo.
- Next: contract light run (T23-H stage, T23-P, T22 cases) -> fix -> HEAD fail-first of the new guards -> mutation file -> full gates once.

## Resume point (final bytes reached; running the final gate list once)
- Product + test bytes final after the mutation-driven guard additions (t23 guards 42/0; mutation-4 left 7 bridge survivors -> bridge guard
  extended -> 42/0). Gates now run on these bytes; logs under ~/Developer/zigmini-gateway-wt/.t23-root/logs/g-*.log.
- Engines: rev-3 E2 source .t23-root/e2r3/5.1.79-ec3638df7001773e/omo/5.1.79-zgw.3; rev-7 contract engine .t23-root/zgw-contract-engine.

- Environment finding: this worktree had no node_modules, so earlier `./node_modules/.bin/tsc` calls never ran (perl exec failed silently,
  exit 0): those "tsc clean" notes are void. node_modules is now an APFS clone (same bun.lock and package.json) at .t23-root/node_modules,
  linked as the worktree's (untracked, never to be staged; removed at cleanup). Real tsc: one type error in my guard (fixed), then exit 0.
- Gates restart on these bytes.

## Done (final)
- Q2 (A) and Q1 (park, then resume on allow) implemented with D1/D3; all gates run once on the final bytes; reports written
  (doneclaim.json, H.md, F.md, A.md, mutation.md, cleanup.md, fail-first.md, fail-first-units-head.txt).
- Scan: didScan true, total 0 (twice: after the reports, and after this update).
- Nothing committed. No process of mine is running. Scratch removed (cleanup.md).
