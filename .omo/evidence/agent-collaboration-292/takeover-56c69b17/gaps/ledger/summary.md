# Ledger gaps Q-07 (permission-held), T11-A4, T12-QF

Branch `gap/ledger-56c69b17` (base e91b3755). The F1 ledger file is not in this worktree or in git; the gap text was taken
from the plan (`.omo/plans/agent-collaboration-292.md` at 4e583337, Q-07/Q-08/Q-10/Q-11, task 11 QA failure, task 12
counterexample) and the brief.

## T12-QF - strongest combined counterexample (production correct)

- Test: `test/contract/agent-collaboration-gaps-counterexample.contract.test.ts` "T12-QF early B result, unrelated A owner
  turn, gateway crash, result retry, A rotation and stale ACK ...". Real engine, bridge, Hub, Store and HTTP ingress; only
  inference is scripted. The rig (`test/fixtures/agent-collaboration-gaps-rig.ts`) gained `crash()`: the gateway's engine
  connection closes, its pending commands never answer, and a new gateway starts on the same Store with a new connection.
- Order: B's result commits while A still runs; the owner writes A an unrelated turn that holds A; the gateway crashes;
  B's exact result HTTP request is replayed to the new gateway (403 `binding_mismatch`, result unchanged); A consumes the
  reply with its prompt ACK held (rotation refused `turn_running` while the ACK is out); the ACK arrives; A rotates; the
  closed session's `message_end`/`agent_settled` frames reach the new gateway again (journal unchanged).
- Result: one `agent_results` row, one reply activation (consumed, quiesced), one reply `main.input` in A's original
  session, one A model turn on it, B ran once (`request:0`, `request:1` only), request states `running, result_preparing,
  completed`. Evidence: `.omo/evidence/agent-collaboration-292/task-12/counterexample.json`.
- Mutation watcher `test/mutation/agent-collaboration-gaps-counterexample.test.ts` (one of two variants per invariant per
  seed: reply activation guard `src/store.ts` commitAgentResult, rotation hold `src/hub.ts` rotationHoldsFor, consumed
  evidence guard `src/store.ts` recordAgentActivationEvidence). Seeds 415081865 and 1074942281: 3/3 killed, 0 survivors.
  Seed 3111997027 (first draft) left the Store's `|| this.mainTurn(...)` admission check alive because the Hub's own idle
  check also refuses that dispatch; that target was replaced, not marked equivalent.

## T11-A4 - open editor after a revoked target (defect fixed)

- Defect: `web/app.js` receiveAgentUpdate (before the fix, ~5648) redrew the agent list and target options but never the
  open editor, whose state kept the old definition. After another tab revoked 요약가 -> 검토자, the open editor still showed
  검토자 checked 15 s later (fail-before: `fail-before/checks.json`), and saving any other edit there would grant 검토자
  again (PUT without a base sha).
- Fix: `web/agents.js` editorUpdateAction (agent.updated for the open agent with a new definitionSha: "reload" when the
  editor has no unsaved edits, "changed" otherwise); `web/app.js` receiveAgentUpdate + reloadOpenEditor (reload from GET
  /api/agents/<id>, or a warning line that saving overwrites the change); the editor's own save in flight is skipped.
- Tests: `test/unit/agent-editor-update.test.ts` (2 guards + 4 cases over app.js functions); mutation watcher
  `test/mutation/agent-editor-update.test.ts`, seeds 1188393364 and 463198049: 12/12 killed each, 0 survivors.
- Browser QA: Aside CLI REPL (rank 1; `aside guide repl` read first), own tab closed in its step, 1440x900 dark:
  `checks.json`, `desktop-1440-dark-editor-after-revoke.png` (local, png not committed), `cleanup.json`.
- The 403 half of the gap: the owner card download route never returns 403 for a revocation (only owner auth), and an
  agent-side read refused with 403 (`artifact_forbidden`, `agent_access_blocked`) emits no card event. Not changed here.

## Q-07 permission-held - not built: the 292/294 permission continuation is not wired in production

A collaboration request held on a 294 agent tool permission card cannot reach the 292 continuation:

1. The bridge never links the card to the collaboration: `host/omo-bridge/agent-tool-permissions.ts:91` signs every call
   with `activationId: null`, and `host/omo-bridge/agent-control.ts:329,378` send no `collaborationRequestId`; so
   `src/hub.ts:4013` always records `originKind: "user"`.
2. Nothing calls `Hub.acceptCollaborationPermission` (`src/hub.ts:575`, no caller in src), and delivery stops at
   `src/agent/tool-delivery.ts:281` (`collaboration_owned`).
3. Even with a link, the 292 check refuses the outcome: the card is created with `permission: false`
   (`src/store.ts:3527`) while `src/store.ts:2283` requires `decision.permission`, and `originInputSeq` is the last owner
   message (`src/hub.ts:4011`) while `src/store.ts:2285` requires the activation's input seq.

Fixing it changes the contract between 292 and 294 (which side defines originInputSeq and the card's permission flag, who
dispatches the outcome and when the blocked activation has not yet quiesced, and a 294-owned bridge file), so it is
escalated rather than guessed.
