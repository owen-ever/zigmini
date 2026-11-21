# Patch 12 compaction-original: port decisions (OMO 5.1.51 -> 5.1.79)

Output: `host/omo-check/patches/omo-5.1.79-compaction-original.patch`, 25 files, the same file set as the 5.1.51 patch. No file was added and no code moved to another file. No hunk was absorbed. 5.1.79 still has the old model-written `<task-intent>` handling, and it has no original-input receipts, protected-original region, repeat-failure stop or storage check.

Paths below are relative to `@code-yeongyu/senpi/dist/`.

## Conflict blocks

### core/agent-session.d.ts (1 block)
- Upstream: added `private readonly _queuedInputDispositions`.
- Gateway: adds `private readonly _heldOriginalInputs`.
- Resolution: keep both fields.

### core/agent-session.js (13 blocks)
1. Import from `resume-slice.js`. Upstream added `chargeContextTokens` and `contextTokenParts`. The gateway adds `protectResumeSlicePlan`. Resolution: one import with all names.
2. Constructor. Upstream added `_queuedInputDispositions`. The gateway adds the `_originalInputs` and `_heldOriginalInputs` WeakMaps. Resolution: keep both.
3. Custom message persistence at `message_end`. Upstream replaced `this._lifecycleBinding.consumedEntry(event.message)` with a local `consumedEntry` and moved the fifth argument of `appendCustomMessageEntry` into an options object `{ recoveryOwner }`. The gateway passed the held-delivery receipts as a fifth positional argument. Resolution: keep `consumedEntry` and pass `{ recoveryOwner: recoveryCarrier(event), originalInputs: this.heldOriginalInputsOf(event.message) }`. The receipts move into the new options object (see session-manager below).
4. User/assistant message persistence (`appendOwnedMessage` options). Upstream added `recoveryOwner` and `bridgedCalls`. The gateway adds `originalInput`. Resolution: keep all three options.
5. `prompt()` start. Upstream added `_refuseStaleNamedTurn(...)` (senpi#5776). The gateway adds `options = withCapturedOriginalInput(options)`. Resolution: upstream refusal first, then the capture. Both only throw and have no side effect, so they still run before any admission effect.
6. Prompt user message. Upstream added `markInputTurnOrigin(...)`. The gateway records the receipt in `_originalInputs`. Resolution: keep both, upstream line first.
7. and 8. `steer()` and `followUp()`. Same as block 5. Resolution: upstream refusal, then the capture.
9. `_enqueuePreparedInput`. Upstream added turn-origin marks and `_queuedInputDispositions.track`. The gateway records the queued receipt in `_originalInputs`. Resolution: keep both.
10. `sendCustomMessage` delivery copy. Upstream added `copyInputTurnMark(message, deliveryMessage)`. The gateway adds `_carryHeldReceipts(message, deliveryMessage)`. Resolution: keep both. Both copy side data from the original object to the copy.
11. Custom app message copy. Upstream added `copyInputTurnMark` and the delegated mark (senpi#6342). The gateway adds `_carryHeldReceipts(message, appMessage)`. Resolution: keep both, with the gateway line after the upstream marks.
12. `_reduceForSwitchTarget`. Upstream added the `tokenScale` charge (`return charged(...)`, `planResumeSlice({ ..., tokenScale })`, senpi#3447). The gateway replaces the plain plan with `_planProtectedResumeSlice(projection)`. Resolution: keep `return charged(projection.liveContextTokens)` and call `this._planProtectedResumeSlice(projection, tokenScale)`.
13. Pending model switch slice. Same upstream `tokenScale` change. Resolution: `this._planProtectedResumeSlice(projection, tokenScale)`.

Meaning fix tied to blocks 12 and 13: `_planProtectedResumeSlice(projection, tokenScale)` now passes `tokenScale` to `planResumeSlice`. Without it, the protected slice would be planned at scale 1 while upstream plans and charges at the reported scale, and the slice could fail to fit.

### core/extensions/builtin/compaction/index.js (2 blocks)
1. Import from `speculative.js`. Upstream added `isRetryableSummaryAttempt`. The gateway adds `selectSummaryModel`, `noteSummaryRepeatFailure`, `summaryRepeatFailure`, `clearSummaryRepeatFailure` and a new import from `deterministic-fallback.js`. Resolution: one `speculative.js` import with all names, plus the gateway's `deterministic-fallback.js` import.
2. Constants. Upstream added `MAX_WARM_REGENERATIONS`. The gateway adds `MODEL_SUMMARY_SCHEMAS`. Resolution: keep both.

### core/extensions/builtin/compaction/log.d.ts (1 block)
- Upstream: added `speculative_reused`, `speculative_regenerated` and `idle_apply_skipped` to `CompactionLoggerEvent`.
- Gateway: adds `fallback_applied` and `summary_skipped_repeat_failure`.
- Resolution: the upstream union plus the two gateway events.

### core/extensions/builtin/compaction/resume-slice.d.ts (2 blocks)
1. `ResumeSliceInput`. Upstream added `tokenScale`. The gateway adds `protection`. Resolution: keep both fields.
2. `planResumeSlice` declaration. Upstream added `tokenScale` to the destructured parameters. The gateway adds `protection` and declares `protectResumeSlicePlan`. Resolution: `{ entries, projection, tokenScale, protection }` plus the gateway declaration.

### core/extensions/builtin/compaction/resume-slice.js (3 blocks)
Upstream restructured `planResumeSlice`. It now has a `tokenScale` parameter, an inner `planAt(firstKeptIndex)` that returns `undefined` when the cut does not fit (it used to `continue` the loop), and a binary-search fallback `planAtEarliestFittingUserTurn` (senpi#3447). The gateway records each returned plan in `PLAN_INPUTS`, so that `protectResumeSlicePlan` can plan it again with protection.
1. Signature. Resolution: `planResumeSlice({ entries, projection, tokenScale = 1, protection, })`.
2. and 3. Plan creation. Resolution: inside `planAt`, keep upstream `return undefined` for a cut that does not fit. Build `const plan = {...}`, record `PLAN_INPUTS.set(plan, { entries: entryList, projection, tokenScale, protection })` and return it. Keep the upstream halving loop and `planAtEarliestFittingUserTurn` unchanged. Every plan the function can return comes from `planAt`, so both upstream routes register their plans. Without this, `applyResumeSlice` would throw `resume_slice_plan_unknown` for a plan from the binary-search route.

Meaning fix: `protectResumeSlicePlan` plans again with `tokenScale: input.tokenScale`, so the protected re-plan uses the same scale as the plan it replaces. The `sdk.js` restore admission calls `planResumeSlice` without `tokenScale` (default 1), as before.

### core/lifecycle-delivery.js (1 block)
- Upstream: `appendCustomMessageEntry(..., message.details, { recoveryOwner: recoveryCarrier(message) })`.
- Gateway: a fifth positional argument `session.heldOriginalInputsOf(message)`.
- Resolution: `{ recoveryOwner: recoveryCarrier(message), originalInputs: session.heldOriginalInputsOf(message) }`, which matches the new options form.

### core/session-manager.d.ts (2 blocks)
1. `appendOwnedMessage` options. Upstream added `recoveryOwner` and `bridgedCalls`. The gateway adds `originalInput`. Resolution: keep all three.
2. `appendCustomMessageEntry`. Upstream changed the fifth parameter to `options?: { recoveryOwner? }`. The gateway added a fifth positional `originalInputs`. Resolution: `options?: { recoveryOwner?; originalInputs? }`. A positional sixth argument would also work, but the options object is the 5.1.79 contract, and both callers (agent-session, lifecycle-delivery) already build that object.

### core/session-manager.js (4 blocks)
1. and 2. `appendOwnedMessage` / `_appendMessage`. Upstream added the `recoveryOwner` and `bridgedCalls` parameters and a new `persistedEntry(entry)` method between the two. The gateway adds an `originalInput` parameter. Resolution: keep `persistedEntry`. `_appendMessage(message, owned, inputSource, recoveryOwner, bridgedCalls, originalInput)` takes the receipt last. `appendOwnedMessage` passes `options?.originalInput`. `appendMessage` (`_appendMessage(message, false)`) is unchanged.
3. `appendCompaction` storage check. Upstream now passes a transcript flow to `_appendEntry(entry, undefined, undefined, () => compactionFlow(...))`. The gateway runs `verify(entry, this._persistedTailEntry())` after the append. On failure it moves the leaf back to the parent, marks the compaction inactive, appends a `senpi_compaction_storage_rejected` marker and throws. Resolution: keep the upstream `_appendEntry` call with its flow, then the gateway check. Two meaning fixes:
   - Transcript journal. 5.1.79 added a transcript journal (`transcriptJournal`) that records every leaf move. `branch()` and `resetLeaf()` record `{ kind: "leaf", leafId, ...this._branchFlow(from) }`. The gateway rollback set `this.leafId` directly. That would leave a journal consumer at the rejected compaction, followed by a marker whose parent is a different leaf. The rollback now records the same `leaf` event as `branch()`. It takes the projection before the move (`leafFrom`), and the journal event is written before the marker entry is appended.
   - Durable store. 5.1.79 added the durable store binding (S20b). The store takes each entry first and the session file is only its projection. When the projection is stale, `_persist` returns without writing the file, so the re-read file tail would be an older line. The id check would then reject every valid protected compaction. `_persistedTailEntry()` now returns `null` when `this.durable?.projectionStale()` is true, which is the same as "not on disk", so only the in-memory entry is checked. The store line is `_transcriptEntryBytes(entry)`, the same serialization `protectedCompactionError` already round-trips before storage. When the store is not bound, or its projection is current, the file is written synchronously by `appendFileSync` as in 5.1.51, and the tail is read as before.
4. `appendCustomMessageEntry`. Upstream added the `options` parameter and `_appendEntry(entry, undefined, options?.recoveryOwner)`. The gateway added `originalInputs`. Resolution: keep the upstream signature and read the receipts from `options?.originalInputs`. The plain-copy behavior is unchanged.

### modes/rpc/rpc-input-validation.js (1 block)
- Upstream: added the check "prompt/steer/follow_up message must be a string".
- Gateway: refuses `append_session_entry` that carries `originalInput`, `originalInputs`, `data.originalInput` or `details.protectedOriginal`.
- Resolution: keep both checks, upstream first.

### modes/rpc/rpc-session-command-types.d.ts (3 blocks)
- Upstream: added `chainCount` to prompt, steer and follow_up.
- Gateway: adds `originalInput` to the same three commands.
- Resolution: keep both fields in each command.

### modes/rpc/rpc-session-state.js (1 block)
- Upstream: added the `permissionModeOf` import.
- Gateway: adds the `ORIGINAL_INPUT_PROTECTION_VERSION` import.
- Resolution: keep both imports. The `originalInputProtectionVersion` field in `get_state` merged clean.

## Clean files checked for meaning

- `core/extensions/builtin/compaction/task-intent.js` and `.d.ts`, `prompts.js`, `deterministic-fallback.d.ts`, `client-message-identity.d.ts`: base identical in 5.1.79. The new imports `HELD_INPUT_ENTRY` (`core/held-inputs.js`, "held-input") and `STOP_RESUME_CUSTOM_TYPE` (`core/stop-resume-directive.js`, "session-resumed") still exist with the same meaning.
- `deterministic-fallback.js`: upstream changed only `withoutOpaqueSignatures` in retained-message serialization. `createRequiredCompactionFallback` still takes the same metadata object and diagnostics, and `capUtf8Bytes` still exists.
- `speculative.js` and `.d.ts`: `resolveEffectiveReserveTokens` is still exported by `policy.js`, and `LOCAL_BUDGET` still exists. After the change, no reference to `resolveInheritedTaskIntent`, `taskIntentSummary` or `taskIntentMetadata` remains. `selectSummaryModel` still has the same shape.
- `index.js` (clean hunks): the new upstream warm regeneration (`regenerateWarmCandidate`, senpi#5481) starts jobs only through `startSpeculativeCompaction`, so the gateway's repeat-failure skip covers it too. `launchSpeculativeJob` has the one caller where the gateway's failure note sits. The new `systemPromptStablePrefix` snapshot field does not affect the gateway code.
- `session-manager.js` (clean hunks): `inactiveCompactionIds` is recomputed in `_adoptFileEntries` and `_loadEntries` and cleared in `_resetToNewSession`, as in 5.1.51. `contextEntriesOfPath`, `buildSessionPath`, `_extendPath`, `_fromCompactView`, `_materializeEntries` and `planLoadedTail` all exist with the same roles. The `fs` imports (`statSync`, `openSync`, `readSync`, `closeSync`) are present.
- `agent-session.js` (clean hunks): `ModelUsabilityBudgetError`, `resolveEffectiveReserveTokens`, `_getCompactionSettings`, `_activeCompactionModel`, `_rejectCompaction(request, requestId, operationId, rejectionCause, aborted, extensionReason, failure)`, `_preparedHeldText`, `_holdPreparedInput` and `startRunResumeTurn`'s `send` all keep the same meaning. The new upstream `_promptHeldQueuedInput` sends queued input through `prompt()` with the options spread, so the receipt goes along, and capturing an already frozen receipt again is harmless. `_applyBoundaryDrafts`' `appendCompaction` call exists in 5.1.51 too and stays without a storage check, as before.
- `modes/rpc/client-input-handler.js`: in 5.1.79 the prompt route and the steer/follow_up route (including `whenIdle: "start"`) are still the only entries for those commands, and both carry `originalInput`. The new `connection-handler.js` routes that pass `expectedLeafId` are tree and edit commands, not prompt commands.
- RPC schema: 5.1.79 added TypeBox record schemas (`modes/rpc/method-classes-schema-session.js`). They list neither `originalInput` nor `clientInputId`. `Type.Object` there allows additional properties (the module comment says unknown additive fields are allowed), so the field is accepted without a schema change.
- `client-admission-record.js`, `client-admissions.js`, `rpc-session-state-types.d.ts`: merged clean with no changed dependency.

## Absorbed hunks
None.

## Moved code
None. Upstream moved no patched code into another file.
