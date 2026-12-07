# Bugs 559, 560, 561: mutation guard fixes before 2.3.0-beta

Found by the full `test:mutation` on the 2.3.0-beta release commit a8849114 (dev f57dcd50): files=301 passed=298 failed=3.
All runs: `bun run heavy mutation --clean-env -- ... bun run test:mutation <file>`. "Before" ran on the release worktree, whose
`src/`, `test/` and `scripts/` equal dev f57dcd50 (`git diff --stat f57dcd50 a8849114 -- test src scripts` is empty).

| Bug | File | Before the fix | After the fix |
|---|---|---|---|
| 559 | private-strings.test.ts | fresh seed: `allow-` kinds Expected 6, Received 4, stops before mutants | seed 2053681312: 20/20 killed |
| 560 | reconcile-stall.test.ts | fresh seed: `mutation_anchor_missing:if (stallCandidate(verdict, evidence)) await this.stallCheck` | anchor only: seed 124043417 19/20 (`&&` to `||` at src/work.ts:1439 survived); with the new guard: seed 635280423 20/20, seed 124043417 20/20 |
| 560 | src/work.ts:1439 (both mutants of the bug 421 condition, runs/stall-1439-runner.ts.txt) | - | 2/2 killed: `!== null` by router-10099181-fixture..., `||` by router-a-non-candidate-past-the-stall-time... |
| 561 | update-handoff-health.test.ts | seed 1107643021: 11/12, `if (typeof opened?.sessionId !== "string") return say(NO_TEMP_SESSION);` deleted survived | seed 1107643021: 12/12; fresh seed 1404902362: 12/12 |

Unit runs (clean env): `test/unit/update-handoff-health.test.ts` 4/4, `test/unit/housekeeping-guards.test.ts` 82/0.

Files: `before/` and `after/` hold the per-run JSON written by the tests (seed, candidates, every mutant and its killer);
`runs/` holds the run output with the home folder written as `~`.
