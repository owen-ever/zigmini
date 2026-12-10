# Resolved test-infrastructure checkpoint

The orchestrator resolved this checkpoint in the current session: use an owned APFS clone of the full versioned engine root. Both AGENT_TOOL_ENGINE_SOURCE and ZGW_CONTRACT_ENGINE_CACHE now point within that clone. The shared E2 engine and its modified-notice mtime/content remain observation-only. Work resumed; the historical checkpoint below is not the current completion claim.

Task 9 attempt 2 is incomplete. Implementation stopped when the required harness invocation was found to conflict with the explicit shared-engine read-only rule. No commit was made.

## Confirmed blocker

The required cache symlink points at `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine`.

1. `scripts/test-split.ts:114-116` calls `buildContractEngine()` when ZGW_OMO_BIN is absent.
2. `scripts/mutation-run.ts:150` does the same.
3. `test/fixtures/contract-engine.ts:104-115` resolves the cache symlink and calls `buildPatched()`.
4. `src/engine/install.ts:107-112` handles an already-existing destination by verifying hashes, relocating symlinks, and calling `writeModifiedNotice()`.
5. `src/engine/install.ts:137-140` unconditionally writes `ZIGMINI-MODIFIED.md`.

Thus the requested mutation/test-split commands would write into the shared engine even when every one of its 91 hashes matches. Neither command was started. No write to the shared engine was attempted.

This is a traced code-path finding, not a vendor inference. It is independent of V9-1 through V9-4. The previous verifier also observed a byte-identical notice rewrite, but this conclusion comes from the current source.

The plan owner must choose between:

- An owned cache clone instead of the explicitly required symlink to the shared root.
- A separately authorized harness fix that makes an already-valid contract cache genuinely read-only.
- Direct test/mutation entrypoints that bypass buildContractEngine, if those may replace the specified runner commands.

Do not set ZGW_OMO_BIN to work around this; that reintroduces V9-H1.

## Implemented, partially verified

- `host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch`: the SDK now gives each session a scoped view of its shared model runtime. The prepareRequest boundary captures the prepared target model and checks after payload hooks. Direct runtime sends, retries, and auxiliary sends share this boundary. Runtime state and credentials remain shared; session authority does not.
- The runner requires the actual auxiliary model instead of substituting the foreground model. Speculative summary, both OpenAI remote compaction implementations, and cache keepalive pass it.
- The final fence interprets Claude SDK WebSearch and WebFetch as web_search and webfetch; host-captured SDK tools remain host dispatched; unknown native names and preset tool lists are refused for governed sessions.
- The engine refuses cursor-cli-oauth by provider or API at startup, model switch, and provider preparation when an external authority governs the session.
- `web/agent-model-lanes.js` is the shared gateway/UI lane classification; `src/agent/model-lanes.ts` exposes the typed refusal and localized explanation.
- `src/agent/api.ts` checks agent creation, definition saves, defaults saves and preview before writing.
- `src/hub.ts` checks stored-model startup and conversation-specific selection; global changes do not switch registered agents to the blocked lane. Main startup remains allowed.
- `src/main.ts` reports the stable lane error as HTTP 400 for model-setting requests.
- `web/agents.js`, `web/agents.d.ts`, `web/app.js`, `web/i18n/agents.js` keep an unavailable saved pair selected and disabled, exclude it from choices, and show an English/Korean explanation. A stored blocked pair is recognized even when absent from the available model list.
- `test/contract/agent-tool-provider-process.contract.test.ts` adds a real `omo-ai/bin/omo.js --mode rpc` side-request case and explicit candidate-input overrides for fail-first. The exact old one-argument call is reproduced.
- `test/unit/agent-isolation-t09.guards.ts` adds runtime, runner, Claude-name and external-lane guards. `test/unit/agent-model-lanes.guards.ts` and `.test.ts` exercise save/start/preservation/other-lane behavior and the editor selection model.
- `test/mutation/agent-isolation-t09.test.ts` adds mandatory SDK-scope/runner-target mutants and a fresh-seed lane suite. These additions are NOT RUN.

## Operator-visible behavior in the current changes

- A saved Cursor CLI model is retained, not deleted or rewritten.
- Web editor: `cursor-cli-oauth/<model>` is shown with “unavailable for agents” / “에이전트에서 사용 불가”, plus the explanation that its tools bypass gateway checks and another model must be chosen.
- Session startup emits `agent_model_lane_unsupported` and a message containing the saved provider/model plus the same plain-word explanation.
- Android currently has no native agent definition editor in this tree. Its existing error-event renderer (`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:211`) displays the server message in the chat. The global model picker remains unchanged. This is code-path evidence only; no Android screenshot or runtime QA was performed.
- No Android source changed, so the conditional Android build was not triggered.

## Lane findings

Confirmed: cursor-cli-oauth launches an external agent without a payload/tool-dispatch boundary and is blocked.

Confirmed: Devin serializes host tool definitions and returns toolCall/toolUse to the host (`pi-ai/dist/api/devin-agent/request.js:46`, `stream-state.js:24-25,76-115`, `devin-agent.js:93-94`). It lacks onPayload, but does not implement Cursor CLI's independent external-agent loop. Independent vendor-side tool execution remains unproven. Devin is not blanket-denied.

Confirmed: Cursor API has onPayload plus host execHandlers (`pi-ai/dist/api/cursor-agent.js:3758,1358-1661`). Claude SDK calls onPayload and captures stock tools in host hooks. Both stay allowed.

The other send-capable APIs inspected were anthropic-messages, azure-openai-responses, bedrock-converse-stream, google-generative-ai, google-vertex, mistral-conversations, openai-codex-responses, openai-completions, openai-responses, pi-messages, openai-images and openrouter-images; each has an onPayload boundary. The two System One classifiers delegate to system-one-shared.js:138, which has the callback. Vertex Model Garden delegates to openai-completions (`transport.js:29-41`). No additional registerProvider call was found in the 24 inspected omo-ai plugin extension JavaScript files.

## Remaining verification and implementation audit

- Run the corrected real-process regression on the new candidate; only its fail-first run is complete.
- Run the full requested plan QA, task-9 in-process contracts, registry/policy gate, task-7/8 QA and complete call-path tests.
- Audit the new engine runtime scoping against real registered startup/model-switch/restore and late Claude hooks. Unit guards are not a substitute for those contracts.
- Update the engine's ProviderRequestPreparation declaration, which still declares one transformPayload argument. No type declaration patch has been written yet.
- Check custom provider/API aliases at the gateway definition-save boundary; the engine guard handles API aliases, but definition records carry only provider/modelId.
- Run TypeScript again after the two test typing fixes.
- Run the fresh-seed mutation suites; no current seed or survivor count exists.
- Perform actual web/Android display validation. BrowserSkill doctor reported no daemon. Aside CLI was not invoked because it executes an agent prompt; no additional model invocation was authorized. No browser was launched.
- Revalidate the known 19 authority failures and 3 shared-sweep attachment failures. They were not rerun or changed here.
- Finish the QA index and full H/F/A evidence. Attempt-1 records and index entries remain intact.

## Candidate integrity

Candidate manifest SHA-256: `90fc0d853a9fbf4b15889b0982134e3fba795ec73b1143fb24912f99892c25cd`.

The ordered applier used t02, t03, t05, t07, t08, t09. All 36 candidate entries match the constructed clone in the latest unit run. The shared E2 tree matched all 91 shipped hashes before and after this session's tests. `src/engine/compat.json` and the shipped manifest are unchanged.

Shared-file edits: candidate hashes for the already-listed sdk.js, runner.js, dispatch.js and agent-session.js were recomputed. Four auxiliary source entries were added. No earlier candidate patch was edited.
