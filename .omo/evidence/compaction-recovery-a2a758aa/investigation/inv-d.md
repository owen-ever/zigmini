# Compaction failure classification and safe diagnostic proposal

Date: 2026-10-29. Read-only investigation; no runtime changes or model requests.

Citation roots (expand these aliases before opening a citation):

- `W` = `~/Developer/zigmini-gateway-wt/compaction-recovery-a2a758aa`
- `E` = `~/.zigmini/omo/5.1.48-zgw.2/node_modules/@code-yeongyu/senpi/dist`
- `P` = `~/.zigmini/omo/5.1.48-zgw.2/node_modules/@earendil-works/pi-ai/dist`

`CONFIRMED` means source read in this investigation. `GUESS (proposal)` means a recommended, unimplemented contract, not a finding about the incident. No production log excerpts or conversation contents are reproduced.

## 1) Engine classification and RPC boundary

### Classification

- **CONFIRMED:** `SummaryRequestError` retains the provider message in `Error.message`, plus `transient`, `failureKind` and `refused`. Its separate `failure` object contains only `kind`: refusal wins, stream truncation becomes `incomplete`, and an absent classification becomes `provider`. Source: `E/core/extensions/builtin/compaction/speculative.js:26-34`.
- **CONFIRMED:** `summaryRequestFailureKind` accepts structured response kinds `auth_missing`, `auth_expired`, `quota`, `org_denied`, `model_unavailable`, `timeout`, `incomplete`, and `context_budget`. Otherwise it recognizes only the `upstream_stream_truncated` text marker. It does not recognize ChatGPT usage-limit prose or local account-pool refusals. Refusal/sensitive stop details bypass that classifier and are handled separately. Source: `E/core/extensions/builtin/compaction/speculative.js:57-91`.
- **CONFIRMED:** `compactionFailure` accepts the known public categories, maps watchdog/timeout errors to `timeout`, overflow exhaustion to `context_budget`, and everything else to `provider`. It returns only `kind` and optional `provider`/`model`; it does not copy `message`, `cause`, stack, or a diagnostic field. Supplied model metadata can be overridden by `error.failure.provider/model`. Source: `E/core/extensions/builtin/compaction/speculative.js:36-45`.
- **CONFIRMED:** `runExtensionCompaction` selects the summary model from the input-token estimate. Its authentication preparation catches structured auth/quota/organization/model failures; `kind=auth` becomes `auth_missing`, and unknown kinds become `provider`. It throws a generic authentication message with the original error retained only as `cause`. A missing usable auth result becomes `auth_missing`. Source: `E/core/extensions/builtin/compaction/speculative.js:162-193`.
- **CONFIRMED:** The summary response error path creates `SummaryRequestError(attempt.errorMessage, ...)`. Consequently a response with usage-limit text but no recognized structured failure becomes `failure.kind=provider`. This is a source-level explanation of the classification gap, not an independent replay of the incident. Source: `E/core/extensions/builtin/compaction/speculative.js:243-248`; `E/core/extensions/builtin/compaction/speculative.js:26-43`.
- **CONFIRMED:** Extension catches replace the user-facing error with “Compaction failed; previous context retained” and forward `compactionFailure(...)`. The original message is lost from that terminal payload. The core execution catch also uses that generic reason. Source: `E/core/extensions/builtin/compaction/index.js:286-293`; `E/core/extensions/builtin/compaction/index.js:346-350`; `E/core/agent-session.js:8253-8263`.
- **CONFIRMED:** Calls using `ctx.model` can identify the conversation model rather than an explicitly selected summary model when the error does not already carry selected-model metadata. The response-created `SummaryRequestError.failure` currently has no provider/model. Sources: `E/core/extensions/builtin/compaction/index.js:288-290`; `E/core/extensions/builtin/compaction/index.js:349`; `E/core/extensions/builtin/compaction/speculative.js:33`; `E/core/extensions/builtin/compaction/speculative.js:167-168`.

### `_rejectCompaction`

**CONFIRMED:** Aborts and `external-owner` remove `failure`. Otherwise the supplied failure wins; absent failure defaults to `stale` for `stale-revision`, `context_budget` for `would-overflow`, and `provider` otherwise. The error text is an extension reason prefixed with “Compaction rejected:”, or the standard rejection description. An abort without an extension reason has no error text. Both `compaction_end` and the extension `session_compact` carry failure; the latter does not copy `errorMessage`. Source: `E/core/agent-session.js:8310-8358`.

### Every `compaction_end` emission in `agent-session.js`

**CONFIRMED:** The following table covers all 12 literal `type: "compaction_end"` emit sites in the installed file. “Absent” means that emit object has no such property; undefined properties disappear during JSON serialization. Each row cites its own source.

| Emit site | `failure` | `errorMessage` |
|---|---|---|
| Manual preflight failure, `E/core/agent-session.js:7829-7839` | Absent | `Compaction failed: ${error.message}` |
| Manual catch, `E/core/agent-session.js:7886-7896` | Absent | Undefined on abort; otherwise prefixed error text |
| Apply-compaction catch, `E/core/agent-session.js:7967-7978` | Absent | Undefined on abort; otherwise prefixed error text |
| Extension feedback end, `E/core/agent-session.js:8031-8041` | Undefined on abort; otherwise supplied failure or `{kind:"provider"}` | Undefined on abort; otherwise supplied text or “Compaction did not apply” |
| Accepted execution, `E/core/agent-session.js:8222-8231` | Absent | Absent; result and `accepted:true` are present |
| Rejected execution, `E/core/agent-session.js:8335-8347` | As described above | As described above |
| Abort feedback operation, `E/core/agent-session.js:8373-8380` | Absent | Absent; `aborted:true` |
| Exhausted overflow recovery, `E/core/agent-session.js:8667-8676` | Absent | `OVERFLOW_RECOVERY_EXHAUSTED_MESSAGE` |
| Pre-prompt catch, `E/core/agent-session.js:8864-8874` | Absent | Undefined on abort; otherwise `Pre-prompt compaction failed: ...` |
| End before automatic execution, `E/core/agent-session.js:9107-9114` | Absent | Absent |
| Automatic catch, `E/core/agent-session.js:9207-9219` | Undefined on abort; otherwise `compactionFailure(error, model)` | Formatted auto/overflow failure text |
| Extension API catch, `E/core/agent-session.js:9662-9672` | Absent | Undefined on abort; otherwise prefixed error text |

### What reaches RPC and the gateway

- **CONFIRMED:** `subscribeSessionRecords` forwards ordinary session events through `ClientMessageEvents`. Compaction events have no special field projection there and are not among the identity-correlated message events. Sources: `E/modes/rpc/session-record-stream.js:5-7`; `E/modes/rpc/session-record-stream.js:57-58`; `E/modes/rpc/client-message-events.js:65-78`.
- **CONFIRMED:** Connection output optionally adds routing `sessionId`, queues the event, and serializes it with `JSON.stringify(value) + "\n"`. The multiplexed writer likewise spreads the entire value and adds `sessionId`; its optional media-placeholder transformation is not a general error-text sanitizer. Sources: `E/modes/rpc/connection-handler.js:200-212`; `E/modes/rpc/connection-handler.js:754-759`; `E/modes/rpc/event-output-buffer.js:13-22`; `E/modes/rpc/jsonl.js:8-10`; `E/modes/rpc/session-event-writer.js:205-238`.
- **CONFIRMED:** Therefore defined `type`, `reason`, `blocking`, `result`, `aborted`, `willRetry`, `requestId`, `accepted`, `rejectionCause`, `failure` and `errorMessage` cross the RPC boundary when present at the emit site. Current structured `failure` carries `kind/provider/model` only. Thrown error objects, stack and cause are not implicitly serialized by these event objects. Sources: the emit table above; `E/core/extensions/builtin/compaction/speculative.js:36-45`; `E/modes/rpc/jsonl.js:8-10`.
- **CONFIRMED:** The bridge parses frames and eventually delivers their line to the frontend; the gateway client parses the line and passes non-response events to `handlers.onEvent`. The gateway event interface permits unknown fields. Sources: `W/host/omo-bridge/bridge.ts:268-275`; `W/host/omo-bridge/bridge.ts:319`; `W/src/omo/client.ts:18-22`; `W/src/omo/client.ts:229-257`.
- **CONFIRMED:** RPC is not currently a safe diagnostic redaction boundary: several terminal catches transmit arbitrary exception-message text, while the normal extension rejection path transmits only generic text. Do not equate “gateway receives errorMessage” with “gateway receives the original provider diagnosis.” Sources: emit table; `E/core/extensions/builtin/compaction/index.js:346-350`.

## 2) Provider texts and account-pool refusal

### ChatGPT usage limit

- **CONFIRMED:** `CHATGPT_USAGE_LIMIT_PREFIX` is “You have hit your ChatGPT usage limit”. HTTP detection accepts recognized usage/rate-limit codes or a 429 with an error object. WebSocket detection accepts usage-limit codes. The formatter appends optional plan advice and a reset-minute estimate. Sources: `P/api/chatgpt-usage-limit.js:14`; `P/api/chatgpt-usage-limit.js:53-102`.
- **CONFIRMED:** Retry utilities expose `USAGE_LIMIT_EXHAUSTION.codes` (`usage_limit_reached`, `usage_not_included`) and corresponding markers. Quota patterns include those markers, billing/credit exhaustion and other quota messages; `subscription_sharing_usage_limit_exceeded` is separately non-retryable. The displayed ChatGPT prefix is not itself in the shown quota-pattern list. Source: `P/utils/retry.js:35-40`; `P/utils/retry.js:57-108`.
- **CONFIRMED:** `usageLimitScope` first accepts `errorCause.type=usage_limit` with scope account/model, otherwise examines error text. Its subscription-limit pattern recognizes “hit your ... limit”; model-family detection and model words can change the scope. It projects `errorCause`, not compaction `failure.kind`. `AccountUsageLimitError` sets a name and message but no `failure.kind`. Source: `E/core/retry-fallback/usage-limit.js:4-8`; `E/core/retry-fallback/usage-limit.js:12-54`.
- **CONFIRMED:** Normal-turn usage-limit recognition therefore does not automatically fix summary failure classification: the latter reads `response.failure.kind` and its truncation marker instead of `usageLimitScope` or `errorCause`. Sources: `E/core/extensions/builtin/compaction/speculative.js:83-91`; `E/core/retry-fallback/usage-limit.js:17-36`.

### Claude local account-pool refusal

- **CONFIRMED:** The mixed-cause text “All Claude accounts for anthropic-subscription are currently blocked (rate limit or auth errors).” is generated by `allAccountsBlockedGuidance`. It appends retry guidance and `ACCOUNT_POOL_REFUSAL_NOTE`, whose exact value is “No request was sent: the account pool refused it locally.” Sources: `E/core/extensions/builtin/anthropic-subscription/guidance.js:14-39`; `E/core/credential-pool/classify.js:13-20`.
- **CONFIRMED:** The original structured exception is `AllAccountsBlockedError` in `affinity.js`. Fields are `name`, `soonestUnblockAt`, `blockReason`, `limitedModel`, and `unavailableAccount`. Its constructor defines no code or `failure` object. `unavailableAccount` can contain an account name and must not be logged. Sources: `E/core/extensions/builtin/anthropic-subscription/affinity.js:5-18`; `E/core/extensions/builtin/anthropic-subscription/affinity.js:103-108`.
- **CONFIRMED:** Selection supplies `blockReason="auth_error"` only if there are candidates and every candidate is auth-blocked. Mixed/unknown causes leave it undefined. The guidance has an explicit auth-only variant and a mixed variant; the mixed variant does not prove quota or authentication failure. Sources: `E/core/extensions/builtin/anthropic-subscription/affinity.js:119-121`; `E/core/extensions/builtin/anthropic-subscription/guidance.js:14-39`.
- **CONFIRMED:** `withAuthGuidance` recognizes the exception class, but stream catch emits the resulting guidance as `output.errorMessage` and does not attach pool-specific structured failure metadata. The separate `stopDetails=refusal` branch is for `ClaudeSdkRefusalError`, not this account-pool class. Sources: `E/core/extensions/builtin/anthropic-subscription/stream-guidance.js:1-12`; `E/core/extensions/builtin/anthropic-subscription/stream.js:250-269`; `E/core/extensions/builtin/anthropic-subscription/refusal.js:31-36`.
- **CONFIRMED:** The outer credential classifier intentionally recognizes the pool-refusal note before auth/rate-limit parsing and returns `fail_request`, avoiding a mistaken per-slot block. This is the existing useful precedence rule to preserve. Source: `E/core/credential-pool/classify.js:81-96`.

## 3) Gateway classification, recovery messages and consumers

- **CONFIRMED:** `COMPACTION_FAILURE_KINDS` contains 13 kinds, including quota, separate auth kinds and provider, but no account-pool kind. `compactionOutcome` classifies structured known kinds only; unknown/legacy failures become provider. It deliberately does not infer kinds from raw strings. It distinguishes cancellation, structured failure, error text, rejected acceptance, and a missing successful result. Source: `W/src/omo/client.ts:24-49`.
- **CONFIRMED:** Hub ignores nonblocking/warmup events and duplicate terminal requests. It emits `session.compaction` with the outcome, then a safe recovery error containing `failureKind`, `action`, request ID and fixed text. Neither raw provider/model metadata nor `errorMessage` is copied into that UI error. Quota asks the user to wait for the limit; auth kinds ask for login; generic provider asks for cause resolution and retry. There is no console log in this compaction-end block. Sources: `W/src/hub.ts:76-90`; `W/src/hub.ts:1895-1918`.
- **CONFIRMED:** WorkWatcher uses the same classifier, deduplicates request IDs, and stores only the category in its compaction error state. Durable observation details contain failureKind/requestId/time, not provider diagnostics. Reconnect restoration validates failureKind against the same list. Sources: `W/src/work-watch.ts:270-281`; `W/src/work-watch.ts:319-330`; `W/src/work-watch.ts:377-386`.
- **CONFIRMED (search result):** A literal `failureKind` search in `web/` returned no matches. Web displays generic `error.data.message` and notice message; developer log also displays message. No web kind-to-recovery mapping needs updating for an additional category. Sources for the behavior: `W/web/app.js:1033-1038`; `W/web/devlog.js:70-72`.
- **CONFIRMED (search result):** Android literal `failureKind` matches are its live envelope assertion and fixture, not production kind-specific rendering. The live test compares failureKind/action/message from actual envelopes and rejects a private fixture marker. Sources: `W/android/core/src/test/kotlin/dev/zigmini/core/GatewayLiveTest.kt:193-212`; `W/android/core/src/test/resources/compaction-envelopes.json:4`.
- **CONFIRMED:** Test consumers include the compaction UI fixture's allowlist validation, Hub guards covering all categories, WorkWatcher category persistence guards, and the engine contract's structured context-budget assertion. Sources: `W/test/fixtures/compaction-ui.ts:17-19`; `W/test/unit/compaction-notices.guards.ts:92-108`; `W/test/unit/compaction-notices.guards.ts:156-178`; `W/test/unit/compaction-notices.guards.ts:239-242`; `W/test/unit/hub.test.ts:1868`; `W/test/contract/agent-request-rules.contract.test.ts:230-239`.
- **CONFIRMED:** Existing notice guards prove private diagnostic markers do not reach UI events, including unknown kinds and old-engine error strings. They do not establish safety of a proposed console diagnostic line. Source: `W/test/unit/compaction-notices.guards.ts:98-107`; `W/test/unit/compaction-notices.guards.ts:135-151`.

## 4) Existing redaction tools and gateway.log writing

- **CONFIRMED (search result):** `redact|sanitize|tildeHome` has no matches in `src/`. There is nevertheless a runtime security detector: `SecurityChecker` uses shared secret rules and returns category/count findings or sensitive occurrences. It is a detector, not a safe diagnostic formatter; occurrence objects retain raw values. Sources: `W/src/security-check.ts:1-18`; `W/src/security-check.ts:19-31`; `W/src/security-check.ts:84-107`.
- **CONFIRMED:** `scripts/private-strings.ts` exposes generic home-path detection and `tildeHome`, but the latter replaces only the supplied/current home string. It is not universal path removal or conversation-text protection. Sources: `W/scripts/private-strings.ts:47-63`.
- **CONFIRMED:** `scripts/fresh-install-check.ts` redacts long token-like runs but preserves their first four characters and length. `scripts/secret-scan.ts` also retains the first four characters. Neither is suitable for a “no token/key fragment reaches the log” contract. Sources: `W/scripts/fresh-install-check.ts:224-231`; `W/scripts/secret-scan.ts:34-36`.
- **CONFIRMED:** Shared `compileRules`/`scanLine` identify matched values and apply allowlists. Rules cover private keys, e-mail, home paths, credential assignments and authorization values. These are useful defense-in-depth detectors and test oracles, not proof that arbitrary provider prose contains no conversation or account identifier. Sources: `W/scripts/secret-rules.ts:34-42`; `W/scripts/secret-rules.ts:89-100`; `W/scripts/secret-scan.rules.json:3`; `W/scripts/secret-scan.rules.json:14-16`; `W/scripts/secret-scan.rules.json:25-26`.
- **CONFIRMED:** Hub uses direct `console.error` with interpolated error messages in several existing paths, and `console.log(label, JSON.stringify(fields))` for history-read telemetry. Do not copy the arbitrary-error patterns into the new compaction diagnostic. Sources: `W/src/hub.ts:1492`; `W/src/hub.ts:1514`; `W/src/hub.ts:2528`; `W/src/hub.ts:2661`.
- **CONFIRMED:** CLI service specs choose `${name}.log`; launchd directs stdout and stderr to the same `spec.log`. For the gateway service, console output therefore goes to gateway.log through the service's output streams, not through a separate Hub log-file writer. Sources: `W/src/cli/launchd.ts:188-194`; `W/src/cli/launchd.ts:230-233`.

## 5) Proposal: neutral classification and fail-closed diagnostic logging

### Classification contract

**GUESS (proposal):** Introduce `account_blocked`: “the provider's local account pool refused to dispatch; the underlying quota/auth cause is unspecified.” Set it from `AllAccountsBlockedError` at the Claude stream boundary before the class becomes prose. Add a stable internal code such as `account_pool_blocked` there if a transport-independent code is needed. Do not serialize account names, slot lists, credentials or the original exception. Preserve this category even when the guidance contains both “rate limit” and “auth”; it is not a content-policy `refused` result. Basis: `E/core/extensions/builtin/anthropic-subscription/affinity.js:5-18`; `E/core/extensions/builtin/anthropic-subscription/stream.js:250-269`; `E/core/credential-pool/classify.js:91-96`.

**GUESS (proposal):** Prefer a provider-produced structured quota kind for ChatGPT usage-limit responses/events at the point recognized by the existing provider formatter. For legacy responses without that metadata, allow a narrowly scoped engine adapter for the exact `CHATGPT_USAGE_LIMIT_PREFIX` at the beginning of the ChatGPT subscription error field. Do not run a broad quota/auth regex over arbitrary errors. Treat the local pool-refusal marker as account_blocked before any text fallback. A plain 429 outside that recognized usage-limit context need not mean exhausted quota. Unknown cases remain provider. Basis: `P/api/chatgpt-usage-limit.js:14`; `P/api/chatgpt-usage-limit.js:54-90`; `E/core/extensions/builtin/compaction/speculative.js:83-91`; `W/src/omo/client.ts:38-49`.

**GUESS (proposal):** Update both engine allowlists, the auth-preparation catch, `SummaryRequestError` construction and `compactionFailure` to preserve account_blocked. Carry the actual selected summary provider/model when creating the failure, not a later caller's conversation-model guess. Add account_blocked to the gateway public list and exhaustive recovery map. Use action `account` with neutral guidance to inspect the provider's account pool and resolve the block; do not prescribe login or waiting as a known fix. WorkWatcher then recognizes/restores it through the shared list. Basis: `E/core/extensions/builtin/compaction/speculative.js:26-45`; `E/core/extensions/builtin/compaction/speculative.js:83-91`; `E/core/extensions/builtin/compaction/speculative.js:167-192`; `W/src/omo/client.ts:25-49`; `W/src/hub.ts:76-90`; `W/src/work-watch.ts:279-281`.

### Provider error transport and sanitization

**GUESS (proposal):** Add optional engine `failure.error` (string, maximum **512 UTF-8 bytes after sanitization**, no ellipsis copied from source). It carries the safe diagnostic projection of the raw provider error, not the raw original. Process the original only in engine memory at the provider boundary; never attach the original, stack, cause, request/response body, prompts, summary or conversation to this field. Propagate the safe field through `SummaryRequestError.failure`, auth preparation, `compactionFailure`, extension feedback and every failed terminal emitter in section 1. Keep `errorMessage` as fixed user-facing text on those routes. Basis for the missing field and loss points: `E/core/extensions/builtin/compaction/speculative.js:26-45`; `E/core/extensions/builtin/compaction/speculative.js:179-192`; `E/core/extensions/builtin/compaction/index.js:286-293`; `E/core/agent-session.js:8310-8346`.

**GUESS (proposal):** A generic regex scrubber cannot guarantee that arbitrary prose contains no conversation text. Do not promise verbatim raw provider errors and zero conversation leakage simultaneously. Use a closed diagnostic vocabulary: recognized ChatGPT usage-limit diagnostics retain only the fixed usage-limit sentence; account-pool diagnostics retain only the fixed local-refusal sentence; recognized other structured failures use fixed descriptions. Drop plan labels, account labels, timestamps, request IDs, suffixes and all unknown free text. For unknown error text use `[provider diagnostic withheld]`. The complete original is deliberately not transported or logged. Basis: variable provider guidance and account names at `P/api/chatgpt-usage-limit.js:90-102`; `E/core/extensions/builtin/anthropic-subscription/guidance.js:63-90`; raw-sensitive detector behavior at `W/scripts/secret-rules.ts:89-100`.

**GUESS (proposal):** Engine sanitization must run before RPC serialization, then gateway validation must independently fail closed. Accept only exact diagnostic vocabulary entries; reject unknown/custom strings even when they arrive in the nominally safe field. Use the byte limit as an additional bound, not the security control. Never fall back to `event.errorMessage`, `Error.message`, cause, stack, or JSON.stringify(event). Validate provider/model against known shipped identifiers; arbitrary custom identifiers become `unknown`, since a character regex alone admits private account names or short secrets. Do not include conversation/work/session/account IDs in this line. Shared security detectors may reject additional unsafe values, but runtime allowlists or user security approvals must not authorize private logging. Basis: unrestricted OmoEvent at `W/src/omo/client.ts:18-22`; full-object serialization at `E/modes/rpc/jsonl.js:8-10`; detectors/allowlists at `W/src/security-check.ts:95-107`; `W/scripts/secret-rules.ts:89-100`.

### One gateway log line

**GUESS (proposal):** In Hub's deduplicated failed blocking-compaction branch, emit one `console.error("compaction_failed", JSON.stringify(fields))`. The only fields are failureKind/provider/model/error, each produced by the safe formatter. A synthetic example of the line is:

```text
compaction_failed {"failureKind":"account_blocked","provider":"anthropic-subscription","model":"claude-opus-5","error":"No request was sent: the account pool refused it locally."}
```

**GUESS (proposal):** Use `unknown` for unvalidated provider/model and the withheld diagnostic for missing/legacy/invalid error fields. JSON serialization must escape controls; do not interpolate raw diagnostic text into the log prefix. Keep safe diagnostics out of UI payloads and stored WorkWatcher details. Put the line after existing deduplication so duplicate terminal delivery does not repeat it. This proposal logs blocking failures only; warmup telemetry would be a separate scope. Basis: `W/src/hub.ts:1895-1918`; `W/src/hub.ts:2661`; `W/src/work-watch.ts:319-330`.

### Required unit and mutation guards

**CONFIRMED:** Existing local mutation infrastructure modifies code in copied targets, runs a control, samples fresh seeded mutants, fails on survivors, and writes seed/results. The notice suite currently samples eight mutants with a 120-second bound. Existing mutation regions cover classification, deduplication and watcher restoration, not a diagnostic sanitizer/logger. Sources: `W/test/mutation/compaction-notices.test.ts:13-38`; `W/test/unit/compaction-notices.guards.ts:269-280`.

**GUESS (proposal):** Extend the existing real-path fixtures rather than testing a mock classification implementation. Required unit guard cases:

1. Actual provider usage-limit formatter response with no pre-existing failure metadata becomes quota and remains quota through summary generation, RPC JSONL and Hub.
2. Actual AllAccountsBlockedError becomes account_blocked through the Claude stream, summary classification and Hub. Include mixed reasons, all-auth-blocked guidance, unknown reasons and the single-account guidance. Never infer quota/auth from the mixed sentence.
3. Explicit structured auth_missing/auth_expired remain auth; policy refusal remains refused; unknown prose containing auth/quota words remains provider. Metadata is the selected summary model's, not the conversation model's.
4. Execute each failed terminal route from section 1 and assert its safe failure field; cancellation and success do not create failure logs. Verify no original error text appears in the serialized terminal payload.
5. Capture the actual console sink while invoking real Hub `onEvent` for a failed terminal, duplicate terminal and old-engine terminal. Assert one line per deduplicated blocking failure, four parsed fields only, valid JSON and at most 512 diagnostic bytes. Exercise WorkWatcher persistence and replay to ensure diagnostics are absent there and in UI/history envelopes.
6. Generate synthetic adversarial inputs in tests, without recording their values in evidence: bearer/basic credentials, API keys, private-key blocks, JWTs, short secrets, account IDs, account labels, e-mails, current and foreign home paths, multiline/control/Unicode injection, nested causes and arbitrary conversation canaries. Inject them in error, errorMessage, cause, stack, provider and model. Include a recognized prefix followed by a sensitive or conversational suffix. Assert no canary or credential fragment reaches captured log bytes; compare the full parsed diagnostic against the closed vocabulary.
7. Include unknown natural-language conversation that matches no secret detector. It must still be withheld. This distinguishes true conversation exclusion from token-pattern masking. Reject a forged nominally sanitized `failure.error`, malformed objects/arrays and over-limit text without echoing them in a validation error.

Basis: existing real Hub private-marker guard `W/test/unit/compaction-notices.guards.ts:92-108`; legacy/unknown cases `W/test/unit/compaction-notices.guards.ts:135-151`; event-before-injection fixture `W/test/fixtures/compaction-ui.ts:26-43`; engine contract preservation check `W/test/contract/agent-request-rules.contract.test.ts:230-239`.

**GUESS (proposal):** Designate at least 20% of the new cases as mutation guards. Add actual source mutants that (a) classify pool refusal as quota or auth, (b) remove provider-scope gating for ChatGPT text, (c) drop account_blocked from an allowlist, (d) substitute the conversation model, (e) bypass engine projection, (f) bypass gateway validation, (g) append a raw suffix/cause, (h) forward arbitrary provider/model, (i) remove the byte bound, (j) interpolate unescaped text, or (k) bypass deduplication. Each mutant needs a deterministic killing assertion. Run bounded fresh seeded local samples; retain seed, mutant IDs, kill results and justified equivalent exclusions, never sensitive input/output values. Use direct event subscription before triggering async actions, not sleeps. Basis for the reusable runner and fixture pattern: `W/test/mutation/compaction-notices.test.ts:13-38`; `W/test/fixtures/compaction-ui.ts:26-43`.

**GUESS (proposal):** These checks establish the proposed closed-output contract over the real emit/serialize/Hub paths. They do not prove safety of arbitrary verbatim provider error logging. No such logging should be implemented. This investigation proposes tests; it did not run or add them.

## 6) request size and send evidence

### Where the engine knows the input size

- **CONFIRMED:** The first `inputTokens` estimate is available in `runExtensionCompaction` before model selection and authentication preparation. It estimates the messages to summarize plus turn-prefix messages, summary user prompt, system prompt and serialized tools. The engine passes it into `getCompactionModel(inputTokens)`. It is a local sizing estimate, not provider usage. Source: `E/core/extensions/builtin/compaction/speculative.js:154-177`.
- **CONFIRMED:** `estimateTotalTokens` sums `estimateWireTokens` for each message. The latter uses the shared token estimator plus a CJK-density correction from serialized content; it is not a provider tokenizer or a measurement returned by a provider. Sources: `E/core/extensions/builtin/compaction/overflow-retry.js:38-65`; `E/core/extensions/builtin/compaction/overflow-retry.js:87-92`.
- **CONFIRMED:** A second `inputTokens` estimate is available in `generateSummaryMessage` after `prepareProviderRequest`, conversion to LLM messages, turn-order normalization and tool-pair repair. It includes the resulting request-context messages, system prompt and tools. This is closer to the pending request than the model-selection estimate. It is still not the final wire payload: header/payload transforms and Anthropic payload sanitization occur later. Source: `E/core/extensions/builtin/compaction/speculative-summary.js:94-137`.
- **CONFIRMED:** The local context-budget check compares that second estimate plus reserved summary output tokens against the selected model's context window. It throws “Compaction request exceeds the selected model context budget” with `failure.kind=context_budget` before calling `summarizationStream`. Sources: `E/core/extensions/builtin/compaction/speculative-summary.js:110-122`; `E/core/extensions/builtin/compaction/speculative-summary.js:9-16`.
- **CONFIRMED:** Stream settlement returns `responseStream.result()` to the caller, so the assistant result, including its `usage` when supplied by the adapter, is available at the summary-generation boundary. The current error conversion constructs a new `SummaryRequestError` without copying usage. `compactionFailure` also does not carry either input estimate, provider usage or send state. Sources: `E/core/extensions/builtin/compaction/speculative-summary.js:140-151`; `E/core/extensions/builtin/compaction/speculative.js:224-248`; `E/core/extensions/builtin/compaction/speculative.js:26-45`.
- **CONFIRMED:** The successful compaction's `details.tokenEstimate` is another estimate: estimated conversation messages plus approximate summary tokens. It is not the provider-reported summary-request input usage, and should not be repurposed as such. Source: `E/core/extensions/builtin/compaction/speculative.js:273-289`.

### Provider-reported usage versus initialized counters

- **CONFIRMED:** The shared `Usage` contract distinguishes request-context usage from billing totals. `contextUsage.input` includes cached reads/writes for the latest request. `contextUsage=null` means no request measurement is available. When contextUsage is absent, the legacy contract treats billing counters as one request. Source: `P/types.d.ts:410-425`.
- **CONFIRMED:** ChatGPT's Codex adapter initializes usage counters to zero before even checking its API key. Therefore the existence of `usage` or a zero count does not prove that a request was sent or that usage was reported. Source: `P/api/openai-codex-responses.js:148-168`.
- **CONFIRMED:** Codex imports the shared Responses stream processor. On a terminal response with an actual `response.usage`, that processor sets input/output/cache counters. OpenAI `input_tokens` includes cached input; the adapter subtracts cache-read/write tokens from `usage.input` and stores those separately. For that single response, total input size is therefore `usage.input + usage.cacheRead + usage.cacheWrite`, not `usage.input` alone. Sources: `P/api/openai-codex-responses.js:32`; `P/api/openai-responses-shared.js:762-787`.
- **CONFIRMED:** Claude's SDK adapter likewise starts with zero billing counters and `contextUsage=null`. Its usage updater reads SDK `input_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens` and `output_tokens`. Request-level updates set contextUsage to the input/cache sum; query-level billing updates do not overwrite that request-context measurement. Source: `E/core/extensions/builtin/anthropic-subscription/stream-protocol.js:25-65`.
- **CONFIRMED:** Claude stream message-start/message-delta events update request-level usage. A successful SDK result can update query billing usage, and a failed SDK result can also carry billed usage. Thus a failure can have measured/billed usage; a failure is not evidence of zero input. Sources: `E/core/extensions/builtin/anthropic-subscription/stream-events.js:74-92`; `E/core/extensions/builtin/anthropic-subscription/stream.js:187-193`; `E/core/extensions/builtin/anthropic-subscription/stream.js:223-229`; `E/core/extensions/builtin/anthropic-subscription/stream.js:262-269`.

### Evidence of send versus local refusal

**CONFIRMED:** These are distinct evidence locations, not classifications based on elapsed time:

| Boundary | What the source establishes | Citation |
|---|---|---|
| Local input/context-budget rejection | The check throws before `summarizationStream`; no summary inference request is dispatched by that attempt. | `E/core/extensions/builtin/compaction/speculative-summary.js:110-122` |
| Authentication preparation throws or returns unusable credentials | The summary stream has not been called. This proves no summary inference dispatch on this path, not that auth preparation made no OAuth/credential-related network calls. | `E/core/extensions/builtin/compaction/speculative.js:169-193`; `E/core/extensions/builtin/compaction/speculative.js:224-225` |
| Claude account selection refuses | `selectAccount` throws `AllAccountsBlockedError` before that selected attempt's `runAttempt`; the provider guidance explicitly marks local refusal. | `E/core/extensions/builtin/anthropic-subscription/auth-lane.js:169-192`; `E/core/extensions/builtin/anthropic-subscription/failover.js:282-292`; `E/core/extensions/builtin/anthropic-subscription/affinity.js:110-121`; `E/core/credential-pool/classify.js:13-20` |
| Summary stream/runtime invoked | This alone is not proof of remote send: the Claude provider still performs local account selection after entering its provider path. | `E/core/extensions/builtin/compaction/speculative-summary.js:72-75`; `E/core/extensions/builtin/compaction/speculative-summary.js:122-137`; `E/core/extensions/builtin/anthropic-subscription/auth-lane.js:169-192` |
| Codex HTTP endpoint responds | The adapter awaited a POST, then receives actual response status/headers through `onResponse`. That is positive evidence of endpoint communication, not proof that a model executed or billed the request. A configured endpoint may itself be a proxy. | `P/api/openai-codex-responses.js:267-287` |
| Actual HTTP 429 | The adapter checks `response.status === 429` and attaches an HTTP provider diagnostic. This is explicit status evidence. A locally refused account-pool result is not an HTTP 429. | `P/api/openai-codex-responses.js:307-324`; `E/core/credential-pool/classify.js:13-20` |
| Transport throws before a response | The exception path can report network failure or response-header timeout. This path alone does not establish whether request bytes reached the endpoint. | `P/api/openai-codex-responses.js:267-282` |

**CONFIRMED:** A local pool-refusal note must be scoped to the refused attempt. The same failover operation can already have run another attempt, classified its failure, blocked that account, and then called `selectFn` for the next account. That next selection can throw `AllAccountsBlockedError`. Therefore the final local-refusal exception alone does not prove that the entire summary operation sent no earlier request. Sources: `E/core/extensions/builtin/anthropic-subscription/failover.js:282-305`; `E/core/extensions/builtin/anthropic-subscription/failover.js:339-373`; `E/core/extensions/builtin/anthropic-subscription/affinity.js:119-121`.

**CONFIRMED:** `context_budget` also has a separate post-provider-response path: `runExtensionCompaction` detects overflow in the returned assistant response and throws “Compaction input exceeds the provider context budget”. The category alone cannot distinguish that path from the local pre-check. Sources: `E/core/extensions/builtin/compaction/speculative.js:261-265`; `E/core/extensions/builtin/compaction/speculative-summary.js:115-117`.

**GUESS (proposal):** Define `requestSent` narrowly as evidence that a summary inference request reached the configured provider endpoint, not successful generation, billing, or any auth-related traffic. Do not infer `requestSent`, HTTP 429, quota, or auth from duration, a timeout name, stream invocation, generic start events, zero usage counters, or the presence of a failure category. An observed provider response/frame or a transport-specific confirmed send can establish true; an attempted fetch or SDK spawn without such evidence remains unknown. Basis: the local and transport branches above; initialized counters at `P/api/openai-codex-responses.js:148-168`.

### Proposed failure fields and gateway line extension

**GUESS (proposal):** Extend engine `failure` with:

```text
inputTokens: number | null
inputTokensSource: "estimate" | "provider" | null
requestSent: true | false | "unknown"
```

**GUESS (proposal):** `inputTokens` means the selected summary attempt's complete input size, including cached input but excluding output tokens. Choose a finite nonnegative integer with these rules:

1. Use `inputTokensSource="provider"` only when the adapter observed an explicit input measurement for that attempt. Prefer measured `contextUsage.input`. Otherwise use the cache-inclusive input sum only when the adapter confirms those counters describe that single request. Do not turn query-wide aggregate billing into one request's input.
2. Without measured provider input, use the second, request-context estimate with source `estimate`. Auth preparation failures occur before that estimate; retain the earlier model-selection estimate there instead. Document that earlier stage rather than claiming final wire size.
3. If no usable estimate/measurement was captured, set both token fields to null. A measured explicit zero is valid; an initialized zero is not provider measurement. Do not copy a preceding conversation turn's usage, and do not sum retry input sizes into this per-attempt field.

Basis: `E/core/extensions/builtin/compaction/speculative.js:161-193`; `E/core/extensions/builtin/compaction/speculative-summary.js:104-122`; `P/types.d.ts:410-425`; `P/api/openai-responses-shared.js:772-787`; `E/core/extensions/builtin/anthropic-subscription/stream-protocol.js:25-65`.

**GUESS (proposal):** Capture measurement provenance inside the provider adapter when wire/SDK usage fields are actually observed. A returned assistant `usage` object alone is insufficient. Carry the numeric data and provenance through `SummaryRequestError.failure`, stream errors, watchdog exceptions, `compactionFailure` and all failed terminal paths, just as section 5 proposes for the safe diagnostic. Preserve usage already observed when a later stream failure occurs. Basis: `P/api/openai-responses-shared.js:772-787`; `E/core/extensions/builtin/anthropic-subscription/stream-events.js:74-92`; `E/core/extensions/builtin/compaction/speculative.js:26-45`; `E/core/extensions/builtin/compaction/speculative.js:243-248`.

**GUESS (proposal):** Track send evidence per attempt and aggregate it for the terminal summary operation, because Hub emits one deduplicated failure line:

- For an individual attempt, set false only at an explicit local pre-dispatch failure: auth preparation, local size rejection, or provider-owned account selection refusal. Do not label an exception false merely because no response was observed.
- For the operation, true wins if any attempt has positive send evidence. False is valid only when all attempted paths are proven local/no-send. With no positive evidence and any unresolved transport/SDK attempt, use unknown.
- A late account-pool refusal must never reset an earlier true/unknown state to false. Similarly, `failure.kind=context_budget` must not force false when the failure came from a provider response.
- Keep token measurements associated with their own attempt and model. If the final local attempt has only an estimate, keep source estimate even when an earlier attempt makes the operation's requestSent true.

Basis: `E/core/extensions/builtin/anthropic-subscription/failover.js:282-305`; `E/core/extensions/builtin/anthropic-subscription/failover.js:339-373`; `E/core/extensions/builtin/compaction/speculative.js:261-265`; `P/api/openai-codex-responses.js:267-287`.

**GUESS (proposal):** Add the three fields to section 5's log format. This extends its earlier four-field schema and the corresponding exact-key test; it does not authorize raw payload logging. A synthetic first-attempt local-refusal example is:

```text
compaction_failed {"failureKind":"account_blocked","provider":"anthropic-subscription","model":"claude-opus-5","error":"No request was sent: the account pool refused it locally.","inputTokens":12000,"inputTokensSource":"estimate","requestSent":false}
```

**GUESS (proposal):** At the gateway, validate the numeric/enum fields and otherwise use null/null/unknown; do not parse `errorMessage` or duration to reconstruct missing evidence from older engines. Extend `compactionFailure` to preserve the fields explicitly. Continue withholding these diagnostics from UI/WorkWatcher details. Basis: `W/src/omo/client.ts:18-22`; `W/src/omo/client.ts:38-49`; `E/core/extensions/builtin/compaction/speculative.js:36-45`; `W/src/hub.ts:1895-1918`; `W/src/work-watch.ts:319-330`.

### Additional unit and mutation guards

**GUESS (proposal):** Extend the section 5 test contract with real-path assertions:

- A local context-budget failure reports the request-context estimate/source estimate and requestSent=false, and never invokes the summary transport.
- Auth preparation failure reports the available selection estimate/source estimate and false for inference dispatch; auth/refresh activity is not counted as summary send.
- First-attempt AllAccountsBlockedError reports false without guessing quota/auth or inventing HTTP status.
- Explicit provider input usage, including cached tokens, produces source provider; SDK query totals are not mistaken for request-context size.
- Initialized zero usage and missing usage retain the estimate, not provider provenance; explicit measured zero remains distinguishable.
- An observed HTTP response, including 429, proves communication; a timeout/network exception without evidence produces unknown regardless of its duration.
- A sent attempt followed by local pool refusal preserves operation requestSent=true; an unresolved attempt followed by local refusal preserves unknown.
- Provider-returned context overflow does not become requestSent=false just because the public failure kind is context_budget.
- Gateway capture still proves that none of the new fields, provenance handling or failure wrappers leaks raw errors, account identifiers, payloads or conversation text.

**GUESS (proposal):** Add actual code mutations that replace estimate provenance with provider, omit cache input, treat default zero as measured usage, mark stream entry as a confirmed send, turn an unknown timeout into false, overwrite earlier send evidence at a later local refusal, and derive 429 from elapsed time. These must be killed by the corresponding guards. Retain the bounded seeded local mutation workflow and at least 20% mutation-guard share described in section 5. Basis: `W/test/mutation/compaction-notices.test.ts:13-38`; `W/test/fixtures/compaction-ui.ts:26-43`.
