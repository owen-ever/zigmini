# Task 13 mutation

Runner: test/mutation/agent-isolation-t13.test.ts (local only, not CI). Guards: test/unit/agent-isolation-t13.guards.ts. No guard starts a process
(controls 51-61 ms against the 30 000 ms limit).
- gateway suite: MUTATION_REGIONS = AgentToolAdapters ownedHandle, ownedHandles, rpcTarget (host/omo-bridge/agent-tool-adapters.ts), GUARDS, 8 sampled of 24.
- engine suite: ENGINE_MUTATION_REGIONS = '+' lines of host/omo-check/patches/omo-5.1.79-agent-isolation-t13.patch (agentExecOwner, noteAgentExecOwner,
  sameOwner, whenAgentExecOwner, recordAgentHandle, agentHandleOwned, agentMonitorDecision, agentRpcTargetDecision, agentWatchPathDecision), ENGINE_GUARDS on the
  E2 dispatch.js with the candidate's dispatch sections t02, t07, t08, t13 applied by src/engine/apply-patch.ts, 14 sampled of 31.
Operators: the fixture's set plus RELATIONAL_FLIP. Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation-runs
AGENT_TOOL_ENGINE_SOURCE=<E2> ZGW_CONTRACT_ENGINE_CACHE=<owned cache>/zgw-contract-engine env -u ZIGMINI_HOME -u ZGW_HOME perl -e 'alarm shift; exec @ARGV' 900 bun run heavy mutation -- bun run test:mutation agent-isolation-t13`.

| Run | Seed | Result | Log |
|---|---|---|---|
| 1 (fresh) | 421979351 | 20/22 killed, 2 survivors | logs/mutation-mut1.log |
| 2 (fresh) | 1729676388 | 22/22 killed, 0 survivors, exit 0 | logs/mutation-mut2.log |
| 3 (replay of run 1) | 421979351 | 22/22 killed, 0 survivors, exit 0 | logs/mutation-mut3.log |

Survivors of run 1 and what was done:
1. agent-tool-adapters.ts rpcTarget `target === ctx.sessionId || ctx.owned.sessions.includes(target)` -> `&&`: not equivalent (an owned session whose id looks like a
   task or device id must stay the agent's own). The rpc-target guard now covers `st_owned` and `dev/owned`; replay run 3 kills it.
2. patch whenAgentExecOwner `{ once: true }` -> `{ once: false }`: EQUIVALENT (an AbortSignal dispatches abort at most once and done() removes the listener first),
   recorded with that reason in the runner's EQUIVALENT table.

Sentinel share: 17 new test cases (8 contract, 8 unit guards, 1 manifest-hash case); the 8 guards are the mutation sentinels (47 percent, at least ceil(17 x 0.2) = 4).
Mutation JSON files: 2026-11-23T114043.093Z-agent-isolation-t13-seed421979351.json, 2026-11-23T114203.430Z-agent-isolation-t13-seed1729676388.json, 2026-11-23T114247.818Z-agent-isolation-t13-seed421979351.json (mutation-runs/).
