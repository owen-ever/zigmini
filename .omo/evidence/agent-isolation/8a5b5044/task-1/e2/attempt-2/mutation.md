# task-1 E2 attempt 2 mutation

Command (exit 0): `bun run test:mutation agent-isolation-t01` in a heavy mutation slot, `ZGW_MUTATION_EVIDENCE_DIR=<this folder>/mutation-runs` (log `logs/a2-r15-mutation-t01.log`).

- Fresh random seed **157908987**, sample 20 of 161 candidates (138 in attempt 1; the new regions are `policyExclusion` and `usable`). **Killed 20/20, survivors 0, excluded 0**, 1676 ms. Replay with `ZGW_MUTATION_SEED=157908987`. Runner JSON: `mutation-runs/2026-11-21T135058.931Z-agent-isolation-t01-seed157908987.json`.
- 4 mutants landed in the new gate (tool-catalog.ts policyExclusion lines 298, 299 and 301, and tool-delivery.ts `usable` line 48). Each was killed by a new policy-gate guard.
- Sentinels: the new test cases of attempt 2 are 5 (2 guards run by the mutation runner, 2 gate unit tests and 1 real-engine contract test). 2 of the 5 are mutation sentinels (40%, at least 20% required).

| Mutant | Operator | Killed by |
| --- | --- | --- |
| src/agent/tool-catalog.ts:433 | statement-deletion | T01-F |
| src/agent/tool-catalog.ts:260 | literal-swap | T01 identity |
| src/agent/tool-catalog.ts:299 | statement-deletion | T01 policy gate |
| src/agent/tool-catalog.ts:227 | equality-flip | T01 identity |
| src/agent/tool-catalog.ts:428 | statement-deletion | T01 metadata_only |
| src/agent/tool-catalog.ts:431 | equality-flip | T01 reload |
| src/agent/tool-catalog.ts:261 | boolean-flip | T01-F |
| src/agent/tool-catalog.ts:223 | equality-flip | T01 identity |
| src/agent/tool-catalog.ts:225 | logical-flip | T01 identity |
| src/agent/tool-catalog.ts:337 | logical-flip | T01 status |
| src/agent/tool-delivery.ts:48 | equality-flip | T01 policy gate |
| src/agent/tool-catalog.ts:428 | equality-flip | T01 reload |
| src/agent/tool-catalog.ts:272 | negation-removal | T01 identity |
| src/agent/tool-catalog.ts:426 | equality-flip | T01 reload |
| src/agent/tool-catalog.ts:193 | statement-deletion | T01 identity |
| src/agent/tool-catalog.ts:225 | equality-flip | T01 identity |
| src/agent/tool-catalog.ts:227 | number-shift | T01 identity |
| src/agent/tool-catalog.ts:298 | equality-flip | T01 policy gate |
| src/agent/tool-catalog.ts:261 | boolean-flip | T01-F |
| src/agent/tool-catalog.ts:301 | negation-removal | T01 policy gate |
