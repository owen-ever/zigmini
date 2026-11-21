# compaction-port: 5.1.51 to 5.1.79 port decisions

Patch: `omo-5.1.79-compaction-port.patch` (patch 2 of 13). It binds 27 files, the same set as
`omo-5.1.51-compaction-port.patch`. Paths below are relative to
`@code-yeongyu/senpi/dist/core/`.

Method: `git merge-file --diff3` with base = 5.1.51 before this patch, other = 5.1.51 after this
patch, current = 5.1.79 with the earlier ported patches that share files (rpc-port). 9 files had
conflicts (23 blocks). 6 files merged cleanly with upstream changes in them. 12 files are
byte-identical upstream, so they take the gateway version unchanged.

No hunk was absorbed upstream. No code moved to another file. No new file was needed.

## Conflict blocks

### agent-session.d.ts (1 block)

- Upstream: the `./extensions/index.ts` import line now imports `ExtensionRunner` as a type and
  adds `ToolCallEventResult` and `ExtensionContext`.
- Gateway: adds `CompactionFailure` to the `./extensions/types.ts` type import.
- Resolution: the upstream first import line and the gateway second import line.
- Why: the two edits touch different lines of the same block. Both are needed.

### agent-session.js (3 blocks)

1. `_resolveCompactionModel`, tail of the function.
   - Upstream: the spent-account fallback now throws `AccountUsageLimitError` with the reset time
     and widened families as extra arguments.
   - Gateway: replaces the whole function. Auto selection stays within the active provider
     (Sonnet or Luna family first, then the session model), an explicit `compaction.model` never
     falls back, and every refusal throws an error with a structured `failure`
     (`invalid_model`, `quota`, `model_unavailable`, `context_budget`).
   - Resolution: the gateway side.
   - Why: the upstream edit only changes arguments inside the cross-provider fallback that the
     gateway removes on purpose. A spent provider is reported as `failure.kind = "quota"`.
2. `_continueAgentAfterCurrentRun`, start of `continueRun`.
   - Upstream: new `keepsTurnOrigin` parameter; when it is set, `noteTurnContinuation` runs first.
     `endTurnContinuation` runs in `finally`.
   - Gateway: the `retainedInput` branch that resumes one queued input
     (`queued_input_resume` event, `queueEpoch` check).
   - Resolution: both. The upstream lines come first, then the gateway branch.
   - Why: `resumeQueuedInput` schedules with the default `keepsTurnOrigin = false`, so the
     upstream lines do nothing for a retained input. The upstream `finally` still runs.
3. End of file.
   - Upstream: new function `describeExhaustedFailures`.
   - Gateway: only adds the final newline.
   - Resolution: the upstream side, with the final newline.

### context-pipeline.js (1 block)

- Upstream: the emergency prune is now skipped for `appendOnlyTranscript` instead of
  `laneOwnsCompaction` (oh-my-openagent#14073).
- Gateway: removes tool-result admission, frontier reduction and the emergency prune from the
  context pipeline. The pipeline only marks the remote replay boundary, adds the token budget
  reminder and repairs tool pairs. It sets `compactionRequired` when the outgoing estimate is above
  the ceiling. Context is never silently dropped; compaction is the only remedy.
- Resolution: the gateway file as it was in 5.1.51.
- Why: the upstream edit is inside the block that the gateway deletes. Its intent (do not drop
  messages from an append-only transcript) already holds, because the gateway drops nothing.

### compaction/index.js (10 blocks)

1. Imports from `compaction-failure-text.js` and `retry-fallback/usage-limit.js`.
   - Upstream: adds `formatCompactionFailure`.
   - Gateway: removes `AccountUsageLimitError`.
   - Resolution: neither import.
   - Why: both names are only used in code that the gateway replaces (the old blocking error
     texts and the old remote-route catch).
2. Import from `./speculative.js`.
   - Upstream: adds `isRetryableSummaryAttempt`. Gateway: adds `compactionFailure`.
   - Resolution: both names.
3. Idle apply.
   - Upstream: moves the idle-apply body into a new `tryIdleApply` function (with skip logs) and
     adds an `agent_settled` handler that applies a warm summary that finished before `agent_end`.
   - Gateway: the idle apply calls `applyGeneratedCompaction(..., compaction, undefined, false)`,
     so an idle apply is marked non-blocking.
   - Resolution: the upstream structure, with the gateway arguments in `tryIdleApply`.
   - Why: the code moved inside the same file; the gateway change goes where the call now lives.
4. `applyBlockingCompaction`, start of the `try` block.
   - Upstream: the old remote route block, then a new `replaceRewrittenWarmJob(ctx)` call.
   - Gateway: replaces the remote route block with busy and blocked checks that throw. The
     remote route moves into the `else` branch further down.
   - Resolution: the gateway checks, then `replaceRewrittenWarmJob(ctx)` before
     `const pendingJob = speculativeJob`.
   - Why: upstream added that call right before the pending warm job is read. It aborts a warm job
     whose summarized prefix was rewritten, so a stale summary is never consumed.
5. `applyBlockingCompaction`, pending warm job.
   - Upstream: the inherited-failure recovery now formats its error with `formatCompactionFailure`.
   - Gateway: an inherited failure is thrown; there is no deterministic recovery.
   - Resolution: the gateway side.
6. `applyBlockingCompaction`, `catch`.
   - Upstream: `formatCompactionFailure` error text.
   - Gateway: "Compaction failed; previous context retained" with a structured `failure`, breaker
     debit, return `{ applied: false, reason: "failed", failure }`.
   - Resolution: the gateway side.
7. `session_before_compact`, core-route snapshot and its catch.
   - Upstream: adds `systemPromptStablePrefix: ctx.getSystemPromptStablePrefix?.()` to the
     snapshot. In the catch, a retryable failure returns `rejectionCause: "transient-failure"`
     (senpi#6760), so the session does not latch admission on it.
   - Gateway: compact snapshot; generation failures throw and one catch returns
     `{ cancel, reason: "Compaction failed; previous context retained", failure }`.
   - Resolution: the gateway snapshot plus `systemPromptStablePrefix`. The gateway catch also
     returns `rejectionCause: "transient-failure"` when `isRetryableSummaryAttempt(error)` is
     true (a meaning fix in a clean region of the same handler).
   - Why: the stable prefix is sent with the summary request (`generateSummaryMessage`). The
     transient cause keeps the upstream fix: `_failedCompactionLatchesAdmission` does not latch on
     it. The gateway `_rejectCompaction` keeps the extension `failure`, so the user still sees the
     same failure text and kind.
8. Idle trigger (`agent_end`, above threshold).
   - Upstream: reuse or regenerate a finished warm summary (`assessFinishedCandidate`,
     `regenerateWarmCandidate`), then `armIdleWarmupRetry`.
   - Gateway: removes the idle warm-up retry (`armIdleWarmupRetry`, `idleWarmupAttempt`).
   - Resolution: the upstream reuse and regenerate logic without `armIdleWarmupRetry`.
9. and 10. Idle warm action (`agent_end`, below threshold).
   - Upstream: restructured with `reuse`, `regenerate` and `replace` actions and a shared
     `armIdleWarmupRetry(ctx); armIdleApply(ctx);` tail.
   - Gateway: no `idleWarmupAttempt` reset and no `armIdleWarmupRetry`.
   - Resolution: the upstream structure without `idleWarmupAttempt = 0` and without the
     `armIdleWarmupRetry(ctx)` line in the shared tail (that line was in a clean region after the
     last block).
   - Why: the gateway never retries a failed warm summary. One bounded regeneration of a summary
     that no longer fits (`MAX_WARM_REGENERATIONS = 1`) is a new upstream feature, not a failure
     retry, so it stays.

### rejected-recovery.d.ts (1 block) and rejected-recovery.js (2 blocks)

- Upstream: splits `wouldCompactionOverflow` into `projectCompactedContextTokens` (the estimate)
  and a threshold check. `warm-candidate.js` uses the new estimate.
- Gateway: adds `pendingMessages` (messages appended during compaction) to the estimate, and for
  an OpenAI remote checkpoint estimates the real remote input (protected input plus converted
  pending messages).
- Resolution: both functions take `pendingMessages = []`. `wouldCompactionOverflow` passes it on.
  The gateway estimate logic lives in `projectCompactedContextTokens`. The `.d.ts` declares the
  new parameter on both.
- Why: the estimate is the single place that decides what the next request carries, so the warm
  candidate fit and the overflow check use the same rule.

### speculative.js (3 blocks)

1. `isRetryableSummaryAttempt`.
   - Upstream: now exported (used by `index.js`).
   - Gateway: shorter doc comment; a structured failure of any kind other than `provider` is not
     retried.
   - Resolution: the gateway body, exported.
2. `runExtensionCompaction`, model and auth resolution.
   - Upstream: credentials are resolved per session
     (`getApiKeyAndHeaders(model, { sessionId })`, which uses `getSessionAuth`, the session's
     credential slot).
   - Gateway: the prompt and input size are computed first, `getCompactionModel(inputTokens)`
     selects a model that fits, auth comes from `modelRuntime.prepareRequest`, and auth failures
     throw a structured failure instead of falling back to the session model.
   - Resolution: the gateway side, plus session-scoped credentials:
     `prepareRequest(selectedModel, { signal }, await runtime.sessionSlotAuth(selectedModel, sessionId))`
     and `getApiKeyAndHeaders(selectedModel, session)` in the fallback branch.
   - Why: in 5.1.79 `prepareRequest` takes the slot auth as its third argument, and
     `sessionSlotAuth` is what `getSessionAuth` uses. This keeps the upstream rule that a summary
     uses the same credential slot as the session. It returns undefined when the provider does not
     rotate credentials, so single-account behavior is unchanged.
3. `runExtensionCompaction`, input bounding.
   - Upstream: renamed the source list to `sourceMessages`.
   - Gateway: removes `pruneToolResults` and `boundSummarizationInput`; the full source is sent and
     an oversized input fails with `context_budget`.
   - Resolution: the gateway side (nothing).
   - Meaning fix in the clean region: the upstream attempt budget line called
     `estimateSummaryRequestTokens(requestSnapshot, messages, prompt, sourceMessages)`.
     `sourceMessages` does not exist on the gateway side, so the call is now
     `estimateSummaryRequestTokens(requestSnapshot, messages, prompt)`. The fourth parameter
     defaults to `messages`, which is exactly the gateway source list because the gateway does not
     prune it.

### runner.js (1 block)

- Upstream: `before_provider_request` also carries `model: hand.model` for a split session.
- Gateway: adds `streamKind: request.streamKind` to the event.
- Resolution: both: the request spread with `streamKind`, then the upstream `hand.model` line.

### types.d.ts (1 block)

- Upstream: new `DeviceMachineConflictError` declaration at the end of the file.
- Gateway: only adds the final newline.
- Resolution: the upstream side, with the final newline.

## Clean merges checked by meaning

- All named relative imports in the 27 resolved files exist as exports in 5.1.79 (or in this
  stage's resolved files).
- 5.1.79 APIs the gateway lines use were checked in 5.1.79 code: `modelRuntime.getAvailableSnapshot`,
  `isFallbackEligible`, `prepareRequest` (returns `{ model, options }` with `extraBody` and `env`),
  `sessionSlotAuth`, `ModelRegistry.modelRuntime`, `retryTransientCall`,
  `_scheduleContinuationAfterCurrentEvent` (options still reach `_continueAgentAfterCurrentRun`),
  `_limitsModel`, `_messageEndsAwaitingPersistence`. `_executeCompaction`, `_rejectCompaction`,
  `_getSummarizationRequestAuth`, `clearQueue` and `_emitQueueUpdate` are unchanged upstream.
- `agent.continueQueuedInput` and the `streamKind` / `refusalFallbacks` stream options are not in
  stock 5.1.51 or 5.1.79. They come from `provider-port` (patch 3, pi-agent-core), as before.
- `openai-remote.js`: upstream changed the old body of `runOpenAiRemoteCompaction` (session-scoped
  `getApiKeyAndHeaders`, SIWC handling). The gateway renamed that body to `runRemoteAttempt`, and
  the merge placed both upstream edits there. The SIWC branch returns before any dispatch, so the
  gateway attempt wrapper reports it as `ineligible` (local summary allowed), which matches the
  upstream intent. The gateway "never fall back after a v2 attempt" return stays before it.
- `speculative-summary.js` `generateSummaryMessage`: upstream added `systemPromptStablePrefix` and
  `estimateSummaryRequestTokens`; the gateway context-budget check and `env` / `streamKind`
  options merged around them unchanged.
- `deterministic-fallback.js`, `compaction.js`, `openai-remote.d.ts`, `speculative.d.ts`: no
  upstream change overlaps a gateway change.

## Absorbed hunks

None. No 5.1.79 code does what a gateway hunk does.

## Moved code

- In `compaction/index.js`, upstream moved the idle-apply body into `tryIdleApply` in the same
  file. The gateway non-blocking apply arguments now live there (block 3 above).
- No code moved to another file.
