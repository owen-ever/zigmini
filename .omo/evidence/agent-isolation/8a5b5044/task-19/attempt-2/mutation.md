# Todo 19 attempt 2 mutation (local only, not CI)

Harness: test/mutation/agent-isolation-t19.test.ts over MUTATION_REGIONS of test/unit/agent-isolation-t19.guards.ts (every candidate; the seed orders
them). New regions this attempt: agent-control `moduleFile` and its use in the import walk, `refreshFingerprint`, the binding event's `sdkRoots`,
and src/agent/skill-requirements.ts `skillRequirement`. The engine side (dispatch.js restrictedLaunch/sdkRoots, omo-task.js broker launch,
skill-access.js sdkRoots, codemode SDK gate) has no mutation harness; it is covered by the real-engine contracts (reviewer broker, SDK case,
ulw-research H, registry QA-S).

| Run | Seed | Result | Survivors and what was done |
| --- | --- | --- | --- |
| 1 | 815953752 | 74/76 | `if (file(lexical)) return lexical;` deleted: no guard had an exact extensionless file next to a same-named .ts; guard case added (exact file wins). `fingerprintBase === null \|\| skills === fingerprinted` flipped to `&&`: the null check and the early return were unobservable (recomputing gives the same value); the code was simplified to always recompute after a binding |
| 2 | 930718804 | 73/73 | none |
| final (after the last edit) | 2024461350 | 73/73 | none; 0 equivalent, 0 excluded |

Sentinels: all 12 guards of the t19 guard file are mutation sentinels (each run kills the regions' mutants through them). New tests of todo 19
(attempts 1 and 2 together): 12 unit guards + 9 workspace contract cases + 33 registry/QA-S contract cases = 54; sentinels 12 = 22.2% (>= 20%).
New wiring reached: issueWorkspace, the pathDenial rule, the executor workspace, moduleFile in the walk, the requirement in bindSkill, the
binding event's sdkRoots and refreshFingerprint are killed by the wiring, imports, SDK roots and fingerprint guards.
