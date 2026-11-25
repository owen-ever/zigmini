# Todo 10, attempt 4: mutation

Runner `test/mutation/agent-isolation-t10.test.ts` (unchanged file), guard module `test/unit/agent-isolation-t10.guards.ts`. Each run draws a fresh random seed, samples 12 mutants per stratum (code launch `CODE_REGIONS`, exposure `EXPOSURE_REGIONS`) and fails on a survivor. Command: `bun run heavy mutation -- bun run test:mutation agent-isolation-t10` (prefix in `F.md`). Seed records: `mutation-runs/seed-<seed>.json`.

`EXPOSURE_REGIONS` now also covers the digest comparison `exposureOf` (`src/agent/tool-catalog.ts`, explicit 7 lines: its signature's object type closes on its first line, so the brace scan of `region()` in `test/fixtures/mutation.ts` stopped there and the first two runs had no `exposureOf` candidate) and the `tool_call` gate line of `host/omo-bridge/agent-control.ts`.

| Run | Seed | Candidates | Sampled | Killed | Survivors | Control (limit 20000 ms, ceiling 2000 ms) | Log |
| --- | --- | --- | --- | --- | --- | --- | --- |
| t10 1 | 632691501 | 56+20 | 24 | 24 | 0 | 259 ms | `logs/mut-t10-1.log` |
| t10 2 | 140564727 | 56+20 | 24 | 24 | 0 | 235 ms | `logs/mut-t10-2.log` |
| exposure, every candidate (before the region fix) | none (all) | 20 | 20 | 20 | 0 | 262 ms | `logs/mut-exposure-all.log` |
| exposure, every candidate (after the region fix) | none (all) | 25 | 25 | 25 | 0 | 180 ms | `logs/mut-exposure-all-2.log` |
| t10 3 (final regions) | 510090348 | 56+25 | 24 | 24 | 0 | 158 ms | `logs/mut-t10-3.log` |
| t10 final (final tree, after the type-only guard fix) | 1074807846 | 56+25 | 24 | 24 | 0 | 131 ms | `logs/mut-t10-final.log` |
| t02 (tool-delivery push/ACK, agent-control, Hub, t02 engine patch) | 1415343081 | 146+11+79 | 32 | 32 | 0 | 243/302/286 ms (limit 30000) | `logs/mut-t02.log` |

The exhaustive runs use `<temp>/scripts/exposure-all.ts` (enumerateMutants over `EXPOSURE_REGIONS`, runControl, runMutant for each; kept in this folder as `exposure-all.ts.txt`). They kill every digest-comparison mutant: `tool-catalog.ts:251` statement deletion (granted), `:252` equality flip, return change, statement deletion (non-MCP branch), `:255` statement deletion (tool_changed answer), `:241` equality flip and deletion (digest in the exposure), plus the agent-control `grantedNames` and `tool_call` gate mutants.

EQUIVALENT: unchanged (the two JSON-text logical flips of attempt 3, with their reasons in the runner). No new entry.

New test cases in attempt 4: 3 (the unit spawn counter, the unit re-registration sentinel, the real-engine re-registration contract case), plus 1 rewritten sentinel (exposure rule with digest). Mutation sentinels among them: 2 of 4 (the two guard sentinels), 50% >= ceil(4 x 0.2) = 1. The guard module now holds 16 sentinels (`GUARDS`); the t10 unit file runs 25 cases (16 guards, the spawn counter, 8 plain cases) and the registered-path contract 3 cases.
