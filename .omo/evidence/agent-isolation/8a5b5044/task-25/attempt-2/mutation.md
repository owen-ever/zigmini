# Todo 25 mutation evidence, attempt 2

## Count (corrects attempt 1, verifier N5)

Attempt 1: 20 new cases, 16 of them mutation guards (80%); attempt-1 doneclaim/mutation.md said 21/17/81%, which was wrong.
Attempt 2 adds 3 cases: 1 guard (t05 GUARDS, a mutation sentinel of the t05 spec) and 2 contract cases. Total: 23 new cases, 17 mutation guards (74%, minimum ceil(23 x 0.20) = 5).

## N1: the skill-report parser (t05 spec region `private async agentSkillsReport(`, added by todo 25)

Exhaustive proof (every t05-spec mutant in src/hub.ts, not a sample; probe adapted from the verifier's zz-b3, probes/zz-a2-hub.test.ts.txt; dev/proof-hub-exhaustive.log): 18 of 18 killed. That is the 13 `agentSkillsReport` mutants (3344 equality, boolean and deletion; 3345 two equality, two logical, two negation; 3348 two equality; 3352 literal swap and deletion), including the 6 the verifier saw survive (3344 deletion, 3345 two logical flips, 3348 two equality flips, 3352 literal swap), which the new guard now kills, plus the 5 `appliedSkills` mutants. The tree was a clone of the attempt-1 product bytes plus the attempt-2 tests.

## Hand mutants on the attempt-1 product bytes (probes/hand-mutants.ts.txt; dev/proof-hand-mutants.log)

Each is one exact replacement in src/hub.ts of a clone; the run is the todo-25 contract file plus the t05 unit file.

| Mutant | New tests that fail |
| --- | --- |
| M1 `rotating: rt.rotating` -> `rotating: false` (verifier) | QA-T25-F rotation contract |
| M2 `agentRuntime` drops `rt.rotating` (verifier) | QA-T25-F rotation contract |
| P1 delete the `report.ready !== true` line | the t05 runtime guard and the /runtime contract |
| P2 `typeof report.appliedSha === "string"` -> `!==` | the t05 runtime guard and the /runtime contract |
| P3 failure state `"unknown"` -> `"live"` | the t05 runtime guard and the /runtime contract |

Without the mutants all of them pass (gates/g-planqa.log).

## Gate runs on the final bytes (fresh seeds)

| Spec | Seed(s) | Result | Survivors |
| --- | --- | --- | --- |
| agent-tool-application (todo 25) | 1653046361 | 16/16 | none |
| agent-tool-application (todo 25) | 1969762357 | 16/16 | none |
| agent-isolation-t05 run 1 | gateway 582908817, engine 45755672 | gateway 10/12, engine 8/8 | agent-control.ts:978 logical-flip, agent-control.ts:231 boolean-flip |
| agent-isolation-t05 run 2 | gateway 765057836, engine 1403808438 | gateway 11/12, engine 8/8 | agent-control.ts:988 logical-flip |
| agent-isolation-t05, verifier seed | 1925273775 (both suites) | gateway 10/12, engine 8/8 | agent-control.ts:980 negation-removal, :980 logical-flip; the hub.ts:3348 mutant that seed sampled is now killed |

Logs: gates/g-mutation-app-*.log, gates/g-mutation-t05-*.log; per-run JSON in .omo/evidence/mutation/.

Todo-25 regions: 0 survivors in all five runs (the agent-tool-application regions; the hub.ts regions of the t05 spec).

## t05 survivors outside todo-25 regions (not fixed here, scope point 3)

All are in host/omo-bridge/agent-control.ts, which todo 25 does not change (`git diff d0103dc2 -- host/omo-bridge/agent-control.ts` is empty). Confirmed on pristine d0103dc2 with only the anchor fix (dev/proof-pristine-231.log, probes/zz-a2-231.test.ts.txt): 231 boolean-flip (`script: true` -> `false` in the package reference queue), 978 logical-flip x2 and 988 logical-flip survive there too. With the verifier's list (978 equality x2, 980 logical and negation, 988 equality, omo-5.1.79-agent-isolation-t05.patch:156 negation) they form N4 / B-t25-2 for todo 29's notes. A t05 seed that samples any of them fails `bun run test:mutation`, before and after todo 25.
