# Todo 10, attempt 4: are non-MCP grants also matched by name only?

Answer: yes (confirmed by code flow). Not fixed here, because the fix would widen the scope beyond the shared exposure rule (see "Why not fixed").

## Code flow (worktree after attempt 4)

1. Push. `src/agent/tool-delivery.ts:107` pushes a non-MCP grant to the engine as `{ toolName: originalName, resources }`, with no owner and no registration digest. The engine authority matches it by tool name (`permission-system/dispatch.js` checkStart, as described at `src/agent/tool-catalog.ts` policyExclusion's comment).
2. Exposure. `src/agent/tool-delivery.ts:599` `grantedToolNames` gives each usable grant's `toolExposure`, which for a non-MCP key is its `originalName` (`src/agent/tool-catalog.ts:240-242`).
3. Resolution. `host/omo-bridge/agent-control.ts:738-754` `grantedNames` calls `exposureOf(descriptor.key, pushed)` (`src/agent/tool-catalog.ts:249-256`). For a non-MCP key it answers `granted` when the name was pushed and `null` otherwise. It never compares the live `registrationDigest` that `registeredAs` computes (`describeTool(registrationOf(...))`).
4. Owner check. `agentRefusal` (`host/omo-bridge/agent-control.ts`, the `toolContract().find(...)` row check) refuses a catalogued name won by another owner (`tool_changed`), so another source cannot borrow a catalogued name. But a re-registration by the same owner with another schema (for example an engine update that changes a builtin's parameters, or an extension's own tool) keeps its name, owner and source. That case is still exposed and runs under the old grant.
5. The digest-aware rule that exists, `reconcileGrant` (`src/agent/tool-catalog.ts:370`, used by `authorizeTool`), is called only from `AgentToolAdapters` (`host/omo-bridge/agent-tool-adapters.ts:418`). As the policyExclusion comment says, that path has no production caller for registered agents.

So for non-MCP tools the cause is the same as V1: the exposure compares names, not the registration digest.

## Why not fixed in todo 10

The code change in the shared rule would be one line: drop the `sourceKind !== "mcp"` branch so every exposure carries its digest. Its effects reach other subsystems:

- Legacy grants. Migrated agents hold grants whose digest is `LEGACY_REGISTRATION = "legacy:unbound"` (`src/agent/definition.ts:184-192`). By design that digest never matches a registration, and the first use is meant to ask the owner again. Today only name matching keeps those grants working. With digest-bound exposure, every migrated agent's knowledge read/write, history and web grants would stop being exposed at once. No card path exists for an unexposed builtin tool: `requestable()` offers only zgw_aside, the request tools and, for managed sessions, the web and execution tools. That is a migration and re-grant flow change (todo 1/2/8 and the migration owner), not todo 10.
- Engine updates. A builtin's digest includes its parameters and stable origin (`registrationDigest`, `src/agent/tool-catalog.ts:269-273`). Every engine update that touches a builtin schema would suspend every builtin grant of every agent. Whether that is wanted needs an owner decision (BC3 says yes; the operator experience needs a re-grant path first).
- Tests. About 40 unit guard files seed builtin grants with placeholder digests (`git grep -l 'repeat(64)' test`). They are todo 1-8 fixtures.

Recommendation (for the plan owner): bind non-MCP exposure to the digest in the same `exposureOf` rule once a re-grant path exists for builtin and extension tools (a card the owner can answer for a suspended registration, and a migration from `legacy:unbound` to the live digest). Until then the gap is: a same-owner re-registration of a non-MCP tool with another schema runs under the old grant.
