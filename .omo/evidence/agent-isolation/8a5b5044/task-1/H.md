# task-1 H (normal): QA-T01-H

Command (final code, exit 0): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts`
Result: 85 pass, 0 fail, 2 files (log: `logs/qa-after-restructure-2.log`). Before the change the same command gave 69 pass (`logs/baseline.log`); with the new tests and the old production code it gave 66 pass / 19 fail (`logs/failing-first.log`).

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1`, branch `feat/agent-isolation-8a5b5044-w1`, HEAD `8f0255543a7f4eacc8f621e2ed6c4bfc209486e3` (changes uncommitted).
- `git diff --stat` (tracked files; new untracked files: `test/unit/agent-isolation-t01.guards.ts`, `test/mutation/agent-isolation-t01.test.ts`):

```
host/omo-bridge/agent-tool-adapters.ts  |  24 ++---
 src/agent/tool-catalog.ts               | 173 +++++++++++++++++++++++++++++---
 src/agent/tool-permission-types.ts      |  14 ++-
 test/unit/agent-tool-adapters.guards.ts |  27 +++--
 test/unit/agent-tool-adapters.test.ts   |  23 ++++-
 test/unit/agent-tool-catalog.test.ts    | 153 +++++++++++++++++++++++++++-
 6 files changed, 364 insertions(+), 50 deletions(-)
```
- Candidate engine: none. This todo has no engine patch and no `AGENT_TOOL_ENGINE_SOURCE`; the tests are pure gateway units. Engine facts were read only from the installed `~/.zigmini/omo/5.1.51-zgw.8` (read-only): `core/agent-session.js:3803-3817` (getAllTools returns `{name, parameters, sourceInfo}` of the winning definition), `:10137-10173` (base tools get `builtin:<name>`, an extension definition replaces a base tool of the same name), `core/source-info.js`, `core/resource-loader.js:455-474,1198-1219` (cli/system and bundled harness metadata), `core/extensions/loader.js:782-792` (`-e` extensions are temporary scope), `core/extensions/builtin/permission-system/dispatch.js:66-96` (engine policy still matches by name and optional owner/operation).
- Test isolation: unit tests only; `test/preload.ts` isolated home; scratch folders from `setup()` are removed by `disposeSetups` in `afterAll`. No process, PTY, browser or gateway fixture was started.

## Scenarios and observed values

| Audit / tool row | Named scenario | Assertion (test) | Observed |
| --- | --- | --- | --- |
| T001-T093 (all 93) | QA-T01-H/93-declarations | `T01-H: all 93 audited declarations registered from their real origins match ...` registers each tool through `registrationOf` from its real origin (harness `builtin:<name>`, MCP with dispatch identity, gateway bridge file) and compares name, owner, kind, adapter, operations, opaque with the audit `tool-inventory.md` table embedded in the test | 93/93 equal; the only catalog row outside the 93 is `zgw_merge` (route role_only, added after the audit baseline by a7ea9139) |
| T001-T093 + zgw_merge | QA-T01-H/one-route | guard `T01 routes`: `toolContract()` has 94 unique rows, each exactly one route of adapter/proxy/role_only/not_grantable; `requestable` equals AGENT_TOOLS (7) | 94 rows; not-ready adapter rows exactly computer, omo_browser_bridge, omo_desktop_toolkit, list_relocation_targets, relocate_session; each denies `adapter_not_ready` with execution counter 0 |
| X01 conditional x_search; P01-P10 | QA-T01-H/conditional-and-provider | `T01-H: conditional x_search and provider-native transforms are separate capabilities` | x_search: web/read/web_origin, availability conditional, default deny (no_grant), not in the 94; PROVIDER_CAPABILITIES P01-P10 each bound to an existing builtin logical tool (P05 $web_search, P08 generate_image, P09 bash, P10 tool_search, others web_search), availability provider_native, adapterReady false |
| T074 request_user_input, T075 tool_search, T078 ask_user_question, T091-T093 zgw_tool_* | QA-T01/tool-<name>/H | guard `T01 metadata_only` | own grant runs (2 runs for the two grant tools); bootstrap four run without a grant (4 runs); total runs 6 |
| tools-permissions:B-A13 | QA-T01/B-A13/H | existing `only the control plane is bootstrap` + guard `T01 metadata_only` | bootstrap set stays exactly ask_user_question, zgw_tool_catalog, zgw_tool_request, zgw_tool_status; tool_search and request_user_input need a grant |
| tools-permissions:B-F01 | QA-T01/B-F01/H | guard `T01 routes` | the full contract (94 rows, route, adapterReady, requestable) is now available from `toolContract()`; the agent-facing zgw_tool_catalog still lists AGENT_TOOLS (7) - widening that list is T25 (see doneclaim risks) |
| T087 zgw_work_report | QA-T01/tool-zgw_work_report/H | guard `T01 role` | the work role runs its own tool without a grant (allow; toolStatus runnable true) |
| roles-runtime:RR-03, collaboration:G01, operator-contracts:H-R06 | QA-T01/RR-03,G01,H-R06/H (RETAIN) | regression run of the unchanged `test/unit/agent-list-tool.test.ts` with 16 other catalog consumers | env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test <17 files> -> 318 pass, 0 fail (`logs/regression-final.log`); list code not touched |
| identity binding | QA-T01-H/winning-registration | guard `T01 identity` | harness base/ext/bundled/system-scope -> builtin/engine with origin (`builtin:read`, `builtin:tool-search`, `omo-ai/plugin/extensions/omo.js`); gateway bridge file -> gateway/gateway; MCP with dispatch identity -> mcp/server/tool; any other source -> extension/<source>:<stable entry> |
| reload | QA-T01-H/reload | guard `T01 reload` | same package entry under two engine install folders -> identical digest; zgw_aside registration digest equals `agentToolKey("zgw_aside")` |

## Counters
Executions observed through `AgentToolAdapters.run`: allowed paths ran exactly as asserted (metadata 6, BC4 5); every deny path recorded 0 executions.
