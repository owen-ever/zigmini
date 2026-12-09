# Todo 10, attempt 2: mutation sentinels

Runner: `test/mutation/agent-isolation-t10.test.ts` (fresh `Math.random` seed unless `ZGW_MUTATION_SEED` is set; 16 sampled mutants; 180 s budget). Guards: `test/unit/agent-isolation-t10.guards.ts` (also run as normal unit tests). Regions: `CodeProject.apply`, `codeCallArgs`, the `scopeCodeResult` walk (12 lines), `codeInitialization`.

Command: `bun run heavy mutation -- bun run test:mutation agent-isolation-t10` (clean `env -i` prefix as in H.md).

| Run | Seed | Result | Survivors |
| --- | --- | --- | --- |
| 1 | 1999672728 | 12/16 killed, FAIL | queue call deletion; first root check deletion; copy-missing guard deletion; JSON-text `\|\|` flip #2 |
| 2 (4 new sentinels) | 1943587489 | 12/16 killed, FAIL | `snapshot_missing` check deletion and flip (unreachable code); JSON-text flips #0 and #2 |
| scratch exhaustive (all 42 non-equivalent candidates) | n/a | 40/42 killed | root check `false`->`true`; `codeInitialization` `&&`->`\|\|` |
| scratch exhaustive after 2 more assertions | n/a | 42/42 killed | none |
| 3 (final, fresh seed) | 1347126812 | 16/16 killed, PASS (exit 0) | none |

Per-run JSONs: `mutation-runs/seed-<seed>.json` (seed, every mutant id, killing guard, survivors, equivalents). Reproduce with `ZGW_MUTATION_SEED=<seed>`. The exhaustive pass used a scratch file in the owned temp root (`all-mutants.test.ts`, not committed; logs `logs/scratch-all-mutants*.log`).

Changes driven by survivors:
- Added sentinels for the file queue order and per-file write authority, revocation with a created file, apply without a copy, JSON-escaped paths, and a non-object `tsserver` option.
- Removed unreachable code instead of excluding it: `apply` now carries both snapshots with each changed target (only "changed" paths remain, so each is in both maps), so the two `agent_code_snapshot_missing` checks were deleted.

EQUIVALENT (two entries, both with a reason in the runner): `logical-flip#0` and `#2` of the JSON-text test. Valid JSON whose trimmed text ends with `}` is an object and starts with `{` (`]`: array, `[`); turning either `&&` into `||` only admits strings `JSON.parse` rejects, which fall back to the same text mapping.

New test cases written for todo 10 (both attempts): 20. Unit: 7 (5 earlier + 2 now). Contract: 1 (extended now to all H/A/F LSP cases). Sentinels: 12 (6 earlier + 6 now) = 60%, at least ceil(20 x 0.2) = 4.

## AST runtime round (orchestrator decision 2026-11-22)

New regions: `astGrepExecutable`, `answersAsAstGrep` (agent-execution.ts). New cases: 1 unit + 1 sentinel (resolution order, probe, blank override, directory override, failing binary).

| Run | Seed | Result | Survivors |
| --- | --- | --- | --- |
| fresh seed | 1721268024 | 15/16, FAIL | `isFile` pre-check deletion |
| scratch exhaustive (59 candidates) | n/a | 57/59 | `isFile` deletion; Homebrew platform flip |
| scratch exhaustive after removing both (dead code: the probe already refuses a directory, missing or empty file; code launches run only under macOS sandbox-exec) | n/a | 55/55 | none |
| final fresh seed | 1242879594 | 16/16, PASS (exit 0) | none |

Totals for todo 10 (both attempts): 23 new test cases (unit 8, contract 2, mutation sentinels 13); sentinels 13/23 = 57%. The t10 unit file runs 21 = 8 unit + 13 sentinels. EQUIVALENT unchanged (2, JSON-text flips).
