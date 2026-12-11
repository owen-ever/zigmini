# Bug 572 evidence (work 91abfe67)

Symptom: the shared contract run ends with `(fail) (unnamed) [5.0-5.7 s] a beforeEach/afterEach hook timed out` after the last file's tests all pass.

## Cause (confirmed)

1. Bun 1.4.2 gives a hook registered in the preload its default limit of 5 s. A test file's `setDefaultTimeout(240_000)` does not reach it. Scratch runs (outside the repo):
   - preload `afterAll` that takes 6 s (sync or async), test file with `setDefaultTimeout(240_000)`: `(fail) (unnamed) [5999.65ms] a beforeEach/afterEach hook timed out`, exit 1.
   - same hook registered as `afterAll(fn, 60_000)`: exit 0.
   - a test file's own `afterAll(fn, 240_000)` that takes 6 s: exit 0.
2. The slow preload hook is the compile cache removal of bug 451. Run of `test:contract` on the code before the fix (origin/dev e0e5f94b plus one log line around the `rmSync`), 2026-12-11 21:33-22:38 KST, heavy slot `test`:
   - `BUG572_PROBE compile_cache_rm_ms=3857.9`, printed right after the last test of `work-stop-evidence`, where the failed runs print `(unnamed)`.
   - the folder held 49,200 files, 721,188 KiB (30 s samples; about 4,000 files per engine clone).
   - shared 595 pass, exit 0; alone files 3/3 exit 0.
3. Same folder size in the passed and the failed runs. The fseventsd investigation's per-job file event totals (outside the repo, `raw/detail/<job>/fsevents-file-cumul.json`) give the files created in each shared run's `zgw-compile-cache-*` folder:

   | Run (2026-12-11 KST) | Files created | Result |
   | --- | --- | --- |
   | work 78679eeb `test:all` at e43cbfff | 48,379 | failed, 5163.47 ms |
   | work 78679eeb `test:contract` at e43cbfff | 48,495 | passed |
   | work 63902443 `test:all` at b70026e8 | 48,765 | failed, 5101.92 ms |
   | work 63902443 `test:contract` at b70026e8 | 48,547 | failed, 5075.56 ms |
   | this work, before the fix | 48,993 | passed, removal 3857.9 ms |

   The same record's heavy slot log shows each of these runs alone in the slots (no other heavy command). So the size did not decide the result. The removal time of a folder this size spreads around 5 s, and a run fails when it passes 5 s. Why the removal time spreads (disk load at that moment) is not confirmed.

## Reproduction before and after the fix (same condition)

Scratch test (outside the repo) run with the worktree's `test/preload.ts`, `bun run heavy test --clean-env -- env TMPDIR=<scratch>/ bun test <scratch>/fill.test.ts`. The test writes files of 15,010 bytes (the real average) into its `NODE_COMPILE_CACHE`.

| Files | Code | Result |
| --- | --- | --- |
| 49,200 (real size), 3 runs | before the fix | exit 0 each time (removal about 2.3 s on a quiet Mac) |
| 130,000 | before the fix | `(fail) (unnamed) [8971.60ms] a beforeEach/afterEach hook timed out`, exit 1 |
| 130,000 | after the fix | exit 0, cache folder removed |

## Guard test

`test/unit/compile-cache.guards.ts`, guard `bug 572: the cache removal is registered with its own time limit, not Bun's 5 s hook default` (runs in `test/unit/compile-cache.test.ts` and in the compile-cache mutation run):

- fixture from origin/dev: 10 pass, 1 fail (`REMOVAL_LIMIT_MS` missing), exit 1.
- fixed fixture: 11 pass, 0 fail, exit 0 (again after the mutation region change below).

## Mutation (local, before the dev merge)

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation --clean-env -- perl -e 'alarm shift; exec @ARGV' 1200 env [ZGW_MUTATION_COUNT=N] ZGW_MUTATION_EVIDENCE_DIR=<this folder> bun run test:mutation compile-cache.test.ts`.

1. Seed 762087775, sample 16 of 36, 16 killed. Seed 1948988903, all 36, 36 killed. Both on an earlier state of the fix: the constant was written `120_000`, and the number-shift operator skips digits next to `_`, so its watched line had no mutant (no new candidate: still 36).
2. Changed the constant to `120 * 1000` and added the region `export function useTestCompileCache` (7 lines: the registration, not the stop-signal handlers, which the SIGTERM test of `compile-cache.test.ts` covers). The guard now also runs the removal a second time (a stop signal after the hook removes again; a folder already gone is no error).
3. Final: seed 1700215459, all 41 candidates (5 new), 41 killed, 0 survivors, 1 excluded (the existing bug 451 entry). New mutants killed by the bug 572 guard: `120 * 1000` to `121 * 1000` and to `120 * 1001`, `if (!cache.owned) return;` to `if (cache.owned) return;`, `recursive: true` to `false`, `force: true` to `false`.

Evidence files: `*-compile-cache-seed762087775.json`, `*-compile-cache-seed1948988903.json`, `*-compile-cache-seed1700215459.json` in this folder.
