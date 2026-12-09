# Todo 22 progress (collaboration stage wired to the real exporter and transfer authority)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t22, branch feat/agent-isolation-8a5b5044-w4-t22 from 3d7344f8 (todo 19).
Model: claude-opus-5-5. Disk at start 63 GiB free; fseventsd RSS about 20 MB.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t22-root (OWNER marker inside): engine builds, pre-fix copy, logs, scripts.

## Lane merge (step 2)
- `git merge --no-ff feat/agent-isolation-8a5b5044-w4-t21` (2af924a7): no conflicts (qa-index.json and the candidate manifest merged
  cleanly; todo 21 has no engine patch). Checked on the merged tree before the commit: `bunx tsc --noEmit` exit 0;
  agent-skill-workspace + agent-skill-registry 44/0; attachment-flow + attachment-engine 32/5 (the 5 are Q06 and J01-ux/isolation/
  traversal/revoke, agent_authority_unsupported on the 5.1.51 attachment candidate; the same 5 as todo 21's verifier).
- Merge commit f03874a5 (owen-ever author and committer, hooks on).

## Engines (owned root)
- E2 revision 3 (AGENT_TOOL_ENGINE_SOURCE): built from the 5a774c7f patch set on an APFS clone of the shared stock 5.1.79
  (shared folder read only; digest before/after 0fb640ff484833a1, 63370 files).
- Revision 7 contract engine (ZGW_CONTRACT_ENGINE_CACHE): built from this tree's patches.

## Design (from the code read)
- Before todo 22: `files.stage` of attachmentId/scopedArtifact answered 503 (collaboration.ts). The Store already had the stage machine
  (beginAgentStage creates the owner decision `collaboration-transfer` and the awaiting state; answerAgentStage is the owner_decision
  authority; claim -> seal re-checks binding, epochs, source grant and attachment eligibility), but no public path reached it, no owner
  route answered it (the generic decision API refuses it: collaboration_stage_endpoint_required) and main.ts gave no eligibility.
- Todo 22: metadata preflight (attachment: AttachmentService.selectExport fixes the newest Send-bound grant per operation key, no bytes;
  scopedArtifact: the source conversation's own read grant on that request's artifact) -> beginAgentStage (awaiting, decision) -> owner
  POST /api/agent-collaboration/transfers/:transferId {choice, expectedRevision, submissionId, scopeDigest} -> claim -> real exporter
  (AttachmentService.exportBytes: reads the original, re-checks exactly that grant at release) or the granted artifact read -> independent
  seal (hash and size again, immutable publish, read back) -> sealAgentStage re-checks all. No engine patch.
- Not in todo 22: the source model's resume after the owner's allow (the `collaboration_stage` intent the Store appends is not dispatched;
  todo 23 binds resumes to the single dispatcher). A wire retry of the same call returns the staged receipt.

## Added scope: peer scan tools (D10)
- Fix site: host/omo-bridge/agent-control.ts `startScan` (scanCopy of the knowledge folder for grep/find/glob/ls). Todo 20 owns that file in
  parallel, so it is not edited here; reported to the orchestrator with the proposed change (same peer branch as copyIn).

## Implementation (uncommitted; orchestrator commits after verification)
- src/agent/collaboration.ts: stageScoped (preflight + beginAgentStage), stageReceipt (N1 DTOs), owner route POST
  /api/agent-collaboration/transfers/:transferId -> answerTransfer (answerAgentStage, then AgentArtifacts.stage with the real exporter),
  AttachmentStoreError mapped on both routes, host.attachments port (AttachmentExports).
- src/attachments/service.ts: exportSelectedAttachment = selectExport (metadata preflight, recordExport per operation key) + exportBytes
  (read, beforeRelease, grantReceipt re-check of exactly that grant, media type).
- src/agent/collaboration-admission.ts: the attachment eligibility joins every gate. src/main.ts: attachments: attachmentService.
- Tests: test/unit/agent-isolation-t22.{guards,test}.ts (8 guards, in-process real bridge tool + ingress + Store + AttachmentService),
  test/mutation/agent-isolation-t22.test.ts, test/contract/agent-collaboration-api.contract.test.ts T22-H/F/A (real engine, bridge,
  Hub; fixture test/fixtures/agent-isolation-t22-contract.ts), fixture options in agent-collaboration-api.ts, gaps-rig documents hook,
  attachments/api/world.ts store/root options.

## Fail-first (pre-fix copy ~/Developer/zigmini-gateway-wt/.t22-root/pre = f03874a5 + the new tests)
- Units (pre-units-2): 0/7; H fails 503 != 202 (capability_unavailable), F/A fail on the missing stage (no decision); the retry guard
  fails on the missing preflight (selectExport). Real engine (pre-contract-2): A's stage tool result `collaboration_http_503` (H fails),
  T22-A: mixed/authority fields refused by the bridge schema (also post-fix), other conversation's attachment 503, F has no stage.
- Post-fix (same tests): units 8/0 (post-units-2); real engine 3/0 (post-contract-3): awaiting {state,transferId,decisionId}, 0 exports
  before the allow, allow 200 staged scoped_document sha/bytes equal, sealed bytes equal, producer A; scoped artifact awaiting -> staged
  with provenance.sourceArtifactId; path stage source_copy; A: 410/410/404, 0 exports; F: deny 200 then allow 409, revoke at barrier 410,
  IO failure -> unknown + repeated allow 409, replaced recipient 409 lifecycle_conflict, 2 export attempts, 0 sealed.
- The final test files were not yet re-run on the pre-fix copy (stopped, see below).

## Gates on the final bytes (stopped)
- tsc 0; call-path units 71 files 937/0; attachment-api (timing) 35/0; plan QA command on the scratch copy (.t22-root/qa) 5/0;
  collaboration batch 1: 14/4 (the 4 are the known Q-10 restart names).
- STOP 04:08Z: fseventsd RSS 1.6 GB, CPU about 106-118% for 8 minutes (samples in .t22-root/logs/g-collab-1.fsev), while another
  work's `bun run test:all` and a goal-wake contract ran in parallel. My wrapper refused every later run (code 6); none of my processes
  remain. Not run: collaboration batch 2, t17-19 contracts, attachment-engine, rev-7, ownership x3, known-failure groups, task-16
  probes, mutation, pre-fix re-run with the final tests, re-derive, scan, evidence H/F/A/mutation/cleanup, DoneClaim.
- Scratch kept for resume: .t22-root (engines, pre and qa copies, logs, scripts).

## Hold (orchestrator command_seq 323, 05:26Z)
fseventsd recovered (8 MB RSS), but heavy gates wait. Order: todo 20 is verified and committed, the orchestrator sends the commit, I merge the
t20 lane into w4-t22, add the D10 fix with fail-first, then run every unrun gate once on the final bytes. Light work only until then.

## D10 plan (scan tools of a peer request turn)
- Cause (code read, the todo-19 verifier's P8 shows the effect): `startScan` in host/omo-bridge/agent-control.ts copies the named paths from
  the knowledge folder (`scanCopy({ agents, knowledge: root, ... })`) with no peer branch, so a peer's grep/find/glob/ls (top level and eval
  tool.*) see the recipient's public outputs/. The read tool maps outputs/ to the request folder (agent-collaboration-files.ts) and the
  restricted executor's `copyIn` copies PEER_READABLE plus the request's own outputs (agent-control.ts copyIn, todo 19).
- Change (after the t20 merge, in the merged startScan): take `fileBoundary?.peerOutputs()` once per scan call. For a peer, build the copy
  the way copyIn does: a named path under outputs/ is copied from `peer.root` (the request folder, `knowledge: peer.root`); a named path
  under PEER_READABLE is copied from the knowledge folder as now; a named path naming the knowledge root (".") copies PEER_READABLE plus the
  request's outputs/; any other path (public outputs, other top-level entries) is copied as missing (not copied), so the native tool reports
  it absent. The mapped input paths and endScan stay as they are. No peer: unchanged. A closed request: peerOutputs() throws
  binding_missing / read_only_continuation, and the scan is refused with that reason.
- Fail-first test: a T19/T22 peer case on the real engine (gaps rig, same shape as the todo-19 verifier's P6/P8 probe): the recipient has
  outputs/t22-public.md with a sentinel; a peer request turn runs eval tool.grep/tool.find/tool.ls and top-level find/ls on outputs/ and
  "."; pre-fix the sentinel content or name appears, post-fix none does, and a file the peer wrote in this request is found. Unit guard
  for the mutation sample: scanCopy for a peer selection (if the merged code keeps the copy selection in a function), else the contract.
- Gates after the D10 edit: the full unrun list above plus agent-skill-workspace/agent-skill-registry (todo 19) and the todo-20 contracts
  the merge brings in, all once on the final bytes.

## Takeover (2026-12-02, new executor session; earlier session handle gone)
- Step 1: the 12 changed files + evidence were intact (sha256 list: task-22/takeover/pre-merge-files.sha256.txt, diff: takeover/pre-merge-tracked.diff.txt; copies in .t22-root/takeover-copy).
- Step 2: only src/main.ts overlapped todo 20. Its 2-line diff was saved, the file restored to HEAD, `git merge --no-ff feat/agent-isolation-8a5b5044-w4-t20` (5df2b5d9) made merge commit 4810fd63 (owen-ever, hooks on, no conflicts), the diff re-applied cleanly. The other 11 files' hashes are unchanged after the merge. No stash, no checkpoint commit.
- Step 3 (D10): host/omo-bridge/agent-control.ts: new exported peerScanCopy (the one peer copy rule: PEER_READABLE from knowledge, outputs/ from the request folder, anything else left out); copyIn's peer branch and startScan both use it (startScan takes fileBoundary.peerOutputs() once per call, a closed request refuses the scan with its reason). Tests: 3 unit guards (T22-D10, mutation sentinels, region peerScanCopy) in test/unit/agent-isolation-t22.guards.ts; contract "T22-A peer scan (D10)" in test/contract/agent-skill-workspace.contract.test.ts.
- Resume point: fail-first of D10 on .t22-root/pre-d10 (merged tree + all tests, agent-control.ts at HEAD), then the gates (scripts/heavy2.sh, logs in .t22-root/logs2).
- D10 fail-first done (task-22/d10-failfirst.json): pre-fix copy (.t22-root/pre-d10) units 8/3 (the 3 D10 guards fail), contract T22-A peer scan exit 1 (eval tool.grep returned T22_D10_PUBLIC_CONTENT from public outputs); final tree units 11/0, contract 1/0 (own output + notes only). The first contract attempt failed on both trees because B had no grep/find/ls grant (todo 18 gate); beforeAll now grants them, as the todo-19 P8 probe did.
- Resume point (08:4xZ): gate lanes running (.t22-root/logs2/g-*.log, fresh QA copy .t22-root/qa2). After them: mutation (exclusive), final tsc, scan, doneclaim.

## Final (2026-12-02 ~10:25Z) - done, not committed
- Gates on the final bytes: see doneclaim.json (all green except the known groups: collab batch 1 14/4 = Q-10 x4; known-failure group 9/19 = exactly the 19 known names). rev-7 first attempt used the wrong engine source (rev-3 -> engine_hash_mismatch), rerun with the own rev-7 engine 2/0.
- Mutation: the first full run showed 24 survivors in the todo-22 regions (the earlier guards never reached those branches). Guards added (owner answer validation, GET/POST split, scoped artifact with and without the source's grant, unknown-stage wire retry, no exporter, preflight input, exporter byte check, absent request folder); 5 equivalent mutants recorded with reasons. Final: 58/58 twice, 0 survivors (mutation.md).
- Evidence: H.md, F.md, A.md, mutation.md, cleanup.md, d10-failfirst.json, mutation-runs/, takeover/. Scan exit 0, didScan true, total 0.
- Resume point: none. The orchestrator verifies and commits.
