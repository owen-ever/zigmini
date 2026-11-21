# provider-port: OMO 5.1.51 -> 5.1.79 port decisions

Output: `host/omo-check/patches/omo-5.1.79-provider-port.patch` (14 files, same file set as the 5.1.51 patch). `bun port.ts emit 3` printed `"ok": true` and the round trip matched every resolved file.

Merge result: 5 files had conflicts (7 blocks), 7 files merged cleanly, 2 files (`refusal.js`, `tps.js`) are byte-identical upstream. Paths below are relative to `node_modules`; `senpi/` means `@code-yeongyu/senpi/dist/`.

## Conflict blocks

### senpi/core/credential-accounts.js (1 block)
- Upstream: `getCredentialAccounts` takes a new `activeName` argument. For `chatgpt-subscription` it marks the account a request actually used with `active: true`.
- Gateway: runs `await storage.list()` first, so the shared auth file metadata (`~/.omo/agent/auth.json`) is refreshed before the accounts are summarized. Keys are not resolved and runtime overrides are not applied.
- Resolution: keep the upstream signature and the `active` mapping, and put `await storage.list()` first.
- Why: the two changes are independent. `AuthStorage.list()` still exists in 5.1.79 (`auth-storage.js`, `async list(options)`).

### senpi/core/extensions/builtin/anthropic-subscription/auth-lane.d.ts (1 block)
- Upstream: renamed the `buildOptions` lane parameter type from `AnthropicSubscriptionTokenInjection` to `AnthropicSubscriptionAuthLane`.
- Gateway: lets `buildOptions` return `Options | Promise<Options>` so the provider `onPayload` hook can run asynchronously.
- Resolution: `buildOptions: (lane: AnthropicSubscriptionAuthLane) => Options | Promise<Options>;`
- Why: keeps the upstream type and the gateway's widened return type.

### senpi/core/extensions/builtin/anthropic-subscription/auth-lane.js (2 blocks plus 1 meaning fix)
- Upstream: added a local wrapper `buildOptions(lane)` inside `queryWithAuthLane`. It calls `input.buildOptions(lane)` and then, in the standard-window retry, removes the `[1m]` suffix and sets `CLAUDE_CODE_MAX_CONTEXT_TOKENS` / `CLAUDE_CODE_MAX_OUTPUT_TOKENS`. The two call sites (ambient attempt and pooled `runAttempt`) now call the wrapper. `runAttempt` also tracks `retryAccountName` and uses `laneFor(pool, slot)` instead of `pool.lane`.
- Gateway: awaited `input.buildOptions(...)` at both call sites.
- Resolution: make the upstream wrapper `async` and `await input.buildOptions(lane)` inside it (meaning fix, not a conflict block: the merge left the wrapper's synchronous call clean, and it would have passed a Promise to the `[1m]` edit). Both call sites become `await buildOptions(...)`, with upstream's `retryAccountName` and `laneFor` code kept.
- Why: the stream builder is async with the gateway patch, so every caller of it must await it. Other callers are not affected: `session-stream.js` only passes `buildOptions` on to `queryWithAuthLane`, and `claude-cli-connection-test.js` passes a synchronous builder, which `await` handles.

### senpi/core/extensions/builtin/anthropic-subscription/cold-seed-images.js (2 blocks plus 1 added branch)
- Upstream (#5275, prompt cache stability): history image text no longer depends on whether a later assistant message answered it. Every tool image in the history is now always the `toolImage` note, and a tool image of the turn in progress is also sent in `currentTurn` after the cache breakpoint. The `answered` text was removed. Duplicate detection now comes first, and user uploads are replayed in place under one label in every state.
- Gateway (bug 150, image replay): an answered user upload is replaced by the one-line `userAnswered` note instead of being re-sent. Claude Code saved every replayed upload as a new `images/N.png`, and the model read it as a new attachment. Uploads of the turn in progress are still sent.
- Resolution:
  - Text table: add `userAnswered`. Do not restore `answered`, because upstream no longer uses it (no reference in 5.1.79).
  - Branch order: keep upstream `unreadable`, then `duplicate`, then the upstream tool branch. Before the upload `capped` / replay branches, add `else if (occurrence.answered)` -> `userAnswered`.
  - `isAnsweredToolImage` returns `occurrence.answered` (this merged cleanly). Answered uploads then take no replay slot and no drop-step entry in `selectUserFirstThenMostRecent`, which matches 5.1.51-zgw.
- Why: answered tool images are covered by upstream's `toolImage` note, so that part of the gateway hunk is absorbed (see below). Answered user uploads are still re-sent as bytes upstream, so the gateway branch is still needed.
- Known trade-off: the upload's history entry changes from image bytes to the note once its turn is answered, so that part of the prompt cache prefix changes one time per answered upload. 5.1.51-zgw had the same cost. The gateway behavior wins because the bug it fixes affects correctness. The upstream doc comment on `replayHistoryImages` ("A user upload is replayed in place ... in every state") is not edited; the patched `isAnsweredToolImage` comment says what changed.

### senpi/core/extensions/builtin/anthropic-subscription/errors.js (1 block)
- Upstream: `classifySdkError(error, askedLegacyLongContext = false)` passes the flag to `classifyErrorKind` (senpi#4065 long-context refusal).
- Gateway: a Claude SDK refusal (found directly or through `.original`) is classified as `OTHER_ERROR` first, so a refusal never counts as a rate limit or auth failure and never fails over.
- Resolution: keep the upstream signature and flag, and put the refusal check first.
- Why: independent. `OTHER_ERROR` and the clean-merged `import { isClaudeSdkRefusal } from "./refusal.js"` exist in the resolved file.

## Meaning fixes in clean files

### senpi/core/auth-storage.js
- Upstream: added `adoptReadState(data)`. It runs when the file revision equals the shared read state (`return this.adoptReadState(this.readState.data)`) and after a shared reload. Its first line is `this.data = data;`.
- Gateway: `data` is a getter/setter over `this.readState.data`, so synchronous extension reads and async runtime reads share one snapshot. The setter also clears `readState.revision`, because a direct write makes the stored revision stale.
- Problem with the clean merge: `adoptReadState` would call the setter and clear the revision on every unchanged-revision read. The next read could then never skip the re-read.
- Resolution: remove `this.data = data;` from `adoptReadState`, as the 5.1.51 patch did in the constructor and `updateReadState`. Every caller passes data that is already `readState.data` (the same-revision path passes it directly; the reload path returns what `updateReadState` stored), so the getter already returns it.

### Checked and unchanged
- `stream.js`: `buildOptions` becomes async and calls `options?.onPayload?.(queryOptions, model)`. On error, `getClaudeSdkRefusal(error)` sets `output.stopDetails` to `refusal`. 5.1.79 still has `refusalError`, the same `buildOptions` call sites (resident and one-shot both go through `queryWithAuthLane`), and no upstream `onPayload` or `stopDetails` handling in anthropic-subscription.
- `refusal.js` (identical upstream): `getClaudeSdkRefusal` follows `.original` chains; `isClaudeSdkRefusal` uses it.
- `tps.js` (identical upstream): `zgw.turn_started` / `zgw.turn_stats`. `pi.rpc.emit(name, data)` exists (`core/extensions/types.d.ts`); `AgentEndEvent` still has `aborted`, `willRetry`, `abortSource`; `isAssistantMessage` and `MIN_GENERATION_MS` are still local to the file.
- `model-runtime.js`: `withPayloadRequestMetadata` adds `streamKind: options.streamKind`. 5.1.79 still sets `options.streamKind` (for example `anthropic-subscription/index.js` and `stream.js` read `options?.streamKind === "main"`).
- `pi-ai/dist/types.d.ts`: `ProviderRequestMetadata.streamKind?` and `UserMessage.clientInputId?`. Neither was added upstream.
- `pi-agent-core/dist/agent.js` / `agent.d.ts`: `continueQueuedInput`. `steeringQueue`, `followUpQueue`, `PendingMessageQueue.messages` / `hasItems()`, and `runQueuedMessages(queue, { skipInitialSteeringPoll, initialRequestTimeoutMs, initialRequestStreamStartTimeoutMs })` are unchanged in 5.1.79. `runQueuedMessages` is the same code as in 5.1.51-zgw.
- `omo-ai/bin/lib/package-paths.js`: the launcher still always uses the unbundled `dist/cli.js`. 5.1.79 still has `bundlePath` / `unbundledPath`.

## Absorbed hunks
- cold-seed-images.js, answered tool image text: the 5.1.51 gateway hunk sent `coldSeedImageText.answered(origin)` for an answered tool image. Upstream 5.1.79 always gives a history tool image the `toolImage` note (`else if (origin.kind === "tool") { replacement = [{ type: "text", text: coldSeedImageText.toolImage(origin) }]; ...`) and re-sends bytes only for the turn in progress, in `currentTurn`. The tool half of the hunk is dropped and upstream is kept. The user-upload half is still ported.
- No other hunk is absorbed.

## Moved code
- None. Every hunk stays in the same file. The new upstream `buildOptions` wrapper in auth-lane.js lives in the same file and got the gateway `await`.
