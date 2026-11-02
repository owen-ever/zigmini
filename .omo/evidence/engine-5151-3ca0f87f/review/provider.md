# Provider port audit: OMO 5.1.48-zgw.3 to 5.1.51

## Evidence notation and scope

Paths below use these explicit roots:

- `A0` = `~/Developer/zigmini-omo-check-3ca0f87f/port48/s0`.
- `A5` = `~/Developer/zigmini-omo-check-3ca0f87f/port48/s5`.
- `B0` = `~/Developer/zigmini-omo-check-3ca0f87f/port/s0`.
- `B6` = `~/Developer/zigmini-omo-check-3ca0f87f/port/s6`.
- `U48` = `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.48/node_modules`.
- `U51` = `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51/node_modules`.
- `C51` = `~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51-zgw/node_modules`.
- `D` = `@code-yeongyu/senpi/dist`.
- `P` = `D/core/extensions/builtin/anthropic-subscription`.
- `S` = `D/core/extensions/builtin/compaction`.
- `G` = `@earendil-works/pi-agent-core/dist`.
- `PATCHES` = `~/Developer/zigmini-gateway-wt/engine-5151-3ca0f87f/host/omo-check/patches`.

`B6/P/errors.js:47` therefore identifies a complete, home-relative file path and line. Verdict `PORTED` means the gateway behavior remains necessary and its implementation was retained. `DEFECT` means the integration has an unresolved behavior described below, not necessarily a newly introduced regression.

CONFIRMED: The three requested comparisons were inspected for every available stage target. The 5.1.48 sparse stages do not contain `P/failover.js`. For that file, the full `U48` and `U51` files were compared instead; they are byte-identical, and no 5.1.48 patch targets that provider file. The new behavior is confined to the selection-error catch in `B6/P/failover.js:369-374`; its unchanged surrounding control flow is at `U51/P/failover.js:273-397`.

CONFIRMED: All eleven requested `B6` files match their corresponding built `C51` files byte-for-byte. The table's source locations therefore also identify the candidate's corresponding code. This was a source audit with pure helper probes, not an engine/provider/account execution.

## Per-file verdicts

| File | Upstream changed? | Gateway behavior absorbed upstream? | Verdict | Evidence and judgment |
| --- | --- | --- | --- | --- |
| `P/auth-lane.js` | CONFIRMED: yes | CONFIRMED: no | PORTED | CONFIRMED: Both ambient and managed attempts await payload-option construction, before attaching authentication environment. Upstream's extracted live boundary and account pin-source propagation remain. `A5/P/auth-lane.js:148,187`; `B6/P/auth-lane.js:8,18,124-127,163-175`; `U51/P/auth-lane-boundary.js:1-26`. |
| `P/auth-lane.d.ts` | CONFIRMED: yes | CONFIRMED: no | PORTED | CONFIRMED: `Options \| Promise<Options>` remains; upstream boundary API re-exports remain instead of restoring the old in-file boundary declarations. `A5/P/auth-lane.d.ts:23`; `B6/P/auth-lane.d.ts:6,12`. |
| `P/errors.js` | CONFIRMED: yes | CONFIRMED: no | DEFECT | CONFIRMED: Refusal exclusion and the new 1M phrase classifier coexist with upstream account-context inheritance. However, usage extraction accepts only zero or one wrapper, not the two-wrapper chain added by fix (c). `B6/P/errors.js:47-52,65,77,80-95`; `A5/P/errors.js:79-81`. See D1. |
| `P/stream.js` | CONFIRMED: no | CONFIRMED: no | DEFECT | CONFIRMED: Awaited payload replacement, refusal stop details, request-send evidence, account-block/quota metadata, and the existing billing call remain. The billing and diagnostic consumers do not understand fix (c)'s nested cause. `A5/P/stream.js:78-105,168,261-277`; `B6/P/stream.js:78-105,168,261-277`. See D1 and D2. |
| `P/cold-seed-images.js` | CONFIRMED: no | CONFIRMED: no | PORTED | CONFIRMED: Answered user images, not only answered tool images, are excluded from replay and receive the user-history placeholder. Images after the last assistant message remain eligible; hash deduplication and replay ranking remain. `A5/P/cold-seed-images.js:24,56-87,98-99,130-131`; `B6/P/cold-seed-images.js:24,56-87,98-99,130-131`. |
| `P/refusal.js` | CONFIRMED: no | CONFIRMED: no | PORTED | CONFIRMED: Refusal detection follows `.original` wrappers, so classification and stream stop details retain the gateway's structured refusal behavior. `A5/P/refusal.js:28-37`; `B6/P/refusal.js:28-37`; consumers at `B6/P/errors.js:80-81` and `B6/P/stream.js:261-263`. |
| `P/failover.js` | CONFIRMED: no, using full stock trees | CONFIRMED: no 5.1.48 gateway edit to absorb | DEFECT | CONFIRMED: New selection catch attaches the `ClassifiedSdkError`, preserves the selection error's identity, and still executes `onFailover` in `finally`. The retained error has another `.original` beneath it; consumers are incomplete. `B6/P/failover.js:93-100,303-305,364-377`; `B6/P/errors.js:47-52`; `U51/P/stream-guidance.js:6-12`. See D1 and D2. |
| `S/speculative-summary.js` | CONFIRMED: no | CONFIRMED: no | PORTED | CONFIRMED: Gateway context-budget rejection, auth environment, cwd, auxiliary stream kind, input-size/send evidence, and watchdog settlement remain. New request identity and caller affinity are correctly added without deleting upstream summary logic. `A5/S/speculative-summary.js:112-162`; `B6/S/speculative-summary.js:112-179`, especially `127-136`. |
| `D/core/model-runtime.js` | CONFIRMED: yes | CONFIRMED: no | PORTED | CONFIRMED: Payload metadata retains `streamKind`; upstream deferred stored-provider-env resolution and its extra composer argument remain. These changes affect separate paths. `A5/D/core/model-runtime.js:70-81`; `B6/D/core/model-runtime.js:70-81,248-254`. |
| `G/agent.js` | CONFIRMED: yes | CONFIRMED: no | PORTED | CONFIRMED: Head-identity-gated queued-input continuation still returns `busy`, `not_head`, or `resumed` and forwards first-request timeouts. Upstream internal channel construction, loop sink, and awaited internal event dispatch remain. `A5/G/agent.js:302-316`; `B6/G/agent.js:135,143,305-319,400-434,479,675-678`. |
| `G/agent.d.ts` | CONFIRMED: yes | CONFIRMED: no | PORTED | CONFIRMED: The gateway continuation signature and callback remain alongside upstream `InternalAgentChannel`, construction option, and private field declaration. `A5/G/agent.d.ts:193-195`; `B6/G/agent.d.ts:2,13,80,197-199`. |

## Three new fixes

### (a) Long-context entitlement phrase

CONFIRMED: The exact error `API Error: Usage credits required for 1M context · turn on usage credits` now returns `{ kind: "long_context_unavailable", retryable: true }`. The new regex is narrow and follows the existing lowercase conversion. It leaves the old long-context phrases and the later network, SDK-code, real rate-limit, exhaustion, overload, authentication, and general entitlement branches intact. `B6/P/errors.js:89-137`.

CONFIRMED: Native-1M requests still map that classification to non-retryable `other`. Only options that actually ask for the legacy long-context window enable the same-account standard-window retry. The managed path uses this request-aware classifier; the ambient path applies the same guard before retrying. `U51/P/long-context-retry.js:21-29,49-53,75-76`; `B6/P/auth-lane.js:125,129,164,177-179`; `B6/P/failover.js:306-319`.

CONFIRMED: Pure in-memory evaluation of the classification helpers produced:

| Input | Base classifier | Native request | Legacy request |
| --- | --- | --- | --- |
| New exact phrase above | `long_context_unavailable`, retryable | `other`, non-retryable | `long_context_unavailable`, retryable |
| `extra usage is required for long context` | Same entitlement result | `other`, non-retryable | Same entitlement result |
| `usage credits are required for long context` | Same entitlement result | `other`, non-retryable | Same entitlement result |
| `HTTP 429`, `rate_limit`, `blocking_limit`, `rapid_refill_breaker`, `You have hit your weekly limit` | `rate_limit`, retryable | unchanged | unchanged |
| `overloaded` | `overloaded`, retryable | unchanged | unchanged |
| `requires usage credits` | `entitlement`, non-retryable | unchanged | unchanged |

CONFIRMED: These probes evaluated source declarations with external account/context dependencies replaced by inert functions; no engine or provider was started. They verify classification kinds and retryability, not model-family inference. The unchanged model-family enrichment remains at `B6/P/errors.js:82-86`.

### (b) Summary request identity and affinity

CONFIRMED: `generateSummaryMessage` receives the real extension context, which exposes its session manager. It now sends a fresh UUID as request `sessionId` and the caller session ID as `affinitySessionId`. This matches the existing complete-summarization identity split. `B6/S/speculative.js:326-337`; `U51/D/core/extensions/runner.js:1102-1104`; `B6/S/speculative-summary.js:127-136`; `B6/D/core/compaction/compaction.js:635-642`.

CONFIRMED: For this auxiliary request, `stream.js` uses `affinitySessionId ?? sessionId` and passes it into `queryWithAuthLane`. The auth lane supplies that value as failover `sessionKey`. Ordinary rate/model blocks therefore stay in the caller's in-memory session map instead of becoming shared just because no session key was supplied. `B6/P/stream.js:68,118,153-159`; `B6/P/auth-lane.js:178`; `B6/P/failover.js:12-42,340-345`.

CONFIRMED: The fix does not mean that *all* summary failures stop creating shared blocks. Confirmed account-wide exhaustion, authentication, billing, and organization verdicts remain shared by design. Only the accidental sessionless sharing is removed. If a synthetic context has no session manager, the UUID still prevents shared-by-absence blocking, but affinity cannot follow a nonexistent caller session. `B6/P/failover.js:24-32,342`; `B6/S/speculative-summary.js:127-130`.

### (c) Retaining the failure across account selection

CONFIRMED: When the post-failure `selectFn` throws an extensible `AllAccountsBlockedError` with no existing `.original`, the catch preserves the original error object and attaches the complete `ClassifiedSdkError`. Its own `.original` retains the SDK failure. The existing callback still executes in `finally`; ordinary selection, retry, visibility suppression, block persistence, and success handling are not replaced. `B6/P/failover.js:93-100,303-319,340-377,382-394`.

CONFIRMED: This catch does not recover a cause for an initial selection failure before any attempt, and it should not invent one. The initial selection is outside the attempt catch. The catch also accepts object errors other than `AllAccountsBlockedError`; that is broader than the stated target but does not remove the original selection error. `B6/P/failover.js:288,369-374`.

CONFIRMED: The narrow `.original` attachment works. End-to-end billing and original-diagnostic propagation remain incomplete, as D1 and D2 explain.

## Upstream changes outside the listed files

CONFIRMED: The whole stock senpi dist was searched, excluding `dist/bundle`, and the stock trees were recursively compared excluding source maps. Relevant external changes were traced through the callers below. This is not a review of unrelated MCP, lifecycle, CLI, or presentation features.

- CONFIRMED: Upstream moved auth boundary ownership into `auth-lane-boundary.js`. The default OAuth refresher, store construction, override/reset functions, and live exported boundary survive unchanged in the built candidate. The port's awaited options do not capture a stale copy of that boundary. `U51/P/auth-lane-boundary.js:1-26`; `B6/P/auth-lane.js:8,18,113-117,161-176`.
- CONFIRMED: Upstream `auth-attempt.js` adds per-attempt account context, event/error tagging, and account logging. The port keeps upstream pin-source forwarding and error-context inheritance, so the one-wrapper billing guidance path still sees the correct attempt's account. `U51/P/auth-attempt.js:26-42,47-59`; `U51/P/account-context.js:9-31`; `B6/P/auth-lane.js:168-175`; `B6/P/errors.js:65,77`; `U51/P/stream-guidance.js:11-19`. D2 concerns the additional selection wrapper, not loss of these upstream additions.
- CONFIRMED: Upstream stored-provider-env propagation now passes through the composer into ambient auth resolution, with the provider's stored env winning in the returned auth environment. The port keeps the runtime reader and the unchanged upstream composer/auth modules. Auxiliary summaries also forward the selected auth env. `B6/D/core/model-runtime.js:248-254`; `U51/D/core/provider-composer.js:313-316`; `U51/D/core/provider-api-key-auth.js:122-139`; `B6/S/speculative-summary.js:134-136`.
- CONFIRMED: The resident session path still delegates option construction through `queryWithAuthLane`, so the gateway's async hook is awaited there too. Resident affinity remains based on the stream options. The new summary explicitly uses the auxiliary, nonresident path. `U51/P/session-stream.js:191-205`; `B6/P/auth-lane.js:163`; `B6/P/stream.js:118,136-167`.
- CONFIRMED: Upstream's request-hook runner change wraps UI context with inherited MCP presentation state. The candidate retains that change and still forwards gateway `streamKind` in provider-request events. `B6/D/core/extensions/runner.js:9,592-605,1883-1894`; `B6/D/core/model-runtime.js:70-81`.
- CONFIRMED: Upstream SDK construction wires one internal channel into both Agent and AgentSession. The gateway queued-input method uses existing queue-consumption machinery; it does not bypass upstream internal event dispatch. The port also retains `_emit(event, captureSource = event)` and sends the raw capture source into the structured lane after rewriting the public failure event. `U51/D/core/sdk.js:286-288,385-387`; `B6/G/agent.js:305-319,400-434,479,675-678`; `B6/D/core/agent-session.js:1720-1728,1772-1773,9050-9054`.

CONFIRMED: The built candidate preserves the stock bytes of `auth-attempt.js/.d.ts`, `auth-lane-boundary.js/.d.ts`, `account-context.js/.d.ts`, `guidance.js`, `stream-guidance.js`, `long-context-retry.js`, `session-stream.js`, `provider-composer.js`, `provider-api-key-auth.js`, and `sdk.js`. Relevant source locations are cited in the preceding bullets.

## Preservation boundary

CONFIRMED: No upstream addition inside the eleven listed files was deleted by the port. The unchanged stream, image, refusal, speculative-summary, and failover baselines still need gateway additions; changed auth-lane, errors, model-runtime, and Agent files retain their upstream additions. The table identifies the merged locations.

CONFIRMED: The stronger statement that the final tree keeps *every* upstream 5.1.51 change is false outside this list. Upstream compaction now invokes deterministic recovery for `summarization-provider-failure`, including the soft-threshold pre-prompt case; the gateway core-route catch instead retains previous context and cancels. This is the supplied, intentional policy conflict, not an absorbed gateway behavior. `U51/S/index.js:648-673`; `B6/S/index.js:326-333`. Restoring that fallback would contradict the stated gateway policy. Keep this exception explicit; do not claim unconditional upstream preservation.

## DEFECTS

### D1. Retained two-level cause is invisible to billed-usage extraction

CONFIRMED: At `B6/P/failover.js:372-373`, the new chain is:

```text
AllAccountsBlockedError
  .original -> ClassifiedSdkError
                 .original -> SdkResultFailure(usage)
```

CONFIRMED: `B6/P/errors.js:47-52` checks only the error itself and its immediate `.original`. It returns `undefined` for this chain. `B6/P/stream.js:266-268` therefore skips `updateUsage`. A reachable case has two configured accounts, one already blocked, and a billed failed result from the remaining account before visible output: the post-failure selection at `B6/P/failover.js:364-366` throws rather than returning another account.

CONFIRMED: A pure helper probe with synthetic usage `{ input_tokens: 13, output_tokens: 7 }` returned that usage for the direct failure and one wrapper, but returned `undefined` for two wrappers. This confirms incompleteness in the existing terminal-selection path; it does not claim that the new catch regressed previously successful billing on that same path. Direct and one-wrapper billing remain unchanged.

Minimal correction: Make `sdkResultFailureUsage` follow the `.original` chain until it finds `SdkResultFailure`. Preserve the `stream.js` billing call and its exactly-once update. Do not replace the attached `ClassifiedSdkError` with only its SDK cause, because that would discard the classification fix (c) explicitly requires.

### D2. Retained provider cause still does not reach compaction diagnostics

CONFIRMED: `B6/P/stream.js:269` passes the outer error to `withAuthGuidance`. That function immediately returns generic pool guidance for `AllAccountsBlockedError`, without reading `.original`. The stream then records only account-block kind/deadline/send metadata. The summary diagnostic reads the resulting generic `errorMessage`, not the retained error chain. `U51/P/stream-guidance.js:6-10`; `B6/P/stream.js:269-274`; `B6/S/speculative.js:65-85,348-350`.

CONFIRMED: Consequently, fix (c) preserves the cause on an intermediate exception but does not restore the original provider diagnostic in the failed summary terminal. That remains incomplete against revision 3's diagnostic behavior, which explicitly requires the sanitized original provider diagnostic. `PATCHES/README.md:10-13`; `B6/P/failover.js:369-374`; `B6/S/speculative.js:78`.

Minimal correction: Keep the outer account-block identity and its existing guidance. Read its retained SDK cause into a separate provider-diagnostic field in the stream failure metadata. Have `summaryFailureDetails` prefer that diagnostic, with its existing sanitizer and 512-character limit, over generic pool guidance. Do not change account-block classification, retry deadlines, or the billing call to accomplish this.

## Delivery verification

CONFIRMED: This report contains one table row for each of the eleven requested files and a `DEFECTS` section with exact source locations and minimal corrections. Only this report is authored. No provider/account execution or production-state access was needed for the findings.
