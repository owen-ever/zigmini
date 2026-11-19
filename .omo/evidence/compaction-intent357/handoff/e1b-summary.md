# e1b-summary handoff (357 work 3: summary contract, R3 revert, protected fallback, repeat stop; bug 385)

Status: DONE. Worktree ~/Developer/zigmini-gateway-wt/compaction-intent357-d554746c, branch fix/compaction-intent357-d554746c,
HEAD 1965c4941ae0b4d6d57b98cacba3d85d3cb1c31f. Nothing committed, merged, pushed or stashed. ~/.zigmini was only read.

## Files written (only these)
- host/omo-check/patches/omo-5.1.51-compaction-original.patch: regenerated, 1665 lines, sha256
  81e819df69136106b0d053a4123bdd558d3a1bbb60072946e6bd58ee5045b53f. Input: stock 5.1.51 + the 11 revision-7 patches in
  manifest order. It is the diff of that chain to the edited copies; applying it gives byte-equal copies (checked).
  e1a's hunks are kept unchanged. 24 files; new to the manifest list beyond e1a's: compaction/{deterministic-fallback.js,
  deterministic-fallback.d.ts, index.js, log.js, log.d.ts, prompts.js, resume-slice.js, resume-slice.d.ts, speculative.js,
  speculative.d.ts}. P must add their hashes. prompts.d.ts is unchanged: its signature stays, and it already lists pristine strings.
- test/fixtures/engine/compaction-original/{summary,persistence,fallback}.ts (new)
- test/unit/engine-compaction-original-summary.{test,guards}.ts, test/unit/engine-compaction-original-fallback.{test,guards}.ts (new)
- test/runtime/compaction-replay-385.ts (new; not in test:all, because test:all runs test/unit + contract only)
- .omo/evidence/compaction-intent357/replay-385-stageA.json, e1b/{before-chain7-baseline,after-four-files}.log, this file.
- test/unit/engine-compaction-intent.guards.ts: NOT changed. It runs on the historical 5.1.35 patches
  (fixtures/engine/compaction-intent/sources.ts applies omo-5.1.35-compaction-*.patch), which this node does not touch.
  No 5.1.51 test asserts the removed rejection (grep of test/ for the message, the R3 text and TASK_INTENT_*: 0 hits).

## Engine change (root cause of bug 385 removed, not guarded)
- prompts.js (R-1, R-3, R-3', R-6'): TASK_INTENT_* acquisition and update anchors are deleted. No variant asks for a
  <task-intent> block, and the "IMPORTANT" lines ask for the <summary> block only. System R3 and the update "R3 enforcement:"
  line are the given IMMUTABLE/append sentence. The turn_prefix PASS 1 line is the pristine "Silently determine the current task intent and
  the minimum context needed for the next turn." (the default and update PASS 1 use the same line). Before the prompt is
  built, the previous summary loses its code region (stripProtectedOriginal), and <task-intent>/</task-intent> become
  [task-intent]/[/task-intent] (content kept). {{previousSummary}} is now a function replacement: a summary containing
  "$&" or "$'" was corrupted by String.replace before, and the 868-character interpretation contains such text in tests.
  The chain-7 turn_prefix routing (to update/default) is kept, and taskIntent no longer enters it.
- speculative.js (R-1, R-2): the string comparison and its "Compaction changed protected task intent" throw are deleted.
  The record is resolved before any request: protectedOriginalFor (corrupt/conflict/invalid, or the region alone over
  window minus reserve) throws ProtectedOriginalError, and no request is sent. Stored summary =
  renderProtectedOriginal(snapshot) + escapeProtectedOriginalDelimiters(model body). The model's <task-intent> is removed
  by extractTaskIntent and ignored. details.protectedOriginal is set, and details.taskIntent is no longer written.
  validateSummaryResponse marks its empty/incomplete errors (summaryResponse). The provider-overflow and pre-send-budget
  errors are marked summaryOverflow. Repeat store (R-5'): noteSummaryRepeatFailure / summaryRepeatFailure /
  clearSummaryRepeatFailure, memory only, beside summaryAvailability under the same session key. It is keyed
  {provider, model, cause}; a different selected model or 30 minutes clears it, and an unknown model neither matches nor clears.
- task-intent.js: neutralizeTaskIntentTags, ProtectedOriginalError, protectedOriginalFor, protectedSummary,
  protectedCompactionError (R-2(a) before storage: JSON round trip keeps region + record; the record equals the branch's,
  and it may lack only inputs whose entries are at or after firstKeptEntryId), storedProtectedOriginalError (memory entry +
  re-read file line).
- deterministic-fallback.js (R-4', R-11): classifyRequiredCompactionFallbackFailure follows the R-4' table, with the
  ineligible checks first (ProtectedOriginalError, refusal, failure kind refused/quota/account_blocked/auth_*/org_denied/
  model_unavailable/invalid_model/stale). The site-based markers replace the old dead `kind === "empty-summary"` check,
  and a new "summarization-incomplete" cause has FALLBACK_FAILURE_CAUSE text. protectedFallbackSummary = region + marker +
  previous checkpoint without its region, with the byte cap applied after the region only. Fallback details carry
  protectedOriginal, summaryFailure (compactionFailure, cleaned) and skippedRequest.
- index.js (R-4', R-5', R-11, R-12): recoverRequiredCompaction follows the pristine reference. Wiring:
  - applyBlockingCompaction: an inherited speculative failure recovers only with the pristine guards (eligible, not
    aborted, same generation and revision). A new request failure recovers when eligible and not aborted. When no checkpoint
    can be built, the context is kept and endCompactionFeedback runs with the rejection reason.
  - session_before_compact: the pristine gate applies (requiresDeterministicCompactionFallback or
    summarization-provider-failure), and an inherited warm failure needs the same generation and revision.
  - Repeat rules 1-3: speculative start is skipped. Required calls apply the fallback with no request. Optional calls
    (turn_end recovery, message_end degradation, now passed `required=false`) return rejected with no request. On a
    non-manual core route the fallback is applied under the gate, and outside it the same failure is returned with no
    request. Manual compaction may still send one request.
  - session_compact: a summary.v1 or remote checkpoint clears the repeat store; a fallback does not. The resume slice
    (summary unavailable or compaction disabled) carries the region and details.protectedOriginal.
- log.js: events fallback_applied and summary_skipped_repeat_failure; keys kind, provider, model, cause, skippedRequest.
  Without this, both lines were dropped by the EVENTS/ALLOWED_KEYS filter.
- resume-slice.js: optional `protection` (region first, earlier checkpoint without its region). Other callers are unchanged.
- agent-session.js / session-manager.js (R-2(a), R-12): _executeCompaction rejects (context kept) when
  protectedCompactionError fails. appendCompaction(..., verify) checks the memory entry and the re-read last session-file
  line before _trimMirrorAfterCompaction. On failure the leaf returns to the entry's parent, a custom entry
  "senpi_compaction_storage_rejected" makes the rejected compaction a dead branch (a reopen does not resume from it),
  and the throw becomes a rejected compaction_end. Accepted compaction_end gets `fallback: {summaryFailure, skippedRequest?}`.

## Tests (15 new; 12 mutation sentinels = 80%)
- summary GUARDS (7, all sentinels): bug-385 reproduction (model <task-intent> differs -> accepted, region = code's
  render, no taskIntent detail); no variant asks for <task-intent>; legacy copy tests 3 and 4 (868-char interpretation
  byte for byte in the prompt and in the engine-built request, region stripped; empty record form; next receipted
  9900-byte input stored byte for byte); R-13 region copies escaped and accepted; untrusted or over-budget record sends 0
  requests and is ineligible; R-2(a) helper cases.
- fallback GUARDS (5, sentinels): R-4' table (32 rows); real-response classification (empty, length, tool call, pre-send
  budget with 0 requests); R-11 fallback summary and details; R-11 resume slice; R-5' key and clearing rules.
- fallback BEHAVIOR_GUARDS (3, real AgentSession with the builtin compaction extension and a scripted local provider):
  "eligible summary failure applies protected fallback", "ineligible failure or stored protection loss keeps context"
  (refusal; a writer that drops the record on disk only), "repeat failure sends no second summary request" (summary
  requests stay 2; optional skip, blocking skip and skippedRequest fallback; compaction.log lines).
- MUTATION_REGIONS: 11 (summary) + 15 (fallback) regions over added (+) patch lines only, with 0 context lines (checked
  with enumerateMutants: 13 + 34 mutants). index.js, agent-session.js and session-manager.js lines are covered by
  BEHAVIOR_GUARDS only, so they are not listed. Suggested spec for P: module per guards file, copy
  ["src/engine/apply-patch.ts", MANIFEST, "host/omo-check/patches"], guards ["GUARDS"]. I did not run mutation.
- R-6' tests: (1) before-fix stop = the baseline failures below; (2) summary + fallback applied; (3) prompt check; (4)
  next receipted input protected. All are covered by the guards and the replay.

## Commands and results (clean env through the heavy slot, from the worktree root)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' <s> bun run heavy test -- <cmd>`
1. `bun test test/unit/engine-compaction-original.test.ts test/unit/engine-compaction-original-summary.test.ts
   test/unit/engine-compaction-original-fallback.test.ts test/unit/engine-compaction-intent.test.ts`: exit 0, 68 pass /
   0 fail (final code; e1b/after-four-files.log).
2. Before the fix: a scratch runner (not committed) ran the same 15 guards with load(src, root), where root was a temp copy
   of host/omo-check/patches holding the e1a patch (revision 7 chain + e1a; its compaction files other than
   task-intent.js equal revision 7). Exit 1, 0 pass / 15 fail. The bug-385 guard and the legacy guard fail with
   "Compaction changed protected task intent"; the others fail on missing helpers or old behavior (e1b/before-chain7-baseline.log).
3. `bun x tsc --noEmit` (whole repo): my files give 0 errors. 2 errors remain in e1a's
   test/fixtures/engine/compaction-original/state.ts:69 (PromiseWithResolvers, lib). I did not fix them (not my scope);
   test:all starts with tsc, so the owner of state.ts must fix them before dev merge.
4. Replay (R-9' stage A): `REPLAY_ROOT=<root> REPLAY_ENGINE=before|lab ... bun test/runtime/compaction-replay-385.ts`,
   exit 0 for both. engine/lab = cp -c -R engine/before, plus the new patch applied per file with src/engine/apply-patch.ts:
   23 files patched. agent-session.js was skipped (patch_context_mismatch): engine/before's copy is not the revision 7
   file, and the replay loads only the compaction folder.
   before: 12 responses, 11 failed incomplete "Compaction changed protected task intent", 1 accepted.
   lab: 12 accepted, all in the empty-record form (0 regions, 0 records, revision 0). The 868-character interpretation
   (sha256 286f5b4a...442a) is in every prompt and in no stored region, with 0 regions and 0 <task-intent> tags in the prompts.
   The synthetic receipted input is stored with 1 region, and the record and region text are byte-equal (sha256 2dda5e0b...9163).
   Model calls 0 (recorded responses through a local stub runtime). Evidence replay-385-stageA.json (counts, kinds,
   hashes only; private-pattern check 0 hits). engine/lab was moved to the trash, and the replay root keeps engine/original and engine/before.
Private-pattern check (home path, user name, macOS temp folder path) of every file I wrote: 0 hits. My temp folders (work copies,
baseline root) were moved to the trash with /usr/bin/trash. No lab folder is left in the contract engine cache.

## Decisions (alternative rejected)
- Storage check in session-manager before the trim, with a dead-branch marker. Rejected: checking after appendCompaction in
  agent-session only, because a trimmed mirror and a file whose last line is the bad checkpoint would make a reopen resume from it.
- A missing record is allowed only for entries kept in context. Rejected: exact equality (it would reject warm-anchor
  applies with inputs persisted mid-summary) and a plain prefix rule (it would let a compaction drop summarized inputs).
- A repeated failure on a non-manual core route outside the gate fails with no request. Rejected: sending it, because the
  outcome is the same failure plus a paid request.
- Eligibility is marked at the failing site (summaryResponse, summaryOverflow). Rejected: matching kind names, because
  "No compaction source available" and "Warm compaction returned no result" share the kinds empty/incomplete.

## Open problems / for next nodes
- P: add the 10 new compaction files to the manifest hashes. Mutation spec for the two new guard files: index.js,
  agent-session.js and session-manager.js sentinels need BEHAVIOR_GUARDS, about 1 s per run.
- E2 (stage B): openai-remote*.js still reads resolveInheritedTaskIntent, which now walks back to older summary.v1
  checkpoints, because new ones no longer write details.taskIntent. The remote route does not set
  details.protectedOriginal yet, so receipted inputs summarized by a remote checkpoint survive only through an older protected checkpoint.
- The resume admission path in agent-session.js (planResumeSlice at restore) does not pass `protection` (out of this node's list).
- The reopen predicate is partial: the dead-branch marker covers a failed storage check of this process. A checkpoint whose
  digest is corrupt on disk is rejected later by resolveProtectedOriginal (protected_original_corrupt), but a reopen
  still activates it.
- e1a's state.ts tsc errors (see 3).
