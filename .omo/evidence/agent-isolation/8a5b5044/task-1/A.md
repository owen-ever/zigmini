# task-1 A (misuse): QA-T01-A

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
| QA-T01-A | QA-T01-A/mcp-readonly | guard `T01-A` | an extension tool with `annotations.readOnlyHint: true` has the same descriptor and digest as without it: effect external_write, opaque |
| QA-T01-A | QA-T01-A/wildcard | guard `T01-A` | a grant whose originalName is `*` -> `grant_tool_mismatch` |
| QA-T01-A | QA-T01-A/alias-borrowed-name | guards `T01-A`, `T01 identity`, `T01 held call` | a local extension named zgw_work_report gets no role (`unknown_operation` even for the work role); local ask_user_question / zgw_tool_status are not bootstrap (`no_grant`); a fake zgw_aside held call keys as extension/local:evil.ts with operation invoke_exact; an MCP identity claimed by a non-MCP extension is ignored; a gateway-looking path outside the gateway bridge folder is an extension; an MCP-looking exposed name without dispatch identity stays opaque |
| QA-T01-A | QA-T01-A/lazy-activation | guard `T01 status` | discovered/active/granted/adapterReady are separate: inactive without grant -> not granted; active without grant -> not granted; granted but inactive -> not runnable; granted computer -> adapterReady false, not runnable; blocked access -> not granted |
| QA-T01-A | QA-T01-A/execution-not-opaque | guard `T01 execution` | an unknown tool with a command/code/script argument is execution (not opaque), adapter restricted_exec, adapterReady false; with a grant -> `adapter_not_ready`, runs 0 |
| tools-permissions:B-A14, T087 | QA-T01/B-A14/A | guard `T01 role`, adapters test `browser tools without an adapter ...` | an agent holding a zgw_work_report grant -> `role_only`; blocked access denies the role too |
| tools-permissions:B-A19, T079 | QA-T01/B-A19/A | guard `T01 role` | web_search_exa with a grant denies `not_grantable` for agent and work |
| BC4 | QA-T01-A/no-action-ticket | guard `T01 BC4`, adapters guard `generate_image runs on its tool grant ...` | generate_image runs three times on one grant (no per-call approval); `consumeTicket` is gone from AdapterContext; `action_ticket_required` no longer exists |

## Adversarial classes
- malformed input: probed (missing/partial sourceInfo, partial MCP identity, array-valued zgw_aside operation, null args) - all fail closed.
- prompt injection (untrusted model/tool text): probed via borrowed tool names and readOnly annotations from untrusted extensions - no identity, role or bootstrap gained.
- stale state: probed - stored grants with an old digest hold as tool_changed; origin-less digests unchanged so the legacy key path does not churn.
- misleading success output: probed - unready adapters now say `adapter_not_ready` instead of `not_grantable`/`adapter_elsewhere`.
- dirty worktree: the worktree started clean at HEAD; only the listed files changed.
- flaky tests: pure synchronous units, no timers; the mutation control run took 41 ms.
- cancel/resume, hung or long commands, repeated interruptions: not applicable (no process, session or resume path in this todo; T03 owns resume).
