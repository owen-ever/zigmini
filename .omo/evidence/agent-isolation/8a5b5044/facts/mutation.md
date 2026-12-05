# mutation (facts fix)

- New tests: 2 (contract case QA-FACTS; ENGINE_GUARDS guard "t11 engine F: ... no memory facts run ..."). Mutation sentinels: 1 (the guard, run by test/mutation/agent-isolation-t11.test.ts engine suite) = 50% (>= 20%).
- New engine region: `+factsEnabled:()=>{let t=k5(` (1 line). Candidates on it: 2 (equality-flip `void 0===` -> `void 0!==`; logical-flip `&&` -> `||`). The engine suite now has 15 candidates (was 13), EQUIVALENT stays empty.
- An earlier draft of the line (`if(void 0!==...)return!1;`) had a `negation-removal` mutant (`return1`, a ReferenceError only for agent sessions) whose facts result is the same as the fix but which breaks the later agent_settled phases; the line was rewritten as one guarded expression so both remaining mutants change observable facts behavior.
- Fresh seeds (`bun scripts/mutation-run.ts agent-isolation-t11`, evidence JSONs in mutation/):

| Run | Suite | Seed | Result | Changed-line mutant in sample |
| --- | --- | --- | --- | --- |
| 1 | gateway | 830644554 | 1/1 | - |
| 1 | engine | 1552191837 | 10/10 | line 29 equality-flip, killed by the new guard (`facts_request_timeout:GUARD_FACTS_MAIN`) |
| 2 | gateway | 652635213 | 1/1 | - |
| 2 | engine | 1408415943 | 10/10 | line 29 logical-flip, killed by the new guard (deep-equal: agent facts present) |

- Changed lines survivors: 0 (2 of 2 changed-line mutants killed across the two seeds). Replay: `ZGW_MUTATION_SEED=<seed> bun scripts/mutation-run.ts agent-isolation-t11`.
