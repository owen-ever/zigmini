# task-1 F (failure): QA-T01-F

Command (final code, exit 0): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy test -- bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts` -> 85 pass (`logs/qa-after-restructure-2.log`).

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

| Audit / tool row | Named scenario | Assertion | Observed |
| --- | --- | --- | --- |
| QA-T01-F | QA-T01-F/same-name-other-owner | guard `T01-F`: a grant for the harness `read` registration; the same display name re-registered by a local extension, by a gateway file, with a changed schema, and from another harness origin (`builtin:files`) | real read runs once (runs=1); local extension: `unknown_operation` / `no_grant`; gateway-file read: `unknown_operation`; changed schema and changed origin: `hold tool_changed` -> run throws `grant_not_active`; runs stays 1 (0 executions with the past grant) |
| QA-T01-F | QA-T01-F/reload-change | guard `T01 reload` | schema change and harness origin move (omo-ai file -> `builtin:subagents`) -> `reconcileGrant` suspended/tool_changed and `authorizeTool` hold; the old digest formula is unchanged for origin-less metadata, so stored keys of the legacy path stay valid |
| tools-permissions:B-A20 | QA-T01/B-A20/F | adapters test `an unclassified tool is opaque: its grant covers exactly the approved arguments, with no action ticket` + guard `T01 BC4` | exact-args grant runs exactly that call twice with no ticket; other arguments `scope_not_granted`, runs unchanged |
| T079 web_search_exa, B-A19 | QA-T01/tool-web_search_exa/F | adapters test `T01 B-A19: the internal search provider runs zero times even with a grant` | `not_grantable`, runs 0 |
| T074/T075 metadata grant | QA-T01/tool-*/F | guard `T01 metadata_only` | another agent `grant_agent_mismatch`, authority epoch `authority_epoch_mismatch`, lifecycle `lifecycle_epoch_mismatch`, revoked `grant_not_active`, foreign same-name `no_grant`; runs unchanged |
| unready adapters | QA-T01-F/adapter-not-ready | guard `T01 routes`, adapters test `T01: a relocation tool has no adapter yet` | with a grant: `adapter_not_ready`, runs 0; relocation no longer reported as `not_grantable` |

## Failing-first proof
`logs/failing-first.log`: the new and changed tests ran against the unchanged production code: 66 pass / 19 fail (missing registrationOf/toolStatus/toolContract, ticket still required, relocation not_grantable, computer adapter_elsewhere).
