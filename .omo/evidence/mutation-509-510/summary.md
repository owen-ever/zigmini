# Bugs 509 and 510: mutation guard gaps (work 3f8588ca)

Branch `fix/mutation-guards-509-510` from origin/dev `18127114`. Every run used the project runner in a clean env:
`bun run heavy mutation -- bun scripts/mutation-run.ts <file>` with `ZGW_MUTATION_SEED` set for the fixed seeds and unset for the new seeds.
Each folder holds the runner's own evidence JSON (seed, sampled mutants, verdicts, survivors).

| Run | File | Seed | Result | Target mutant |
| --- | --- | --- | --- | --- |
| before-509 | work-question-handoff.test.ts | 175379508 | 15/16, fail | `src/decisions.ts:610` `if (this.stopped) return [];` deleted: survived |
| before-510 | mutation-runner.test.ts (script-run) | 430516434 | 1/2, fail | `scripts/mutation-run.ts:110` POSIX ID check deleted: survived |
| after-509 | work-question-handoff.test.ts | 175379508 | 16/16, pass | killed by `bug-509-a-stopped-service-closes-no-guard-card` |
| after-510 | mutation-runner.test.ts (all 6 sweeps) | 430516434 | all killed, pass | killed by `bug510-run-script-stops-without-posix-ids-before-a-temp-dir` |
| random-509 | work-question-handoff.test.ts | 706044251 | 16/16, pass | not sampled |
| random-510 | mutation-runner.test.ts (all 6 sweeps) | 971594316, 786328714, 1323864109, 1501369800, 861752492, 1012828190 | all killed, pass | sampled by script-run (seed 1012828190) and killed by the bug 510 guard |

- `before-510-interrupted` is the first before-fix 510 run. The gateway update stopped the old engine at 12:4x KST and the run got SIGTERM after three sweeps. It is kept as is and not used as a result.
- The before-fix runs used the unchanged guard files. The guards were added after `before-509` and `before-510` ended.
- New equivalent mutants: none. The EQUIVALENT lists are unchanged.
- New tests: 2, both mutation guards (the guard modules feed the seeded sweeps in `test/mutation/`), so 2/2 = 100% are mutation-watch tests.
- Bug 510 injection point: the existing `process` global. The runner reads `process.getuid?.()` and `process.getgid?.()`; the guard starts the run script with `bun --preload` that sets one of them to undefined. No product code was changed.
