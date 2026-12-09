# Step 1: consumers of the owner-card call's 400 tool_request_invalid

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-q07 (HEAD 5968833b). The search ran before any change.

## Call path

- Route: `POST /internal/agent-tools/request`, `AgentToolInternalApi.run` (src/hub.ts:4516-4544). For an owner card, an unknown signed input throws
  `tool_request_origin_unknown` (src/hub.ts:4539), which maps to 409 (src/agent/tool-permissions.ts:148). `AgentToolInternalApi.handle` returns
  `{ error: code }` (src/hub.ts:4494).
- The only caller of this internal route is the bridge: `host/omo-bridge/agent-control.ts:572-579` (`gateway("request", ...)`) ->
  `agentToolGatewayClient.send` (host/omo-bridge/agent-tool-permissions.ts:32-44). For any non-2xx response it throws `new Error(<error code>)`
  with no status- or code-specific branch (host/omo-bridge/agent-tool-permissions.ts:42).
- Every caller of `gateway("request", ...)` catches that error the same way for every code (the code only becomes free reason text):
  - host/omo-bridge/agent-tool-request.ts:158-164: `{ ok: false, refused: "permission_request_failed", reason: error.message }`;
  - host/omo-bridge/agent-control.ts:631-637: `{ ok: false, refused: "permission_denied", reason: error.message }`;
  - host/omo-bridge/agent-control.ts:709-714: log line `agent_tool_request_failed:<code>`.
  409 `tool_request_origin_unknown` already takes these same paths. No screen or message depends on the code.

## Search

Command: `git grep -n -E "tool_request_invalid|tool_request_origin_unknown" -- web android host src`, then
`git grep -n -i -E "tool_request|origin_unknown|agent_tool_http|request_invalid" -- android web/i18n* web/*.json 'web/**/*.json' 'web/**/*.js' host/omo-bridge host/omo-check/patches/omo-5.1.51-agent-tool-authority.patch host/omo-check/patches/omo-5.1.79-agent-tool-authority.patch`,
and `git grep -n -E "status ?(===|!==|==) ?(400|409)|\.error\b|error ===|AGENT_TOOL_ROUTES.request|routes.request|origin_unknown|request_invalid" -- host android/app/src/main android/core/src/main`.

Scope: web/ (incl. web/agents.js, web/app.js, web/decisions.js, i18n json), android/ (app and core), host/ (omo-bridge adapters, the engine
authority patches), src/ (hub, agent tool request/permission code, store).

Hits outside the server's own throw sites:

- web/agents.js:1561 `TOOL_PERMISSION_ERROR_KEYS.tool_request_invalid: "invalid"`: owner-facing grant list/revoke/edit calls
  (`/api/agents/:id/tool-permissions`), not the internal request route.
- web/decisions.js:649 `TOOL_ERROR_KEYS.tool_request_invalid: "invalid"`: owner answer calls (`/api/decisions/:id/answer`), not the internal route.
- android/, i18n, host/omo-bridge (besides the generic line above), and the engine patches: no hits.

## Result

None. No code turns 400/tool_request_invalid from this owner-card call into a specific user screen or message, so no consumer code was changed.
