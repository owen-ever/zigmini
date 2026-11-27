# Todo 17 attempt 2 mutation

Command: as above with heavy mutation and ZGW_MUTATION_EVIDENCE_DIR=<attempt-2/mutation-runs>: bun test test/mutation/agent-isolation-t17.test.ts (logs/a2-mutation.log, exit 0).
- Fresh seed 556257167: 27 candidates, 27 sampled, 27 killed, 0 survivors, 9076 ms (mutation-runs/2026-11-27T150302.478Z-agent-isolation-t17-seed556257167.json).
- New regions (verifier F5): dispatch.js agentOwnerInput; direct-input-lifecycle.js owner computation and the release condition; runner.js originalOrigin
  event field. The 4 wiring mutants are killed by "T17 engine (F1)" and the two "T17 wiring (F1)" guards (the lifecycle guard loads
  direct-input-lifecycle.js from the mutated candidate patch and drives onInput/onDisposition). The agent-session.js pass-through lines have no
  relational operator (no candidate); the real-engine and Hub contracts cover them.
- EQUIVALENT: empty. Sentinel ratio: new test cases 22 (attempt 1: contract 10 + guards 7; attempt 2: Hub contract 1, engine contract 1, guards 3);
  mutation-watched 10 (the guards) = 45%.
