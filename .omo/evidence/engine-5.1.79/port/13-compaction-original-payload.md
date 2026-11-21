# Port decisions: compaction-original-payload (patch 13), OMO 5.1.51 -> 5.1.79

Output: `host/omo-check/patches/omo-5.1.79-compaction-original-payload.patch` (emit `ok: true`, round trip proven).
Paths below are relative to `@code-yeongyu/senpi/dist/core/`.

Merge status from `prepare 13`: 3 files had conflicts (4 blocks), 3 merged cleanly, and 2 were identical to base (the 5.1.79 input, which includes the earlier ported gateway patches, equals the 5.1.51 input).
The gateway lines in the new patch are the same as in the 5.1.51 patch, with one exception: the `createSessionTurnAttempt` call now passes upstream's new `servedLineage` argument.

## Conflict blocks

### 1. `extensions/builtin/anthropic-subscription/session-stream.js`, import block (top of file)
- Upstream: added `import { initializationOrAbort } from "./auth-attempt.js";`. A claude-cli account now checks its CLI initialization before the first prompt goes out (senpi#4436).
- Gateway patch: adds `import { assertProtectedOriginalPayload } from "../compaction/openai-remote-convert.js";`.
- Resolution: keep both imports.
- Why: the two imports are independent. Both modules export these names in 5.1.79: `auth-attempt.js` upstream, and `openai-remote-convert.js` from this patch.

### 2. `extensions/builtin/anthropic-subscription/session-stream.js`, end of `createResidentAttempt`
- Upstream: `createSessionTurnAttempt(..., staged, servedLineage)`. The new sixth argument is the binding the session held before this attempt. An unanswered attempt on another account uses it to keep the served lineage (senpi#4304).
- Gateway patch: stores the attempt in a variable. When a protected region is present, it wraps the attempt in `recordingDeliveredProtection`, which records the delivered digest for this lineage only after a successful turn.
- Resolution: `const attempt = createSessionTurnAttempt(entry, userMessage(blocks), hashes, input.streamOptions.signal, staged, servedLineage);`, then the gateway's conditional wrap.
- Why: this keeps the upstream argument and the gateway behavior. I checked the wrapper against 5.1.79 `session-turn-attempt.js`:
  - The attempt object is still `{ messages, discard }`, and `discard` is a closure, so `{ ...attempt, messages }` keeps it working.
  - `recordSyncedStream` still runs only on a successful turn, inside the `messages` generator and before the generator ends.
  - `recordSyncedStream` stores a new array, so the `sentHashesForEntry(entry) !== before` test still detects success.

### 3. `extensions/builtin/anthropic-subscription/stream.js`, the one-shot `queryWithAuthLane` call
- Upstream: added `onAttemptStart` to the call input. The `prompt` and `query` lines are unchanged.
- Gateway patch: replaces the deferred prompt stream with `prompt: ""` and a `query` wrapper. For each attempt, the wrapper builds the final deduped blocks, checks them with `protectedPromptBlocks(..., options?.protectedOriginal)`, and then calls the SDK query with `buildPromptStream(blocks)`.
- Resolution: keep the gateway `prompt`/`query` lines and the upstream `onAttemptStart` line.
- Why: in 5.1.79, `auth-attempt.js` `createAttemptMessages` still calls `input.query({ prompt: input.prompt, options: auth.options })`, so the wrapper still runs once per attempt, before the SDK query. `queryWithAuthLane` reads `input.prompt` nowhere else.
  The import line merged cleanly: `buildDeferredPromptStream` is replaced by `buildPromptStream`. In 5.1.79, `stream.js` used `buildDeferredPromptStream` only on this line, and `prompt-bridge.js` still exports `buildPromptStream`.

### 4. `sdk.js`, the session `streamFn` options passed to `modelRuntime.streamSimple`
- Upstream: added `...sessionAffinityStreamOptions(model, options, settingsManager.getPromptCacheSessionAffinity(), agentDir)` after `...options` (senpi#2553). It adds an affinity key and metadata for Anthropic Messages models.
- Gateway patch: adds `protectedOriginal` and an `onPayload` wrapper. The wrapper runs the caller's `onPayload` first, then checks the final payload with `assertProtectedOriginalPayload`. It skips the Claude SDK lane and `cursor-agent`.
- Resolution: keep the upstream spread, then add the gateway `protectedOriginal` and `onPayload` lines.
- Why: `sessionAffinityStreamOptions` returns only `sessionAffinityKey` and `metadata`, never `onPayload`, so the two do not overlap. The gateway wrapper still chains to `options?.onPayload`.

## Meaning checks on the clean files

- `session-stream.d.ts` (clean merge): upstream added input fields (`recheckedAccounts`, `onLongContextFallback`, `contextTokens`, `outputReserveTokens`, `onAttemptStart`). The gateway import and the `protectedPromptBlocks` declaration are unchanged and still valid.
- `session-stream.js`, the parts outside the conflicts:
  - `decideNativeContinuity`, the decision kinds `flatten`/`bootstrap`/`delta`/`reattach`/`fork` and the reason `tainted_compaction` still exist in 5.1.79 (`session-continuity.js`, `session-observability.d.ts`).
  - `entry.sdkSessionId` and `sentHashesForEntry` are unchanged.
  - Upstream's new `admitSettledTurn` wait and `verifyInitialization` check run before the gateway's delta and prompt checks. The cold seed is still built and checked before any prompt is pushed.
- `compaction/openai-remote.js` (clean merge): upstream changed `getApiKeyAndHeaders(model, { sessionId })` and added a SIWC fallback path inside the remote request. Neither touches the gateway hunks. These helpers still exist:
  - In `task-intent.js` after the ported patch 12 (that file is byte-identical between versions before patch 12): `ProtectedOriginalError`, `protectedOriginalFor`, `protectedSummary` and `retainedUserText`.
  - In `messages.js` (5.1.79): `COMPACTION_SUMMARY_PREFIX`.
- `compaction/rejected-recovery.js` (clean merge): upstream split the token estimate out of `wouldCompactionOverflow` into a new exported `projectCompactedContextTokens`. The gateway hunk (`remoteCheckpointInput(remote, compactionResult.details.protectedOriginal)`) now sits inside the new function, where `compactionResult` is still a parameter. The meaning is unchanged: the budget counts the replayed protected region.
- `compaction/openai-remote-convert.js` and `.d.ts` (identical to base): applied as before. `PROTECTED_ORIGINAL_OPEN`, `renderProtectedOriginal` and `stripProtectedOriginal` come from patch 12's `task-intent.js`. `COMPACTION_SUMMARY_PREFIX` and `COMPACTION_SUMMARY_SUFFIX` come from `messages.js`.
- `sdk.js`, other gateway lines: `extensions/builtin/anthropic-subscription/api-id.js` still exports `CLAUDE_SDK_OAUTH_API_ID`. `cursor-agent` is still the Cursor API id. `sessionManager.getBranch()` is in scope. `model-runtime.js` `streamSimple` passes the remaining options through (`...rest`), and `withPayloadRequestMetadata` keeps the `(payload, model, request)` hook form. So `protectedOriginal` still reaches the Anthropic subscription stream as `options.protectedOriginal` and, for the resident lane, as `input.streamOptions.protectedOriginal`.

## Absorbed hunks

None. 5.1.79 has no structural check of the final provider input.

## Moved code

None. Every function the patch changes is still in the same file. I checked other places that replay checkpoint input: `openai-remote-responses-v2.js` only builds `replacementInput: [compaction]` for a new result and does not replay checkpoints, the same as in 5.1.51.

## Notes for the later phase (not changed here)

- New upstream request path: `extensions/builtin/cache-keepalive/index.js` calls pi-ai `warmPromptCache` with the session messages and its own `onPayload`. It does not go through the session `streamFn` in `sdk.js`, so the protected-region check does not run on these warm requests.
  A warm request only writes the prompt cache and gives no answer to the model turn. I did not extend the patch to cover it. Decide whether the gateway contract ("nothing is sent without the region") must also cover cache-warm requests.
- The `bundle/chunks/*` copies (`session-worker.js`, `chunk-FRUDQUE5.js`) contain their own copies of this code. The 5.1.51 patch did not touch the bundles either, so this port keeps the same scope.
