# Todo 22 verify attempt 1: code-path notes (summary in ../verify-attempt-1.json)

## Bytes
- The 14 files of doneclaim.json: sha256 equal in the worktree, in the scratch `post`/`final` copies (git archive 4810fd63 + those 14 files).
- `final` equals the worktree tree byte for byte (diff -rq without node_modules/.git/.omo: no difference).
- `pre` = `final` with the 5 product files at 4810fd63 (git hash-object equals `git rev-parse 4810fd63:<file>` for all 5); the todo-22 tests kept.
- `pred10` = `final` with only host/omo-bridge/agent-control.ts at 4810fd63 (the D10 fail-first tree).

## Todo 22 wiring (code read of the final bytes)
- `files.stage` attachment/scopedArtifact -> `stageScoped`: target from listConversations(false) (hidden refused), attachment -> `AttachmentService.selectExport`
  (metadata only, newest Send-bound grant fixed per operation key by `recordExport`), scopedArtifact -> the source conversation's own read grant
  on that request's artifact; `call.assertCurrent()`; `beginAgentStage` (awaiting + owner decision; staged is no grant: artifact requestId null,
  no createAgentGrant). No bytes before the owner's answer.
- Owner route POST /api/agent-collaboration/transfers/:id -> `answerAgentStage` (CAS on decision revision, submissionId, scopeDigest; the allow
  re-runs assertAgentStage, so a gateway with no exporter refuses 503 attachment_eligibility_unavailable) -> `AgentArtifacts.stage`: claim (CAS)
  before any IO -> provider -> `exportBytes` (read original, sha check, beforeRelease, grantReceipt of exactly that grant, deep-equal) ->
  digest/size check -> seal -> sealAgentStage re-checks binding, epochs, grant and eligibility. A failure after the claim marks the stage unknown.
- The 503 `capability_unavailable` paths for attachment/artifact stages are gone except "no exporter" (attachment_export_metadata).

## Equivalent mutants (mutation.md) judged on code flow
1. stageReceipt `artifact_missing`: artifactId is set only by sealAgentStage in the same transaction that inserts the row; no DELETE of
   agent_artifacts exists in src (grep), trashing keeps the tombstone row. Accepted.
2. exportBytes deep-equal: grantReceipt builds the same 12 fields from the same grant and attachment rows; the only UPDATE of
   attachment_grants is revocation (revision+1 with revoked_at), which grantReceipt refuses first; attachment rows change only state/revision
   columns that are not receipt fields (sha256 is set at seal, before any grant). Accepted (the line is defence in depth, not observable).
3. answerTransfer provider check (deletion, && flip): AgentArtifacts.stage calls the provider only for agent_path and attachment; an
   agent_path stage has no decision (answerAgentStage 404 stage_not_found); without an exporter the admission gate has no
   assertSelectedExportEligible, so answerAgentStage's allow throws 503 before the provider. Accepted.
4. stageScoped listConversations(true): beginAgentStage -> checkAgentAccess -> agentTarget (store.ts:1049, hidden=0) refuses the hidden target with agent_not_found; the mutant
   additionally records an export ledger row for that operation key. The row is read back only by a retry of the same operation key, whose
   binding ends with any newer owner Send (a newer grant needs one). Accepted with low confidence (no reader of the ledger outside selectExport).

## Manual mutants outside the executor's regions (probes/manual-mutants.ts.txt, logs/manual-mutants.log)
- M1 delete `call.assertCurrent()` in stageScoped: survives the 17 unit guards.
- M2 startScan always `scanCopy` (ignores peer): survives the unit guards; killed by the contract "T22-A peer scan (D10)" (pred10 run).
- M3/M4 drop the AttachmentStoreError mapping (ingress / owner route): killed.
- M5 scoped artifact grantRevision constant 1: survives; equivalent (grant revision is 1 until revoked).
- M6 exportBytes skips beforeRelease: killed.
