# Bug 222: mutation runs of scripts/release-publish.ts (work 3857a321, 2026-10-29)

Command: `bun run heavy mutation -- bun run test:mutation release-publish` (local, new random seed per run).
Mutation-watch guards: all 14 guards in `test/unit/release-publish.guards.ts` (14 of the 14 new test cases, 100%).
Regions: parseArgs, stringLeaves, manifestProblems, publishDocumentProblems, releasePublish, defaultExec.

| Run | Seed | Sample | Candidates | Killed | Survivors | File |
| --- | --- | --- | --- | --- | --- | --- |
| 1 (parked WIP guards + first additions) | 1031632002 | 20 | 96 | 17 | 3 | `release-publish-seed1031632002.json` |
| 2 (all candidates, scratch check, `ZGW_MUTATION_COUNT=200`) | 291312499 | 95 | 95 | 82 | 13 | not kept (scratch) |
| 3 (all candidates after the guard fixes) | 1969697169 | 89 | 89 | 89 | 0 | `release-publish-all-seed1969697169.json` |
| 4 (official, default sample) | 1401753954 | 20 | 89 | 20 | 0 | `release-publish-seed1401753954.json` |

Survivors of runs 1-2 and what was done:

- Real gaps, closed with new assertions: untar error line index; registry retry bound (`<` vs `<=`); OTP regex upper bound
  (9 digits); attachment check with a `null` attachment and with two attachments; missing `pack.json`; missing tarball;
  capture failure error line index; registry manifest without `dist`.
- Equivalent, listed with the reason in `EQUIVALENT` of `test/mutation/release-publish.test.ts` (7): digits in the two
  human-readable messages (OTP usage 6~8 twice, success line 0건), JSON indentation of `publish.json`, `force` of `rmSync`
  on a folder that `mkdtempSync` just made, and `depth + 2` in `stringLeaves` (depth is only compared with 0).

Replay: `ZGW_MUTATION_SEED=<seed> bun run test:mutation release-publish` gives the same sample and the same results.
