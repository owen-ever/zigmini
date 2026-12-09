# Task 9 - mutation

Suite: test/mutation/agent-isolation-t09.test.ts (engine suite). An engine mutant changes one '+' line of host/omo-check/patches/omo-5.1.79-agent-isolation-t09.patch inside ENGINE_MUTATION_REGIONS (test/unit/agent-isolation-t09.guards.ts: the dispatch.js mapping and last check, the hook lines of the web search/image/bash/tool-search builtins, the per-session bypass, the owner-routed saving; 73 candidates). ENGINE_GUARDS apply the mutated candidate to a fresh E2 clone and drive the real modules. The sdk.js/runner.js call sites are covered by the contract tests (a real turn, ctx.prepareProviderRequest), not by mutants.

Command (mutation slot, foreground): `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ZGW_OMO_BIN=~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw/node_modules/.bin/omo ZGW_MUTATION_EVIDENCE_DIR=<task-9>/mutation-runs ZGW_MUTATION_SEED=<seed> ZGW_MUTATION_SLICE=k/4 AGENT_TOOL_ENGINE_SOURCE=~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79-zgw bun run heavy mutation -- bun run test:mutation agent-isolation-t09`. ZGW_OMO_BIN makes the runner skip its contract-engine build (scripts/test-split.ts needsContractEngine), so nothing is built in or near the E2 folder.

| Run | Seed | Result |
|---|---|---|
| mutation-final-1of4 .. 4of4 (final guard file) | 1655430372 (fresh random, full sweep in 4 slices) | 19/19, 18/18, 18/18, 18/18 killed = 73/73, survivors 0; controls 953-1161 ms |
| mutation-default-sample (suite draws its seed) | 278821426 | 10/10 killed |
| mutation-sweep2-1of4 .. 4of4 (guards before the last two added assertions) | 511305579 | 73/73 killed, survivors 0 |
| mutation-sweep-1of4 .. 4of4 (first attempt) | 682345692 | slices 1-2 killed 19/19 and 18/18 but the file passed the runner's 300 s file limit (a whole engine clone per mutant took ~17 s); slices 3-4 stopped at mutation_control_slow (17.4 s control > 15 s). Root cause fixed in the guards (clone only the patched packages; the rest are links, writes must resolve inside the clone): control ~1 s. This attempt also set ZGW_CONTRACT_ENGINE_CACHE to the engine leaf by mistake, see cleanup.md |

Equivalent mutants: none (EQUIVALENT is empty). New test cases N = 13 (6 unit incl. 5 guards, 5 in-process contract cases, 1 real-process contract, 1 mutation test); mutation sentinels = the 5 engine guards the mutation test drives (5 >= ceil(13 x 0.2) = 3). Per-run JSON (seed, every mutant, killedBy): mutation-runs/.
