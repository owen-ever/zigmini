# Todo 23 mutation

Command: `ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_BUDGET_MS=3000000 ZGW_MUTATION_EVIDENCE_DIR=<task-23>/mutation-runs bun test test/mutation/agent-isolation-t23.test.ts`
through the dev slot launcher (kind mutation). Local only, not in CI. Regions: the todo-23 lines only (test/unit/agent-isolation-t23.guards.ts
MUTATION_REGIONS: D1 re-read lines, D3 publish check and refusal, Q1 park/resume, Q2 Store dispatcher/queue/admission/consumption/keep rule,
Hub refusal and parked-deny branches, bridge bind). Candidates 186 (store 148, admission 7, hub 5, bridge 26). EQUIVALENT: none.

Final bytes (gates):
| run | seed | killed | survivors | evidence |
| --- | --- | --- | --- | --- |
| g-mutation-1 | 987016911 | 186/186 | 0 | mutation-runs/2026-12-03T020114.592Z-agent-isolation-t23-seed987016911.json |
| g-mutation-2 | 1581762268 | 186/186 | 0 | mutation-runs/2026-12-03T024957.603Z-agent-isolation-t23-seed1581762268.json |

Iterations before the final bytes (kept as evidence): mutation-1 (245 candidates, 90 survivors: regions too wide over pre-existing
assertCollaborationPermission lines, invariant conditions, missing guards) -> regions narrowed to todo-23 lines, invariant checks removed from
the code, guards added -> mutation-2 (168, 9) -> mutation-3 (160, 1: the dispatch-time refusal wake) -> mutation-4 (186 with the bridge, 7)
-> bridge guard extended -> final 186/186 twice. Survivors were never moved to EQUIVALENT.

Sentinel ratio: new tests = 42 unit guards (all run as mutation sentinels) + 2 contract cases = 44; sentinels 42/44 = 95% (>= 20%).
Not under unit mutation (covered by the real-engine contract cases instead): Hub stage dispatch/prompt/settle wiring and continueCollaborationStage.
