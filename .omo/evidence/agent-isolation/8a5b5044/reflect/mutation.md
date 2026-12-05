# mutation (reflection/dream gate)

- New tests: 2 (contract case QA-BACKGROUND; ENGINE_GUARDS guard "t11 engine F: a registered agent session starts no memory dream or reflection run, also on request; a main session's dream still runs"). Mutation sentinels: 1 (the guard, run by test/mutation/agent-isolation-t11.test.ts engine suite) = 50% (>= 20%). The facts contract only gained a precondition (no new test).
- New engine regions (one '+' line each): `+function lce(e,t,n,r={}){let zgwBg=` (1 candidate: equality-flip), `+let a=(zgwBg?` (0 candidates: no mutable token), `+function g(e){let t=zgwBg?` (1 candidate: equality-flip of the stock `void 0===t`). Changed existing lines: `+factsEnabled:` now `zgwBg&&(...)` (1 candidate: logical-flip); the first line gained `zgwNoRuntime` (no mutable token). Engine suite: 16 candidates, EQUIVALENT empty.
- Why each changed-line mutant is observable: zgwBg flip turns agents' runtime and dream on (agent `/dream` reserved) and main's off; `g` flip makes main's dream "no session" and an agent's dream resolve `m(undefined)` (TypeError, not the "no session" answer); facts logical-flip turns agent facts on.

| Run | Suite | Seed | Result | Changed-line mutants |
| --- | --- | --- | --- | --- |
| 1 | gateway | 281970389 | 1/1 | - |
| 1 | engine | 281970389 | 10/10 | line 32 equality-flip and line 38 equality-flip, killed by the new guard |
| 2 | gateway | 1459395756 | 1/1 | - |
| 2 | engine | 1459395756 | 10/10 | line 38 equality-flip, killed by the new guard |
| full coverage | engine | 1459395756, ZGW_MUTATION_SLICE 1/2 and 2/2 | 8/8 + 8/8 = all 16 | line 29 logical-flip and line 32 equality-flip killed by "t11 engine F: ... no memory facts run ..."; line 38 killed by the new guard |
| full coverage | gateway | 1459395756 slice 1/2 | 1/1 | slice 2/2 of the 1-candidate gateway suite is empty and the suite reports `agent_isolation_t11_mutation_sample_empty:gateway`: no mutant, not a survivor |

- Survivors: 0 (16 of 16 engine candidates killed in the full pass; all 3 changed-line mutants killed). Seeds were drawn at random for this run (not reused). Replay: `ZGW_MUTATION_SEED=<seed> bun scripts/mutation-run.ts agent-isolation-t11` (add `ZGW_MUTATION_SLICE=k/2` for the full pass). Logs: logs/m-t11-seed-{1,2}.log, logs/m-t11-full-{1,2}.log; reports: mutation/.
