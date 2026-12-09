# Task 9 attempt 2: adversarial paths and lane classification

## One authority owner, actual target

The SDK constructs a session-scoped model runtime and matching registry. Its view intercepts prepareRequest, so stream, streamSimple, complete, completeSimple, prepared cache requests and retry preparation all carry the same owner. The root runtime is unwrapped when a session reuses another session's view; credentials and model catalog remain shared, authority does not.

After request preparation, the check uses prepared.model. After the caller's onPayload hooks, the same check inspects the final payload. A governed missing-model auxiliary call is an explicit error, never an implicit foreground-model fallback.

Call paths in the final candidate:

- sdk.js:115 binds the view before constructing AgentSession and ModelRegistry.
- speculative-summary.js:207 passes the provider callback's model.
- openai-remote.js:177 and :622 pass the stream/direct request target.
- openai-remote-responses-v2.js:78 passes the callback target.
- cache-keepalive/index.js passes the warm-request callback target.
- agent-session.js probe-back, btw/index.js, job-widgets/session-author.js and look-at/runner.js already use this session's runtime or registry. They therefore reach the same prepareRequest boundary without separate caller-specific guards.

## Lanes

Confirmed external tool owner: cursor-cli-oauth. Its stream launches spawnCursorCli with prompt/account/policy arguments, with no host payload or tool execution callback. The shared gateway/UI rule refuses this provider for registered agents. The engine also refuses the API identity, so another model entry cannot use that API to bypass the gateway guard.

Confirmed different structure: devin-agent. request.js:46 serializes host tool definitions; stream-state.js:24-25 and :76-115 return tool calls; devin-agent.js:93-94 ends the turn with toolUse. It has no onPayload, but this adapter contains no external agent/tool execution loop. Independent hidden vendor execution is not established and is not asserted. It is not denied.

Cursor API is checkable: cursor-agent.js:3758 invokes onPayload; :1358-1661 executes through host execHandlers. Claude SDK is checkable: stream.js:123 invokes onPayload; stock tools are host captured, and added name-form native tools now meet the final grant check.

All other audited chat/image adapters have onPayload; System One classifiers delegate to system-one-shared's callback, and Vertex Model Garden delegates to openai-completions. See `blocked.md`'s historical lane inventory for the full adapter list. No other external-tool-owning lane was found.

Gateway model definitions select provider/modelId, not an arbitrary API implementation. provider-composer.js:336-350 uses a registered provider's own transport, or an API from getApiProvider; selecting a different provider with the text cursor-cli-oauth as an unregistered API does not resolve to the CLI transport. The engine additionally checks the prepared API for extension-created aliases.

## State and adversarial classes

- Malformed payloads: unknown native names and SDK preset lists are refused; normal client declarations remain client tools.
- Prompt/late-hook injection: final checks run outside catch-and-continue hooks. Real registered late Claude hooks were tested.
- Stale authority: revoke-before-send and image-publication revocation remain covered.
- Session interference: native image bypass is per session; shared runtime reuse cannot inherit another session's authority.
- Dirty worktree/repeated interruptions: 31 initial entries were preserved, all attempt-1 records remain, and no commit or branch move occurred.
- Misleading success: image publication succeeds only through the output owner; refused sends and missing publications remain explicit errors.
- Hung commands/cancel: existing task-7 and cleanup contracts passed; no timer increase or skip was added.
- Real vendor behavior: not probed. Every model transport in these tests is local or synthetic.
