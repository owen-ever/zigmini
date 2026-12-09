# Todo 7 on E2: mutation (fresh random seed)

Command: env -i ... env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env ZGW_MUTATION_EVIDENCE_DIR=<task-7/e2/mutation-runs> bun run test:mutation agent-isolation-t07 (no ZGW_MUTATION_SEED: new random seed).

| suite | seed | sample of candidates | killed | survivors |
|---|---|---|---|---|
| gateway (host/omo-bridge/agent-execution.ts, GUARDS) | 431904942 | 14 of 73 | 14/14 (one by the runner's 30 s verdict timeout: kevent nevents 0 -> 1) | 0 |
| engine (omo-5.1.79-agent-isolation-t07.patch dispatch.js '+' lines, ENGINE_GUARDS on E2 dispatch.js after the 5.1.79 t02 patch) | 431904942 | 10 of 19 | 10/10 | 0 |

- Controls: gateway 301 ms, engine 51 ms (limit 30000 ms). MUTATION_RUN files=1 passed=1 failed=0 timedOut=0.
- EQUIVALENT: empty. Candidate counts equal attempt 3 on E1 (73 and 19): the engine regions' dispatch.js section is identical in the 5.1.79 patch.
- Replay: ZGW_MUTATION_SEED=431904942 with the same tree gives the same sample.
- Records: mutation-runs/*seed431904942.json, logs/mutation-fresh.log.
