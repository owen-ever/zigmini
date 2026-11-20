# Task 6 - QA-T06-H (normal path)

Todo 6: 실제 등록 경로의 실패 장벽 fixture 확장. Scenario: candidate clone -> patch -> hash -> real RPC session with the real agent-control (production bridge launch) -> scripted held tool -> one execution and one continuation.

## Command (final tree)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-engine.contract.test.ts test/contract/harness-cleanup.contract.test.ts`
-> exit 0 (logs/qa-iter5.log): agent-tool-engine.contract.inproc.ts 19 pass / 0 fail, agent-tool-authority-boundary.contract.inproc.ts 9 pass / 0 fail, outer 5 pass / 0 fail (2 isolated contract files + 3 harness-cleanup cases).

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t06, branch feat/agent-isolation-8a5b5044-w1-t06, HEAD cf3f5deda30ac8087d808d38b8e93baca61b6599 (todo 1 + todo 2), changes uncommitted.
- `git diff --stat` (tracked): `test/contract/agent-tool-engine.contract.inproc.ts | 773 +++++++++-------` and `test/fixtures/agent-tool-engine.ts | 488 ++++++++---` (2 files, 857 insertions, 404 deletions). New files: test/fixtures/agent-tool-engine-refusal.child.ts, test/unit/agent-isolation-t06.guards.ts, test/mutation/agent-isolation-t06.test.ts.
- Engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only). Baseline manifest test/fixtures/agent-isolation-baseline.manifest.json sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0 (revision 8, 13 patches, 91 files). Candidate manifest test/fixtures/agent-isolation-candidate.manifest.json sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7 (only omo-5.1.51-agent-isolation-t02.patch, sha256 d5aae0f9730257c43b52ad241fb9f4c14a0d854f349680e7c918cb1727428d66). Todo 2's producer (buildEngineClone, manifests) is consumed, not rebuilt.
- Model: the fixture's local scripted HTTP endpoint only. No paid or subscription model, no production gateway API, nothing under ~/.zigmini/data opened.

## Launch (the registered path)
`startAgentToolEngine(prefix, { registered: { agentId, convId } })` parses the engine CLI the way host/omo-bridge/bridge.ts:95 launches it: `-e model-control.ts -e task-control.ts -e agent-control.ts -e git-guard.ts`, discovery and built-ins on, never `--no-extensions`. An agent session opens with the Hub's managed context (src/hub.ts:3926-3927 shape) in `<runtime home>/agents/<agent>/knowledge`; ZIGMINI_HOME, ZGW_WORK_URL and ZGW_OMO_BIN point at the fixture's own runtime home, fixture gateway and clone. The fixture gateway serves the agent definition, /api/profile, /internal/agent-history and the real /internal/agent-tools routes (AgentToolBindings + AgentToolInternalApi over the same Store). `bindOpen()` is Hub.bindAgentTools (src/hub.ts:4191): bind, `zgw.agent_tool_bind` to agent-control, pushSessionPolicy with rebind and bind sequence.

## Observed ("T06-H")
1. Order: baseline hashes on the source, every candidate patch read before the copy, clone, baseline hashes again, candidate originals, the t02 patch, candidate patched hashes, then the engine's get_protocol_info had to name agent_tool_authority and agent_tool_authority_binding.
2. Managed open: pushed `{state: applied, revision: 0}`; agent-control itself answered the exposure `zgw.agent_tool_tools -> {revision: 0, applied: true}` (the engine-only stub can only answer `{}`).
3. The model's first call of agent-control's own `zgw_agent_history_search` (no grant) was held (`permission_pending`); agent-control's tool_execution_end hook sent one signed card; `/internal/agent-tools/request` answered 200 with the decision; the owner allowed it.
4. The model was offered agent-control's tools in that request: write, zgw_agent_history_search, zgw_aside, zgw_tool_request, zgw_tool_catalog (a --no-extensions session never has them).
5. Production deliverer: outcome `resumed`; one real execution (one `/internal/agent-history` request with the trusted query), agent_tool_started 1, agent_tool_result 1, agent_tool_resume 1, one FINAL with the result, invocation `succeeded`, exposure after the grant `{revision: 1, applied: true}`.
6. Every provider send went through the guarded fetch to the fixture endpoint: guarded `/v1/responses` sends == model-endpoint receipts (6); recorded external calls 0.
Counters: engineCalls `{zgw.agent_tool_policy: 2, zgw.agent_tool_activate: 2, extension_request: 3, zgw.agent_tool_execute: 1, zgw.agent_tool_resume: 2}`.

## Regression of the converted 294 item 3 cases (same file, registered launch, unmanaged session)
Q12, Q05, Q10/Q12, Q10 MCP, Q11 pass on the shared fixture (agent-control loaded but inert without an agent context).

## Shared-fixture consumers (final tree)
`env -i ... AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy test -- bun test test/contract/agent-tool-races.contract.test.ts test/contract/agent-tool-resume.contract.test.ts test/contract/agent-tool-migration.contract.test.ts test/contract/agent-tool-aside-hold.contract.test.ts test/contract/agent-collaboration-baseline.contract.test.ts test/contract/agent-collaboration-tool-permission.contract.test.ts` -> exit 0, 12 pass / 0 fail across 6 files (inner races 17/0, resume 6/0, migration 3/0) (logs/regression-final.log).

## Typecheck
`env -i ... bun run heavy test -- bunx tsc --noEmit` -> exit 0 (logs/tsc-final.log).

## Teardown
Each fixture printed `AGENT_TOOL_FIXTURE_RECEIPT {"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}` (8 receipts in qa-iter5.log) and moved its temp root to ~/.Trash.
