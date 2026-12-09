# task-1 E2 attempt 2: verifier findings F1-F4 (verify.json, needs-fix)

- Worktree `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2`, branch `feat/agent-isolation-8a5b5044-t01e2`, HEAD `407ee70a991e54e77743d4a98ca78207d4980ffd`, uncommitted. Attempt 1 records (`../H.md` etc., `../verify.json`, `../../doneclaim-e2.json`) are kept unchanged.
- E2 source `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw` (91 manifest hashes verified in attempt 1; every engine run here verifies them again in its clone).
- Heavy commands: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<E2 source> [ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/zgw-t01e2-cache/zgw-contract-engine] env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' <N> bun run heavy <test|mutation> -- <command>`, in the foreground, `df -k ~` before each (lowest free 75.8 GiB). Runs: `runs.json`; logs `logs/` (git-ignored, home as `~`, temp as `$TMPDIR`).

## Root cause (F1, F2, F3)

The engine decides by name alone. 5.1.79 `permission-system/dispatch.js:92-94` (`checkStart`) allows a call whose `toolName` matches any policy grant. The policy is built by `enginePolicy` (`src/agent/tool-delivery.ts`). It pushed every *usable* grant (own agent, active, current epochs) without asking the catalog. `AgentToolAdapters` (where attempt 1 put `adapter_not_ready`) has no production caller. So a stored thread_close, thread_archive or js_kernel_guard grant ran natively, and a thread_bind grant was delivered and listed as active. The request route (`src/hub.ts` `/internal/agent-tools/request`) stored any tool key.

## Which rule (adapterReady audit)

Before choosing a gate I checked what `adapterReady` means for every other catalog row. `adapterReadyOf` (`src/agent/tool-catalog.ts`) is false for:
- computer, omo_browser_bridge, omo_desktop_toolkit (`browser_target` without the gateway's C7 adapter);
- list_relocation_targets, relocate_session (`relocation_target`);
- web_search_exa (`not_grantable`);
- since attempt 1, the owned_thread and not_provided rows;
- every unclassified execution tool (`unclassifiedDescriptor`).

The browser, relocation and unclassified-execution tools are grantable. Agent-control's `agentRefusal` (`host/omo-bridge/agent-control.ts`, `authorizeTool` without a grant gives `no_grant`) makes a card for a held call, and before this change a stored grant reached the policy and ran them. Filtering the policy by `adapterReady` would therefore stop tools that run today, so I did not use it.

The rule is explicit instead: `policyExclusion(toolKey)` in `src/agent/tool-catalog.ts`. A grant is kept out when its catalog row is:
- `not_provided` (T054-T057);
- not grantable (web_search_exa, the mcp proxy);
- a role tool (js_kernel_guard, zgw_work_report, zgw_merge; `enginePolicy` is only for the agent role);
- `owned_thread` (thread_close, thread_archive, until todo 16).

The row is found by the key's identity, else (any non-MCP source) by the engine name, because the engine matches the name. A key the catalog does not know keeps today's delivery. Main and work sessions get no agent policy, so their native permission is unchanged.

## Changes in attempt 2

| File | Change |
| --- | --- |
| src/agent/tool-catalog.ts | `PolicyExclusion` and `policyExclusion(toolKey)`, the explicit rule above (with the adapterReady reasoning in its doc comment). |
| src/agent/tool-delivery.ts | `usable()` also requires `policyExclusion(grant.toolKey) === null`. One predicate now covers `enginePolicy` (pushSessionPolicy, deliverGrantedOperation, the Hub's policy route), `grantedOperations` and `authorizeRecipientTool`. Stored rows are not touched. |
| src/hub.ts | The `/internal/agent-tools/request` route refuses a key whose exclusion is not_provided, not_grantable or role_only with `403 tool_not_grantable`, before any card. thread_close and thread_archive (adapter_pending) still make cards; operators may grant them. |
| src/agent/tool-permissions.ts | New error code `tool_not_grantable` (403). `list()` shows an active row of a not_provided, not_grantable or role tool as `suspended`. The stored row is unchanged (no deletion, no update). |
| test/unit/agent-isolation-t01.guards.ts | Modules gain `delivery`. New mutation regions: `policyExclusion` and `usable`. 2 new guards (policy gate: catalog reasons by key and name; policy, granted operations and recipient check exclusion with adapter-pending classes still delivered). |
| test/unit/agent-tool-catalog.test.ts | Passes `delivery` to the T01 guards. |
| test/unit/agent-isolation-t01-gate.test.ts (new) | The route refusal on a real signed managed call (F2) and list()/policyGrants/enginePolicy for stored rows (F3). |
| test/contract/agent-tool-policy-gate.contract.test.ts (new) | The real-engine case (F4): E2 clone started as production (`omo-ai/bin/omo.js --mode rpc`), stored grants in a real Store, the production push (`pushSessionPolicy` over `engineCommands`), and a `-e` probe calling the engine's own `executeTool`. |

sha256 after the change:
```
{
 "host/omo-bridge/agent-tool-adapters.ts": "2b3390e7d8dc4cbe9df4b11ffffa7bfeb97dbec5c78e535c81ccb7ce68d7164b",
 "src/agent/tool-catalog.ts": "49bb32900b3cffe7e377553b3e160d6ed7cdc79a7f131f97fb97ff6b59296b10",
 "src/agent/tool-delivery.ts": "d34b2d5d20784df1a11af23675c772e6fb7475803d4d7a51c77aab6f8dba529f",
 "src/agent/tool-permission-types.ts": "583bdcdd2631a04f083a7c984215a568f6e47701546ca46fe11f0a2f4bd4a5c9",
 "src/agent/tool-permissions.ts": "c18a4efb576420adfa26b49841a00a6a0cfad6002250f6c5ac9712cad0456775",
 "src/hub.ts": "201b1b6000883f1e05df6dd699c2f55165d8d9609c859e6d3788e398492e2992",
 "test/contract/agent-tool-registry.contract.test.ts": "6ae6869a14db20f08fd29ead7934d70e07af5d459f233a25c0a560d62bd5bff6",
 "test/mutation/agent-isolation-t01.test.ts": "36df0aa7af949a9e6ac53c667b19ab7e833a85caa548205cea5a1eebd3ca78c1",
 "test/unit/agent-isolation-t01.guards.ts": "b9ece66dc87a179a98535ca11a252a4c46acc532e3a58fe160384316f58de955",
 "test/unit/agent-isolation-t01.registry.json": "9465c27559d2d63cd6961f2d1ee5a9af1b7d5dbe7febcca7f432abe9cc3b6897",
 "test/unit/agent-tool-adapters.guards.ts": "e8e73a6e97bcb3884286ca738d624ac27d3f15eb2f9ba1ddf804a1c8eb4bb63a",
 "test/unit/agent-tool-catalog.test.ts": "7e5c9052f749e8592deeb78f01d837384b14e36cdb453e45ecd6613d4ec63031",
 "test/contract/agent-tool-policy-gate.contract.test.ts": "8a998022322842e4eb6b1982fa777ed9c6995bc13ac6792fc36827481e8afa55",
 "test/unit/agent-isolation-t01-gate.test.ts": "36c472e58f83de99e464b8fc1d1b9acecd37f09a2e4fe447e78104cbbc3f0859"
}
```

## Fail-first (old = the attempt-1 product code: attempt-1 tool-catalog.ts, HEAD tool-delivery.ts/hub.ts/tool-permissions.ts; restored afterwards, sha256 equal)

| Fix | Old code | New code |
| --- | --- | --- |
| F1 gate (guards) | a2-r8: the 2 policy-gate guards fail | a2-r12: pass |
| F2 route | a2-r8: `T01 attempt 2 route` fails (cards made) | pass |
| F3 list | a2-r8: `T01 attempt 2 list` fails (listed active, delivered) | pass |
| F4 real engine | a2-r11: exit 1. Outcomes on the real engine: thread_close self/other, thread_archive self/other and js_kernel_guard all **ran** (5 tool-body executions); thread_bind unknown_tool | a2-r10: exit 0. All 5 **blocked** (permission_pending, held before the body), thread_bind unknown_tool, executions 0, effects 0; control: an ungranted write is held and writes no file, and the granted read runs and returns the file |

a2-r8 totals: 89 pass / 4 fail. a2-r3/a2-r12 (new): all pass.

## Verification runs (final code)

| Run | Command | Result |
| --- | --- | --- |
| a2-r16 | bunx tsc --noEmit | exit 0 |
| a2-r10 | bun test test/contract/agent-tool-policy-gate.contract.test.ts | exit 0, 1 pass. `AGENT_TOOL_POLICY_GATE` pushed [read + session baseline], gated all blocked/unknown, executions 0, effects 0, control ran; processesLeft 0 |
| a2-r12 | bun test (19 unit files: plan QA files, the gate test, and every unit runner reached by git grep of enginePolicy, tool-delivery, the request route, toolPermissions.list(, tool-permissions.ts, policyExclusion, tool-catalog.ts, agent-isolation-t01, plus agent-control.test.ts) | exit 0, 396 pass / 0 fail |
| a2-r13 | bun test (17 contract files reached the same way, including agent-tool-registry and the new policy-gate contract) | exit 0, 38 pass / 0 fail across 17 files (321 s) |
| a2-r14 | bun test (the 5 files with the known failures) | exit 1, 19 fail, the identical 19 test names as attempt-1 r8 and e2-port/verify.md section A, 22 `agent_authority_unsupported` lines. Unchanged, not fixed |
| a2-r15 | bun run test:mutation agent-isolation-t01 | exit 0, see mutation.md |

Plan QA (`bun test test/unit/agent-tool-catalog.test.ts test/unit/agent-tool-adapters.test.ts`) is part of a2-r3 and a2-r12. The registry contract test is part of a2-r13. Unit files: test/unit/agent-collaboration-baseline.test.ts, test/unit/agent-collaboration-owner-api.test.ts, test/unit/agent-collaboration-tool-permission.test.ts, test/unit/agent-control.test.ts, test/unit/agent-isolation-t01-gate.test.ts, test/unit/agent-isolation-t03.test.ts, test/unit/agent-isolation-t05.test.ts, test/unit/agent-tool-adapters.test.ts, test/unit/agent-tool-catalog.test.ts, test/unit/agent-tool-client-origin.test.ts, test/unit/agent-tool-continuation-action.test.ts, test/unit/agent-tool-delivery-recovery.test.ts, test/unit/agent-tool-edit.test.ts, test/unit/agent-tool-migration.test.ts, test/unit/agent-tool-packaging.test.ts, test/unit/agent-tool-permissions.test.ts, test/unit/agent-tool-production.test.ts, test/unit/agent-tool-request.test.ts, test/unit/agent-tool-resume.test.ts. Contract files: test/contract/agent-collaboration-baseline.contract.test.ts, test/contract/agent-collaboration-f3.contract.test.ts, test/contract/agent-collaboration-final-reply.contract.test.ts, test/contract/agent-collaboration-gaps-counterexample.contract.test.ts, test/contract/agent-collaboration-gaps-engine.contract.test.ts, test/contract/agent-collaboration-notice.contract.test.ts, test/contract/agent-collaboration-read-engine.contract.test.ts, test/contract/agent-collaboration-stop.contract.test.ts, test/contract/agent-collaboration-tool-permission.contract.test.ts, test/contract/agent-control-native.contract.test.ts, test/contract/agent-tool-aside-hold.contract.test.ts, test/contract/agent-tool-engine.contract.test.ts, test/contract/agent-tool-migration.contract.test.ts, test/contract/agent-tool-policy-gate.contract.test.ts, test/contract/agent-tool-races.contract.test.ts, test/contract/agent-tool-registry.contract.test.ts, test/contract/agent-tool-resume.contract.test.ts.

Side effects of the contract runs, handled: the tracked `.omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl` was rewritten by agent-collaboration-read-engine.contract.test.ts. The rewritten copy went to the Trash and the file was restored from HEAD. `.omo/evidence/attachments-293/runtime/model-logs/` (written by attachment-flow) was moved to the Trash.

## Assumptions

- thread_close and thread_archive grants stay listed as granted (`active`): they are real owner grants that wait for todo 16, and permission-list wording is todo 26. Only not_provided, not_grantable and role rows are shown `suspended`.
- `authorizeRecipientTool` uses the same predicate, so a recipient's thread_close grant does not count for 292 either (consistent with the engine never running it).
- An uncatalogued key keeps today's behaviour (an opaque exact-args grant is delivered by name), except when its engine name is a catalogued tool that must not run.
