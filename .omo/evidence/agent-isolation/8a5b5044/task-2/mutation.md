# Task 2 - mutation sentinels

Sentinel file: test/mutation/agent-isolation-t02.test.ts (guards: test/unit/agent-isolation-t02.guards.ts, run against mutated copies of src/ and host/omo-bridge/ in child processes, test/fixtures/mutation.ts). Mutated regions: src/agent/tool-delivery.ts engineBinding, enginePolicyDigest, boundEngineCommand, provisionalPush, engineCommands.policy; host/omo-bridge/agent-control.ts registeredAs, agentRefusal, exposeBindingMatches, the zgw.agent_tool_tools handler, cardRequest. Operators: equality/logical/negation/boolean flips, literal swap, return change, statement deletion, relational flip, number shift. Not in CI; local only.

## Official run (fresh random seed, final tree)
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy mutation -- bun run test:mutation agent-isolation-t02` -> exit 0 (logs/final-mutation.log)
- seed 1386277020, sample 20 of 86 candidates (4 excluded as equivalent), killed 20/20, survivors 0. Replay: `ZGW_MUTATION_SEED=1386277020` with the same command.
- Mutants and verdicts: mutation-runs/2026-11-20T092957.557Z-agent-isolation-t02-seed1386277020.json

## Full sweeps (supplementary, ZGW_MUTATION_COUNT=500 inside the env -i list)
- seed 1014104733 (before the fixes below): 82/94 killed, 12 survivors (logs/mutation-sweep.log, mutation-runs/...seed1014104733.json). The earlier 20-sample run, seed 1693696484, had killed 20/20 (logs/mutation.log) and missed them.
- Closed: 5 survivors on the exposure input validation and 1 deletion of the legacy card fallback got new guard assertions (malformed payloads; a held tool without a registry row). 2 logical flips in the three-field identity comparison were redundant logic: registrationOf yields owner ids that always differ together with the source kind, so the check now compares the whole identity as one key.
- seed 1731093220 (after): 86/86 killed, 0 survivors (logs/mutation-sweep-2.log).

## Equivalent mutants (EQUIVALENT in the sentinel file, with reasons)
1. agent-control `const rank = revision * 2 + ...` -> `* 3`: any factor >= 2 gives the same strict order (provisional r < real r < provisional r+1); rank is only compared, never exposed.
2-4. agent-control agentRefusal access constants `lifecycleEpoch ?? 0`, `authorityEpoch: 0`, `policyRevision: 0` -> 1: authorizeTool with `grant: null` returns at access state, grantable, role, operation, bootstrap/role or no_grant before it reads those fields (src/agent/tool-catalog.ts authorizeTool order), so no input can observe them.

## Counts
New test cases: 20 (7 engine contract cases, 12 unit guards in agent-isolation-t02.guards.ts, 1 Hub gate test). Sentinels: 12 (the 12 guards are the mutation guards; ceil(20 x 0.2) = 4 required). The engine patch itself is proven by the contract cases on the real clone; it is not in the gateway mutation runner's regions (the runner mutates src/ and host/omo-bridge/ only).
Run files: 2026-11-20T092525.317Z-agent-isolation-t02-seed1693696484.json, 2026-11-20T092545.197Z-agent-isolation-t02-seed1014104733.json, 2026-11-20T092659.028Z-agent-isolation-t02-seed1731093220.json, 2026-11-20T092957.557Z-agent-isolation-t02-seed1386277020.json
