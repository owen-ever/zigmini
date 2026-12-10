# Todo 27 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t27, branch feat/agent-isolation-8a5b5044-w5-t27, base d9c36fbc (waves 1-4 + todos 25, 26).
Model: Claude Opus 5.5 (claude-opus-5-5). node_modules: APFS clone of the int worktree's node_modules (remove at the end).

## Resume point

- [x] Step 1: plan references checked against d9c36fbc bytes (below).
- [x] Step 2: snapshot fail-first/bytes/ + sha256.json; fail-first-unit.log (first tests, 12/15 fail); fail-first-final.log (final tests on a clone with the three pristine source files: 14/36 fail, see F.md).
- [x] Step 3: fix (web/collaboration.js advanceRequestState + applyRequestReceipt + cancelOutcome(status, body, requestId); web/app.js cancel path; d.ts).
- [x] Step 4: tests + mutation sentinels (dev/: unit 36/0, tsc 0, full-candidate sweeps 64/64 then 67/67).
- [x] Step 5: real-surface QA: qa-run-3.log 14/14 (qa/qa.json, qa/*.png). Attempts 1-2 and the control run: B-t27-1 below.
- [x] Step 6: gate list on final bytes (gates/gate-bytes.json); see doneclaim.json gates.
- [x] Step 7: H/F/A/mutation/cleanup.md, doneclaim.json.

Resume point: scan (temporary index, scan copy in .t27-root), then remove .t27-root and report. Nothing running.

## Step 1: plan references vs current bytes (d9c36fbc)

| Reference | Current bytes | Status |
| --- | --- | --- |
| PV-27 web/collaboration.js:87-96 status case | Same lines. A live `agent.collaboration.status` is dropped when its revision is <= the card's revision. Gaps: an event without a revision moves any state, including a terminal one. | Partly done (live fence only). |
| PV-27 web/collaboration.js:142-164 mergeRequestListing | Same lines. A listing row replaces state, revision and resultId without any revision check: a row with rev4 overwrites a card at rev5 (completed -> running), and a row with the same revision but other content overwrites too. | Broken (no fence). |
| PV-27 web/app.js:1275-1304 (now 1282-1310) loadCollaborationListing / cancelCollaboration | The listing keeps a network-order stamp (`collab.listing`, raised per load and per reset) that drops an older listing answer only when a newer listing started; a listing started before a live rev5 event still lands. cancelCollaboration writes `{state, revision}` of the receipt into the card with no fence and without checking the receipt's requestId. | Broken (no fence on listing vs live, none on cancel). |
| test/unit/agent-collaboration-web.guards.ts | 13 guards. The listing guard asserts that a row with the SAME revision and another state/resultId replaces the card (stateOnly / resultOnly at revision 3): this pins the defect. No case for a stale listing, a stale cancel receipt, another request's receipt or a terminal state. | Missing cases; two assertions encode the defect. |
| Gateway side (read only) | Every request write raises the revision with a CAS (src/store.ts writeAgentRequest; result attached in the same write, store.ts:1829). Live status events always carry the revision (store.ts:1229, hub.ts:3241). Listing rows (src/agent/collaboration.ts:475-482) and cancel receipts (AgentReceipt: requestId, state, revision) carry the same fields. | Premise holds: same revision + different content is a conflict. |

No broken premise changes the scope.

## Bugs found (for todo 29's notes; docs/patch-notes-next.md not edited here)

- B-t27-1 (symptom confirmed, cause not confirmed): on an isolated real gateway (test/fixtures/inbox-server.ts, real bridge, own contract engine
  5.1.79-zgw.10, scripted fake model) a main -> agent `zgw_agent_request` stays `queued` revision 1 for 300 s; the agent's session is never opened
  (gateway log has main's open_session only) and the fake model never sees a turn of the agent. Reproduced by qa-run-1.log, qa-run-2.log (DIAG:
  listing row queued rev 1, model observations main only) and by the unchanged earlier driver
  .omo/evidence/agent-collaboration-292/f3fix-56c69b17/driver/f3fix-live.ts on this tree (control-f3fix-run.log: card never leaves its first
  state). Code read: hub.ts:812 calls dispatchCollaboration(targetConv) on queue; dispatchCollaboration (hub.ts:897-992) returns before its flight
  without any log, so either available() is false or Store.nextAgentInput (store.ts:1116-1130) finds no input for the agent conversation; which one
  is not proven. Estimate only: same class as the known failing names "agent session opens when startup warnings response is ..." and
  "... holds on a real isolated gateway" (task-26/attempt-3/gates/g7-known-names.txt). Not caused by todo 27 (web-only change; the control run is
  the earlier driver). Effect on this todo: the real-surface QA could not reach `completed` through an agent; it uses the owner's real cancel as
  the live terminal state (H.md). Owner: integration / todo 30 (server dispatch).
- Observation, not fixed: emulated prefers-color-scheme light does not change the web app (fixed dark theme); the "light" PNGs look dark.
