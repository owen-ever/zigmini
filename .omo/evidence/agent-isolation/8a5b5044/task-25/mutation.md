# Todo 25 mutation evidence

Runner: the existing `bun scripts/mutation-run.ts <filter>` (test/fixtures/mutation.ts operators: equality-flip, logical-flip, negation-removal, boolean-flip, literal-swap, return-change, statement-deletion, plus RELATIONAL_FLIP), a fresh random seed per run, sample 16 of the candidates, a 150 s budget per file. Local only; no CI change.

## New tests and the 20% rule

New test cases: 21 (17 guards in test/unit/agent-tool-application.guards.ts, 1 unit case in test/unit/agent-tool-application.test.ts, 3 contract cases in test/contract/agent-tool-application.contract.test.ts). Mutation sentinels: the 17 guards = 81% (minimum ceil(21 x 0.20) = 5).

Spec: test/mutation/agent-tool-application.test.ts. Regions (todo-25 lines only):

- src/agent/tool-delivery.ts `sessionApplication(` and `policyApplication(`;
- src/agent/tool-permissions.ts `catalogState(`, the 2 new lines of `list()` (`const mode = ...`, the return with `baseline`), the 5 new lines of the list route (page, application, `policy.appliedRevision`), the 2 lines of the `all` grant filter in `catalog()`.

## Runs

| Run | Seed | Candidates | Result | Log |
| --- | --- | --- | --- | --- |
| dev 1 | 1013954791 | 63 | 13/16; 3 survivors on pre-existing lines the first regions swept in (list route condition `!route[2] && !route[4]`, cursor parsing); regions narrowed to the todo-25 lines, catalog guard extended with another MCP server's `scan` grant | dev-mutation-1.log |
| dev 2 | 814326815 | 50 | 16/16 | dev-mutation-2.log |
| gate 1 | 1622632413 | 50 | 16/16, 0 survivors | gates/g-mutation-1.log |
| gate 2 | 2111451942 | 50 | 16/16, 0 survivors | gates/g-mutation-2.log |

Each log prints `MUTATION_SEED` and every mutant (file, line, operator, before, after, killer); `ZGW_MUTATION_SEED=<seed>` reproduces the same sample. EQUIVALENT: none.

## Existing specs whose regions this todo touched

| Spec | Change | Run | Result |
| --- | --- | --- | --- |
| agent-tool-request | `catalog(` region limited to its original 7 lines (the new `all` lines belong to the todo-25 spec) | seed 1661393396 | 20/20 (gates/g-mutation-tool-request.log) |
| agent-isolation-t05 | adds `private async agentSkillsReport(` (the report parsing moved there from `appliedSkills`) | gate seed 670094820 (gateway suite), 1760832526 (engine suite) | engine 8/8; gateway 11/12 (gates/g-mutation-t05.log). The sampled hub.ts mutant (line 3344, `report.ready !== true` boolean flip) is killed. |

t05 gateway survivor (not in a todo-25 region): host/omo-bridge/agent-control.ts:978 equality-flip in todo 19's late-binding check (`registrations.some((entry) => entry.name === name)` -> `!==`). It became visible only because the t05 region list had a stale anchor: todo 19 (3d7344f8) changed `bindFrom`'s signature to `(registrations, final = false)`, so on d0103dc2 the t05 gateway suite stopped with `mutation_anchor_missing` before any mutant ran (gates/attempt-3/g-mutation-t05.log). I pointed the anchor at the current signature (same function). The survivor is a guard gap in todo 19's code: reported as bug B-t25-2, not fixed here.
