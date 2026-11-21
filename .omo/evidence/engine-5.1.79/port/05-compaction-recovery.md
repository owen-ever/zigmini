# compaction-recovery: port decisions (OMO 5.1.51 -> 5.1.79)

Output: `host/omo-check/patches/omo-5.1.79-compaction-recovery.patch` (written by `bun port.ts emit 5`, round trip ok).
Paths below are relative to `@code-yeongyu/senpi/dist/core/`.

Gateway purpose (unchanged): a failed compaction summary keeps the previous context and never silently falls back. Quota-spent and locally blocked summary models stay parked until their retry deadline. Explicit held model switches can append a deterministic resume checkpoint without another summary request. Every failed `compaction_end` carries a structured `failure` (selected model, sanitized diagnostic, input-size source, send evidence, retry deadline) and the fixed message "Compaction failed; previous context retained".

Merge status: 11 conflict blocks in 4 files (agent-session.js 6, anthropic-subscription/stream.js 1, compaction/index.js 3, compaction/speculative.js 1). The other 4 files merged cleanly: context-reduction-lifecycle.js (identical base), speculative-summary.js, extensions/runner.js and extensions/types.d.ts. No code moved to another file. No hunk was absorbed.

## Conflict blocks

### agent-session.js, `_emit`
- Upstream: `_emit` now starts with `this._recoveryIdentity?.observe(event)` and `const produced = event`. At the end, `carryRecovery(produced, event)` copies the recovery carrier and the execution call key onto the event that is published.
- Gateway: rewrites every failed, non-aborted `compaction_end` into a normalized `failure` plus the fixed message.
- Resolution: keep the two upstream lines first, then apply the gateway rewrite.
- Why: `observe` sees the original event, and `carryRecovery(produced, event)` moves its carrier onto the rewritten copy. That is how upstream already treats its own rewrites (`entry_appended`, `message_*`). Rewriting before `produced` was captured would make `produced` the copy and lose the producer's carrier.

### agent-session.js, `_applyPendingModelSwitch` (2 adjacent blocks)
- Upstream: added `tokenScale = this._pendingSwitchTokenScale`. Every `_projectSwitchFit` call and `planResumeSlice` now use the ratio the switch was admitted on (senpi#3447). Upstream still always runs a pre-prompt compaction first.
- Gateway: skips the switch for an aborted assistant message. It projects first, and runs the summary compaction only when the target does not fit and the summary model is not parked. After compaction it stops if the switch was replaced, the user aborted, or the compaction was aborted or stale. It tags the deterministic slice with `applyResumeSlice(plan, "explicit-model-switch")`.
- Resolution: keep the gateway order and guards, read `tokenScale` once before the first projection, and pass `tokenScale` to every `_projectSwitchFit` call (the first projection, the one after compaction and the one after the slice). `planResumeSlice` keeps upstream's `tokenScale` argument. `applyResumeSlice` keeps the gateway's recovery origin.
- Why: the scale is fixed when the switch is admitted and does not depend on whether compaction ran, so the gateway's fit-first check must use the same scale as upstream's projections.

### agent-session.js, three `compaction_end` failure sites (manual compact catch, `_rejectCompaction` path, extension-compaction catch)
- Upstream: `errorMessage` now comes from `formatCompactionFailure("compaction", message, { model: this._compactionFailureModel() })`, a user-facing explanation plus the raw cause (senpi#4329).
- Gateway: the fixed message "Compaction failed; previous context retained" plus `failure: compactionFailure(error, this._activeCompactionModel ?? this.model)`.
- Resolution: use the gateway message and keep the gateway `failure` field.
- Why: the gateway `_emit` rewrite forces the fixed message on every failed `compaction_end` anyway, so the upstream text would never reach clients. The fixed text is part of the gateway contract: the diagnostic travels in the sanitized `failure.error` (at most 512 characters) instead of raw provider text. The first site also passes the same `errorMessage` to `session_compact_failed`, as in 5.1.51. `formatCompactionFailure` stays imported because upstream still uses it at other sites, where the `_emit` rewrite normalizes the event.

### anthropic-subscription/stream.js, error terminal
- Upstream: added `output.providerDiagnostic = anthropicSubscriptionDiagnostic(error)` for error stops.
- Gateway: sets `output.failure` to `account_blocked` (from `AllAccountsBlockedError`, with `retryAt` and send evidence) or to `quota` (from `AccountUsageLimitError` or a `usage_limit` cause).
- Resolution: both, upstream diagnostic first, then the gateway failure classification. They write different fields.
- Meaning check: `AllAccountsBlockedError` (with `soonestUnblockAt`) still lives in `./affinity.js`. `sdkQuery` is still the query variable, and the gateway's `output.requestSent` marker line merged cleanly into the message loop.

### compaction/speculative.js, summary request auth in `runExtensionCompaction`
- Upstream: the non-rotating path now passes `await runtime.sessionSlotAuth(selectedModel, session.sessionId)` to `prepareRequest`. The summary uses the credential slot the session's own turns use.
- Gateway: when `runtime.couldRotateCredentials(...)` is true, the gateway returns ambient auth and lets the rotation stream pick a healthy slot, because an explicit OAuth key turns rotation off for the request.
- Resolution: keep the gateway rotation branch and pass the session id as the rotation `affinityKey` (`auth = { ok: true, ambient: true, affinityKey: session.sessionId }`). Keep upstream's `sessionSlotAuth` call in the `else if (runtime)` branch.
- Meaning fix (beyond the textual merge): `generateSummaryMessage` copied only `apiKey`, `headers`, `extraBody` and `env` from `auth`, and the summary stream sent no session id. So the gateway branch would have rotated with a random affinity key and could pick another account than the session's, which undoes upstream's change. The patch now forwards `auth.affinityKey` in speculative.js and in speculative-summary.js (`...(options.auth.affinityKey === undefined ? {} : { affinityKey })`). `ModelRuntime.stream` reads `streamOptions.affinityKey` before `sessionId`. `sessionSlotAuth` is built from the same rendezvous order, the same remembered headroom account and the same round-robin turn per affinity key (`credential-pool/rotation-stream.js`, `session-slot.js`). So the rotation's first pick is the session's slot, and failover to another healthy slot is kept. `affinityKey` is used only for routing. It does not add a session id to the provider payload.

### compaction/index.js, speculative.js import
- Upstream: added `isRetryableSummaryAttempt` to the import.
- Gateway: adds `canStartSummary` and `summaryUnavailable`, plus imports of `planResumeSlice` (resume-slice.js) and `projectModelUsabilityBudget` (model-usability-budget.js).
- Resolution: union of both.

### compaction/index.js, idle apply of a finished warm summary
- Upstream: the inline `.then(...)` moved into `tryIdleApply(ctx, job, compaction)`, which logs each skip reason. It is also called from a new `agent_settled` handler (senpi#5481).
- Gateway: does not apply when `compaction.enabled === false`, checked after the retired-context check.
- Resolution: add `if (ctx.getCompactionSettings().enabled === false) return skip("disabled");` to `tryIdleApply` after `isContextRetired`.
- Why: both callers now go through `tryIdleApply`, so the guard covers the new `agent_settled` path too. Using `skip(...)` matches upstream's new debug logging.

### compaction/index.js, `breakerCoolingDown` in `onBeforeAgentStart`
- Upstream: added `if (!laneOwnsCompaction) replaceRewrittenWarmJob(ctx);` after the line.
- Gateway: also cools down when compaction is disabled or the summary model is parked (`settings.enabled === false || summaryIsUnavailable(ctx)`).
- Resolution: the gateway expression, followed by upstream's `replaceRewrittenWarmJob` call.

## Meaning fixes in cleanly merged code

### agent-session.js, applied held switch and live retries
- 5.1.51 gateway hunk: when a held switch was applied, it copied the 5.1.51 `setModel` block (`_probeBackScheduler.cancel`, `clearForManualModelChange`, and `abortRetry()` when a fallback was active).
- Upstream 5.1.79: `setModel` no longer aborts a live retry. It cancels probe-back, clears the fallback window, and after the switch calls `_handOffRetryToManualModel()`, so a live retry loop continues at once on the picked model with a fresh budget (senpi#6893).
- Resolution: the held-switch path follows the new `setModel` rule. It cancels probe-back and clears the fallback window, records the previous model, and after a successful `_switchActiveModel` calls `_handOffRetryToManualModel()` when the model really changed. The `abortRetry()` call is gone.
- Why: the gateway hunk existed to make an applied held switch behave like a manual model change. Keeping the 5.1.51 abort would contradict upstream's manual-change behavior.

### Identifiers checked as present with the same meaning in 5.1.79
- agent-session.js: `estimateMessagesTokens` (module function), `_resolveCompactionModel(sessionModel, inputTokens)` (the `admit` closure uses its `inputTokens`), `_modelRuntime.couldRotateCredentials` (still a method, used by `stream`), `_userAbortGeneration`, `_probeBackScheduler`, `clearForManualModelChange`, `_pendingSwitchTokenScale`, `_handOffRetryToManualModel`, `modelsAreEqual` (imported), the `_executeCompaction` rejection result `{ accepted, rejectionCause, aborted, failure }`, `controller` in `_runPrePromptCompaction`, `applyResumeSlice` (the only other caller passes no origin and keeps the old metadata).
- compaction/index.js: `endCompactionFeedback` (imported), `invalidateSpeculativeCompaction`, `getSummarizationTools`, `pendingPromptTokens` in `onBeforeAgentStart`, `ctx.applyCompaction`, `ctx.getMessageRevision` and `ctx.getCompactionModel` (runner context), `projectModelUsabilityBudget` output field `safetyMarginTokens`, and `planResumeSlice({ entries, projection, tokenScale = 1 })` returning `{ summary, firstKeptEntryId, tokensBefore, ... }`. The literal `senpi.compaction.resume-slice.v1` still equals `RESUME_SLICE_SCHEMA`.
- compaction/speculative.js: `usageLimitResetMs` (`credential-pool/reset-time.js`), and `SummaryRequestError` still sets `this.failure.kind`.
- context-reduction-lifecycle.js: `buildSessionContext` and `getSessionContextEntryId` are still exported by `session-manager.js`.
- speculative-summary.js: the `onResponse` stream option is still in pi-ai `StreamOptions`.
- runner.js and types.d.ts: `getModelSwitchState` is added beside `getModel`. `CompactionFailure` and `ExtensionContext` keep their 5.1.51 shape around the added fields.

## Absorbed hunks
None. Upstream 5.1.79 has no summary-availability parking, no `account_blocked` failure kind, no structured failure diagnostics, and no fit-first held switch.

## Moved code
None. Every gateway hunk still applies to the same file.
