# Todo 10, attempt 4: root causes and changes per file

## Root causes (confirmed)

- V1. The exposure of a granted MCP tool compared only `[server, tool]`. `toolExposure` gave `JSON [server, tool]` (attempt-3 `src/agent/tool-catalog.ts:240-242`), `grantedToolNames` pushed `grant.operation ?? grant.toolName` (attempt-3 `src/agent/tool-delivery.ts:599-601`), and agent-control exposed every registration whose `toolExposure(descriptor.key)` was pushed (attempt-3 `host/omo-bridge/agent-control.ts:733-739`). `registeredAs` computed the live `registrationDigest`, but nothing compared it with the granted one. A server re-registering the same tool with another schema kept the grant (proved by `logs/ffB-contract.log`). The contract could not see it, because it seeded every grant with the placeholder digest `"d".repeat(64)`.
- V2. The guard module removed its own temp roots with `moveToTrash` (`host/omo-bridge/agent-execution.ts` `Bun.spawn(["/usr/bin/trash", path])`) in 8 places, so the timed mutation control included 8 process starts (proved by `logs/ffA-unit-spawn.log`).

## Changes

| File | Change |
| --- | --- |
| `src/agent/tool-catalog.ts` | `toolExposure` (240-243): an MCP grant is exposed as `JSON [server, tool, registrationDigest]`; other grants by name (unchanged). New `exposureOf(key, pushed)` (249-256), the one shared rule: `granted` when the exposure of the live key was pushed; `tool_changed` when an MCP exposure of the same server tool with another digest was pushed; else `null`. |
| `src/agent/tool-delivery.ts` | `enginePolicy` (106) keeps the engine's dispatch operation `JSON [server, tool]` explicitly (the engine authority matches that); `grantedToolNames(view, grants)` (599-602) pushes `toolExposure(grant.toolKey)` of each usable grant (none when access is blocked); both callers (341, 495) pass the view and grants. |
| `host/omo-bridge/agent-control.ts` | `grantedNames` (729-754) uses `exposureOf`: only a `granted` registration is exposed; a `tool_changed` one is kept in `suspended` and reported once per engine name and live digest as the warning `tool_changed:<name>` (`zgw.agent_warning`). The `tool_call` gate (1164) refuses a suspended name with `tool_changed` instead of `agent_tool_not_allowed`. |
| `test/unit/agent-isolation-t10.guards.ts` | Guards no longer remove temp roots (no `moveToTrash` import): `scratch()` records them in `GUARD_ROOTS`. Exposure sentinel rewritten for the digest rule; new sentinel for a re-registered and a stale-digest MCP registration; `EXPOSURE_REGIONS` adds `exposureOf` (explicit 7 lines) and the `tool_call` gate line. |
| `test/unit/agent-isolation-t10.test.ts` | Moves `GUARD_ROOTS` to the Trash in `afterAll`; new spawn-counter case. |
| `test/contract/agent-code-tools.contract.test.ts` | Grants carry real registration digests from the engine registry (`liveOf`, `registered` option, `grant()` after the binding, before the first push); `servers` option; new real-engine case for a re-registered tool and a stale digest. |
| `test/fixtures/agent-code-probe.ts` | Reports the registry's keys (`t10.registry` request, `t10.mcp_inventory` event on `senpi.rpc.mcp_inventory.changed`), computed with the product's `registrationOf` and `describeTool`. |
| `test/unit/agent-tool-request.guards.ts`, `test/unit/agent-collaboration-baseline.guards.ts`, `test/unit/agent-isolation-t01.guards.ts` | Shared-file edits, one call each: `grantedToolNames(view, grants)` instead of `grantedToolNames(policy)`. Same assertions. |

No engine patch, manifest, `src/engine/compat.json` or shipped manifest changed in attempt 4, so the candidate manifest hashes stay as attempt 3 re-derived them.

## Not changed (scope)

- Non-MCP grants are still matched by name: `non-mcp-finding.md`.
- The engine authority's MCP policy grant still carries no digest (`permission-system/dispatch.js` policyGrantMatches compares the operation). After this change a changed registration is never active and the agent-control `tool_call` gate refuses it, so the engine never receives such a call from the model. The engine-side digest is todo 1/8 design.
- The digest covers source, owner, name, schema and origin (BC3). A re-registration that changes only the description keeps its digest and stays granted. BC3 does not list the description. Recorded as a risk.
- An MCP tool whose new schema takes `cmd`/`code`-like arguments is classified as execution (`unclassifiedDescriptor`), but `policyExclusion` does not exclude an uncatalogued MCP grant (no catalog row: `src/agent/tool-catalog.ts:320-323` returns null; confirmed by code reading). If the owner grants such a registration, it runs. Pre-existing, outside V1. Recorded as a risk.
