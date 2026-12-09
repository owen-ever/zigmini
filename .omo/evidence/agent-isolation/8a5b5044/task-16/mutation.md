# Task 16 mutation sentinels

Runner: test/mutation/agent-isolation-t16.test.ts (copied from the todo 14 runner: two suites, a fresh random seed per run unless ZGW_MUTATION_SEED is set, every
mutant and the seed printed, a survivor fails the run, EQUIVALENT empty). Guards: test/unit/agent-isolation-t16.guards.ts (no process is started).

- gateway suite (GUARDS, 4 sentinels): host/omo-bridge/agent-tool-adapters.ts `ownedSession`, `modelCeiling`, the `owned_session` and `relocation_target` /
  `owned_thread` cases, the t16 line of `unnamedCovers`; src/agent/tool-catalog.ts `adapterReadyOf`.
- engine suite (ENGINE_GUARDS, 6 sentinels): every `+` line of host/omo-check/patches/omo-5.1.79-agent-isolation-t16.patch in `agentThreadSession`,
  `agentOwnedThreads`, `agentThreadOwned`, `noteAgentThreadOwned`, `agentThreadRefusal`, `agentThreadModel`, `agentThreadModelRefusal`,
  `agentThreadBindingRefusal`, `agentThreadList`, `agentRelocationAllowed` (dispatch.js section, applied with the gateway's applier to the E2 dispatch.js).

Command: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE=<owned revision-3 build> ZGW_CONTRACT_ENGINE_CACHE=<owned>
ZGW_MUTATION_EVIDENCE_DIR=<task-16/mutation-runs> [ZGW_MUTATION_COUNT=200 for a sweep] env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- perl -e 'alarm shift; exec @ARGV' 1500
bun run test:mutation agent-isolation-t16`.

| Run | Seed | Mutants | Killed | Survivors | Note |
|---|---|---|---|---|---|
| first fresh run (logs/mutation-1.log) | 254128690 | 30 | 28 | 2 | 1) a pre-existing web line inside my `unnamedCovers` region (region too wide: narrowed to the t16 lines); 2) `page?.kind !== "ok" \|\| ...` -> `&&` in agentThreadBindingRefusal survived: guard added (an error page that still lists the binding, an ok page whose bindings is not a list) |
| sweep 1, all candidates (logs/mutation-sweep-1.log) | 265783528 | 98 | 92 | 6 | 4 in todo 1's `policyExclusion` (my change there was a deleted line; region dropped); 2 on the `thread_list` adapter line (guard added: thread_list with a grant naming no session) |
| sweep 2, all candidates (logs/mutation-sweep-2.log) | 1187159193 | 86 | 86 | 0 | gateway 38/38, engine 48/48 |
