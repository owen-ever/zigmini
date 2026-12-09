# Task 7 attempt 3: mutation

Command: env -i ... env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env ZGW_MUTATION_EVIDENCE_DIR=<attempt-3/mutation-runs> bun run test:mutation agent-isolation-t07

| run | seed | gateway | engine | killed | survivors | log |
|---|---|---|---|---|---|---|
| fresh | 1083788889 | 14 of 73 | 10 of 19 | 24/24 (one by timeout: `arrived <= 0` -> `< 0` spins forever) | 0 | logs/mutation-fresh.log, mutation-runs/*seed1083788889.json |
| replay | 703004518 | 14 of 73 | 10 of 19 | 24/24 | 0 | logs/mutation-replay-703004518.log, mutation-runs/*seed703004518.json |

- EQUIVALENT: still empty.
- The replay is not the attempt-2 sample: the gateway candidate set changed from 68 to 73 (new stop code, launchProbe region), so the same seed samples other mutants; it does not contain the attempt-2 survivor. That survivor (statement deletion of `if (queue < 0) throw new Error("agent_exec_kqueue");`, now line 376 of awaitExits as before) is killed by the new kqueue-failure guard in a targeted runner run (F.md, logs/failfirst-e1-runner.log).
- New stop code mutants seen in the runs and their killers: `while (now() <= deadline)` and `if (mine !== undefined)`, `if (owned.length === 1)` -> killed by the STOP_SECONDS guard.
- Sentinels: attempt 3 adds 4 cases (fork-chain guard, kqueue-failure guard, churn guard: GUARDS sentinels; fork-chain contract case: not a sentinel); the STOP_ROUNDS guard is rewritten (still one sentinel). Total 34 cases, 21 sentinels >= ceil(34 x 0.20) = 7.
