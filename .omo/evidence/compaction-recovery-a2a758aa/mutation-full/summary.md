# Full mutation run and follow-up (work 29001fe7, continues a2a758aa, 2026-10-29)

Base commit: `549084d4` (branch `fix/compaction-recovery-a2a758aa`). Engine for engine-backed files: candidate `5.1.48-zgw.3`
(patch, manifest and 67 target hashes match `engine/auto-off-candidate-hashes.json`).

## Full run

Command: `ZGW_MUTATION_SEED=195818660 bun run heavy mutation -- bun run test:mutation` (new random seed, started 21:34:54 KST).
Output: `run-seed195818660.out`. Per-file mutant records: `.omo/evidence/mutation/*-seed195818660.json`.

- `MUTATION_RUN files=116 passed=114 failed=2 timedOut=0 notRun=0 seconds=735`
- 102 result files, 1,400 sampled mutants, 0 survivors.
- Files for this change, all passed with 0 survivors: compaction-deadlock (16/61), compaction-failure-log (16/32),
  compaction-notices (8/44), compaction-live (8/13), engine-5148-recovery (10/24), engine-5148-compaction (2/2),
  engine-5148-provenance (4/8), engine-compaction-* (intent, model, package, preservation, refusal).
- Two failures are control-run failures (unmutated code), not survivors, and are not caused by this branch:
  - `harness-mcp-isolation.test.ts`: bridge socket path over the 103-byte limit under the runner's per-file TMPDIR
    (bug 228). Same failure with the candidate engine and a clean environment (`rerun-engine-seed195818660.out`,
    `rerun-clean-env-seed195818660.out`) and on origin/dev `73d32b9f` (`origin-dev-check-seed195818660.out`).
  - `version.test.ts`: guard expects the old pin 5.1.44 (bug 229). Same failure on origin/dev.

## Review follow-up (code change after 549084d4)

`src/hub.ts` `prompt`: a late error from a retired session no longer closes its input again or emits an error.
New guard in `test/unit/compaction-deadlock.guards.ts` (1 of 1 new tests is a mutation-watch guard); it fails on the
code without the fix and passes with it. Two mutation regions added for the new lines.

Command: `ZGW_MUTATION_SEED=<seed> bun run heavy mutation -- bun run test:mutation compaction-deadlock`, output
`compaction-deadlock-after-fix.out`.

| Seed | Sample | Candidates | Survivors | File |
| --- | --- | --- | --- | --- |
| 496667347 (new random) | 16 | 66 | 0 | `.omo/evidence/mutation/2026-10-29T130619.414Z-compaction-deadlock-seed496667347.json` |
| 195818660 (replay) | 16 | 66 | 0 | `.omo/evidence/mutation/2026-10-29T130622.784Z-compaction-deadlock-seed195818660.json` |

## Earlier test:all evidence reused

21:19:25 KST, commit `549084d4`, clean environment (`env -i`), candidate `5.1.48-zgw.3`, security scan on the origin mirror
plus this branch: unit 2,836 pass / 0 fail, contract 164 pass / 1 skip / 0 fail. Log: `.omo-gate2.log` in this worktree
(git-ignored).

## test:all after the follow-up fix

22:07:58-22:18:23 KST, commit `f7f97eb5`, clean environment (`env -i`), candidate `5.1.48-zgw.3`
(`ZGW_OMO_BIN`), security scan on the origin mirror plus this branch (`ZGW_PRIVATE_SCAN_GIT_DIR`):
`bun run heavy test -- env -i ... bun run test:all`, EXIT=0. tsc pass; unit 2,837 pass / 0 fail (one new guard);
contract 164 pass / 1 skip / 0 fail. Log: `.omo-gate3.log` in this worktree (git-ignored).
