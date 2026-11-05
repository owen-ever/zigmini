# agent-ux-ae654616 wave 3 fix 2 (todo 12, gate review T12-B1) - mutation runs

Pairs: agent-web (test/unit/agent-web.guards.ts <-> test/mutation/agent-web.test.ts) and agent-api (test/unit/agent-api.guards.ts <-> test/mutation/agent-api.test.ts), run through the heavy mutation slot in a clean `env -i` environment, foreground.
New regions: agent-api `private defaults(` and `private detail(` (the parsed layer in the answers); agent-web `effectiveFields` grew the merged-key loop (already a region).

| run | agent-web | agent-api | note |
| --- | --- | --- | --- |
| 1 sample (fresh seeds) | seed 1509221553: 24/24 | seed 650332904: 16/16 | mutation-w3-fix2-run1-sample.txt |
| 2 exhaustive | seed 2025951500: 336/337 | seed 398826069: 77/77 | one survivor: deletion of the redundant early return in effectiveFields (equivalent: a non-agent state has an empty `merged`) |
| 3 replay + fresh exhaustive | replay 2025951500: 335/335; seed 1503188383: 335/335 | seed 2132092054: 77/77 | the dead branch was removed (two candidates fewer), not excluded |

Survivors after run 3: 0. EQUIVALENT lists: unchanged (empty for both pairs).
JSON evidence (moved from .omo/evidence/mutation/): the four agent-web files named by their seeds beside this note.
