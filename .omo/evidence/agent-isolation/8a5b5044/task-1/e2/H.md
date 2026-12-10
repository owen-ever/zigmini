# task-1 E2 H (normal): QA-T01-H on engine E2 (OMO 5.1.79)

- Worktree: `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2`, branch `feat/agent-isolation-8a5b5044-t01e2`, HEAD `407ee70a991e54e77743d4a98ca78207d4980ffd` (integration branch with the E2 port and current dev). Changes uncommitted.
- E2 source (AGENT_TOOL_ENGINE_SOURCE): `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw`. Before use, all 91 files equal `patchedSha256` of `host/omo-check/patches/omo-5.1.79-gateway-port.manifest.json` (0 missing, 0 mismatches).
- Every heavy command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, in the foreground, one command per slot, with `df -k ~` checked first (lowest free space before a run: 81.6 GiB). Per-run exit codes and durations: `runs.json`. Logs are in `logs/`, with the home folder written as `~` and the temp folder as `$TMPDIR`.
- Decision: operator decision 2026-11-21, command_seq 64, option B (`.omo/ulw-execute/agent-isolation-8a5b5044/decision-tools-5179-20261121.md`). Crosswalk rows T054-T057 and T094-T096.

## Changes (git diff --stat)

```
host/omo-bridge/agent-tool-adapters.ts             |   2 +
 src/agent/tool-catalog.ts                          |  21 +-
 src/agent/tool-permission-types.ts                 |   9 +-
 test/contract/agent-tool-registry.contract.test.ts |  26 +-
 test/mutation/agent-isolation-t01.test.ts          |   2 +-
 test/unit/agent-isolation-t01.guards.ts            | 116 +++-
 test/unit/agent-isolation-t01.registry.json        | 601 +++++++++++++++------
 test/unit/agent-tool-adapters.guards.ts            |   4 +-
 test/unit/agent-tool-catalog.test.ts               |  54 +-
 9 files changed, 640 insertions(+), 195 deletions(-)
```

| File | Change |
| --- | --- |
| src/agent/tool-permission-types.ts | `ToolAvailability` gains `not_provided` (an audited engine tool the engine baseline no longer registers). `RestrictionAdapter` gains `owned_thread`. |
| src/agent/tool-catalog.ts | `NOT_PROVIDED_TOOLS` = thread_bind, thread_unbind, thread_rebind, thread_bindings. Their rows stay in the audited owned_session row with availability `not_provided` and `grantable: false`. New engine row thread_close and thread_archive (session/control/control_owned, restriction adapter `owned_thread`). New entry js_kernel_guard (builtin/engine, exec/execution/execute, `role_only` with `roleOnly: "work"`). `adapterReadyOf` is false for `owned_thread` and for `not_provided` rows. |
| host/omo-bridge/agent-tool-adapters.ts | `case "owned_thread"` shares the `relocation_target` branch, so it denies with `adapter_not_ready` before any grant is used. |
| test/unit/agent-isolation-t01.registry.json | Re-recorded on E2 (81 tools). The top-level `displayKeys` (renderCall, renderResult, evalOnly) and `keyOrder` are new, and each tool lists its own `displayKeys`. |
| test/contract/agent-tool-registry.contract.test.ts | Runs on E2. The ToolInfo key check is exact per tool: the base keys plus only the display keys the registry lists for that tool, in engine order. Unknown keys still fail. The live row also compares `displayKeys`. New assertions cover the routes of thread_close, thread_archive and js_kernel_guard, `adapterReady` false for close/archive, and the four not-provided tools absent from the live registry with their row marked `not_provided`/`not_grantable`. |
| test/unit/agent-isolation-t01.guards.ts | Comments and ENGINE_ROOT now name E2. New mutation regions: the not-provided mapping, `adapterReadyOf`, and the adapter `relocation_target`/`owned_thread` case. NOT_READY adds thread_close and thread_archive. The routes guard counts 97 rows. 3 new guards (5.1.79 absent, 5.1.79 new, 5.1.79 role). |
| test/unit/agent-tool-catalog.test.ts | T01-H: the absent names are now the 4 not-provided ones plus the 11 that never come from the engine registry, in audit order. The 4 are registered as on E1 (the omo-ai plugin). The rows outside the 93 are thread_close, thread_archive, js_kernel_guard and zgw_merge. New test: T01-H 5.1.79 covers the 96 rows. |
| test/unit/agent-tool-adapters.guards.ts | The session-list guard expects thread_bindings to be `not_grantable` (it was `allow`). |
| test/mutation/agent-isolation-t01.test.ts | Only the target description string changed. |

sha256 after the change:
```
{
 "host/omo-bridge/agent-tool-adapters.ts": "2b3390e7d8dc4cbe9df4b11ffffa7bfeb97dbec5c78e535c81ccb7ce68d7164b",
 "src/agent/tool-catalog.ts": "398c00413f52ac5ba1c92bdd1bd86b843b72c8498ea34df1a9b74710672a7852",
 "src/agent/tool-permission-types.ts": "583bdcdd2631a04f083a7c984215a568f6e47701546ca46fe11f0a2f4bd4a5c9",
 "test/contract/agent-tool-registry.contract.test.ts": "6ae6869a14db20f08fd29ead7934d70e07af5d459f233a25c0a560d62bd5bff6",
 "test/mutation/agent-isolation-t01.test.ts": "36df0aa7af949a9e6ac53c667b19ab7e833a85caa548205cea5a1eebd3ca78c1",
 "test/unit/agent-isolation-t01.guards.ts": "6793fd72f2752aae292e624878ac561c749a72f441efb764c25be486c868cf51",
 "test/unit/agent-isolation-t01.registry.json": "9465c27559d2d63cd6961f2d1ee5a9af1b7d5dbe7febcca7f432abe9cc3b6897",
 "test/unit/agent-tool-adapters.guards.ts": "e8e73a6e97bcb3884286ca738d624ac27d3f15eb2f9ba1ddf804a1c8eb4bb63a",
 "test/unit/agent-tool-catalog.test.ts": "4f92d42e27e0efdcb1d4fb8911dc8735c8d43572adf9fc354e1bdb1a012f3b22"
}
```

## Recording (todo 1's own method)

A scratch copy of the registry contract test ran once. It used the same APFS clone with the manifest hash check, isolated home, no auth, the same `-e` dump extension, and the same local stdio MCP fixtures; only the assertions were replaced by a JSON write. Run `r1-record-e2-registry`: exit 0, dumps session_start 76 and mcp_inventory 82 (including the probe), processesLeft 0. The scratch test and its output were moved to the Trash.

Result compared with the E1 fixture (it matches registry-diff.md exactly):

- 4 removed: thread_bind, thread_bindings, thread_rebind, thread_unbind.
- 3 added: js_kernel_guard ("JS kernel guard"), thread_archive ("Archive session") and thread_close ("Close session"). All three are eval exposure from the omo-ai plugin, with no dispatch identity.
- 26 exposure changes.
- 0 changes to label, sourceInfo or dispatch identity.
- cliExtension is unchanged.

Key orders seen: 5. Every one is the 13 base keys in E1 order plus a subset of renderCall/renderResult (after permissionParser) and evalOnly (last). There are 0 other keys, no namespace/annotations users, and each tool has the same display keys in both dumps.

## Results

| Run | Command | Result |
| --- | --- | --- |
| r0 (fail-first, HEAD code) | bun test test/contract/agent-tool-registry.contract.test.ts | exit 1: the ToolInfo key assertion fails (renderCall, renderResult received) |
| r4 (new code) | same | exit 0, 1 pass, 262 expect() calls. `AGENT_TOOL_REGISTRY {"manifestRevision":1,"dumps":2,"sessionStartTools":76,"registered":81,"mcp":6,"opaque":0,"routes":{"adapter":80,"role_only":1}}`, processesLeft 0 |
| r3 plan QA | bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts | exit 0, 89 pass / 0 fail (85 before plus 4 new tests) |
| r5 (fail-first: new tests with the three product files from HEAD) | same | exit 1, 82 pass / 7 fail: routes, 5.1.79 absent, 5.1.79 new, 5.1.79 role, T01-H 93, T01-H 5.1.79 (96 rows), adapters session-list guard. The product files were restored afterwards (sha256 equal). |
| r2 | bunx tsc --noEmit | exit 0 |
| r6 call-path units | bun test test/unit/agent-isolation-t03.test.ts test/unit/agent-tool-continuation-action.test.ts test/unit/agent-tool-permissions.test.ts test/unit/agent-tool-request.test.ts test/unit/agent-control.test.ts | exit 0, 147 pass / 0 fail |
| r7 call-path contracts | bun test test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-control-native.contract.test.ts test/contract/agent-tool-engine.contract.test.ts | exit 0, 10 pass / 0 fail (including the authority boundary inproc 9/0) |
| r8 known failures | bun test test/contract/agent-api.contract.test.ts test/contract/agent-collaboration-gaps-restart.contract.test.ts test/contract/agent-maintenance.contract.test.ts test/contract/agent-session-resume.contract.test.ts test/contract/attachment-flow.contract.test.ts | exit 1, 8 pass / 19 fail, 22 `agent_authority_unsupported` lines. The same 19 as e2-port/verify.md section A: agent-api 8, gaps-restart Q-10 x4, maintenance 1, session-resume 1 (stale QA 11/12/13), attachment-flow 5 (Q06, J01 ux/isolation/traversal/revoke). These are the todo 2 gate; they are not caused by this change and were not touched. |

How the call-path set was chosen: `git grep` for importers of src/agent/tool-catalog.ts, src/agent/tool-permission-types.ts, host/omo-bridge/agent-tool-adapters.ts, the t01 guards, the catalog/adapters guards and the registry fixture, plus the product consumers of `describeTool`/`toolContract`/`heldToolRequest` (host/omo-bridge/agent-control.ts, agent-tool-request.ts, src/agent/tool-permissions.ts). It also covered every file that names thread_bind/unbind/rebind/bindings/close/archive or js_kernel_guard (only the changed files do). `AGENT_TOOLS` is unchanged, so the web/Android permission list and its tests do not change.

## Scenarios (QA-T01-H)

| Crosswalk row | Scenario | Assertion | Observed |
| --- | --- | --- | --- |
| T054-T057 | QA-T01-H/not-provided-5.1.79 | T01-H (93) + guard `T01 5.1.79 absent` + contract `NOT_PROVIDED_TOOLS` absent from the live E2 registry | Absent from E2. Catalog rows kept with the audited class. availability not_provided, grantable false, adapterReady false, route not_grantable, requestable false |
| T094, T095 | QA-T01-H/thread_close, thread_archive | guard `T01 5.1.79 new` + contract routes | Real E2 registration builtin/engine/thread_close (and thread_archive), origin plugin/extensions/omo.js. session/control/control_owned/owned_thread, registered, grantable, adapterReady false. Contract route `builtin/engine/thread_close:adapter` |
| T096 | QA-T01-H/js_kernel_guard | guard `T01 5.1.79 role` + contract route | builtin/engine/js_kernel_guard, origin plugin/extensions/omo.js. exec/execution/execute, role_only for the work role. Contract route `builtin/engine/js_kernel_guard:role_only` |
| 96 rows | QA-T01-H/96-rows | test `T01-H 5.1.79` | 96 rows: 89 with one route, 3 intended role/provider prohibitions (web_search_exa, zgw_work_report, js_kernel_guard), 4 not provided by 5.1.79. Audit 93, original 83 and the catalog row count 97 (96 + zgw_merge) are unchanged apart from the 3 additions |
| real registry | QA-T01-H/real-registry:E2 | registry contract test (r4) | 81 E2 registrations, 0 opaque, each with exactly one contract row |

## Labels

The gateway has no own label for any thread tool. `AGENT_TOOLS` and the web/Android dictionaries cover only the 7 requestable tools, and permission list labels are todo 26. The engine's own plain-word labels are recorded in the fixture and checked against the live engine: "Close session" and "Archive session", next to "Rename session" and "Set session model". No internal identifier was added as a user label.
