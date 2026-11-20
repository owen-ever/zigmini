# Task 6 attempt 2 - mutation

Runner: test/mutation/agent-isolation-t06.test.ts (existing pattern: fresh random seed unless ZGW_MUTATION_SEED is set; seed and every mutant printed; a surviving mutant fails; EQUIVALENT is empty). Command:
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" bun run heavy mutation -- bun run test:mutation agent-isolation-t06` (with ZGW_MUTATION_EVIDENCE_DIR=<EVIDENCE>/task-6/attempt-2/mutation-runs in the env list).

Regions (test/unit/agent-isolation-t06.guards.ts MUTATION_REGIONS): attempt-1 regions (clone missing-patch and copy refusals, requireEngineCapabilities, guardedFetch, assertReleased) plus, new in attempt 2: the sandbox_init check of applySandbox, the reaper's reapable, readOrders and reap loop, and releaseRoute. 26 candidates.

| run | seed | sample | killed | survivors | log |
|---|---|---|---|---|---|
| 1 | 2024055865 | 12 of 29 | 10 | 2 | attempt-2/logs/mutation-1.log (exit 1) |
| 2 (final tree) | 2133462294 | 12 of 26 | 12 | 0 | attempt-2/logs/mutation-2.log (exit 0) |
| all candidates (ZGW_MUTATION_COUNT=1000) | 672794109 | 26 of 26 | 26 | 0 | attempt-2/logs/mutation-all.log (exit 0) |

Run 1 survivors, both in the reaper's streaming line parser: `end >= 0` -> `end > 0` and `{ stream: true }` -> `{ stream: false }`. Fix (no equivalence exemption): the reaper acts only after stdin closes, so it now reads the whole input once and splits it; the streaming code is gone. Runs 2 and all-candidates are on the final tree. Per-run JSON: attempt-2/mutation-runs/.

New test cases in attempt 2: 7 (contract: production home child, publication release crash, publication release revoke; guards: home guard profile, reaper, publication release service, publication route). Sentinels (guards run by the mutation file): 4 new, 12 in total. Across both attempts: 28 new cases (21 + 7), 12 sentinels >= ceil(28 x 0.2) = 6. CI mutation not added.
