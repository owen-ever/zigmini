# agent-tool-authority (patch 10): port decisions, OMO 5.1.51 -> 5.1.79

Output: `host/omo-check/patches/omo-5.1.79-agent-tool-authority.patch` (it touches the same 6 files as the 5.1.51 patch). Paths below are relative to `node_modules/@code-yeongyu/`.

Absorbed hunks: none. 5.1.79 has no external permission authority, no `zgw.agent_tool_*` command and no `senpi.externalPermissionAuthority` registry (grep over the 5.1.79 senpi, senpi-codemode and omo-ai packages finds none).
Moved code: none. Every function the patch changes is still in the same file.

## Conflict blocks

### 1. senpi/dist/core/agent-session.js, `preflightToolCall`
- Upstream: the event-queue wait is now wrapped in `watchForStall` (it logs a warning if the wait stalls). Everything after the wait (signal, the Stop barrier, the extension `tool_call` hooks) moved inside a new `try { ... } finally { preflightWatch.stop(); }`. The signal is now `combinedToolCallSignal(options.signal, this.agent.signal)`.
- Gateway: right after the Stop barrier and before the extension runner, it calls `this._checkAgentToolStart(toolCall, args, options)` and returns its block/pending result.
- Resolution: keep the upstream structure as it is. Put the gateway check inside the new `try`, right after the barrier and before `const runner = this._extensionRunner`.
- Why: the authority must still run after the Stop barrier and before every hook, preset or extension answer. Inside the `try`, the stall watch also covers the authority check, so the watch is always stopped.

### 2. senpi/dist/core/agent-session.js, `executeTool` preflight options
- Upstream: adds `...(options?.signal === undefined ? {} : { signal: options.signal })` to the preflight options.
- Gateway: adds `agentToolOperationId` and `agentToolPath: "operation"` when `executeAgentToolOperation` runs a held operation.
- Resolution: keep both spreads (upstream first).
- Why: they set different keys. The signal makes a caller's abort reach the preflight. The operation id makes the authority re-check a held operation as a single run (it is denied, never held again).

### 3. senpi/dist/core/extensions/types.d.ts, end of file
- Upstream: adds `DeviceMachineConflictError`.
- Gateway: adds `ExternalToolStart`, `ExternalToolDecision` and `ExternalPermissionAuthority`.
- Resolution: keep both, upstream first.
- Why: they are independent declarations.

### 4. senpi/dist/core/extensions/builtin/permission-system/dispatch.js, top of file
- Upstream: rewrites the comment above `approvals`. The legacy loop passes the object unchanged; the prepared executor moves the approval with `transferDispatchApproval` (senpi#5795).
- Gateway: inserts the external authority registry and its functions above that comment (`registerExternalPermissionAuthority`, `hasExternalPermissionAuthority`, `checkExternalToolStart`, `requestExternalToolStart`, `settleExternalToolStart`, `createPolicyPermissionAuthority`, `externalDispatchCall`).
- Resolution: the gateway block followed by the new upstream comment.
- Why: the old comment was only context for the gateway insertion. The upstream comment text wins.

### 5. senpi/dist/modes/rpc/connection-handler.js, `get_state`/hello capability list
- Upstream: adds `SET_PERMISSION_PRESET_CAPABILITY`.
- Gateway: adds `"agent_tool_authority"`.
- Resolution: keep both, upstream first.
- Why: both are capabilities in one list. The gateway checks for `agent_tool_authority` before it pushes a policy.

### 6. senpi/dist/core/cursor-exec-bridge.js, `executeTool`
- Upstream: the hand-written validate, preflight and execute sequence was replaced by `createPreparedToolHost`. Preflight now runs in the host's `beforeToolCall`, which still calls `options.preflightToolCall?.(...)` (an optional call). A run-ownership wrapper (`ownedTool`) rechecks the run at execution.
- Gateway: fail closed when `options.preflightToolCall` is missing ("Tool permission preflight is unavailable"), then call it without `?.`.
- Resolution: keep the upstream prepared host. Inside `beforeToolCall`, return `{ block: true, reason: "Tool permission preflight is unavailable" }` when the hook is missing, and call `options.preflightToolCall(...)` directly.
- Why: the old code threw inside its own try, and the catch turned the throw into a tool error result. In the prepared host, a `beforeToolCall` block is the documented way to refuse a call: it gives the same error result and keeps the start/end lifecycle events. A missing hook must never let a Cursor exec frame skip the agent authority. Upstream passes the hook in `cursor-exec-bridge-session.js`, so the normal path is unchanged.

## Meaning fixes and meaning checks on cleanly merged lines

- connection-handler.js `zgw.agent_tool_resume`. This is a meaning fix. In 5.1.79, `handleClientInput` takes a fourth argument `{ interactiveUser, connectionOrigin }`, and every upstream RPC input path passes `connectionOrigin: turnOrigin()`. The `turn-origin.js` module uses it to mark whether a turn is delegated (cross-account) or local. Without it, an input with source `rpc` is marked `engine`. The continuation now passes `{ interactiveUser: false, connectionOrigin: turnOrigin() }`. `interactiveUser: false` keeps the 5.1.51 meaning: a host continuation is not a person's input, and the 3-argument call used that same default. `connectionOrigin` keeps the upstream fail-closed origin tagging, so a delegated connection cannot pass off a continuation as engine work. Not added: the upstream prompt-only admission checks `refusePromptAtMovedLeaf`, `admitInputChain` and `holdAutomaticInput`. The 5.1.51 patch did not route the continuation through `holdAutomaticInput` either, and the continuation carries none of the fields those checks read (`chainCount`). Adding them would change gateway behavior beyond the port.
- agent-session.js checks, all confirmed in 5.1.79:
  - `_toolDefinitions` entries still have `.definition.parameters` and `.sourceInfo.{source,path}` (see `_enforceConfiguredDefaultTools`).
  - `getDispatchIdentity(parameters, input)` is unchanged in `permission-system/dispatch-metadata.js`.
  - `sessionManager.appendCustomEntry`, `_emitEntryAppended` and `getEntries` still exist.
  - `executeTool(name, params, { signal, activateInactiveTool })` still activates lazy tools. It returns `{ content, details, isError? }`, which is what `executeAgentToolOperation` reads.
  - The new prepared-host and legacy-loop call sites (`beforeToolCall` and the `{ signal }` call) and the eval-only `executeTool` path all go through `preflightToolCall`, so the authority covers them.
- dispatch.js checks: the request fields used by `externalDispatchCall` (`toolName`, `toolCallId`, `input`, `identity.owner`) are unchanged. `identity.operation` still exists: `mcp/invocation.js` still builds `operation: JSON.stringify([server, tool])`. The two fences (at the start of `authorizeToolDispatch` and the synchronous re-check after the input comparison) merged cleanly at the same logical points.
- connection-handler.js other lines: `success`, `error`, `turnRequested`, `promptCalls`, `output`, `routingSessionId`, the `set_label`/`bash` cases, `streamingBehavior: "followUp"` and `clientInputId` handling all still exist with the same meaning. The raw-shell check before `bash` is unchanged.
- senpi-codemode/src/tool/eval-tool.ts (clean merge). In 5.1.79, `execute` splits into `execute` and `executeRun` and adds language inference (`language_inferred`). `enforceAgentIsolation` still wraps `parseEvalRequest`, so it sees the inferred language. A governed session still gets `language: "js"` with `isolate: true`, and anything else is refused. `isEvalControlRequest`, `EvalIsolateInvalidError` and the `isolate` request field still exist (`eval-request.ts`, `run-eval-cell.ts`). The proxy branch still refuses `isolate: true`, so a governed session behind a proxy still fails closed. `ctx` is still the fifth execute argument.

## Verification
- `bun port.ts emit 10` printed `"ok": true` (syntax check and exact round trip for all 6 files).
- No conflict markers remain in `resolved/`.
