# Task 9 attempt 2 investigation

## Recovery

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2-t09`.
- Branch: `feat/agent-isolation-8a5b5044-w2e2-t09`.
- HEAD: `e80fe5afaf07eb0c25cb898c613335dfc2cc2e2b`.
- Initial status: 31 entries, exactly the attempt-1 records and changes described by the verifier. No partial attempt-2 changes were present.
- Runtime environment inspected through eval: provider `chatgpt-subscription`, model `gpt-6-astra`. No account selection was inspected or inferred.
- Shared E2 manifest SHA-256: `6ba5b04bd562aab08cf1b82c4634cbcfe5ebf446b976a5519df348a06d1e3435`. All 91 patched hashes matched before testing. The shared engine is read-only.
- Initial available disk: 28,892,924 KiB. Every heavy run must recheck the 15 GiB threshold.

## Confirmed code paths

Engine paths below are relative to the E2 engine's node_modules.

- V9-1: the attempt-1 runner patch falls back to the session model when `transformPayload` receives one argument. The actual sender is `@code-yeongyu/senpi/dist/core/model-runtime.js:860-989`; its prepared model can differ from the session and requested model. The final check must use this prepared model after hooks.
- V9-4: `core/agent-session.js:3441`, `core/extensions/builtin/btw/index.js:110`, `job-widgets/session-author.js:25`, and `look-at/runner.js:35` use the runtime directly. A session-scoped runtime boundary can cover them without trusting each caller to carry the correct model.
- Cursor CLI is an external agent: `core/extensions/builtin/cursor-cli-oauth/stream.js:429-440` launches `spawnCursorCli` with a prompt, model, account home and execution policy, but no gateway tool dispatcher or payload callback. This lane must be refused for registered agents.
- Devin is NOT confirmed to have Cursor CLI's structure. `@earendil-works/pi-ai/dist/api/devin-agent/request.js:46` serializes the host's tool definitions; `stream-state.js:24-25,76-115` returns tool calls as host-executed toolCall events; `devin-agent.js:93-94` ends with toolUse. No local external-agent launch or independent remote tool-execution loop appears in this adapter. Its missing onPayload callback is confirmed, but vendor-side independent tool execution is not. It must not be blanket-denied based on the previous inference.
- Cursor's API lane is distinct from Cursor CLI: `pi-ai/dist/api/cursor-agent.js:3758` calls onPayload, and `:1358-1661` routes execution through host execHandlers. It remains checkable.
- Claude SDK's adapter calls onPayload in `core/extensions/builtin/anthropic-subscription/stream.js:123`; its stock Read/Bash/Grep/Glob/MCP calls are captured by host hooks (`tools.js:45-62,125-157`). WebSearch/WebFetch added after those mappings require an explicit name-form check.

## Planned verification and artifacts

Use the existing task-9 guard and real-process harnesses for regression and mutation coverage, plus the existing agent API/model fixtures for lane save/start behavior. Run the requested task-9, registry/policy, adjacent task QA, call-path, typecheck and conditional Android checks. Keep the known 19 authority and 3 shared-sweep attachment failures separate.

Owned temporary roots, subprocesses, socket folders and cache links will be recorded before creation. Evidence stays under this attempt folder; earlier attempt records stay untouched. No production home, service, vendor or subscription calls are test inputs.
