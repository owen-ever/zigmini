# Task 7 mutation

Command (mutation slot, clean env): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 AGENT_TOOL_ENGINE_SOURCE="$HOME/.zigmini/omo/5.1.51-zgw.8" ZGW_MUTATION_EVIDENCE_DIR=<task-7/mutation-runs> bun run heavy mutation -- bun run test:mutation agent-isolation-t07`
File: test/mutation/agent-isolation-t07.test.ts. Suites: gateway (MUTATION_REGIONS of host/omo-bridge/agent-execution.ts: launchArgs, createRestrictedExecutor, outputFiles, publishOutputs, ownedProcesses, stopOwnedProcesses, installRestrictedExecution; GUARDS) and engine (ENGINE_MUTATION_REGIONS: '+' lines of the t07 patch's restrictedExecutor, validLaunch, prepareRestrictedLaunch; ENGINE_GUARDS applying t02 then t07 to the E1 dispatch.js). EQUIVALENT: none.

| run | seed | mutants | survivors | log |
| --- | --- | --- | --- | --- |
| 1 (first) | 210502329 | 24 | 8 | logs/mutation-1.log |
| 2 | 1535766218 | 24 | 1 | logs/mutation-2.log |
| 3 replay of run 2 | 1535766218 | 24 | 0 | logs/mutation-3-replay.log |
| 4 full sweep (ZGW_MUTATION_SLICE=1/1) | 304246394 | 74 | 8 | logs/mutation-4-sweep.log |
| 5 full sweep | 672098751 | 62 | 1 (a word in a comment) | logs/mutation-5-sweep.log |
| 6 full sweep, final code | 1093257300 | 61 | 0 | logs/mutation-6-sweep.log |
| 7 fresh seed sample, final code | 2004764812 | 24 | 0 | logs/mutation-7-fresh.log |

How the survivors were closed (no EQUIVALENT entry): exact refusal reasons asserted; a FIFO output (kind other) asserted; a descendant that left the root; the output-count boundary; STOP_ROUNDS made testable through an injectable lister; the one-output note; a planted `outputs` link; the signal handed to prepare; unreachable code removed (uid fallback, lsof pid initializer, WeakMap null checks, two unobservable sorts) and stop counts distinct processes.
Result JSON per run: task-7/mutation-runs/ (2026-11-20T190511.988Z-agent-isolation-t07-seed210502329.json, 2026-11-20T190758.971Z-agent-isolation-t07-seed1535766218.json, 2026-11-20T190859.850Z-agent-isolation-t07-seed1535766218.json, 2026-11-20T191011.833Z-agent-isolation-t07-seed304246394.json, 2026-11-20T191158.343Z-agent-isolation-t07-seed672098751.json, 2026-11-20T191217.089Z-agent-isolation-t07-seed1093257300.json, 2026-11-20T191221.348Z-agent-isolation-t07-seed2004764812.json).
New test cases N = 24 (12 gateway guards, 2 engine guards, 1 isolation contract case, 9 registered-path contract cases); mutation sentinels = 14 (>= ceil(24 x 0.20) = 5).
