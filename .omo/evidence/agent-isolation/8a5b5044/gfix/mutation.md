# gfix mutation evidence

Spec touched: test/mutation/agent-isolation-t05.test.ts (EQUIVALENT +1). Guards touched: test/unit/agent-isolation-t05.guards.ts (+4 GUARDS, +1 ENGINE_GUARDS).

## Exhaustive (every t05 candidate, final bytes, scratch probe logs/zz-gfix-all.test.ts.txt; excludes only the pre-existing `return undefined;` entry)

| Suite | Candidates | Survivors | Log |
| --- | --- | --- | --- |
| gateway | 121 | 1: agent-control.ts:198 boolean-flip (type annotation, EQUIVALENT) | logs/m-all-gateway-2.log |
| engine | 39 | 0 | logs/m-all-engine-2.log |

Before (todo-25 verifier, same base): gateway 14 survivors of 121, engine 1 of 39.

## Fresh random seeds (`bun scripts/mutation-run.ts agent-isolation-t05`, final bytes)

| Run | Suite | Seed | Result | Evidence |
| --- | --- | --- | --- | --- |
| 3 | gateway | 864084798 | 12/12 | .omo/evidence/mutation/2026-12-04T090135.316Z-agent-isolation-t05-gateway-seed864084798.json |
| 3 | engine | 983995814 | 8/8 | .omo/evidence/mutation/2026-12-04T090237.846Z-agent-isolation-t05-engine-seed983995814.json |
| 4 | gateway | 1938044892 | 12/12 | .omo/evidence/mutation/2026-12-04T090930.654Z-agent-isolation-t05-gateway-seed1938044892.json |
| 4 | engine | 1922713929 | 8/8 | .omo/evidence/mutation/2026-12-04T091029.886Z-agent-isolation-t05-engine-seed1922713929.json |

Runs 1-2 (seeds 2059945661/64429515 and 36712209/1948281866, all killed) ran with the mis-keyed EQUIVALENT entry (candidates=121) and are superseded; their evidence files are kept.

Replay: `ZGW_MUTATION_SEED=<seed> bun scripts/mutation-run.ts agent-isolation-t05`.

## Ratio

New test cases: 5, mutation guards: 5 (100%, >= ceil(5 x 0.20) = 1). The provider-process contract change adds no test case.
