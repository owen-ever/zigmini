# rpc-port: port decisions, OMO 5.1.51 -> 5.1.79

Output: `host/omo-check/patches/omo-5.1.79-rpc-port.patch` (27 files; 26 from the 5.1.51 patch plus one moved-code file).
Paths below are relative to `@code-yeongyu/senpi/dist/`.
"Upstream" means the change from 5.1.51 to 5.1.79. "Gateway" means the 5.1.51 rpc-port patch.

## Conflict blocks

### core/extensions/builtin/ask-user/tool.js: tool description (1 block)
- Upstream: the waiting-question text now says the 30 minute idle timeout is restarted by user activity, up to a 2-hour cap. It also adds the sentence "When the user's instructions ... say not to ask, or not to ask with choices, do not call it: take the safe default, keep working, and say what you chose."
- Gateway: a waiting question is a required confirmation with no timeout. Never proceed past it on your own judgment. Only a non-waiting question has the 30 minute timeout.
- Resolution: keep the gateway text. Add the new upstream sentence after "ask those directly in your message.". Move the upstream activity/2-hour-cap clause to the non-waiting case.
- Why: required questions still have an infinite timeout (the gateway schema.js and pending.js hunks), so the upstream clause is only true for non-waiting questions. The new upstream sentence does not conflict with the gateway behavior.

### core/extensions/builtin/permission-system/events.d.ts (1 block)
- Upstream: adds `emitRuleIdentityUnavailable` and `emitResolverState` to `PermissionEventEmitter`.
- Gateway: `emitReplied` takes an optional `evidence` (`correlationId`, `source`, `choice`).
- Resolution: the gateway `emitReplied` signature plus both new upstream methods.

### core/extensions/builtin/permission-system/service.js (3 blocks)
- Upstream: the pending-request bookkeeping (`pending`, `pendingOptions`, `reply`, `rejectPendingInSession`, `resolveCoveredPendingInSession`) moved into the new class `PendingRequests` in `pending-requests.js`. `service.reply()` now delegates to it inside a `replyScope` try/finally. The no-ask path also calls `this.requestIdentities.delete(info.id)`.
- Gateway: every `emitReplied` call carries evidence: "policy" for an allow without asking, "user"/"system" for a reply (decided by `input.choice`), "cascade" for the session cascades.
- Resolution: block 1 keeps `requestIdentities.delete` and adds the gateway "policy" evidence. Blocks 2 and 3 take the upstream code unchanged (the delegation, and the removed methods).
- Why: the code that blocks 2 and 3 changed now lives in another file (see Moved code).

### modes/rpc/client-input-handler.js (1 block)
- Upstream: `handleClientInput` first admits the thread chain count (`admitInputChain`), and can refuse the input.
- Gateway: the first statement normalizes the command with `clientMessageIdentity(command)`, so `clientInputId` also fills `clientMessageId`.
- Resolution: the gateway line first, then the upstream chain admission.
- Why: all later uses (admission, prompt options, events) read the normalized identity. `clientMessageIdentity` is already imported in 5.1.79. The chain admission reads only `chainCount`, so the order has no effect on it.

### modes/rpc/connection-handler.js (2 blocks)
- Upstream: the UI context adds `capabilities: { secretInput: true }`. `confirm` now spreads `dialogCall(opts)`. `input` sends `opts.secret` requests to `secretInputs.input`.
- Gateway: `question` also uses the question bridge when a live connection of the session has the question capability (`clientInfo.sessionHasCapability`, bug 151). `select` sends `nativePermission`. `input` sends `required`.
- Resolution: the upstream `capabilities`, `confirm` and secret-input branch, plus the gateway question condition. Add `nativePermission` to `select` and `required` to the non-secret `input` dialog.
- Why: the permission feedback input that sets `required: false` is not secret, so it reaches the dialog branch. `options.clientInfo` is still the handler option in 5.1.79.

### modes/rpc/rpc-question-types.d.ts (2 blocks)
- Upstream: `select` gets `remoteOrigin`. `input` gets `remoteOrigin`, `secret` and `deadlineAtMs`.
- Gateway: `select` gets `nativePermission`. `input` gets `required`.
- Resolution: keep all fields from both sides.

### modes/rpc/rpc-session-command-types.d.ts (1 block, end of file)
- Upstream: adds `SESSION_MODEL_SCOPE_CAPABILITY`.
- Gateway: only the newline at the end of the file.
- Resolution: the upstream content. The gateway hunks for `clientInputId` and `resume_queued_input` merged cleanly.

### modes/rpc/rpc-session-state-types.d.ts (1 block)
- Upstream: `lifecycle` is now typed `RpcSessionLifecycle`.
- Gateway: adds `clientInputIdentity`, `atomicQueuedResume` and `queueEpoch`.
- Resolution: the upstream type plus the three gateway fields.

### modes/rpc/rpc-session-state.js (1 block)
- Upstream: `lifecycle: observeLifecycle(session.lifecycle)`.
- Gateway: adds `clientInputIdentity: true`, `atomicQueuedResume: true`, `queueEpoch: session.queueEpoch`.
- Resolution: the upstream lifecycle line plus the three gateway fields.

### modes/rpc/session-router-close.js (1 block, plus a meaning fix)
- Upstream: the import of `clearHandoverParkedSession` is gone. Also new (senpi#6190): `dispose()` now calls `abortForHostShutdownWithin()`, which aborts the running turn, before `finalizeClose()`. In 5.1.51 the turn was aborted later, when `finalizeClose` disposed the binding.
- Gateway (bug 69): the module flag `hostStopping` and `markHostStopping()`. When the host is stopping, `finalizeClose` records `ask-user:interrupted` and detaches each live required question before the session is aborted.
- Resolution: put the gateway import and flag at the top, without the removed import. Put the interrupt in a helper, `interruptForHostStop(host, sessionId)`. Call it in `finalizeClose` (as before) and also in `dispose()`, before `abortForHostShutdownWithin()`. A per-session set makes the helper record only once.
- Why (meaning fix): with only the old hook, the new upstream abort runs first. It cancels the question as `turn_abort` and settles it, so the next start does not ask it again. That is the bug 69 failure. Running the helper first restores the 5.1.51 order: record, then detach, then abort. `detach()` does not unregister the question, so a second call would record a second marker. The set prevents this. `host.registry.peek`, `runtime.session.sessionManager`, `appendCustomEntry`, `getSessionId` and the registry entry's `detach()` all exist in 5.1.79.

### modes/rpc/session-router-open.js (1 block)
- Upstream: the open reply moved to `replyOpen()` in `session-router-open-result.js`. `syncRetainedRecord()` runs after a successful open, then the `accept` early return.
- Gateway: after an owner-less reopen of a retained session (`releaseUnowned`, set by `reopenParked`), release that phantom attachment as a detach with `tryClaimClose(..., { detach: true })`.
- Resolution: the gateway release just before the upstream `syncRetainedRecord`, `accept` return and `replyOpen`.
- Why: 5.1.79 still counts one attachment for every non-speculative open (`session-registry-opening.js`: `attachments: options?.speculative ? 0 : 1`). `ownOpen()` records no owner for an owner-less open. `beginSessionClose` (`session-teardown.js`) handles `detach` exactly as in 5.1.51. `tryClaimClose` is still exported from `session-router-close.js`. The release does not change the retained record, so the order before `syncRetainedRecord` is safe.

## Meaning checks on clean merges

- `clientInputId`, `resume_queued_input`, `queueEpoch`, `resumeQueuedInput`, `nativePermission`, `correlationId`, `sessionHasCapability`, `releaseUnowned`, `markHostStopping`, `ask-user:interrupted` and `settlesDurably` do not exist anywhere in 5.1.79. Upstream absorbed none of them.
- `session.queueEpoch` and `session.resumeQueuedInput()` are not upstream code. Patch 2 (compaction-port, `core/agent-session.js`) supplies them, as it did in 5.1.51.
- 5.1.79 adds inbound schemas (`method-classes-schema*.js`). Their header says nothing runs that validator yet and unknown fields stay accepted. `rpcCommandShapeError` still only requires a JSON object. So `clientInputId` on prompts and the `resume_queued_input` command still reach the handler.
- `sessionAdvertises()` uses `host.sessionsByConnection`, `host.releasedConnections`, `host.pendingCapabilities` and `host.writer.hasRegisteredConnectionCapabilities`. All four exist in the 5.1.79 module files (`session-router-context.js`, `session-event-writer-connections.js`).
- ask-user: `pending.js` (no hard cap when the idle timeout is infinite), `schema.js` (infinite timeout for waiting questions), `tool.js` (`|| resuming` settlement, infinite hard deadline), `resume.js` and `connection-question-bridge.js` (no `setTimeout(Infinity)`) merged onto unchanged or compatible code. 5.1.79 `resume.js` still imports `getPendingQuestions`.
- permission-system: `index.js` still builds the request object with `correlationId` and passes it to both `service.ask()` and `showPermissionPrompt()`. `service.ask()` spreads the request into `info`, so `info.correlationId` reaches every evidence call. `internal-tools.js` is unchanged upstream.

## Moved code

- `core/extensions/builtin/permission-system/pending-requests.js` (new in 5.1.79; copied from stock 5.1.79 into resolved/): it now holds the `reply`, `rejectPendingInSession` and `resolveCoveredPendingInSession` code from 5.1.51 `service.js`. The three gateway evidence changes are applied there ("user"/"system" with `choice`, then "cascade" for reject and "cascade" for always), with `this.deps.emitter` in place of `this.emitter`.

## Absorbed hunks

None.
