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
