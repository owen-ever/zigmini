# D-1 mutation

`bun run test:mutation agent-isolation-t09` (fresh seeds), ZGW_MUTATION_EVIDENCE_DIR=d1/mutation-runs.

| seed | suite | killed | survivors | note |
|---|---|---|---|---|
| 1799321650 / 671224911 | engine 14/14, lanes 10/10 | 24/24 | 0 | Set-literal version of the rule (superseded) |
| 692994027 / 1632310878 | engine 14/14, lanes 10/10 | 24/24 | 0 | final rule; drew provider !== "cursor" and api !== "cursor-agent" (web) and the src equality/logical flips, all killed |

The final lane regions enumerate 26 mutants (14 on the two rule lines). EQUIVALENT: empty. New test cases in D-1: 1 ("T09 D-1 ..." in
test/unit/agent-model-lanes.guards.ts GUARDS), a mutation sentinel (it runs against every lanes mutant): 1 of 1. The engine guard "T09 E2 external
agent lanes" gained the cursor / cursor-agent cases (existing case, extended).
