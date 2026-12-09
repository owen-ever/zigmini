# Todo 27 mutation

Runner: test/fixtures/mutation.ts (existing in-house mutator). New spec test/mutation/agent-isolation-t27.test.ts samples every todo-27 region
on its own (seed + region index, ZGW_MUTATION_COUNT per region, default 6, all if fewer), operators default + RELATIONAL_FLIP; budget 200 s.
Regions (web/collaboration.js): function advanceRequestState (22 candidates), export function applyRequestReceipt (10), the
agent.collaboration.status case (8), export function mergeRequestListing (21), the cancelOutcome request_mismatch line (6). EQUIVALENT: none.
Evidence JSON per run: mutation-runs/ (seed, sample, results, survivors).

New tests: 17 in test/unit/agent-isolation-t27.test.ts (8 app.js harness cases, 8 guard cases, 1 region check). Mutation sentinels: the 8 guards
(47%, >= 20%). Existing tests changed: agent-collaboration-web.guards.ts (two same-revision listing assertions moved to revision 4 because they
pinned the defect; added a targetAgent-only and a text-only "changed" case and the request_mismatch cancel cases), agent-collaboration-web.test.ts
(import line, the cancel call, export coverage reads the todo-27 regions too).

| Run | Seed | Result |
| --- | --- | --- |
| dev-mutation-1 (sample 24) | 1895962575 | 20/24: 4 guard gaps (status input check, targetAgent, changed list) -> guard added |
| dev-mutation-2 (all 64) | 345989833 | 58/64: 6 gaps (identical replay, changed list cases, non-string requestId row) -> guard added |
| dev-mutation-3 (all 64) | 1851047261 | 64/64 |
| dev-mutation-4 (all 67, after the request_mismatch line) | 1260113214 | 67/67 |
| g8a agent-isolation-t27 | 1134035874 | 30/30 |
| g8b agent-isolation-t27 | 1585959394 | 30/30 |
| run-1 g8c agent-collaboration-web | 352336963 | 23/24: survivor on the new request_mismatch line (old spec runs only its own guards) |
| dev-mutation-web-all (245) | 1792070847 | 240/245: 3 on the request_mismatch line; 2 on mergeRequestListing's changed list (text-only, targetAgent-only): one was my regression of the old guard (resultOnly moved to rev 4) |
| dev-mutation-web-all-2 (245) | 1349674948 | 245/245 after the guard additions |
| g8c agent-collaboration-web | 240924391 | 24/24 |
| g8d agent-collaboration-web | 1144948376 | 24/24 |

Every todo-27 region yielded mutants in every t27 run (MUTATION_SEED lines list per-region candidates). 0 survivors in the final runs.
Mutation is local only (not in CI, not in test:all).
