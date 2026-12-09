# Mutation (attempt 2): gateway boundary, Hub gate, t02 engine patch

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1, branch feat/agent-isolation-8a5b5044-w1, HEAD e41b12c3e20e893d1c1b18602f8f5f784962f3b4 (todo 1 commit); todo 2 changes uncommitted.
- `git -C <wt> diff --stat` at evidence time:
```
 .../agent-isolation/8a5b5044/qa-index.json         | 288 +++++++++++++++++++++
 host/omo-bridge/agent-control.ts                   |  99 +++++--
 src/agent/tool-delivery.ts                         | 160 ++++++++++--
 src/agent/tool-permissions.ts                      |  99 ++++++-
 src/hub.ts                                         |  66 +++--
 .../agent-tool-aside-hold.contract.test.ts         |   2 +-
 test/contract/agent-tool-engine.contract.test.ts   |   2 +
 .../contract/agent-tool-isolation.contract.test.ts |   2 +-
 .../agent-tool-migration.contract.inproc.ts        |   2 +-
 test/contract/agent-tool-resume.contract.inproc.ts |   2 +-
 test/fixtures/agent-session.ts                     |   3 +-
 test/fixtures/agent-tool-engine.ts                 | 139 +++++++---
 test/unit/agent-tool-request.test.ts               |   8 +
 test/unit/agent-tool-resume.guards.ts              |   4 +-
 14 files changed, 771 insertions(+), 105 deletions(-)
```
  plus untracked: host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch, test/contract/agent-tool-authority-boundary.contract.inproc.ts, test/fixtures/agent-isolation-baseline.manifest.json, test/fixtures/agent-isolation-candidate.manifest.json, test/mutation/agent-isolation-t02.test.ts, test/unit/agent-isolation-t02.guards.ts.
- Candidate engine: E1 source ~/.zigmini/omo/5.1.51-zgw.8 (read only), baseline manifest sha256 19911ca33b9c6aa3c749b5ebf8bf30a81e165ca3b321d779c2adeaf642b81eb0, candidate manifest sha256 0cd7d94c3c9c5292a75c89d1281d9586bd38f56231555f6b9d9d8c2082d0aad7, t02 patch sha256 d5aae0f9730257c43b52ad241fb9f4c14a0d854f349680e7c918cb1727428d66.
- Model: local scripted HTTP fixture only (no paid or subscription model).
- Logs: attempt-2/logs/*.log (home written as ~).

## Command
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_EVIDENCE_DIR=<EVIDENCE>/task-2/attempt-2/mutation-runs bun run heavy mutation -- bun run test:mutation agent-isolation-t02`

## Official run (fresh random seed, default sample)
- Exit 0. Seed 1960696975. 32 mutants: gateway 12 of 149 candidates, hub 8 of 11, engine 12 of 79. Killed 32/32, survivors 0. Controls: 111 ms, 143 ms, 53 ms (limit 30000 ms). Log logs/mutation-official.log; JSON mutation-runs/2026-11-20T105126.715Z-agent-isolation-t02-seed1960696975.json.
- Replay: ZGW_MUTATION_SEED=1960696975 gives the same sample.

## Exhaustive runs on the same final code (ZGW_MUTATION_COUNT=1000: every candidate once)
- Seed 1439411872: 239/239 killed (logs/mutation-full-candidates-2.log).

## Earlier runs of this attempt (failures kept, fixed in the guards, not excluded)
- Seed 1123413285 (sampled): 28/32, 4 survivors: two in enginePolicy's grant loop (lines this todo did not change: the gateway regions now cover only the changed revision lines), the Hub live() closure (pre-existing line, region narrowed to the changed lines; isLive itself is mutated and killed), and a binding-field check in the patch (guards added: invalid role, agentId, convId, durableSessionId, an over-long id, a function with all keys). Log logs/mutation-1.log.
- Seed 2049080598 (exhaustive): 223/239, 16 survivors; guards added for: an engine port or ledger without activate, single-field activate mismatches checked by applyEnginePolicy itself, the blocked policy's missing "deny", activate for another agent, an install of an older revision after the store moved, an invalid binding digest, an unknown row that still carries digests, executor_generation, a function-object binding and a non-marker custom entry. Log logs/mutation-full-candidates.log.

## Regions (only lines this todo changed)
- GUARDS (gateway): tool-delivery enginePolicy revision lines, applyEnginePolicy, boundEngineCommand, pushSessionPolicy, engineCommands.activate; tool-permissions currentRevision, writeSessionPolicy, installPolicy, activatePolicy, appliedRevision, sessionPolicyAck, the applyMigrationAtIdle bump; agent-control zgw.agent_tool_tools handler and exposeBindingMatches.
- HUB_GUARDS: Hub.openSession capability gate, the bind-failure retire line, the isLive re-check, the rebind push with its sequence, AgentToolBindings.bind / isCurrent / isLive.
- ENGINE_GUARDS: '+' lines of host/omo-check/patches/omo-5.1.51-agent-isolation-t02.patch for dispatch.js (revision floor, createPendingPermissionAuthority, agentToolBinding, agentPolicyFence, retireAgentBinding, agentPolicyActivation, managedAgentAuthority). Each engine mutant changes one patch line; the guards apply that patch to the E1 dispatch.js (source hash checked against the candidate's originalSha256) with the gateway's applier and import it.
- Not mutated, with the reason: the agent-session.js wrapper (apply/activate methods), the connection-handler commands and the main.js creation hook import most of the engine module graph, so a mutant would need a full E1 clone per mutant. Their logic is the thin glue around the mutated dispatch.js decisions and is covered by the engine contract (T02-H install-only refusal and activate, T02-A reopen without context, T02-F activate mismatches and ACK lost).

## Equivalent mutants
None excluded (EQUIVALENT is empty).

## Sentinel ratio
- Attempt 2 new or revised cases: 33 (unit GUARDS 10, HUB_GUARDS 6, ENGINE_GUARDS 9, contract 8). Sentinels (cases run as mutation guards): 25 (>= ceil(33 x 0.20) = 7).
- All todo 2 cases across both attempts now in the files: 38 (GUARDS 14, HUB_GUARDS 6, ENGINE_GUARDS 9, contract 9); sentinels 29 (76%).
