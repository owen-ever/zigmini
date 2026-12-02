# Bug 418: check-omo runs the 357 compaction guards on its own candidate (work 6280a932)

Paths: `~` is the home folder, `$TMPDIR` the per-user temp folder, `<darwin-user-dir>` the per-user macOS system folder (getconf DARWIN_USER_DIR).

## Re-check before the fix (origin/dev `f0971038`)

- Layout: an isolated home `$TMPDIR/zgw418-home-*` built with the same installer functions check-omo uses
  (`src/engine/install.ts` `installStock("5.1.79")`, then `buildPatched`), giving `omo/5.1.79` and `omo/5.1.79-zgw.9`.
  The production homes (`~/.zigmini`, `~/.zigmini-gateway`) and the production engine were not used.
- Command (the unit suite env of `host/omo-check/check.ts` `suite()`/`suiteEnv()`), clean `env -i` environment:
  `bun run heavy test -- env ZGW_HOME=<home> ZGW_OMO_BIN=<home>/omo/5.1.79-zgw.9/node_modules/.bin/omo bun test <the 8 unit files that use lab.ts>`
- Result: exit 1, 0 pass, 9 fail, 10 errors; every error `compaction_original_lab_needs_contract_engine` (`lab.ts:40`).
  bun counts the 8 package tests as failures; the other 7 files stop at load ("Unhandled error between tests"), so in
  check-omo they never ran. Log: `before-checkomo-layout.log`.

## Fix

`test/fixtures/engine/compaction-original/lab.ts`:

- `engineRoots(env)` follows the real path of the engine under test (ZGW_OMO_BIN, else the built contract engine) and
  accepts it only when its folder is the pinned build (`5.1.79-zgw.9`) with the stock `5.1.79` beside it. The path-name
  check is gone. Any other engine is refused with `compaction_original_lab_candidate_not_pinned_build:<folder>`.
- `acquireLabEngine(env)`: `loadLab` writes its guard folders into the contract engine cache only. Any other engine
  (check-omo's candidate) is read only: the lab writes into an APFS clone (`buildEngineClone`, manifest hashes verified)
  that concurrent loads share and the last `cleanup()` removes.
- Why not "check-omo passes the contract engine": the package guard checks the candidate's real bytes against the manifest
  (`verifyHashes(candidate, ...)`); with the contract engine it would check another engine than the one check-omo accepts.
- bun test 1.4.2 fires neither `exit` nor `beforeExit` (probe test, 2026-12-02), so clone removal cannot wait for process exit;
  the first fixed version left 5 clone folders in `$TMPDIR` for that reason, which the release count fixed.

## After the fix

| Run | Command env | Result | Log |
| --- | --- | --- | --- |
| tsc | `tsc --noEmit` | exit 0 | `after-tsc.log` |
| contract test engine (existing way) | no ZGW_OMO_BIN, built cache | exit 0, 95 pass, 0 fail (9 files) | `after-contract-engine.log` |
| check-omo layout (same command as before) | ZGW_HOME and ZGW_OMO_BIN of the isolated home | exit 0, 95 pass, 0 fail (9 files) | `after-checkomo-layout.log` |

After the check-omo layout run, the candidate's `dist` folder had 0 `e1a-guard-*` folders and `$TMPDIR` had 0
`zgw357-lab-*` folders. The ENOENT lines for `zgw-e2-payload-*/agent/logs/compaction.log` in both logs are an existing
log drain after a temp folder is removed; the same lines are in earlier dev evidence
(`.omo/evidence/merge-turn-3680071a/test-all-cadd9fcf.txt`) and no test fails on them.

New tests: `test/unit/engine-compaction-original-lab.test.ts` (8) and `test/mutation/engine-compaction-original-lab.test.ts` (2 mutation guard tests).

## Mutation (local, new random seeds; `bun run heavy mutation -- bun run test:mutation engine-compaction-original-lab engine-compaction-original.test`, exit 0)

| File | Seed | Candidates | Run | Killed | Survivors |
| --- | --- | --- | --- | --- | --- |
| `engine-compaction-original-lab` roots (`engineRoots`) | 908804203 | 5 | 5 | 5 | none |
| `engine-compaction-original-lab` write (`cacheCandidate`, `acquireLabEngine`) | 574487659 | 7 | 7 | 7 | none |
| `engine-compaction-original` (existing 357 lab user, regression check of the lab) | 1655661525 | 83 | 40 | 40 | none |

No mutant was listed as equivalent. Evidence files: `mutation/`. The run log `mutation-run.log` holds only the slot wait lines;
the per-file results are the JSON files.

Mutation share of the new tests: 2 mutation guard tests of 10 new tests (8 unit + 2 mutation) = 20%.
