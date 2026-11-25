# Work 754acd35: bug 430, one init-deep run claim per repository (evidence)

Worktree branch `fix/init-deep-run-claim-754acd35`, base origin/dev `5797eeae` (work 06a6d328's merge, engine manifest
revision 2). Operator decision c75567af ("이 방식으로 고침"). Commands ran in a clean environment
(`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`); the end to end and mutation runs went through `bun run heavy`.

## Cause

CONFIRMED by code flow and the end to end reproduction: the revision 2 run record (`init-deep-advisor-proposals/<key>`)
only said that a run had started. Nothing marked a run as still in progress, so a read of the init-deep skill in
another session started a second run (an explicit run while the advisor's Run now run was in progress, or two explicit
runs).

## Files

| File | What it shows |
|---|---|
| `e2e-before-after.txt` | End to end: before (revision 2) both orders start a second run (`late: "ran"`), after (revision 3) the late work waits and gets the handover (`late: "handover"`). |
| `guards-before-after.txt` | Engine guards: the 8 new guards fail on the revision 2 patch, all 14 pass on revision 3. |
| `mutation/engine-5179-init-deep-advisor-seed*.json` | Local mutation run with a new random seed: seed, candidates, results, survivors. |

## Mutation (local, new random seed, 2026-11-25 KST)

| Suite | Seed | Candidates | Run | Killed | Survivors |
|---|---|---|---|---|---|
| engine-5179-init-deep-advisor | 243351747 | 115 | 45 (35 named + 10 seeded generic) | 45 | 0 |

Command: `ZGW_MUTATION_FILE_S=900 bun run heavy mutation -- bun scripts/mutation-run.ts engine-5179-init-deep-advisor`.
The default 300 s file limit was raised for this run because three named mutants (time limit ignored, unreadable claim
swallowed, status never updated) make a guard hang until the 30 s mutant limit. A first run with the default limit was
stopped by this work after 5 mutants (all killed) to raise the limit; it is not used. No mutant is listed as equivalent.
Replay: `ZGW_MUTATION_SEED=243351747` with the same command.

## Final gates (2026-11-25 KST)

| Gate | Tree | Result |
|---|---|---|
| tsc --noEmit | a508da9b | pass (exit 0) |
| test:all, first | 69eeb0cd (this branch + origin/dev 7a6169a8 + b542b70d of work 98cad5dd) | fail: 12 tests that need `npm` (npm pack, release-pack, packed-file privacy check); `Executable not found in $PATH: "npm"`. Cause: this run's clean PATH had no npm (environment, as in bug 431). |
| test:all, second | 69eeb0cd, clean env with the node folder on PATH | pass: unit shared=337 alone=4 failed=none, contract shared=99 alone=3 failed=none |
| merge-check | 69eeb0cd vs origin/dev 7a159e9a | exit 3, conflict in CHANGELOG.md (work 98cad5dd's final line) |
| test:all, final | da9bfa9a (after merging origin/dev 7a159e9a; merge-check had found `test/unit/git-guard.guards.ts` changed) | pass: unit shared=337 alone=4 failed=none, contract shared=99 alone=3 failed=none |
| merge-check | da9bfa9a vs origin/dev 7a159e9a | exit 0, same |

Production home: after the runs, the only new files under `~/.zigmini` (outside `heavy-slots`) are the running
production gateway's logs, transcripts and database and 14 `git-guard/state` files; no test wrote there (the tests use
isolated temp homes).
