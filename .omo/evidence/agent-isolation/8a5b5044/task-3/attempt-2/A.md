# Task 3, attempt 2 - A (misuse): QA-T03-A

Worktree, HEAD, candidate engine hashes and model: as in `H.md`. Local scripted model only.

## Command
The QA command in `H.md`: exit 0 (`logs/qa-final.log`), origin 8/0. Unit guards: `logs/unit-final.log`, 348/0.

## What attempt 2 fixed (verifier findings 1-4)
1. **Fail closed.** `deliverGrantedOperation` requires the request's binding, and the engine port requires `inspect`. `bindHeldOperation` never returns "no check". These cases are typed refusals, `{state:"binding_refused", reason}`, and nothing starts: an answer that is not an inspection (`inspection_invalid`), another session, an unknown operation, another tool call, an abandoned branch, other args, no origin, an origin without a native input id (`origin_unbound`), or another or unmappable input (`origin_mismatch`). The binding comes from `Store.deliveryTarget`, so a missing request row is `not_deliverable / invocation_not_found` before the engine is asked. The engine also refuses an execute expectation that carries no clientInputId.
2. **No provisional origin.**
   - `Store.bindOrigin` refuses an id that `inputSeqOf` cannot map. The card stays unbound and is never run on the latest owner message.
   - The bridge signs the real native input id of the call's turn (`callInputId` / `signedToolContext` in `host/omo-bridge/agent-tool-request.ts`, called from `agent-control.ts`). It reads the id from the session tree the way the engine's `_agentToolOrigin` does.
   - The Hub request route makes an owner card only when the signed input is one of: this conversation's owner input, a reply run of a request the conversation started at the root (bound to the owner message the reply's admission recorded), or a continuation. Any other input gets 409 `tool_request_origin_unknown`, and no row is written.
3. **qa-index.** Every T03 crosswalk row has its own attempt-2 entry naming the tests that cover its T03 part, and what is left to other todos (see the `notCoveredHere` fields).
4. **Real cancelled activation.** See the cancelled-activation section below.

## RR-14, G06: cancelled activation
`QA-T03-A: a cancelled peer activation's call cannot run under the owner's approval ...` uses real collaboration rows on the engine's session:
1. `acceptAgentRequest` creates the request, and `admitAgentInput` admits its activation input.
2. The engine turn runs with that activation's native input id, and the model's edit is held.
3. The owner presses stop: `cancelStoppedAgentExecution` gives `cancel_requested / owner_stop`.
4. The conversation's latest owner message is U1.
5. An owner card for that call on U1 (what the latest-message rule used to make) is allowed by the owner.

Delivery: `binding_refused / origin_mismatch`, 0 runs, 0 engine starts, the card stays unbound (`origin_client_input_id` null), and the row stays `ready`. The cancelled activation's input maps to no owner message.
`{"id":"QA-T03-A/cancelled-activation","activation":{"state":"attempted"},"request":{"state":"cancel_requested","cancelReason":"owner_stop"},"provisionalSeq":32,"outcome":{"state":"binding_refused","reason":"origin_mismatch"},"runs":0,"engine":{"started":0,"results":0,"resumeIntents":0,"admissionReceipts":0,"admittedInputs":0}}`

Fail first:
- **Pre-change code** (HEAD `cf3f5ded` production files, `tool-delivery.ts`, `tool-permissions.ts`, `hub.ts`, `agent-tool-request.ts`, `agent-control.ts` from `git show HEAD:<path>`, in an APFS clone under my temp root, worktree untouched): `env -i ... bun run heavy test -- bun test ./test/contract/agent-tool-origin.contract.inproc.ts -t "cancelled peer activation"` gave exit 1, `{"state":"resumed"}` (`logs/prechange-cancelled-activation.log`). The call ran.
- **Attempt-1 code:** exit 1, `{"state":"resumed"}` (`logs/failfirst-contract.log`).
- **After the fix:** pass (`logs/qa-final.log`).

## U2 arrival (legacy unbound card)
`QA-T03-A: U2 arriving before the card ...`: a card an earlier gateway wrote on U2 binds the engine-proven U1, and the continuation carries U1.
`{"id":"QA-T03-A/u2-arrival","provisionalSeq":12,"boundSeq":{"origin_input_seq":10,"origin_client_input_id":"input-a-u2"},"outcome":{"state":"resumed"}}`

## Same call, other args (B-F03)
The engine refuses a reused provider call id with other args (`agent_tool_denied: agent_tool_call_reused`), and there is one held entry. A card approving other args gives `binding_refused / args_mismatch` with 0 runs. A second card for the same logical call of the same durable session gives `args_conflict`.
`{"id":"QA-T03-A/same-call-other-args","outcome":{"state":"binding_refused","reason":"args_mismatch"},"runs":0,"conflict":"args_conflict"}`

## Abandoned branch
Inspect gives `onBranch:false`. Delivery gives `binding_refused / branch_mismatch`, with 0 runs.

## New durable session
The engine reopened as a new session. Delivery gives `binding_refused / session_mismatch` with 0 runs, the row stays `ready`, and no review card is made.
`{"id":"QA-T03-A/new-durable-session","outcome":{"state":"binding_refused","reason":"session_mismatch"},"runs":0}`

## Route
Guard "T03 route ..." (real `AgentToolInternalApi`, real signed managed call):
- A signed owner input binds the card at that message.
- A root reply run's input binds at the owner message its admission recorded.
- The synthetic `agent-tool-input:<id>`, a peer execution's input and an unknown id each get 409 `tool_request_origin_unknown`. The row count stays at the 2 valid cards.

RR-06: the signature is identity only. Delivery still needs the owner's allow and the engine's own record.

## Bridge
Guard "T03 bridge ..." covers the cases below. `signedToolContext` signs the found id, or the synthetic one when no native id exists (the Hub then makes no card).
- The input of the assistant message that made the call, through tool results and custom entries.
- `null` for a call whose turn input has no id, a call made by two messages, a missing parent, a call with no user ancestor, a looping chain, or an unknown call.

T091, T092 and T093 go through this signer.

## Deny, cancel (B-F05, H-R02, H-R04)
- Guard "T03 deny/cancel": 0 invocations, 0 grants, 0 continuations.
- Races Q01/Q03: free text and a generic confirm are refused (`tool_grant_response_required`), and deny and cancel run nothing.
- Races Q06/Q12: a revoke after start does not undo the call.

## Adversarial classes
- malformed input: inspection answers without session, state, branch flag or tool call; an admission naming another id; a `null` answer. Each is refused (guards).
- prompt injection: not applicable as text. The input, call id, session and branch come from the engine's transcript and the bridge's session tree, never from model arguments or the request body.
- cancel/resume: the cancelled activation; deny and cancel answers; crash and lost answer (F).
- stale state: a legacy unbound card binds only an id this conversation maps; a stale continuation in a new or forked session is refused.
- dirty worktree: see the `doneclaim.json` risks (one regenerated collaboration receipt file from the F3 contract run).
- misleading success output: `accepted:false/duplicate:false` is `continuation_refused`. A refused binding is the typed `binding_refused`, never success. The qa-index states per row what is not covered here.
