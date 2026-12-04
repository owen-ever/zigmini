# Todo 25 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t25, branch feat/agent-isolation-8a5b5044-w5-t25, base d0103dc2.
Model: Claude Opus 5.5 (claude-opus-5-5).

## Resume point

- [x] Step 1: references checked against d0103dc2 bytes (below).
- [x] Step 2: fail-first reproduction on d0103dc2 bytes (src unchanged): fail-first.log (20/20 fail, exit 1) and fail-first-contract.log (3/3 fail at the missing API values; the first contract run stopped F at the open with omo_not_ready, a fixture readiness gap fixed by waiting for the gateway's own `omo` ready event as agent-api.contract does: debug-open.log).
- [x] Step 3: fix (src/agent/tool-permission-types.ts, tool-delivery.ts, tool-permissions.ts, api.ts, hub.ts, main.ts, host/omo-bridge/agent-tool-permissions.ts).
- [x] Step 4: tests + mutation sentinels. Dev runs: dev-check-2.log 53/0 with tsc; dev-mutation-1.log seed 1013954791 13/16 (3 survivors on pre-existing lines my regions swept in: route condition, cursor parsing; regions narrowed to the todo-25 lines and one guard extended with another server's MCP grant); dev-mutation-2.log seed 814326815 16/16.
- [x] Step 5: gate on the final bytes (gates/). Attempt 1 ran without AGENT_TOOL_ENGINE_SOURCE (fell back to the fully patched contract engine: 138 unit hash mismatches) and showed one real contract change (D8 key list pin); attempt 2 showed the agent-web source pin of the skills filter line. Both test files were updated and every gate step ran again on the final bytes; attempt logs kept in gates/attempt-1, attempt-2, attempt-3. Own contract engine ~/Developer/zigmini-gateway-wt/.t25-root/engines/zgw-contract-engine/5.1.79-3be88f96dda4a94a (5.1.79-zgw.10, built offline from the shared stock 5.1.79 + this tree's patches; this todo changes no engine file).
  Existing mutation specs re-anchored (MUTATION_REGIONS only): t05 adds `agentSkillsReport(` (the report parsing moved there from `appliedSkills`); agent-tool-request's `catalog(` region limited to its original 7 lines (the new `all` lines are todo 25's guards).
- [x] Step 6: H/F/A/mutation/cleanup, doneclaim.json; zigmini scan clean twice (scan.log, scan-2.log).

Resume point: done, not committed. Nothing running. Report sent to the orchestrator.

## Step 1: plan references vs current bytes

| Reference (plan) | Current bytes (d0103dc2) | Status |
| --- | --- | --- |
| PV-29 `tool-permissions.ts:262-270,1177-1202` (definition-only capability, no appliedRevision) | Lines moved. `list()` is now tool-permissions.ts:1361-1391. It returns `policy: AgentAccessView` only. No ACK value. web/agents.js:1608 `grantState` reads `policy.appliedRevision`, which no server code writes. | Confirmed gap (API side). |
| PV-29 web/agents.js capabilities | web/agents.js:662 `capabilities(merged)` still says "can web" from `tools.web: true`. That is web (todo 26). The API value it needs is the real grant/baseline/ACK state. | API part is todo 25; the rendering is todo 26. |
| PV-30 Android first page only | Android code (todo 28). API already pages with a cursor. | Not todo 25 code; contract kept. |
| PV-31 `hub.ts:2724-2740` saved skill menu vs applied snapshot | Done by todo 5: hub.ts:3309-3335 `commands()` filters by the live `zgw.agent_skills` manifest. agent-control.ts:1188-1203 resets the per-session state on a new session. | Menu fixed. Missing: an API that shows saved vs applied skills without opening a session (todo 5 DoneClaim handed "API state" to todo 25). |
| `interfaces.md` 348 rows | `ConvRuntime.modelOrigin` (hub.ts:418) and `models()` are separate from the tool ledger. | Keep separate: the ACK view must not read modelOrigin. |
| BC2/BC12 | Ledger has `installPolicy`/`activatePolicy`/`sessionPolicyAck` (tool-permissions.ts:850-912) from todo 2. Nothing combines them with the live binding for an API. | Gap. |
| Todo 2 handoff (doneclaim risks) | hub.ts:4792,4993 `/internal/agent-tools/policy-ack` still writes a one-step `revision` ACK from a signed agent-session call. `appliedRevision()` counts that kind, so `start()` treats it as applied. No production caller (bridge only declares the path, host/omo-bridge/agent-tool-permissions.ts:20). | Gap (QA-T25-A forged client value). |
| B-F01 (crosswalk T01+T25; todo 1 handed "widening" to 25) | `catalog()` (tool-permissions.ts:1044) and the agent's zgw_tool_catalog (host/omo-bridge/agent-tool-request.ts:52-62) list only AGENT_TOOLS (7). `toolContract()` (tool-catalog.ts:337) has every catalogued tool with availability, route, adapterReady, requestable. | Partial. See "Broken premise / decision candidate". |
| Acceptance "deprecated/blocked/unsupported" | Catalog rows know `not_provided` (T054-T057), `role_only`, `not_grantable`. The owner API does not return them. | Gap. |

## Broken premise / decision candidate (not decided here)

B-F01 "widening" has two separate parts:

1. Show every catalogued tool with its real state in the owner catalog API. This needs no new policy: it is a read of `toolContract()`. Done in todo 25.
2. Let the owner add, or the agent request (zgw_tool_request / zgw_tool_catalog), tools beyond the 7 AGENT_TOOLS. This changes which tools an owner can grant from the editor and which an agent can ask for. Some of them (computer, omo_browser_bridge, omo_desktop_toolkit) have no enforcing adapter (adapterReady false) and would run unrestricted once granted (tool-catalog.ts:313-318 comment). The agent-facing list is in host/omo-bridge/agent-tool-request.ts, outside the todo 25 file list, and the web/Android names live in todos 26/28. Not changed here. Reported to the parent as an operator decision candidate.

## API contract defined by todo 25 (for todos 26 and 28)

`GET /api/agents/:id/tool-permissions` (owner principal, paged as before). The fields that existed stay unchanged. New fields:

- `mode`: `"legacy" | "managed"`.
- `baseline`: the tools a legacy agent keeps by name (LEGACY_SESSION_TOOLS) without a grant; `[]` for a managed agent. Never a grant.
- `application`: the policy ACK of the agent's live sessions:
  - `policyRevision`: the stored revision.
  - `state`: `"applied"` only when at least one session is open and every open session has activated exactly this revision, with this policy digest, under its current binding. `"pending"`: every open session is bound, but at least one has not activated this revision yet (no ACK, install only, or an older revision). `"unknown"`: at least one open session has an ACK that cannot be checked (a row an earlier gateway wrote, the ACK of another binding, or no live binding). `"no_session"`: no open session; the policy applies at the next open, before its first turn.
  - `appliedRevision`: the revision every open session has activated under its current binding (the lowest one); `null` when any open session has none, or no session is open.
  - `sessions[]`: `{ convId, state, revision }`, state one of `applied | installed | pending | stale | unknown | unbound`.
- `policy.appliedRevision`: the same value as `application.appliedRevision` (older clients read it there: web/agents.js grantState).

`GET /api/agents/:id/tool-permissions/catalog`: `tools` unchanged (the owner-addable list). New `all[]`: every catalogued tool `{ toolName, sourceKind, ownerId, originalName, state, adapterReady, granted }`, state one of `addable | baseline | not_offered | blocked | unsupported`.

`GET /api/agents/:id/runtime` (trusted web only, like the other /api/agents routes): saved vs applied without opening a session. `{ convId, definitionSha, recordedSha, session, skills }`; `session` is `"open"` or `"none"`; `skills` is `null` without an open session, else `{ state: "applied" | "not_ready" | "unknown", appliedSha, manifest, items: [{ name, state }] }`. The saved list is `fields.skills` of `GET /api/agents/:id`.

Never mixed in: `modelOrigin` (348) is not read for any of these values.

## Bugs found (for todo 29 notes; not written to docs/patch-notes-next.md here)

- B-t25-1 (cause confirmed by code and run): the t05 mutation spec's region `const bindFrom = (registrations: readonly SkillRegistration[] | null) => {` no longer exists since todo 19 (3d7344f8) added `final = false`; on d0103dc2 `bun scripts/mutation-run.ts agent-isolation-t05` fails its gateway suite with `mutation_anchor_missing` before any mutant runs (gates/attempt-3/g-mutation-t05.log). Fixed here: the anchor names the current signature (test/unit/agent-isolation-t05.guards.ts MUTATION_REGIONS only).
- B-t25-2 (confirmed by mutation run): with the anchor fixed, the t05 gateway guards do not kill host/omo-bridge/agent-control.ts:978 equality-flip in todo 19's late-binding check (`registrations.some((entry) => entry.name === name)`), seed 670094820. A guard gap in todo 19's code; not fixed here (owner: todo 19 / integration).
- B-t25-3 (estimate): `test/unit/engine-compaction-original-lab.test.ts` "the lab runs the patched code from a check-omo layout" fails with `engine_hash_mismatch:.../session-router-close.js` on pristine d0103dc2 and on the final tree alike when the contract engine is built from the shared stock 5.1.79 copy (gates/c418-pristine.log, c418-final.log). Likely the lab's stock/candidate layout from this build method, not product code; not reproduced further.
- Known, unchanged: T12 generate_image fails only in the shared unit run and passes alone (gates/g-t12-alone.log 8/0; same as the todo-23/24 gates).
