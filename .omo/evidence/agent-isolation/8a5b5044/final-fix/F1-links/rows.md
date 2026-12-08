# F1-links: row-by-row records (work 8a5b5044, final fix of F1-B2, B3, B4, B5)

Lane: ffix-links, branch feat/agent-isolation-8a5b5044-ffix-links (from a9efac34). Each section below is one (crosswalk row, owner todo) link
that F1 (final/F1.md, final/F1-coverage.json on the integration tree) found without a record. The section names the row, the verdict, the
tests that prove the owner's part, and the runs that passed them on this lane's tree. Run records (command, HEAD, changed-file hashes, exit,
counts, disk and fseventsd before and after) are in `runs/records.json`; the logs are `runs/<run>.log`. `build_qa_index.py` turns every
section into one qa-index entry (`Status` "pass", or "not covered: ..." for an unmet part) and the table at the end into the todo 18 and
20-30 entries.

Rules used: a test is cited only when it asserts the row's behaviour and passed in a cited run (checked name by name against the logs); a part
that nothing proves is recorded unmet with the reason and owner, never as covered. Skill rows are not here (see `skill-links.pending.json`).

## RR-05 T22 (roles-runtime:RR-05)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-admission.test.ts` :: owner admission wins before peer claim
  - `test/unit/agent-collaboration-admission.test.ts` :: a second peer cannot claim an unquiesced conversation
  - `test/unit/agent-collaboration-admission.test.ts` :: owner replacement interrupts only the bound collaboration request
  - `test/unit/agent-collaboration-extension.test.ts` :: read continuation cannot create peers or result writes
  - `test/unit/agent-collaboration-extension.test.ts` :: revokes old input after owner steer interrupt and settle
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-RR-05 while the session still has file work in flight the execution cannot settle, so the next peer input is not admitted until that work ended
  - `test/contract/agent-collaboration-api.contract.test.ts` :: registered main tool reaches authenticated HTTP and durable queued request
  - `test/contract/agent-collaboration-admission.contract.test.ts` :: registered native admission preserves owner barrier FIFO and consumed before ACK
  - `test/unit/agent-isolation-t22.test.ts` :: T22-A: a binding replaced during the export preflight refuses the stage before it exists
- Note: Owner turn first (owner admission wins; owner barrier FIFO on the real engine), idle with no pending input (conversation_busy), no file work in flight (new F1-RR-05: the settle is refused while ownedInFlight > 0, so the next peer input stays out until the work ended), and a read continuation writes nothing. Todo 22's own part: a stage whose binding changed during the export preflight is refused.

## RR-05 T23 (roles-runtime:RR-05)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-admission.test.ts` :: owner admission wins before peer claim
  - `test/unit/agent-collaboration-admission.test.ts` :: a second peer cannot claim an unquiesced conversation
  - `test/unit/agent-collaboration-extension.test.ts` :: read continuation cannot create peers or result writes
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-RR-05 while the session still has file work in flight the execution cannot settle, so the next peer input is not admitted until that work ended
  - `test/contract/agent-collaboration-admission.contract.test.ts` :: registered native admission preserves owner barrier FIFO and consumed before ACK
  - `test/unit/agent-isolation-t23.test.ts` :: T23-Q1 while the owner's turn is still open the continuation is not admitted (conversation_busy) and stays queued
  - `test/unit/agent-isolation-t23.test.ts` :: T23-Q2 the bridge binds a stage continuation only as a reserved peer input, keeps it writable, and refuses it beside a read continuation
  - `test/unit/agent-isolation-t23.test.ts` :: T23-A2 F5 an ordinary input whose binding names a stage continuation is refused
- Note: As for todo 22, plus todo 23's continuations: a 294 or stage continuation is admitted only after the owner's turn settled, and a stage continuation is never bound beside a read continuation.

## B-F05 T23 (tools-permissions:B-F05)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-tool-resume.test.ts` :: guard (unmutated): a collaboration request stores the outcome and never prompts (292 dispatcher owns it)
  - `test/unit/agent-tool-permissions.test.ts` :: guard (unmutated): 292 permissionOutcome returns only the stored owner outcome of a collaboration request
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent request and an owner turn run, and continues once after the owner's allow
  - `test/unit/agent-isolation-t23.test.ts` :: T23-Q1 a deny with no owner input since the asking run continues the request with the denied outcome
  - `test/unit/agent-collaboration-tool-permission.test.ts` :: Q07-T5 a deny continues the request with the denied outcome and does not end it
- Note: A deny or cancel only stores the owner outcome: 294 never prompts or runs the collaboration call (delivery state collaboration_owned on the real engine), and the 292 dispatcher continues the request once with that outcome.

## B-F09 T23 (tools-permissions:B-F09)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G08/B-F09 a sender's grant is not the recipient's: while B runs A's request, B's engine policy names only B's own tools
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent request and an owner turn run, and continues once after the owner's allow
  - `test/unit/agent-isolation-t23.test.ts` :: T23-D1 the held request's continuation is admitted after the independent request settles, under a new binding of the same session
- Note: The recipient's own grants decide (new guard: A's zgw_aside grant never enters B's engine policy while B runs A's request; on the real engine B asks its own card), and the continuation is the 292 dispatcher's, admitted under the recipient's own binding.

## D10 T23 (files-data:D10)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/contract/agent-collaboration-gaps-engine.contract.test.ts` :: Q-16 collaboration writes to MEMORY/notes are refused while outputs succeed; the owner's later write succeeds; a revoked allowlist refuses new peer admission
  - `test/contract/agent-collaboration-results.contract.test.ts` :: Q-08 an explicit result seals the listed output, commits after settle and wakes the requester once
  - `test/unit/agent-collaboration-lineage.test.ts` :: freeze prevents late held content from reopening result preparation
  - `test/unit/agent-collaboration-extension.test.ts` :: snapshot reuses sealed bytes and rejects changed revision
- Note: Peer writes go to the request's outputs only (MEMORY.md and notes/ refused, outputs sealed, on the real engine); the result freezes, the work drains and the exact output list is sealed after the settle.

## D11 T22 (files-data:D11)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-api.test.ts` :: native reader uploads exact bytes and admission alone creates recipient grant
  - `test/unit/agent-collaboration-api.test.ts` :: native read policy denial prevents upload
  - `test/unit/agent-collaboration-api.test.ts` :: agent stage refuses ../foreign/source.txt before filesystem access
  - `test/contract/agent-collaboration-api.contract.test.ts` :: registered main tool reaches authenticated HTTP and durable queued request
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes
- Note: The server never reopens a model-given host path: the bytes come from the native reader (exact sha256 and size), a policy denial uploads nothing, and a path outside the agent's area is refused before any filesystem access.

## D12 T22 (files-data:D12)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-F: deny, a grant revoked at the export barrier, a failed export and a replaced recipient each seal nothing
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-A: mixed or authority-carrying input, another conversation's attachment and another request's artifact launder nothing
  - `test/unit/agent-isolation-t22.test.ts` :: T22-F: a source grant revoked at the export release barrier seals no bytes
  - `test/unit/agent-isolation-t22.test.ts` :: T22-A: a stage to an agent whose conversation is hidden is refused with no stage and no export
- Note: A stage needs the source's own grant and the owner's transfer authority, then the real exporter and an independent seal; a deny, a revoke at the barrier, an export failure and a replaced recipient fail clearly with nothing sealed.

## D13 T22 (files-data:D13)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-artifacts.test.ts` :: scoped stage waits for authority and never creates a source copy
  - `test/unit/agent-collaboration-artifacts.test.ts` :: authority epoch changes fence the final bytes release
  - `test/unit/agent-collaboration-artifacts.test.ts` :: artifact release fences revocation after real readback
  - `test/unit/agent-collaboration-artifacts.test.ts` :: tampered sealed bytes fail digest readback before release
  - `test/unit/agent-collaboration-artifacts.test.ts` :: read rejects another request and a revoked exact grant
  - `test/unit/agent-collaboration-artifacts.test.ts` :: stage rechecks the binding after its exact provider barrier
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes
- Note: Reads use the exact binding, grant and digest and are checked again at release; a scoped document is never copied into the general source (scoped_document stage on the real engine).

## D13 T23 (files-data:D13)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-artifacts.test.ts` :: authority epoch changes fence the final bytes release
  - `test/unit/agent-collaboration-artifacts.test.ts` :: artifact release fences revocation after real readback
  - `test/unit/agent-collaboration-artifacts.test.ts` :: tampered sealed bytes fail digest readback before release
  - `test/unit/agent-collaboration-artifacts.test.ts` :: scoped stage waits for authority and never creates a source copy
  - `test/contract/agent-collaboration-read-engine.contract.test.ts` :: F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered once
  - `test/unit/agent-isolation-t23.test.ts` :: T23-Q2 a staged file that was invalidated is reported without its artifact
- Note: As for todo 22, plus todo 23's release: the held read is released once, with the same digest, after the exact settle.

## D14 T23 (files-data:D14)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-read.test.ts` :: clean text view comes from the native document reader, honors cursor/limit and is released
  - `test/unit/agent-collaboration-read.test.ts` :: flagged raw download is held with a JSON receipt instead of bytes
  - `test/unit/agent-collaboration-read.test.ts` :: pages view renders through the native reader and a finding in those pages' text layer holds it
  - `test/unit/agent-collaboration-owner-api.test.ts` :: T11 owner actions require the injected owner principal and report unknown resources
  - `test/contract/agent-collaboration-read-engine.contract.test.ts` :: F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered once
- Note: The agent's raw, text and pages reads go through the native reader and the security hold; the owner's download is a separate owner-principal route.

## G02 T22 (collaboration:G02)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-store.test.ts` :: Q-15 stale binding and self invocation cannot admit
  - `test/unit/agent-collaboration-store.test.ts` :: Q-09 parent ancestry has no depth cap and one unfinished child
  - `test/unit/agent-collaboration-terminal.test.ts` :: TERM-4 an agent cannot retry a version_conflict or interrupted original
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G02 an agent's own new request must be a question: its task is refused (agent_question_only) with no row; main's task and the agent's question are admitted
  - `test/contract/agent-collaboration-chain.contract.test.ts` :: Q-09 registered five-hop peer chain rejects ancestry but admits a same-kind separate question
  - `test/contract/agent-collaboration-api.contract.test.ts` :: registered main tool reaches authenticated HTTP and durable queued request
- Note: main sends a task or a question, an agent only a question (new guard at the Store; on the real engine the agent's task gets request_forbidden); self, an ancestor cycle, a second unfinished child and an agent retry are refused with no row.

## G02 T23 (collaboration:G02)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-store.test.ts` :: Q-15 stale binding and self invocation cannot admit
  - `test/unit/agent-collaboration-store.test.ts` :: Q-09 parent ancestry has no depth cap and one unfinished child
  - `test/unit/agent-collaboration-terminal.test.ts` :: TERM-4 an agent cannot retry a version_conflict or interrupted original
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G02 an agent's own new request must be a question: its task is refused (agent_question_only) with no row; main's task and the agent's question are admitted
  - `test/contract/agent-collaboration-chain.contract.test.ts` :: Q-09 registered five-hop peer chain rejects ancestry but admits a same-kind separate question
- Note: Same rule as todo 22's part; it holds for every request the 292 dispatcher continues.

## G03 T22 (collaboration:G03)
- Verdict: new test + linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G03 A may ask B, but B's own new request to A is refused (target_forbidden) with no row; B's reply to A's request completes it
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G03 a queued A->B request is not dispatched once A's definition no longer names B (target_forbidden at the claim)
  - `test/contract/agent-collaboration-gaps-race.contract.test.ts` :: Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without a slot deadlock
- Note: A->B allowed does not allow B->A: B's own new request is target_forbidden, B's reply completes A's request, and a queued A->B request is not dispatched after A stops naming B. Before these guards no test named the directed rule (CollaborationAdmission.gate, src/agent/collaboration-admission.ts:22-37).

## G03 T23 (collaboration:G03)
- Verdict: new test + linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G03 A may ask B, but B's own new request to A is refused (target_forbidden) with no row; B's reply to A's request completes it
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G03 a queued A->B request is not dispatched once A's definition no longer names B (target_forbidden at the claim)
  - `test/contract/agent-collaboration-gaps-race.contract.test.ts` :: Q-08 real engine: B's reply before A settles and an independent B->A root each wake their own request without a slot deadlock
- Note: Todo 23's part: the reply is a reply of the existing request (committed under the request's gate), never a reverse new request.

## G04 T22 (collaboration:G04)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-extension.test.ts` :: rejects calls without a trusted bind
  - `test/unit/agent-collaboration-extension.test.ts` :: uses native invocation and trusted sender parent identity
  - `test/unit/agent-collaboration-extension.test.ts` :: rejects model sender parent activation and authority fields
  - `test/unit/agent-collaboration-extension.test.ts` :: rejects foreign native manager with same persisted IDs
  - `test/unit/agent-collaboration-api.test.ts` :: native retirement prevents proof from becoming authority
  - `test/unit/agent-collaboration-api.test.ts` :: native consumed receipt must match the exact client entry
  - `test/unit/agent-collaboration-api.test.ts` :: interleaved client entry cannot inherit another input capability
  - `test/contract/agent-collaboration-api.contract.test.ts` :: registered main tool reaches authenticated HTTP and durable queued request
  - `test/contract/agent-collaboration-extension.contract.test.ts` :: actual main and agent native execute use trusted per-invocation identity
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-A: mixed or authority-carrying input, another conversation's attachment and another request's artifact launder nothing
- Note: Public role metadata and a bearer token alone get nothing (no trusted bind: binding_missing; on real HTTP a wrong bearer gets 401, a bearer alone 403, an untrusted listener 404); authority needs the current session, input, tool call and branch; a stage cannot carry grant, revision, session or host path fields.

## G07 T23 (collaboration:G07)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent request and an owner turn run, and continues once after the owner's allow
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: F4-1 in the reply run of a request the owner started, a 294 tool call becomes an owner card (never binding_missing), and the owner's allow runs it once and continues A once
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: T23-P an owner message to the held agent parks its peer request; the later allow resumes it once after the owner's turn and the requester gets the result
  - `test/unit/agent-tool-resume.test.ts` :: guard (unmutated): a collaboration request stores the outcome and never prompts (292 dispatcher owns it)
  - `test/unit/agent-collaboration-admission.test.ts` :: permission dispatcher allocates one exact continuation
- Note: A tool permission covers that tool's normal scope; the collaboration continuation is the 292 dispatcher's (one continuation per outcome, collaboration_owned delivery), and 294 never prompts or runs it.

## G08 T23 (collaboration:G08)
- Verdict: linked + new test
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-isolation-f1-rows.test.ts` :: F1-G08/B-F09 a sender's grant is not the recipient's: while B runs A's request, B's engine policy names only B's own tools
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: Q-07 a request held on a 294 tool permission card keeps its dependent child queued while an independent request and an owner turn run, and continues once after the owner's allow
  - `test/contract/agent-collaboration-baseline.contract.test.ts` :: F3-D2 a managed agent with no grant replies through zgw_agent_result without a card and the request completes once; zgw_aside still raises a card
  - `test/unit/agent-isolation-t23.test.ts` :: T23-D1 the held request's continuation is admitted after the independent request settles, under a new binding of the same session
- Note: The sender's tool and skill grants never pass to the recipient: B's policy holds only B's grants (new guard), B still asks its own card on the real engine, and its continuation runs under B's own binding. The guard is not mutation-sampled: the rule is held twice (the ledger reads one agent's rows; the policy keeps only that agent's grants), so no one-line mutant can break it; `runs/g08-failcheck` shows the guard fails when both are removed and passes with either one alone.

## G09 T22 (collaboration:G09)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-api.test.ts` :: native reader uploads exact bytes and admission alone creates recipient grant
  - `test/unit/agent-collaboration-api.test.ts` :: agent stage refuses MEMORY.md before filesystem access
  - `test/unit/agent-collaboration-api.test.ts` :: agent stage refuses notes/private.md before filesystem access
  - `test/unit/agent-collaboration-api.test.ts` :: agent stage refuses ../foreign/source.txt before filesystem access
  - `test/unit/agent-collaboration-api.test.ts` :: agent stage refuses .collaboration/artifacts/private before filesystem access
  - `test/unit/agent-collaboration-artifacts.test.ts` :: managed path restaging is rejected before its provider runs
  - `test/unit/agent-collaboration-artifacts.test.ts` :: scoped stage waits for authority and never creates a source copy
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes
- Note: Staging creates no request and no recipient grant (only the later explicit request does); an agent may stage only source/ and outputs/, never MEMORY.md, notes/ or managed internal paths.

## G11 T22 (collaboration:G11)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1, unit-t22-omo
- Tests:
  - `test/contract/agent-collaboration-gaps-engine.contract.test.ts` :: Q-16 collaboration writes to MEMORY/notes are refused while outputs succeed; the owner's later write succeeds; a revoked allowlist refuses new peer admission
  - `test/contract/agent-collaboration-results.contract.test.ts` :: Q-08 an explicit result seals the listed output, commits after settle and wakes the requester once
  - `test/unit/agent-isolation-t22.test.ts` :: T22-D10: a peer copy of the knowledge folder holds source, notes, MEMORY.md and the request's own outputs, never the public outputs
  - `test/unit/agent-isolation-t22.test.ts` :: T22-D10: a peer request's scan call copies its own outputs, never the recipient's public outputs (startScan)
- Note: Peer writes go to the request-private outputs, never the public ones; a peer's reads and scans see only its own outputs; the result seals exactly the listed outputs. The two startScan/runCode guards need an engine (ZGW_OMO_BIN, as test:all sets it); unit-final-1 ran without it and recorded them as failed for that reason, unit-t22-omo is the same file with the engine.

## G11 T23 (collaboration:G11)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/contract/agent-collaboration-results.contract.test.ts` :: Q-08 an explicit result seals the listed output, commits after settle and wakes the requester once
  - `test/unit/agent-collaboration-lineage.test.ts` :: freeze prevents late held content from reopening result preparation
  - `test/unit/agent-collaboration-extension.test.ts` :: snapshot reuses sealed bytes and rejects changed revision
- Note: Todo 23's part: the result execute freezes, the real work drains, and only the exact output list is sealed; late content cannot reopen it.

## G12 T23 (collaboration:G12)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-api.test.ts` :: request participant cannot read another participant grant
  - `test/unit/agent-collaboration-api.test.ts` :: existing foreign participant request returns forbidden rather than not found
  - `test/unit/agent-collaboration-artifacts.test.ts` :: read rejects another request and a revoked exact grant
  - `test/unit/agent-collaboration-artifacts.test.ts` :: authority epoch changes fence the final bytes release
  - `test/unit/agent-collaboration-artifacts.test.ts` :: artifact release fences revocation after real readback
  - `test/unit/agent-collaboration-lineage.test.ts` :: lineage later scoped release cannot revoke an already committed independent copy
  - `test/unit/agent-isolation-t23.test.ts` :: T23-D3 a revoke-all and regrant during the run (new authority epoch) refuses the final publish: no result, the request ends interrupted and the requester is told
- Note: Being a participant reads nothing: the exact grant, epoch and binding are checked again right before release, and lineage keeps scoped inputs scoped.

## G13 T23 (collaboration:G13)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-read.test.ts` :: flagged text read is held with an owner inbox decision and nothing is released
  - `test/unit/agent-collaboration-read.test.ts` :: a denied hold releases nothing and never resumes
  - `test/unit/agent-collaboration-read.test.ts` :: a raster-only page has no text layer to check and is held fail-closed naming the page; the text page before it is released
  - `test/contract/agent-collaboration-read-engine.contract.test.ts` :: F3 a peer's PDF text read is held, settles exactly, the owner allows it, and the resumed read is delivered once
- Note: Flagged text and pages are held until the owner's review; an allow releases the same representation once after the exact settle.

## G14 T23 (collaboration:G14)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-results.test.ts` :: T8 an explicit result commits only after its activation settles, once, with one reply to the requester
  - `test/unit/agent-collaboration-results.test.ts` :: T8 an execution that settles without a result is interrupted as result_missing and is not rerun
  - `test/unit/agent-collaboration-results.test.ts` :: T8 a request waiting for the owner is not marked result_missing when its turn settles
  - `test/contract/agent-collaboration-final-reply.contract.test.ts` :: Q-19 a child that ends interrupted without a result wakes its idle waiting_peer parent once with that state
- Note: completed or failed only after an explicit result and the exact settle; a turn end alone never completes; result_missing is interrupted.

## G15 T23 (collaboration:G15)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-cancel.test.ts` :: T10 a queued request cancelled before dispatch is cancelled and its input never dispatches
  - `test/unit/agent-collaboration-cancel.test.ts` :: T10 an active request becomes cancelled only after its run settles, and a late result wakes nobody
  - `test/unit/agent-collaboration-gaps-race.test.ts` :: Q-11 owner cancel over HTTP reports a queued child as cancelled and the active parent as cancel_requested
  - `test/unit/agent-collaboration-recovery.test.ts` :: T9 an input that crossed the boundary without consumption evidence becomes unknown and is never replayed
  - `test/contract/agent-collaboration-gaps-restart.contract.test.ts` :: Q-10 SIGKILL right after the collaboration input RPC write marks the delivery unknown and never replays it
  - `test/contract/agent-collaboration-stop.contract.test.ts` :: F2-2 real engine: a user stop of A's collaboration run cancels its request once, main gets one final reply, and A takes later input with its delete gate open
  - `test/contract/agent-collaboration-tool-permission.contract.test.ts` :: T23-S the owner's Stop on the agent ends its parked request, closes the request's card, and the requester's reply turn runs once
- Note: A queued cancel sends nothing; an active cancel stays cancel_requested until the exact run settles; an unknown delivery is never re-run.

## G16 T23 (collaboration:G16)
- Verdict: linked
- Status: pass
- Runs: unit-final-1
- Tests:
  - `test/unit/agent-collaboration-recovery.test.ts` :: T9 delete is refused while the agent conversation owes collaboration work
  - `test/unit/agent-collaboration-gaps-http.test.ts` :: Q-12 HTTP delete with an open collaboration request answers 409 agent_collaboration_busy
  - `test/unit/agent-collaboration-owner-api.test.ts` :: T11 owner collaboration routes list over the trusted port and refuse owner actions without owner authentication
  - `test/unit/agent-collaboration-owner-api.test.ts` :: T11 owner actions require the injected owner principal and report unknown resources
  - `test/unit/agent-collaboration-owner-api.test.ts` :: T11/294 joint: owner actions accept only the 294 caller helper proof (client cookie and page nonce)
- Note: The trusted listing and the owner's cancel, download and review are separate authorities; deleting an agent with pending collaboration is refused.

## History: G19 T22 (collaboration:G19), before operator decision G19 (가)

Kept as the record of the finding. Since merge4 this link is the todo-22 row of "Rows from the G19 lane" below; this section no longer makes an
entry.

- Verdict: partial (scoped half linked; source_copy entry unmet)
- Status: not covered: the source_copy-to-knowledge entry has no production caller (scoped half linked)
- Runs: unit-final-1, contract-collab-1
- Tests:
  - `test/unit/agent-collaboration-artifacts.test.ts` :: scoped stage waits for authority and never creates a source copy
  - `test/contract/agent-collaboration-api.contract.test.ts` :: T22-H: attachment, scoped artifact and path stages reach the exporter only after the owner's allow and seal the exact bytes
- Note: A scoped document is never copied into knowledge (tests above). The row's other half, the operational entry of an ordinary source_copy into knowledge with its origin, is not reachable: AgentArtifacts.importSource (src/agent/artifacts.ts:191) has no production caller (confirmed by code search over src/ and host/; its only callers are unit guards), so no agent.collaboration.materialized event and no "Collaboration copy" file is ever made, while docs/manual.md:482 and the same paragraph of docs/manual.ko.md say such a copy appears. Wiring the copy or documenting it as unsupported is a product decision for the plan owner (bug candidate, reported to main). Recorded unmet for that half; owner: todo 22.

## History: G19 T23 (collaboration:G19), before operator decision G19 (가)

Since merge4 this link is the todo-23 row of "Rows from the G19 lane" below.

- Verdict: partial (scoped half linked; source_copy entry unmet)
- Status: not covered: the source_copy-to-knowledge entry has no production caller (scoped half linked)
- Runs: unit-final-1
- Tests:
  - `test/unit/agent-collaboration-artifacts.test.ts` :: scoped stage waits for authority and never creates a source copy
- Note: Same finding as todo 22's entry; owner: todo 23 for the dispatcher side of the copy, if the plan owner decides to wire it.

## History: G19 T29 (collaboration:G19), before operator decision G19 (가)

Since merge4 this link is the todo-29 row of "Rows from the G19 lane" below (the docs now describe a copy the product makes).

- Verdict: unmet
- Status: not covered: the docs describe a Collaboration copy that no product path creates
- Runs:
- Note: Todo 29 (docs) describes a "Collaboration copy" in the agent's knowledge files (docs/manual.md:482 and the same paragraph of docs/manual.ko.md) that no product path creates (see the todo 22 entry). Not changed here: the right text depends on the product decision above. Owner: todo 29.

## RR-02 T18 (roles-runtime:RR-02)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-stop-goal-1
- Tests:
  - `test/unit/work.test.ts` :: bearer, even empty Origin, LAN, wrong role and stale source paths are rejected without writes
  - `test/unit/work.test.ts` :: report HTTP binds entry ID, report ID, work owner and exact command seq, then dedupes history recovery
  - `test/contract/work-stop-evidence.contract.test.ts` :: T18-H Stop of a running work: one cancelled transition, after every owned execution's receipt and a quiet state read
  - `test/contract/work-stop-evidence.contract.test.ts` :: T18-H a later instruct to a stopped work runs: the Stop holds automatic turns, never the controlling instruct
- Note: Only main creates and steers works (wrong role, bearer, origin and stale path write nothing); a worker reports only its own exact command. Todo 18's part: a Stop of one work leaves the other work's shell and watch alive, and main's later instruct still runs.

## F03 T18 (skills-engine:F03)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-stop-goal-1
- Tests:
  - `test/contract/agent-stop-evidence.contract.test.ts` :: T18-A (q1) an owner Stop holds a registered agent: the stopped shell's exit notice starts no turn; the owner's next message runs once
  - `test/unit/agent-isolation-t18.test.ts` :: T18 q1 Hub: an agent's Stop stands until the owner's next message, which lifts it once; main and older messages lift nothing
  - `test/unit/agent-isolation-t18.test.ts` :: T18 q1 engine: a held registered agent refuses input that is not the interactive user's; nothing else is refused
- Note: Todo 18's part of the goal rule: a user Stop holds every wake (an exit notice starts no turn) until the owner's own next message. The deadline and wake-source rules are todo 17's (indexed).

## E07 T18 (runtime-browser:E07)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-stop-goal-1
- Tests:
  - `test/contract/work-stop-evidence.contract.test.ts` :: T18-H Stop of a running work: one cancelled transition, after every owned execution's receipt and a quiet state read
  - `test/contract/work-stop-evidence.contract.test.ts` :: T18-F a stop that cannot end an execution: the work is reported broken and never closes as cancelled
  - `test/unit/agent-isolation-t18.test.ts` :: T18 browser: a user Stop closes every owned tab with a receipt, keeps borrowed tabs, and drops browser scripts not yet started
  - `test/unit/agent-isolation-t18.test.ts` :: T18 engine: interrupt background session stops the turn first, then every owned execution, also when no turn runs
- Note: Todo 18's part: an abort (Stop) starts nothing new (queued browser scripts are dropped) and ends every owned execution with a receipt, touching no other work's or the user's resources. The executor's own pre-abort and copy-error root removal is todo 7's (indexed).

## F06 T17 (skills-engine:F06)
- Verdict: linked
- Status: pass
- Runs: unit-final-1, contract-stop-goal-1
- Tests:
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-A stored grant: after the owner revokes the goal and schedule grants, no continuation and no scheduled prompt starts a turn
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-H goal and todo, one scheduled wake delivered exactly once, then the work finishes
  - `test/unit/agent-isolation-t17.test.ts` :: T17 engine: a governed wake defers while the policy is pending, needs the grant of the tool that set it up, and refuses a retired authority
- Note: A registered goal or schedule tool is not a permission: after a revoke no wake runs; under the grant the scheduled wake runs once with no extra card.

## B-F10 T29 (tools-permissions:B-F10)
- Verdict: docs fixed + linked
- Status: pass
- Runs: unit-final-1
- Tests:
  - `test/unit/agent-tool-request.test.ts` :: agent tool request guard: a blocked legacy agent keeps only its own tools (no card); a blocked managed agent gets nothing
  - `test/unit/agent-tool-migration.test.ts` :: an existing legacy agent gets one card with its current scopes; the hub switches it only at the idle boundary
  - `test/unit/agent-tool-migration.test.ts` :: a card answered while idle applies before the next turn; a prompt into a running turn leaves it legacy
- Note: Todo 29's part (docs). manual and operator, EN and KO, already said a legacy agent keeps its tools by name and switches at the next idle point; they described Revoke all tool access as revoking everything, which a legacy agent does not get (it keeps LEGACY_SESSION_TOOLS: src/agent/tool-delivery.ts withSessionBaseline, guarded by the test above). One sentence added to "Existing agents" in docs/manual.md, docs/manual.ko.md, docs/operator.md and docs/operator.ko.md (labels from web/i18n/agents.js agents.tool.revokeAll).

## P08 T12 (P08)
- Verdict: linked
- Status: pass
- Runs: provider-contract-1
- Tests:
  - `test/contract/agent-tool-provider.contract.inproc.ts` :: QA-T09-H OpenAI Responses: granted web_search and generate_image reach the wire once each; a native image is published under outputs/ by the output owner
  - `test/contract/agent-tool-provider.contract.inproc.ts` :: QA-T09-F native image: no write grant, or generate_image revoked before the reply, publishes nothing and keeps no bytes
- Note: Todo 12's part: the native image is saved only through the host's output owner (restricted launch kind image, published under outputs/generated-images through the file adapter's write authority, never by path); no write grant, or a revoke before the answer, saves nothing and keeps no bytes. provider-contract-1 also carried two probe cases that were removed again (see P09 and X01); the two cited cases are byte-identical to the committed file.

## History: P09 T7 (P09), before operator decision P09 (가)

Kept as the record of the finding. Since merge4 this link is the todo-7 row of "Rows from the P09 lane" below; this section no longer makes an
entry.

- Verdict: unmet (finding)
- Status: not covered: a native bash call does not reach the restricted executor in a codemode session (nothing runs)
- Runs: provider-contract-1, provider-p09-2
- Note: Reproduced on the final engine (contract engine revision 15 seeded offline from stock 5.1.79 plus the candidate patches) with the local Anthropic capture provider: under the bash grant and PI_ANTHROPIC_BASH=1 the native bash_20250124 schema is sent (todo 9's case), but the model's native bash call is answered "Tool bash not found. Run bash inside an eval cell via tool.bash(...)" because codemode makes bash eval-only. So the H part (the call goes to the restricted executor) does not happen in a codemode session: nothing runs at all. In that run no process started, no exec release happened and no output came back, so nothing bypassed the executor. The restricted path that does run is eval's tool.bash (todo 7, indexed T07-H). Probe source: probes/p09-native-bash-probe.diff.txt. Not fixed: whether to stop sending the native schema when bash is eval-only, or to route the native call to it, is an engine and product decision (bug candidate). The probe test was removed again, so no failing test and no test that cannot fail is committed. Owner: todo 7 (with todo 9 for the schema side).

## P10 T8 (P10)
- Verdict: linked
- Status: pass
- Runs: network-contract-1, unit-final-1, provider-contract-1
- Tests:
  - `test/contract/agent-tool-network.contract.inproc.ts` :: QA-T08-A encoded URLs, mapped loopback, deferred activation and an opaque HTTP tool cannot pass the boundary
  - `test/contract/agent-tool-network.contract.inproc.ts` :: QA-T08-H/F registered document MCP: the granted docs tool runs on the fixture MCP server; another docs tool (its schema says readOnly) is refused and never sent
  - `test/unit/agent-isolation-t08.test.ts` :: QA-T08-H/A MCP grant identity: the gateway's MCP grant runs exactly that server tool from the MCP extension; another tool, an extension spelling the same identity and a non-MCP path never match
  - `test/contract/agent-tool-provider.contract.inproc.ts` :: QA-T09-H/F Anthropic Messages: web_search, bash and tool_search variants follow their own grants (P02, P09, P10)
- Note: Todo 8's part: a tool activated through deferred activation meets the same send fence; a grant names one exact inner identity, so the same exposed name for another operation, another server's tool, or an extension spelling the MCP identity never runs; discovery itself grants nothing (todo 9's P10 case).

## X01 T8 (X01)
- Verdict: unmet (H not deliverable by design; F/A not provable with the current harness)
- Status: not covered: no x_search-specific run; x_search cannot be registered in the agent-tool harness (operator decision 2026-12-08 (가): follow-up improvement 585, an omo-ai plugin test fixture)
- Runs: provider-contract-1
- Note: x_search is registered only by the omo-ai plugin when an xAI credential exists. It is not in the gateway catalog and no grant can name it (src/agent/tool-catalog.ts:110-112 CONDITIONAL_TOOLS; OWNER_GRANT_TOOLS), so X01-H (grant, then one fixture send) cannot happen by design (ledger cmd 318 keeps x-search to F/A). For todo 8's F/A part I tried a real-engine case with a synthetic credential (provider-contract-1): the agent-tool engine harness loads the senpi builtins without the omo-ai plugin, so x_search was never registered and the case failed on that precondition (removed again). No x_search-specific send-fence record exists; the generic hold of ungranted tools is todos 1 and 2's. Owner: todo 8, or a follow-up with an omo-ai plugin fixture.

## R2-B1 T17 (T066)
- Verdict: linked + new tests; defect fixed (F1-r4, engine revision 16)
- Status: pass (F1-r4: every /loop tick goes through the todo 17 wake admission; fail-before on revision 15, pass-after on revision 16, final-fix/F1-r4/README.md)
- Runs: f1r4-fail-before-t066-head, f1r4-targeted-rev16-c, f1r4-mutation-rev16
- Source: 8f99c7dadfebd4a0ef9bf8cb8038459fc0592e67
- Engine: contract engine 5.1.79-zgw.16 (manifest revision 16, key 5.1.79-fb16ea40801f06a2), built offline from the stock 5.1.79 tree; agent-tool contracts clone its isolation base 5.1.79-zgw.14 and apply the candidate manifest (final-fix/F1-r4/README.md)
- Tests:
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-H T066 schedule_wakeup: the owner's /loop offers it, the agent's granted call sets its own wake, the wake comes once as the next tick, and /loop stop ends the loop
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-A T066 schedule_wakeup outside a loop: the agent's own call is refused and sets no wake
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-F T066 schedule_wakeup after the owner's Stop: the loop is paused with its wake unarmed, so no tick comes
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-H/A T066 restart: a wake the agent set that came due while the host was down waits for the Hub's bind, then comes once
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-H/A T066 owner fixed /loop: its tick due while the host was down waits for the Hub's bind, then comes once
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-A T066 main session (stock): an ungoverned session's overdue wake runs at the reopen, with no bind and no admission
  - `test/contract/agent-goal-wake.contract.test.ts` :: T17-A T066 revoked: after the owner revokes schedule_wakeup the agent's wake starts no turn, while the owner's fixed /loop still ticks
  - `test/unit/agent-isolation-t17.test.ts` :: T17 engine (F1-r4): a loop tick the agent's schedule_wakeup set needs that grant; a tick of the owner's own loop needs only the bind
  - `test/unit/agent-isolation-t17.test.ts` :: T17 engine (F1-r4): a loop tick names who set its wake: the agent's schedule_wakeup, the keepalive, or nobody (fixed, first, crash remnant)
- Note: F1-r2 R2-B1, fixed in F1-r4. schedule_wakeup is a real, grantable 5.1.79 tool (loop extension, exposure search). The t17 engine patch now admits every loop tick (source `loop_wakeup` needs the schedule_wakeup grant; source `loop`, the owner's own loop, needs none; both need no owner Stop, no deadline stop and the Hub's bind); a held tick waits for the bind, a refused one runs nothing (as scheduled prompts). Manifest revision 16.

## Owner records of todos 18 and 20-30 (F1-B5), plus rows of todos 1 and 17 indexed only under a combined ID

F1 joined these links (record_by_audit: the row is named with a result in the owner's record; joined_by_f1: F1's own reading, final/F1.md
"The 13 joins I made"; todo 30's rows through task-30/crosswalk-t30.json). They had no qa-index entry. Paths are relative to the evidence run
root; `#L<n>` names the line. Where the first record naming the row was an earlier attempt that still showed it open, the final verifier
record is used instead (T20 B03/B05: verify-attempt-3 S1 and X1-X3; T28 H-P01: verify-attempt-2 A1; T29 H-G03: verify-attempt-2 S3 and
verify-attempt-3 S1). The last twelve rows are older entries whose qa-index ID named several rows at once ("QA-T17/skills-engine:F01..F06",
"X01 x_search; P01-P10"), so the crosswalk could not join them by row; T066 schedule_wakeup has no todo-17 record beyond "not applicable"
(verify-attempt-1 X9) and stays unjoined.

| Row | Todo | Evidence | Basis |
| --- | --- | --- | --- |
| `roles-runtime:RR-03` | 25 | task-25/H.md#L30 | record_by_audit |
| `roles-runtime:RR-07` | 18 | task-18/H.md#L21 | record_by_audit |
| `roles-runtime:RR-08` | 18 | task-18/H.md#L20 | record_by_audit |
| `roles-runtime:RR-09` | 25 | task-25/H.md#L27 | record_by_audit |
| `roles-runtime:RR-09` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `roles-runtime:RR-10` | 18 | task-18/H.md#L19 | record_by_audit |
| `roles-runtime:RR-11` | 18 | task-18/H.md#L21 | record_by_audit |
| `roles-runtime:RR-15` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `tools-permissions:B-A07` | 20 | task-20/H.md | joined_by_f1 |
| `tools-permissions:B-A16` | 21 | task-21/F.md#L5 | record_by_audit |
| `tools-permissions:B-F01` | 25 | task-25/H.md#L28 | record_by_audit |
| `tools-permissions:B-F04` | 25 | task-25/H.md#L25 | record_by_audit |
| `tools-permissions:B-F06` | 18 | task-18/H.md#L19 | record_by_audit |
| `tools-permissions:B-F06` | 21 | task-21/F.md#L39 | record_by_audit |
| `tools-permissions:B-F08` | 18 | task-18/F.md | joined_by_f1 |
| `tools-permissions:B-F10` | 25 | task-25/H.md#L29 | record_by_audit |
| `skills-engine:C04` | 25 | task-25/H.md#L27 | record_by_audit |
| `files-data:D05` | 24 | task-24/H.md#L1 | record_by_audit |
| `files-data:D07` | 25 | task-25/H.md#L30 | record_by_audit |
| `files-data:D10` | 22 | task-22/A.md#L15 | record_by_audit |
| `files-data:D12` | 21 | task-21/F.md#L37 | record_by_audit |
| `files-data:D15` | 21 | task-21/A.md#L14 | record_by_audit |
| `files-data:D16` | 21 | task-21/A.md#L14 | record_by_audit |
| `files-data:D17` | 21 | task-21/A.md#L14 | record_by_audit |
| `files-data:D18` | 21 | task-21/F.md#L5 | record_by_audit |
| `files-data:D21` | 24 | task-24/H.md#L1 | record_by_audit |
| `runtime-browser:E11` | 18 | task-18/H.md#L19 | record_by_audit |
| `runtime-browser:B01` | 20 | task-20/H.md | joined_by_f1 |
| `runtime-browser:B02` | 20 | task-20/A.md | joined_by_f1 |
| `runtime-browser:B03` | 20 | task-20/verify-attempt-3/task-20-manual-qa.md | record_by_audit, final verifier record |
| `runtime-browser:B04` | 20 | task-20/verify-attempt-3/task-20-manual-qa.md | joined_by_f1 |
| `runtime-browser:B05` | 20 | task-20/verify-attempt-3/task-20-manual-qa.md | record_by_audit, final verifier record |
| `runtime-browser:B06` | 18 | task-18/A.md | joined_by_f1 |
| `runtime-browser:B06` | 20 | task-20/F.md | joined_by_f1 |
| `runtime-browser:B07` | 20 | task-20/verify-attempt-1/task-20-manual-qa.md#L75 | record_by_audit |
| `runtime-browser:B07` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `collaboration:G01` | 25 | task-25/H.md#L30 | record_by_audit |
| `collaboration:G05` | 23 | task-23/F.md | joined_by_f1 |
| `collaboration:G06` | 23 | task-23/fail-first.md#L7 | record_by_audit |
| `collaboration:G10` | 22 | task-22/H.md, task-22/F.md | joined_by_f1 |
| `collaboration:G12` | 21 | task-21/A.md#L14 | record_by_audit |
| `collaboration:G15` | 18 | task-18/H.md#L19 | record_by_audit |
| `collaboration:G17` | 27 | task-27/H.md, task-27/F.md | joined_by_f1 |
| `collaboration:G18` | 24 | task-24/H.md#L1 | record_by_audit |
| `collaboration:G20` | 25 | task-25/H.md#L27 | record_by_audit |
| `collaboration:G20` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `operator-contracts:H-G01` | 25 | task-25/H.md | joined_by_f1 |
| `operator-contracts:H-G01` | 26 | task-26/H.md#L37 | record_by_audit |
| `operator-contracts:H-G02` | 25 | task-25/H.md#L27 | record_by_audit |
| `operator-contracts:H-G02` | 26 | task-26/H.md#L38 | record_by_audit |
| `operator-contracts:H-G03` | 26 | task-26/H.md#L39 | record_by_audit |
| `operator-contracts:H-G03` | 29 | task-29/verify-attempt-2/task-29-manual-qa.md, task-29/verify-attempt-3/task-29-manual-qa.md | record_by_audit, final verifier record |
| `operator-contracts:H-G04` | 25 | task-25/H.md#L26 | record_by_audit |
| `operator-contracts:H-G04` | 26 | task-26/H.md#L40 | record_by_audit |
| `operator-contracts:H-G05` | 26 | task-26/H.md#L41 | record_by_audit |
| `operator-contracts:H-G06` | 26 | task-26/H.md#L42 | record_by_audit |
| `operator-contracts:H-G07` | 29 | task-29/F.md | joined_by_f1 |
| `operator-contracts:H-R01` | 25 | task-25/H.md#L30 | record_by_audit |
| `operator-contracts:H-R02` | 25 | task-25/H.md#L30 | record_by_audit |
| `operator-contracts:H-R03` | 25 | task-25/H.md#L27 | record_by_audit |
| `operator-contracts:H-R03` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `operator-contracts:H-R04` | 26 | task-26/H.md#L43 | record_by_audit |
| `operator-contracts:H-R05` | 25 | task-25/H.md#L29 | record_by_audit |
| `operator-contracts:H-R05` | 26 | task-26/H.md#L44 | record_by_audit |
| `operator-contracts:H-R06` | 25 | task-25/H.md#L30 | record_by_audit |
| `operator-contracts:H-R08` | 30 | task-30/crosswalk-t30.json | todo 30 crosswalk-t30.json |
| `H-P01` | 28 | task-28/verify-attempt-2/manual-qa.md | record_by_audit, final verifier record |
| `T030` | 20 | task-20/verify-attempt-1/task-20-manual-qa.md#L75 | record_by_audit |
| `T031` | 20 | task-20/verify-attempt-1/task-20-manual-qa.md#L75 | record_by_audit |
| `T032` | 20 | task-20/verify-attempt-1/task-20-manual-qa.md#L75 | record_by_audit |
| `T089` | 21 | task-21/A.md#L7 | record_by_audit |
| `T090` | 20 | task-20/H.md#L14 | record_by_audit |
| `T094` | 26 | task-26/A.md#L16 | record_by_audit |
| `T094` | 29 | task-29/H.md#L16 | record_by_audit |
| `T095` | 26 | task-26/A.md#L16 | record_by_audit |
| `T095` | 29 | task-29/H.md#L16 | record_by_audit |
| `skills-engine:F01` | 17 | task-17/H.md#L16 | record_by_audit |
| `skills-engine:F02` | 17 | task-17/H.md#L16 | record_by_audit |
| `skills-engine:F03` | 17 | task-17/H.md#L16 | record_by_audit |
| `skills-engine:F04` | 17 | task-17/H.md#L17 | record_by_audit |
| `skills-engine:F05` | 17 | task-17/F.md | joined_by_f1 |
| `T062` | 17 | task-17/H.md#L16 | record_by_audit |
| `T063` | 17 | task-17/H.md#L16 | record_by_audit |
| `T064` | 17 | task-17/H.md#L16 | record_by_audit |
| `T065` | 17 | task-17/H.md#L16 | record_by_audit |
| `T067` | 17 | task-17/H.md#L16 | record_by_audit |
| `P10` | 1 | task-1/H.md#L27 | record_by_audit |
| `X01` | 1 | task-1/H.md#L27 | record_by_audit |
| `S24` | 11 | task-11/H.md#L21 | joined_by_f1 round 3 (final/F1-r3.md R3-N1): todo 11's H record gives an agent session no onboarding tour, context or history injection and an own-scope onboarding scan |
| `S29` | 19 | task-19/attempt-2/F2.md#L68 | joined_by_f1 round 3 (final/F1-r3.md R3-N1): todo 19's registry row S29 (`bun`, the inventory's bun-1-4) |

## Skill rows from the ffix-skills lane (F1-B1)

Handed back by the orchestrator: commit ac3bdb5a on feat/agent-isolation-8a5b5044-ffix-skills (read only here). Evidence
`final-fix/F1-B1/README.md` ("Per-skill result" row; unmet needs in its "Unmet needs" table), test
`test/contract/agent-skill-registry.contract.test.ts` case `QA-S-<skill>-H flow` (82 pass, 0 fail in that lane's run record). One entry per
owner todo that F1 listed as missing for the row (final/F1-coverage.json rows[].missingOwnerTodos). An owner todo whose own tool is an
unmet need of that skill gets "not covered" with that need. S27 and S31 keep their F/A links (command_seq 318); S14, S22, S24 were
already joined.

| Row | Skill | Todo | Status |
| --- | --- | --- | --- |
| S01 | ulw-research | 8 | not covered: webfetch needs a real network origin (unmet need, owner todo 8) |
| S01 | ulw-research | 12 | pass |
| S01 | ulw-research | 14 | pass |
| S01 | ulw-research | 20 | pass |
| S02 | ast-grep | 4 | pass |
| S03 | frontend | 4 | pass |
| S03 | frontend | 12 | not covered: generate_image needs an image provider (unmet need, owner todos 9 and 12, P08) |
| S03 | frontend | 20 | pass |
| S04 | dag-library | 17 | pass |
| S05 | init-deep | 4 | pass |
| S06 | mass-ulw | 14 | pass |
| S07 | coding-agent-sessions | 11 | pass |
| S07 | coding-agent-sessions | 16 | pass |
| S08 | ultrawork | 7 | pass |
| S08 | ultrawork | 14 | pass |
| S08 | ultrawork | 17 | pass |
| S09 | ulw-loop | 13 | pass |
| S09 | ulw-loop | 17 | pass |
| S10 | debugging | 4 | pass |
| S10 | debugging | 7 | pass |
| S10 | debugging | 13 | pass |
| S11 | ultimate-browsing | 8 | not covered: web_search_exa is not grantable (unmet need, owner todo 8) |
| S11 | ultimate-browsing | 20 | pass |
| S14 | browser | 20 | pass |
| S12 | visualize | 12 | pass |
| S13 | data-scientist | 7 | pass |
| S13 | data-scientist | 12 | pass |
| S15 | visual-qa | 12 | pass |
| S15 | visual-qa | 20 | pass |
| S16 | git-master | 4 | pass |
| S16 | git-master | 7 | pass |
| S17 | lsp-setup | 7 | pass |
| S17 | lsp-setup | 10 | pass |
| S18 | programming | 4 | pass |
| S18 | programming | 7 | pass |
| S18 | programming | 10 | pass |
| S19 | remove-ai-slops | 4 | pass |
| S19 | remove-ai-slops | 7 | pass |
| S19 | remove-ai-slops | 10 | pass |
| S20 | ulw-execute | 7 | pass |
| S20 | ulw-execute | 14 | pass |
| S21 | hyperplan | 14 | pass |
| S23 | ulw-plan | 14 | pass |
| S25 | review-work | 14 | pass |
| S25 | review-work | 20 | pass |
| S26 | refactor | 4 | pass |
| S26 | refactor | 7 | pass |
| S26 | refactor | 10 | pass |
| S28 | gpt-image-gen | 12 | not covered: generate_image needs an image provider (unmet need, owner todos 9 and 12, P08) |
| S29 | bun-1-4 | 7 | pass |
| S29 | bun-1-4 | 12 | pass |
| S30 | computer-use | 20 | pass |
| S02 | ast-grep | 10 | pass |
| S05 | init-deep | 14 | pass |

F1-r2: the generator (build_qa_index.py) turns each "pass" here into the H flow's own result: the tools of the skill's derived
requirement that the todo owns and that ran (zgw_aside for todo 20's browser need, final-fix/F1-r2/README.md), or "no derived need"
(R2-N1). Rows S11/20, S14/20 and S15/20 were added for R2-B2; S14 gets its own H flow there. Rows S02/10 and S05/14 were added in merge3
(final/F1-r3.md R3-N1, F1's joins): S02's H flow runs todo 10's ast-grep tools and S05's runs todo 14's named children; their status comes
from the flow like every other row. The other two joins of R3-N1 (S24/11, S29/19) are owner records in the table above.

S01 and S09 also miss OMO_AGENT_TOOLKIT_SDK_ROOT (owner todo 19) and S30 misses computer (owner todo 26; never grantable, bug 549,
`NO_ADAPTER_TOOLS` in src/agent/tool-catalog.ts); neither todo
is in those rows' missing list, so those needs were recorded in the ffix-skills README only. Since F4-B3 (next section) the toolkit-SDK need
is no longer hidden: the skill reads `missing_sdk` and the owner sees it in the editor and as a chat notice (todo 19 rows S01 and S09 below).
The H flows of S01 and S09 above still run the tools the agent was granted; they do not run the skill itself, which stays not runnable.

## Readiness rows from the F4-B3 lane (ffix-r3)

Handed back by the orchestrator: commit 07a29477 on feat/agent-isolation-8a5b5044-ffix-r3, merged into the integration branch. Evidence
`final-fix/F4-B3/README.md`; run records `final-fix/F4-B3/runs.jsonl` (the generator takes each cited run's command from there and refuses a
run that did not pass). A todo-19 record named under "Supersedes" keeps its record and is marked superseded by F4-B3: it asserted `ready`
(S01, S09) or a requirement without the DAG SDK and `workflow` (S05).

| Row | Todo | Scenario | Evidence | Status | Runs | Supersedes |
| --- | --- | --- | --- | --- | --- | --- |
| `IS-3/F4-B3` | 19 | IS-3 (F4-B3): a skill that needs an SDK root agents never get is reported not runnable, never ready, in the bridge, web, Android and docs | `final-fix/F4-B3/README.md`, `final-fix/F4-B3/skill-sdk-scan.json`, `final-fix/F4-B3/screens/report.json`, `final-fix/F4-B3/runs.jsonl` | pass (missing_sdk: left out of the / menu, refused at /skill: and $, no package in the shell, no body in the prompt; shown in the editor's Cannot column and as a coded chat notice on web and Android) | `contract-registry-2`, `contract-workspace-chain-2`, `unit-after-3`, `unit-after-4`, `unit-after-5`, `android-test-2`, `web-qa-5`, `tsc-final` | - |
| `S01` | 19 | QA-S-ulw-research-H/F/A (F4-B3: missing_sdk) | `final-fix/F4-B3/README.md`, `final-fix/F4-B3/runs.jsonl` | pass (F4-B3: ulw-research needs OMO_AGENT_TOOLKIT_SDK_ROOT, which agents never get; state missing_sdk, no package launched, T19-H ulw-research shows no package in the shell; the unmet need is shown to the owner) | `contract-registry-2`, `contract-workspace-chain-2` | `QA-T19/S01:QA-S-ulw-research` |
| `S09` | 19 | QA-S-ulw-loop-H/F/A (F4-B3: missing_sdk) | `final-fix/F4-B3/README.md`, `final-fix/F4-B3/runs.jsonl` | pass (F4-B3: ulw-loop needs OMO_AGENT_TOOLKIT_SDK_ROOT, which agents never get; state missing_sdk, no package launched; the unmet need is shown to the owner) | `contract-registry-2` | `QA-T19/S09:QA-S-ulw-loop` |
| `S05` | 19 | QA-S-init-deep-H/F/A (F4-B3: DAG SDK and workflow) | `final-fix/F4-B3/README.md`, `final-fix/F4-B3/runs.jsonl` | pass (F4-B3: the requirement names the DAG SDK, found as a code span, and the workflow tool every DAG SDK call uses; the session gets the DAG root and QA-S-init-deep-H flow runs the DAG through the SDK) | `contract-registry-2` | `QA-T19/S05:QA-S-init-deep` |

## Rows from the F2-r3 lane (ffix-r5)

Handed back by the orchestrator: commit c1300917 on feat/agent-isolation-8a5b5044-ffix-r5, merged into the integration branch (merge3).
Evidence `final-fix/F2-r3/README.md`; run records `final-fix/F2-r3/runs.jsonl` (read as for the F4-B3 table; a run that did not pass is
refused, so the expected fail-before run `fail-before-t05-b1r3` is cited through the README, not as a run).

| Row | Todo | Scenario | Evidence | Status | Runs | Supersedes |
| --- | --- | --- | --- | --- | --- | --- |
| `B1-r3/F2-r3` | 25 | F2-r3 B1-r3: a warning a not-ready agent session raises after the Hub's open-time read (agent_not_ready on the owner's input after a failed definition fetch) reaches the owner as one coded notice | `final-fix/F2-r3/README.md`, `final-fix/F2-r3/runs.jsonl`, `final-fix/F2-r3/mutation/2026-12-07T212745.532Z-agent-skill-sdk-readiness-seed822816213.json` | pass (a warning is a startup warning only while session_start runs; guard "F4-B3 B1-r3" in test/unit/agent-isolation-t05.guards.ts failed before the fix with startup true and passes after; the agent-skill-sdk-readiness spec runs it and its list-push mutant is killed) | `mutation-1`, `tsc-2` | - |
| `R4-r3/F2-r3` | 17 | F2-r3 R4-r3: the loop tick wiring (source choice and admission in dispatchTick, settleRefusedTick, the authority-change re-dispatch) has t17 mutation regions and a unit guard | `final-fix/F2-r3/README.md`, `final-fix/F2-r3/runs.jsonl`, `final-fix/F2-r3/mutation/2026-12-07T212736.421Z-agent-isolation-t17-seed1969417371.json`, `final-fix/F2-r3/mutation/2026-12-07T213210.558Z-agent-isolation-t17-seed111788451.json` | pass (guard "T17 engine (F2 R4-r3)" kills the reviewer's mutant M2 `const source = "loop"`; t17 spec 40/40 and 43/43 killed; contract T17-A T066 revoked passes on revision 16) | `unit-t17-2`, `m2-hand`, `mutation-1`, `mutation-t17-all`, `contract-t066-revoked` | - |

## Rows from the G19 lane (ffix-g19)

Operator decision G19 (가), 2026-12-08: the Collaboration copy is made. Commit a93bcd42 on feat/agent-isolation-8a5b5044-ffix-g19, merged into
the integration branch (merge4). Evidence `final-fix/G19/README.md`; run records `final-fix/G19/records.json` (read as for the F4-B3 table; the
expected fail-before runs `fail-before-contract-3` and `fail-before-unit-2` are cited through the README). The three sections "History: G19
..." above keep the finding.

| Row | Todo | Scenario | Evidence | Status | Runs | Supersedes |
| --- | --- | --- | --- | --- | --- | --- |
| `collaboration:G19` | 22 | QA-T22/G19 (G19 (가)): an ordinary result file reaches the receiving agent's knowledge once as a Collaboration copy; a scoped document never does | `final-fix/G19/README.md`, `final-fix/G19/records.json`, `final-fix/G19/mutation.json` | pass (test/contract/agent-collaboration-copy.contract.test.ts G19-H: exactly one `<req8>--peer.txt` with B's bytes and one agent.collaboration.materialized record, B's knowledge unchanged; G19-F-main: main gets no copy; the 8 guards of test/unit/agent-collaboration-copy.guards.ts (repeat, repeat after delete, taken name, revoked grant, scoped document, unconsumed reply and staged artifact, linked knowledge/source, main); mutation spec agent-collaboration-copy 0 survivors) | `pass-after-contract-1`, `unit-g19-2`, `contract-collab-g19-2`, `mutation-g19-2-sameseed`, `mutation-g19-6`, `tsc` | - |
| `collaboration:G19` | 23 | QA-T23/G19 (G19 (가)): the dispatcher hands each consumed reply to the copy once, under the reply's own binding | `final-fix/G19/README.md`, `final-fix/G19/records.json`, `final-fix/G19/mutation.json` | pass (Store.consumeMainInput queues the reply, Hub.materializeCollaborationCopies dispatches it; same contract cases G19-H and G19-F-main, the 8 guards of test/unit/agent-collaboration-copy.guards.ts and mutation spec agent-collaboration-copy, whose `reply-only` mutant is killed) | `pass-after-contract-1`, `unit-g19-2`, `contract-collab-g19-2`, `mutation-g19-2-sameseed`, `mutation-g19-6` | - |
| `collaboration:G19` | 29 | QA-T29/G19 (G19 (가)): the manual's Collaboration copy paragraph describes what the product makes | `final-fix/G19/README.md` | pass (docs/manual.md:482 and docs/manual.ko.md:482 describe the copy the G19-H contract case observes; labels match web/i18n/agents.js `agents.file.origin.copy`) | `pass-after-contract-1` | - |

## Rows from the P09 lane (ffix-p09)

Operator decision P09 (가), 2026-12-08: a codemode agent gets no native bash schema (engine revision 17, `5.1.79-zgw.17`). Commit e4db06a5 on
feat/agent-isolation-8a5b5044-ffix-p09, merged into the integration branch (merge4). Evidence `final-fix/P09/README.md`; run records
`final-fix/P09/records.jsonl` (read as for the F4-B3 table). The provider contract pass-after (9 pass, 0 fail) is in run `pass-after-rev17`, whose
exit 2 comes from three void steps the README explains, so it is cited through the README; merge4 reruns the provider contract on the merged
tree. Todo 9's two P09 records asserted `bash_20250124` under the bash grant in every session; that now holds only without codemode, so the
todo-9 row supersedes them.

| Row | Todo | Scenario | Evidence | Status | Runs | Supersedes |
| --- | --- | --- | --- | --- | --- | --- |
| `P09` | 7 | QA-T07/P09 (P09 (가)): a registered agent's bash runs only in the restricted executor; a codemode agent is not offered a native bash it cannot run | `final-fix/P09/README.md`, `final-fix/P09/records.jsonl` | pass (test/contract/agent-tool-provider.contract.inproc.ts "QA-T07/P09 codemode agent": no schema or section, eval's tools.bash released once in the restricted executor, refused without the grant; "QA-T07/P09 agent without codemode": the native call released once in the restricted executor, held without the grant; unit guard "T09/P09 Anthropic bash" in test/unit/agent-isolation-t09.guards.ts; all 8 mutants of the new anthropic-bash regions killed) | `pass-after-rev17-b`, `mutation-rev17`, `mutation-p09-all-b` | - |
| `P09` | 9 | QA-T09/P09 (P09 (가)): Anthropic bash_20250124 only under the bash grant and only without codemode | `final-fix/P09/README.md`, `final-fix/P09/records.jsonl` | pass ("QA-T09-H/F Anthropic Messages" now expects no `bash_` declaration for a codemode bash grant; "QA-P09 main and work stay stock" keeps ungoverned sessions stock, bug 583; unit guard "T09/P09 Anthropic bash" rows granted/none/stock) | `pass-after-rev17-b`, `mutation-rev17`, `mutation-p09-all-b` | `P09` |

## Superseded adapter-suite evidence (F2-B1)

Handed back by the orchestrator: `test/unit/agent-tool-adapters.test.ts`, `test/unit/agent-tool-adapters.guards.ts` and
`test/mutation/agent-tool-adapters.test.ts` tested only the dead `AgentToolAdapters` class and are deleted on
feat/agent-isolation-8a5b5044-ffix-adapters (commit e34f5ccc). Every qa-index entry of todos 1, 8, 13, 14 and 16 whose command or evidence
names that suite keeps its record and gets `superseded` plus the production-path evidence `final-fix/F2-B1/README.md` (on that branch).
