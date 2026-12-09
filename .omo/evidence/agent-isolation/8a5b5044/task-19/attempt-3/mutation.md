# Todo 19 attempt 3 mutation

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test test/mutation/agent-isolation-t19.test.ts` under env -i (local only, not CI), fresh
random seed, on the final bytes. Record: mutation-runs/2026-11-30T003401.174Z-agent-isolation-t19-seed1480652442.json.

| Seed | Candidates | Killed | Survivors | Equivalent/excluded |
| --- | --- | --- | --- | --- |
| 1480652442 | 92 | 92 | 0 | 0 |

New wiring reached and killed: CollaborationSnapshots.peerOutputs 10 mutants, peerFileOperations 7, installChildFileOperations
(src/engine/restricted-execution.ts) 2. The two executor publisher lines (`publish = (await deps.copyIn(root)) ?? deps.publish`,
`publishOutputs(root, before, publish)`) are regions but the harness operators make no candidate on them; a hand mutant (release publishes
through deps.publish) in a scratch copy fails guard "T19 peer launch" (logs/hand-publisher.filtered.txt).
The engine-side hook (dispatch.js agentChildFileOperations, bootstrap.js) lives in the patched engine, not in repository sources, so the
harness cannot mutate it; the real-engine peer-child contract covers it (fail-first: the child wrote public outputs).

New tests of todo 19 (attempts 1-3): 16 unit guards + 11 workspace contract cases + 33 registry/QA-S cases + 1 code-tools peer case = 61;
mutation sentinels 16 (the unit guards) = 26.2% (>= 20%).
