# Task 1 journal

- Baseline: `a547f246ff9a787bee9795b173dc2700424f7930`; engine `5.1.35-zgw.5`.
- All 35 pristine and candidate manifest hashes match. Approved plan SHA-256: `418926aa92b9a1eed95f77714e4aa6db725c4849318b01de7a06377bbda7ad14`.
- Reproduction: the baseline resolver returns the current Claude model for malformed explicit `invalid`, and GPT Luna when the Claude provider is spent. Both violate S1.
- Hypotheses: resolver fallback confirmed; healthy extension wiring bypass confirmed by source; stale installed engine excluded by manifest hashes.
- Initial temporary root: `.omo/evidence/gateway-provider-compaction/attempt-01/task-1-temp/`. The existing mutation safety helper rejects worktree paths. Later passes use an owned `mkdtemp` directory under `/tmp` with isolated home, tmp and cache children. Remove both roots after tests. No service, browser, live provider or credential store is opened.
- Checks: scoped Bun unit tests; real tsc when the TypeScript 7 tsserver is unavailable; maximum 8 random code mutants, 120s internal/150s outer; existing tracked/history/package security tests before commit.
- Fixture windows keep upstream byte content and line offsets. Tests run actual resolver, extension wiring, settings merge, summary generation and request preparation with fake auth/provider boundaries.
- Candidate packaging, live providers, full runtime/UI and dev integration remain later gates.
- Initial checks: 65 unit tests passed. Typecheck exited 127 because this fresh checkout had no node_modules. Locked `bun install --frozen-lockfile --ignore-scripts` installed 10 packages and exited 0 without changing the lockfile. TypeScript 7.0.2 has no tsserver; genuine repository tsc passed.
- The first mutation attempt exited 1 at the existing temporary-path safety check; no scanner or safety helper was changed. With the supported temporary root, seed 4206023458 killed 8/8 mutants with zero survivors.
- Follow-up same-case proof: the original .5 fixture fails both the Claude-only preferred-model assertion and invalid-explicit rejection assertion.
- Self-review found that AssistantMessage.model can be a copy of the requested model. The observed-metadata guard reproduced this (exit 1). The patch now records observedModel only from responseModel. Public assistant/tool fixtures carry complete protocol fields.
