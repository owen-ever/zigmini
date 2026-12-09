# Todo 8 on E2: mutation (fresh random seeds)

Command: env -i ... env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- env ZGW_MUTATION_COUNT=60 ZGW_MUTATION_FILE_S=1800 ZGW_MUTATION_TOTAL_S=2000 ZGW_MUTATION_EVIDENCE_DIR=<task-8/e2/mutation-runs> bun run test:mutation agent-isolation-t08.test.ts (no ZGW_MUTATION_SEED: new random seed per suite; the same count and run caps as the final E1 run, task-8/attempt-3/mutation.md).

| suite | seed | sample of candidates | killed | survivors |
|---|---|---|---|---|
| gateway (agent-tool-adapters.ts, tool-delivery.ts MCP push; GUARDS) | 214498325 | 60 of 101 | 60/60 | 0 |
| engine (omo-5.1.79-agent-isolation-t08.patch '+' lines; ENGINE_GUARDS on the E2 candidate clone) | 1641636879 | 60 of 126 | 60/60 | 0 |

- MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0 seconds=362. EQUIVALENT: empty.
- Candidates: gateway 101 (E1 attempt 3: 101-102), engine 126 (E1: 123; +3 = the three new E2 browser-route regions).
- The three new regions were all in this sample and all killed by "QA-T08-F webfetch governed on E2: a signed-in host and an app shell are never read through a browser...": patch line 466 equality-flip (`agent === undefined ? AGENT_BROWSER_SKIP`), line 473 and line 503 equality-flips (`browserOff !== undefined`).
- New test cases this phase: 1 (the browser-route guard), a mutation sentinel (3 regions): 1/1 >= 20%. The edited T01 expectation is not a new case.
- Replay: ZGW_MUTATION_SEED=<seed> with the same tree gives the same sample. Records: mutation-runs/*seed214498325.json, *seed1641636879.json; logs/mutation-t08.log.
