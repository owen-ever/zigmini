# Compaction port review: OMO 5.1.48-zgw.3 to 5.1.51-zgw

Date: 2026-10-31. Method: static source review; no engine or provider execution.

## Verdict

**CONFIRMED:** The scoped gateway changes are retained. No complete gateway compaction behavior was newly absorbed by upstream 5.1.51. The port is **not a lossless union of upstream and gateway behavior**: conflict 1 intentionally removes upstream's new provider-failure deterministic fallback. That removal follows the stated gateway policy that a failed summary retains context. It does not require restoring the upstream catch branch. Evidence: `U/core/extensions/builtin/compaction/index.js:648-669`; `F/core/extensions/builtin/compaction/index.js:337-395`; `F/core/agent-session.js:8348-8358,8405-8453`.

**CONFIRMED:** The engine can still produce `RequiredCompactionError` after compaction fails. The gateway prevents that refusal from leaving the rejected input permanently open, and opens a fresh session after two distinct failed blocking compactions. Thus the gateway recovery mechanism replaces, rather than reproduces, upstream's automatic reduction mechanism. A claim that the engine itself can never encounter the upstream rejection condition would be false. Evidence: `F/core/agent-session.js:283-287,8528-8586`; `W/src/hub.ts:184-187,1496-1508,1917-1930,2216-2235`.

**GUESS:** End-to-end behavior with a real provider will follow these source paths. This review did not run a provider, fake-provider contract, gateway session, or UI. The source establishes the recovery wiring; this report is not a new runtime acceptance result.

## Source notation and comparison coverage

All file references below expand these roots. Each root uses the home abbreviation deliberately.

| Prefix | Root |
| --- | --- |
| `A/` | `~/Developer/zigmini-omo-check-3ca0f87f/port48/s0/@code-yeongyu/senpi/dist/` |
| `G/` | `~/Developer/zigmini-omo-check-3ca0f87f/port48/s5/@code-yeongyu/senpi/dist/` |
| `U/` | `~/Developer/zigmini-omo-check-3ca0f87f/port/s0/@code-yeongyu/senpi/dist/` |
| `F/` | `~/Developer/zigmini-omo-check-3ca0f87f/port/s6/@code-yeongyu/senpi/dist/` |
| `S/` | `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51/node_modules/@code-yeongyu/senpi/dist/` |
| `K/` | `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51-zgw/node_modules/@code-yeongyu/senpi/dist/` |
| `W/` | `~/Developer/zigmini-gateway-wt/engine-5151-3ca0f87f/` |

**CONFIRMED:** For each of the 27 manifest-selected files below, I compared `A -> U`, `A -> G`, and `U -> F`, then compared `G -> F` to identify upstream retention and new candidate changes. Five scoped files changed upstream: `agent-session.js`, `agent-session.d.ts`, builtin compaction `index.js`, `runner.js`, and `types.d.ts`. The other 22 have byte-identical upstream inputs. Evidence anchors for the changed upstream regions: `U/core/agent-session.js:610-617,702-711,1710-1754,3124-3135,3559-3582`; `U/core/agent-session.d.ts:12-15,373-379,1215-1223`; `U/core/extensions/builtin/compaction/index.js:648-669`; `U/core/extensions/runner.js:590-605`; `U/core/extensions/types.d.ts:59-65,2369-2378`.

**CONFIRMED:** Direct `cmp` checks found all 27 final-stage files byte-identical to their built-candidate counterparts. Twenty-two final-stage files are also byte-identical to the fully patched 5.1.48 files. The five exceptions are the session implementation/declaration, runner, extension declarations, and `speculative-summary.js`. The first four retain upstream additions; the last adds fresh request identity and caller-session affinity. Evidence: the per-file regions below, especially `F/core/agent-session.js:1720-1773`, `F/core/extensions/types.d.ts:61-73,2394-2399`, and `F/core/extensions/builtin/compaction/speculative-summary.js:125-136`. Candidate identity and patch order are recorded in `W/host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json:3-19`.

In the table, “absorbed” means newly implemented by the 5.1.48-to-5.1.51 upstream delta, not a partial foundation that already existed in stock 5.1.48. `PORTED` means retain the gateway delta; it does not mean that the entire upstream file should be replaced. Every row is a **CONFIRMED** source/diff finding.

## Per-file decisions

| File relative to senpi dist | Upstream changed? | Gateway behavior absorbed upstream? | Port verdict | Evidence and disposition |
| --- | --- | --- | --- | --- |
| `core/agent-session.js` | Yes | No | PORTED | **CONFIRMED:** Strict explicit model selection, same-provider auto selection, request-time auth, failure terminals, atomic fit checks, and pending-switch recovery remain. Upstream structured capture, run-end binding, and deadline-stop recording also remain. `F/core/agent-session.js:1035-1108,1720-1773,6922-6974,8200-8227,8348-8453`; `F/core/agent-session.js:619,709,3147-3149,3584-3597`. |
| `core/agent-session.d.ts` | Yes | No | PORTED | **CONFIRMED:** Gateway failure/blocking fields remain together with upstream `InternalAgentChannel`, structured-lane storage, and `subscribeStructured`. `F/core/agent-session.d.ts:35,196-201,288-292,385,668,1234`. |
| `core/compaction/compaction.js` | No | No | PORTED | **CONFIRMED:** The core summary dispatch retains the budget gate and auxiliary request kind; existing fresh request ID and affinity behavior are preserved. `A/core/compaction/compaction.js:637-644`; `F/core/compaction/compaction.js:637-650`. |
| `core/extensions/builtin/compaction/context-pipeline.js` | No | No | PORTED | **CONFIRMED:** It no longer silently reduces/prunes source history. It repairs/converts the outgoing context and marks a compaction requirement against the actual ceiling. `A/core/extensions/builtin/compaction/context-pipeline.js:9-62`; `F/core/extensions/builtin/compaction/context-pipeline.js:6-20`. |
| `core/extensions/builtin/compaction/context-reduction-handoff.js` | No | No | PORTED | **CONFIRMED:** Failed handoff aborts the current system turn instead of releasing the gate for an uncompactable request. `F/core/extensions/builtin/compaction/context-reduction-handoff.js:15-23`. |
| `core/extensions/builtin/compaction/context-reduction-lifecycle.js` | No | No | PORTED | **CONFIRMED:** New-turn handoff reset, projection/live separation, auto-OFF ceiling, unsummarizable-provider hard-limit reduction, and post-reduction fit checks remain. `F/core/extensions/builtin/compaction/context-reduction-lifecycle.js:47-50,68-82,99-145`. |
| `core/extensions/builtin/compaction/deterministic-fallback.js` | No | No | PORTED | **CONFIRMED:** Explicit refusal cannot authorize deterministic fallback. The helper's continued presence does not restore the removed core-route recovery call. `F/core/extensions/builtin/compaction/deterministic-fallback.js:120-126`; `F/core/extensions/builtin/compaction/index.js:337-395`. |
| `core/extensions/builtin/compaction/emergency-prune.js` | No | No | PORTED | **CONFIRMED:** Hard-limit emergency pruning signals the need for compaction without destructively rewriting messages. `F/core/extensions/builtin/compaction/emergency-prune.js:49-57`. |
| `core/extensions/builtin/compaction/extension-wiring.js` | No | No | PORTED | **CONFIRMED:** Non-applied extension compactions carry structured failure metadata; stale application remains distinguishable from provider failure. `F/core/extensions/builtin/compaction/extension-wiring.js:57-68`. |
| `core/extensions/builtin/compaction/index.js` | Yes | No; upstream recovery conflicts with gateway policy | PORTED | **CONFIRMED:** Final content equals `G`. Failed summary generation cancels with retained-context failure metadata; it does not enter upstream's new destructive fallback. Auto-OFF and previously parked summary providers instead use separately admitted deterministic checkpoints. Idle application is nonblocking. `U/core/extensions/builtin/compaction/index.js:648-669`; `F/core/extensions/builtin/compaction/index.js:123-142,192-211,246-281,337-395,479-516,590-621`. |
| `core/extensions/builtin/compaction/lane-policy.js` | No | No | PORTED | **CONFIRMED:** Only a syntactically explicit provider/model override bypasses SDK-native ownership; `"auto"` does not become an explicit override. `F/core/extensions/builtin/compaction/lane-policy.js:91-102`. |
| `core/extensions/builtin/compaction/openai-remote-convert.js` | No | No | PORTED | **CONFIRMED:** User entry identity accompanies converted source records, and replay of a remote checkpoint restores protected intent/source input. `F/core/extensions/builtin/compaction/openai-remote-convert.js:140-150,185-201`. |
| `core/extensions/builtin/compaction/openai-remote-responses-v2.js` | No | No | PORTED | **CONFIRMED:** Remote requests remain auxiliary with retries disabled, abnormal/refused terminals fail, observed model metadata survives, and transport failures carry structured diagnostics. `F/core/extensions/builtin/compaction/openai-remote-responses-v2.js:61-93,106-111,172-182`. |
| `core/extensions/builtin/compaction/openai-remote-schema.js` | No | No | PORTED | **CONFIRMED:** Parsed checkpoint details preserve `intentProtection`. `F/core/extensions/builtin/compaction/openai-remote-schema.js:49-55`. |
| `core/extensions/builtin/compaction/openai-remote-timeout.d.ts` | No | No | PORTED | **CONFIRMED:** The timeout next-step type retains `"stop"` alongside the existing alternatives. `F/core/extensions/builtin/compaction/openai-remote-timeout.d.ts:11-15`. |
| `core/extensions/builtin/compaction/openai-remote-timeout.js` | No | No | PORTED | **CONFIRMED:** The `"stop"` outcome states that previous context is retained. `F/core/extensions/builtin/compaction/openai-remote-timeout.js:40-46`. |
| `core/extensions/builtin/compaction/openai-remote.d.ts` | No | No | PORTED | **CONFIRMED:** Remote compaction returns the three-way `ineligible` / `failed` / `accepted` result, so callers cannot treat a dispatched failure as permission for a local summary. `F/core/extensions/builtin/compaction/openai-remote.d.ts:2-6,121-125`. |
| `core/extensions/builtin/compaction/openai-remote.js` | No | No | PORTED | **CONFIRMED:** Protected original intent/user sources, budget gates, requested/observed model evidence, single selected remote route, and stop-on-dispatched-failure remain. `F/core/extensions/builtin/compaction/openai-remote.js:24-33,339-389,437-452,519-522,590-600,796-804`. |
| `core/extensions/builtin/compaction/prompts.js` | No | No | PORTED | **CONFIRMED:** Original intent remains quoted provenance; newer explicit steering governs action. Anchor instructions stay outside the protected intent block, and split-turn summaries use the complete update/default path. `F/core/extensions/builtin/compaction/prompts.js:7-24,83-89,176-181,214-218`. |
| `core/extensions/builtin/compaction/rejected-recovery.d.ts` | No | No | PORTED | **CONFIRMED:** Overflow validation includes optional pending messages. `F/core/extensions/builtin/compaction/rejected-recovery.d.ts:5-7`. |
| `core/extensions/builtin/compaction/rejected-recovery.js` | No | No | PORTED | **CONFIRMED:** Fit validation counts pending messages and the actual protected remote replacement input before context can be committed. `F/core/extensions/builtin/compaction/rejected-recovery.js:10-43`. |
| `core/extensions/builtin/compaction/speculative-summary.js` | No | No | PORTED | **CONFIRMED:** Budget validation, auxiliary kind, environment/cwd, watchdog settlement, and send/input evidence remain. The additional 5.1.51 fix supplies a fresh request ID plus the caller's affinity ID without supplying a pooled OAuth token. `F/core/extensions/builtin/compaction/speculative-summary.js:72-75,106-145,149-170`. |
| `core/extensions/builtin/compaction/speculative.d.ts` | No | No | PORTED | **CONFIRMED:** Input-sized model selection, blocking metadata, structured failure kinds, response validation, and application signature remain declared. `F/core/extensions/builtin/compaction/speculative.d.ts:14-25,57-82,111`. |
| `core/extensions/builtin/compaction/speculative.js` | No | No | PORTED | **CONFIRMED:** Model-scoped parking, strict normal-terminal validation, bounded transient retries, unpruned source input, credential rotation, full protected intent, selected/observed model metadata, and blocking application remain. `F/core/extensions/builtin/compaction/speculative.js:18-38,106-167,229-292,323-409,415-438`. |
| `core/extensions/builtin/compaction/task-intent.js` | No | No | PORTED | **CONFIRMED:** Full intent is preserved in summary text; only display metadata is capped. Both summary and remote schemas can inherit intent, and remote user-source protection remains canonicalized. `F/core/extensions/builtin/compaction/task-intent.js:13-20,41-56,94-149`. |
| `core/extensions/runner.js` | Yes | No | PORTED | **CONFIRMED:** Gateway input-token forwarding, lazy current/pending model state, and `streamKind` survive. Upstream `inheritMcpMrtrPresentation` still wraps the UI object. `F/core/extensions/runner.js:7-10,397-403,590-605,1120-1127,1220-1230,1890-1897`. |
| `core/extensions/types.d.ts` | Yes | No | PORTED | **CONFIRMED:** Upstream `ephemeral` and deferred `storedProviderEnv` remain with gateway native permission/required fields, failure/blocking metadata, model selection, and auxiliary request typing. `F/core/extensions/types.d.ts:61-74,336-387,524-530,1223,1357-1362,1901,2394-2399,2772`. |

## Conflict 1: retained context versus upstream deterministic recovery

**CONFIRMED:** Upstream added `failureKind === "summarization-provider-failure"` to the core-route catch condition. Its comment explicitly identifies soft-threshold `pre_prompt` rejection, `RequiredCompactionError`, and an unchanged `shouldCompact` decision as the wedge. Upstream's solution accepts a deterministic replacement instead of leaving the failed request uncompactable. Evidence: `U/core/extensions/builtin/compaction/index.js:648-669`.

**CONFIRMED:** Restoring that branch would contradict the gateway's failure policy. The gateway catches generation failure and returns `cancel: true` with a structured failure. Core then finishes the compaction as failed and emits `accepted: false`; it does not append a replacement checkpoint on this failure path. The client-visible event is normalized to “Compaction failed; previous context retained.” Evidence: `F/core/extensions/builtin/compaction/index.js:383-395`; `F/core/agent-session.js:1720-1729,8348-8358,8405-8453`.

**CONFIRMED:** This is not a blanket ban on deterministic context reduction. Previously observed quota/account-pool unavailability, auto-compaction OFF at the hard limit, and an explicit pending model switch have separate deterministic admission paths. They record a checkpoint with provenance rather than turn an arbitrary newly failed summary into a successful compaction. Evidence: `F/core/extensions/builtin/compaction/index.js:246-281,349-351`; `F/core/extensions/builtin/compaction/context-reduction-lifecycle.js:82-106,122-145`; `F/core/agent-session.js:6922-6974,7013-7022`.

**CONFIRMED:** The recovery coverage is specific, not universal:

- Bug 223 supplies machine-readable failure classification and diagnostics. Core publishes a structured non-aborted failure; gateway classification recognizes it and logging uses cached identities. Evidence: `F/core/agent-session.js:8430-8453`; `W/src/omo/client.ts:24-51`; `W/src/hub.ts:1483-1489,2229-2235`.
- Bug 224 settles only the input definitively rejected before engine acceptance. It does not replay that input. It counts failed blocking compactions once per request ID and replaces the conversation's session after two, while retaining the old session file. Evidence: `W/src/hub.ts:1440-1468,1496-1508,1917-1930,2216-2235`.
- Bug 225 parks only quota/account-blocked summary models until a known retry deadline or the 30-minute default. A pending downswitch can bypass that blocked summarizer and use a deterministic slice. Generic terminal provider errors are not all parked under this rule. Evidence: `F/core/extensions/builtin/compaction/speculative.js:27-38,255-286,359-365`; `F/core/agent-session.js:6922-6951`.
- Bug 226 prevents soft-threshold proactive summaries when auto-compaction is OFF, but keeps a hard-limit deterministic checkpoint route. Evidence: `F/core/extensions/builtin/compaction/index.js:123-142,192-211,275-281,479-516,590-621`; `F/core/extensions/builtin/compaction/context-reduction-lifecycle.js:82-106,122-145`.
- Bug 227 avoids pinning a pooled summary to a pre-resolved OAuth key. Both builtin and core compaction defer pooled credential selection to the runtime; explicit keys remain outside generic rotation. Evidence: `F/core/extensions/builtin/compaction/speculative.js:263-275`; `F/core/agent-session.js:1101-1108`; `K/core/model-runtime.js:720-734`; `F/core/extensions/builtin/compaction/speculative-summary.js:125-136`.

**CONFIRMED:** These paths address the gateway deadlock, not the underlying engine admission rule. A failed compaction can still reject the current prompt; ordinary provider failures can still fail again on the old session. The rejected input no longer holds gateway rotation open, and the second qualifying blocking failure initiates fresh-session recovery. Manual compaction failures do not count toward that automatic replacement. Evidence: `F/core/agent-session.js:8528-8586`; `W/src/hub.ts:1500-1508,1921-1930,2235`.

**GUESS:** Fresh-session recovery is sufficient in the intended deployed gateway configuration. Its actual execution also requires a ready gateway connection and no active maintenance/rotation guard; the source explicitly checks those conditions. No runtime recovery timing or provider availability is asserted here. Evidence: `W/src/hub.ts:1445-1468`.

Disposition: retain the gateway catch and the recovery patch. Do not re-add upstream's provider-failure deterministic fallback merely to obtain textual upstream parity.

## `_emit(event, captureSource = event)` resolution

**CONFIRMED:** The merge preserves the upstream default parameter. JavaScript binds that parameter before the body rewrites `event`. Gateway normalization assigns a new event object; it does not overwrite `captureSource`. Legacy listeners receive the normalized event, and the structured lane receives that same normalized event plus the original capture source. Evidence: `F/core/agent-session.js:1720-1729,1769-1773`.

**CONFIRMED:** The upstream caller's explicit `_emit(sessionEvent, event)` is also retained. This matters for provider message captures when the session event differs from the raw agent event. `StructuredSessionLane.emitEvent` carries capture from `source` onto the delivered event and adjusts the captured assistant message when a user-facing description replaced it. The raw source is capture provenance, not an instruction to publish an unnormalized compaction failure payload. Evidence: `F/core/agent-session.js:2590-2598`; `S/core/structured-session-lane.js:43-50`.

**CONFIRMED:** Upstream construction, subscription, disposal, and declarations survive alongside that resolution. Evidence: `F/core/agent-session.js:709-713,3270-3272,3341`; `F/core/agent-session.d.ts:385,668,1234`; `S/core/sdk.js:286-294,384-389`. No correction is needed in `_emit`.

## Upstream changes outside the scoped files

**CONFIRMED:** I compared the full stock senpi dist trees excluding `dist/bundle` and source maps. I searched the changed/new JavaScript modules for compaction, summary, request kind/affinity, structured capture, and lifecycle integration, then searched the full stock 5.1.51 dist for fallback classifications and remote-compaction callers. The direct upstream compaction fallback call sites remain in builtin compaction `index.js`; no second provider-failure recovery route outside it supersedes the gateway policy. Evidence: `S/core/extensions/builtin/compaction/index.js:325-356,422-427,487-489,648-669`; `S/core/extensions/builtin/compaction/deterministic-fallback.js:120-138`; `S/core/extensions/builtin/compaction/openai-remote.js:325`.

**CONFIRMED:** Relevant external changes and their dispositions are:

| Dependency change | Effect on this review | Evidence |
| --- | --- | --- |
| New structured session lane and SDK internal channel | Gateway `_emit` must preserve upstream capture identity and ordering, not restore the old one-argument implementation. The port does. | `S/core/structured-session-lane.js:18-50`; `S/core/sdk.js:286-294,384-389`; `F/core/agent-session.js:1720-1773,2590-2598`. |
| Run-bound lifecycle end, guard-leaf capture, and deadline-stop recording | These calls must match the new lifecycle binding contract. The port retains them; the compaction failure rewrite does not replace them. | `S/core/lifecycle-session-binding.js:107-140`; `F/core/agent-session.js:619,3147-3149,3584-3597`. |
| Wake-source metadata and goal stop facts | These are additional lifecycle state, not absorption of gateway compaction `blocking` metadata. The original upstream modules remain in the candidate. | `S/core/session-activity.js:39-45`; `S/core/lifecycle-session-binding.js:186-201,309-315`; `F/core/agent-session.js:1730-1734`; `F/core/extensions/builtin/compaction/index.js:139-142`. |
| Deferred ambient stored-provider environment | `ModelRuntime` composes a deferred stored-env reader; provider composition/auth forwards it and merges stored environment values. Gateway summary auth still uses runtime preparation/streaming, so this new upstream path remains available. | `K/core/model-runtime.js:248-259`; `S/core/provider-composer.js:289-318`; `S/core/provider-api-key-auth.js:122-145`; `F/core/extensions/builtin/compaction/speculative.js:263-275`; `F/core/extensions/types.d.ts:2394-2399`. |
| Anthropic account context and extracted auth-lane boundary | Upstream carries account context through SDK errors and moves mutable auth boundaries into a dedicated module. The port retains that import/re-export and error inheritance together with gateway refusal classification. | `S/core/extensions/builtin/anthropic-subscription/auth-attempt.js:25-61`; `K/core/extensions/builtin/anthropic-subscription/auth-lane.js:1-21`; `K/core/extensions/builtin/anthropic-subscription/errors.js:1-5,61-81`. |
| RPC structured delivery and compact snapshot/index modules | Record transport and settled-row storage changed. Their “compact” index is not a conversation summarizer or an alternative authority to truncate context after a provider failure. The new snapshot read is allowed while a session is held. | `S/modes/rpc/session-binding.js:44-83`; `S/modes/rpc/compact-content-index.js:4-47`; `S/modes/rpc/compact-index-pages.js:1-12`; `S/modes/rpc/session-held.js:9-16`. |
| MCP presentation inheritance | The runner still wraps UI prompts with upstream MCP presentation inheritance; the compaction context additions do not replace the wrapper. | `F/core/extensions/runner.js:590-605`; `F/core/extensions/types.d.ts:61-74`. |

**CONFIRMED:** Direct candidate comparisons also retained 13 checked upstream dependency modules byte-for-byte: structured lane, SDK, lifecycle binding/controller, session activity, provider API-key auth/composer, Anthropic account context/attempt/boundary, compact content/index pages, and held-session admission. The table above cites their relevant source regions. `model-runtime.js`, Anthropic auth-lane/errors, and RPC bindings have gateway changes and were inspected as merged source rather than assumed identical.

**CONFIRMED:** The additional candidate summary identity change does not undo gateway credential rotation. It adds `sessionId: uuidv7()` and the caller's `affinitySessionId`; it does not add a resolved pooled key. The older core summary route already uses that request/affinity split. Evidence: `F/core/extensions/builtin/compaction/speculative-summary.js:125-136`; `F/core/compaction/compaction.js:637-643`; `W/host/omo-check/patches/omo-5.1.51-provider-failover.patch:29-49`.

## Defects

DEFECTS: none

**CONFIRMED:** This means no correction is required in the reviewed compaction port under the stated gateway policy. It does not mean that upstream's new deterministic provider-failure fallback was preserved: that one upstream behavior is intentionally excluded. Evidence: `U/core/extensions/builtin/compaction/index.js:648-669`; `F/core/extensions/builtin/compaction/index.js:389-395`.

## Verification boundary

**CONFIRMED:** The report covers all 27 scoped manifest files, includes upstream-change/absorption/verdict/evidence columns, and contains the required defects section. The review used read-only source inspection, three-way diffs, and byte comparisons. No source patch, configuration, provider account, production service, or data-store inspection was needed.

**GUESS:** Runtime preservation of all these contracts remains subject to the separate candidate acceptance tests. This report does not substitute source review for those tests.
