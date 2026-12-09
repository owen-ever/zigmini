# Todo 15 progress (workflow, workpool, team and eval helpers inherit through the todo 14 channel)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t15, branch feat/agent-isolation-8a5b5044-w3-t15, HEAD fb53d08f (uncommitted).
Engine: own revision-3 build `5.1.79-zgw.3` in `$TMPDIR/t15-root/zgw-contract-engine/5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3` (stock tree APFS-cloned from the shared E2 folder, built by `bun test/fixtures/contract-engine.ts`, 91/91 revision-3 hashes), candidate manifest sha256 a21a315cc9f0217e9df23e075a7f418411fbf7b1da757eb270be1e5feb730bf0 (t02..t14 + t15), t15 patch sha256 33486bf77b2bf92df622dad3bfba744954abdf68aa2583aa4b83fc48a3a42b16. Shipped manifest (revision 3) and src/engine/compat.json unchanged.
Command prefix: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<build> ZGW_CONTRACT_ENGINE_CACHE=$TMPDIR/t15-root/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- perl -e 'alarm shift; exec @ARGV' <N> <cmd>`, foreground, `df -k ~` and fseventsd RSS checked before each run.

`git diff --stat` (tracked files):
```
.../agent-process-children.contract.test.ts        |  7 +++-
 test/fixtures/agent-child-engine.ts                | 43 +++++++++++++++++-----
 .../agent-isolation-candidate.manifest.json        |  5 ++-
 test/unit/agent-isolation-t12.guards.ts            |  9 ++++-
 test/unit/agent-isolation-t13.guards.ts            |  2 +-
 5 files changed, 49 insertions(+), 17 deletions(-)
```
New files: host/omo-check/patches/omo-5.1.79-agent-isolation-t15.patch, test/contract/agent-subtask-inheritance.contract.test.ts,
test/unit/agent-isolation-t15.guards.ts, test/unit/agent-isolation-t15.test.ts, test/mutation/agent-isolation-t15.test.ts.

## Status: done (all owed runs completed)

The run paused once at 15.08 GiB free (`df -k ~`); after space came back (33.4 GiB) the owed runs were done on the same bytes:
- Plan QA A (agent-tool-engine contract + agent-tool-adapters unit + harness-cleanup): 65 pass / 0 fail (logs/plan-qa-A.log).
- Contracts B (17 candidate-engine contract files): 53 pass / 0 fail (logs/contracts-B.log).
- Known failures D (6 files): 11 pass / 19 fail; the 19 names equal todo 14's set exactly, none new, none gone (logs/known-failures-D.log).
The 9 model-logs that attachment-flow (group D) wrote were moved to the Trash.

## 5.1.51 -> 5.1.79-zgw (E2) mapping of the plan's references

| Plan reference (5.1.51) | E2 5.1.79 revision 3 + candidate t02..t14 (omo-ai/plugin/extensions/omo-task.js, one line, 0-based offsets) |
| --- | --- |
| native DAG SDK:34-39,90-120 | `omo-ai/plugin/runtime/dag/sdk.js` `callDag` (globalThis.tool.workflow) and start/attach/wait/retry/send/amend; unchanged in E2 |
| workflow node start | DAG manager start -> task manager start -> host-session open `JJ` (653600), same transfer as a task child (todo 14) |
| workpool worker | workpool admission `oQ` `resolve` (726116, mode by `ZY`), `request` (worker start via `t.runners[mode]`), `XY` (723213: worker extensions without omo/omo-task/omo-member plus the member bundle, memberEnv OMO_WORKPOOL_STATE_DIR / OMO_WORKPOOL_TASK_ID) |
| team member spawn / respawn | `lU` (532345, `execution_mode:"process"`, memberEnv SENPI_TASK_MEMBER / SENPI_TASK_TEAM_CONFIG), respawn `bU` (541121) -> rpc runner -> `JJ`; context mapping `iJ` (627737) |
| member messaging | omo-member.js `ng` (task_send to a member name or lead; unknown recipient refused), poller injects `senpi-task:team-message` |
| eval helpers | senpi-codemode `bridges/reserved-dispatch.ts` (__agent__, __output__, __schema__, __packages_install__, handle tools), `extension/bridge-dispatch.ts` (completion), `kernels/sandbox/sandbox-cell.ts` (a governed cell's QuickJS gets `tool.<registered name>` only) |
| codemode isolate decision | `tool/eval-tool.ts` `enforceAgentIsolation` (todo 7), `tool/run-eval-cell.ts` isolated executor (magic `%bun`/`%pip` host executor overridden by the isolate) |
