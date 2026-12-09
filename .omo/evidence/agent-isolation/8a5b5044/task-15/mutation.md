# Task 15 mutation

Command: prefix + `bun run test:mutation agent-isolation-t15` (heavy mutation slot), ZGW_MUTATION_EVIDENCE_DIR=this folder's mutation-runs.
Suite `engine`: regions = the three '+' lines of the t15 patch (workpool resolve, host-session transfer step, refusal text); ENGINE_GUARDS
(test/unit/agent-isolation-t15.guards.ts) build E2 omo-task.js with the candidate's omo-task sections via the gateway applier and evaluate the
pieces in-process; no guard starts a process or opens a socket.

Seed 411417630: candidates 8, sample 8 (every candidate), killed 8/8, survivors [], EQUIVALENT empty.
Mutants: equality-flip@line8, equality-flip@line5, equality-flip@line11, logical-flip@line11, equality-flip@line5, negation-removal@line5, equality-flip@line11, negation-removal@line8.
Replay: ZGW_MUTATION_SEED=411417630. Evidence: mutation-runs/2026-11-25T203930.417Z-agent-isolation-t15-seed411417630.json.

New test cases: 16 contract + 6 guards = 22; mutation sentinels (guards run by the mutation suite): 6 (27%, >= 20%).
Guards fail-first: 2 pass / 4 fail on the HEAD candidate (logs/fail-first-guards.log), 6/0 after (logs/green-1-guards.log); the 2 that pass
before are regression guards (worker mode, planner/depth refusals).
