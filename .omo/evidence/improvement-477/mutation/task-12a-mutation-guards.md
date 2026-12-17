# Improvement 477 todo 12 (part 1): mutation guards for run-time.ts, script-runner.ts and the scheduled-run Store functions

Branch `feat/scheduled-runs-477-4bbda703-t12`, base HEAD `10e3ced1`. Regions for the loop, the API and the proposal (todos 6-8) are added later by another unit: they append to `MUTATION_REGIONS`, add their own guard export and one `GUARD_SETS` entry per file.

## Files

- `test/unit/scheduled-runs.guards.ts`: `MUTATION_REGIONS` (24 regions), `TIME_GUARDS` (3), `SCRIPT_GUARDS` (6), `STORE_GUARDS` (6), `GUARD_SETS` (mutated file -> guard export).
- `test/mutation/scheduled-runs.test.ts`: agent-api shape. Fresh seed per run, or `ZGW_MUTATION_SEED`. Default sample 24 (`ZGW_MUTATION_COUNT`). One control per mutated file. Each mutant runs only its file's guard set, with a 30 s per-mutant limit. It writes a `MUTATION_SEED` line, a `MUTANT` line per mutant, a `MUTATION_RESULT` line and a JSON result in this folder. Survivors fail the run, and so does an `EQUIVALENT` id that no longer matches a candidate. CI does not run it (`test/mutation` is not part of `test:all`).
- Operators: the defaults of `test/fixtures/mutation.ts` (equality flip, logical flip, negation removal, boolean flip, literal swap, return change, statement deletion), plus `RELATIONAL_FLIP` and a suite operator `sql-state-swap`. `sql-state-swap` swaps the single-quoted SQL state literals (`'timer'`/`'manual'`, `'running'`/`'started'`, `'skipped_overlap'`/`'skipped_empty'`). Without it, the `lastRecordedDue` timer filter, the claim's blocking-state filter and the first-skip query have no mutant.

## Selection (light, no mutants)

- `bun scripts/mutation-run.ts --list scheduled-runs`: `MUTATION_SELECTED scheduled-runs.test.ts <- name`. That command writes no evidence.
- `bun scripts/mutation-run.ts --list` (changed files since origin/dev): `MUTATION_SELECTED scheduled-runs.test.ts <- target src/schedule/run-time.ts; target src/schedule/script-runner.ts; target src/store.ts; test code ...`, `MUTATION_ANCHORS checked=3168 missing=0`. Evidence: `.omo/evidence/mutation/2026-12-17T061838.328Z-mutation-select.json`.

## Fresh-seed run (heavy, all candidates)

Command: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_COUNT=1000 ZGW_MUTATION_FILE_S=3000 bun run test:mutation scheduled-runs` (exit 0).

```
MUTATION_SEED seed=2004491290 sample=121 candidates=121 excluded=7
MUTATION_CONTROL ms=1549 limit=30000   (script-runner set)
MUTATION_CONTROL ms=181 limit=30000    (store set)
MUTATION_CONTROL ms=102 limit=30000    (run-time set)
MUTATION_RESULT seed=2004491290 killed=121/121 survivors=0 ms=127148
MUTATION_RUN files=1 passed=1 failed=0 timedOut=0 notRun=0 seconds=127
```

- Mutants by file: run-time.ts 58, script-runner.ts 28, store.ts 35. Verdicts: killed 118, timeout 3 (hangs, counted as kills by the runner):
  - `script-runner.ts:183` statement deletion of `if (Date.now() >= deadline) return false;` (the group poll never ends)
  - `run-time.ts:67` `hi - lo > 1` -> `>= 1` (the binary search never ends)
  - `script-runner.ts:175` statement deletion of `return termError ?? killError ?? "group_alive";` (a live group never resolves the result)
- The full mutant list with every `killedBy` is in `2026-12-17T064905.337Z-scheduled-runs-seed2004491290.json`.

## Equivalent mutants (EQUIVALENT, 7)

| Mutant | Why no input can observe it |
| --- | --- |
| run-time.ts `if (!DATE.test(date)) return false;` deleted | The next line accepts only `new Date(ms).toISOString().slice(0, 10) === date`, which is always `dddd-dd-dd`, the DATE shape. |
| run-time.ts `!("kind" in input) \|\| !("time" in input)` -> `&&` | An object without `time` fails the time check (undefined); one without `kind` reaches the switch default; both return invalid. |
| script-runner.ts `if (typeof first === "string") return ...` deleted | groupAlive resolves only with the truthy error that `ending.done` resolved with, after `end()` set `ending`. Without the line, the result awaits that same `ending.done` and gives the same `script_kill` reason. |
| script-runner.ts `Date.now() >= deadline` -> `>` | At most one more 10 ms poll at the deadline millisecond. |
| script-runner.ts `size < cap` -> `<=` | At `size === cap` the kept part is `subarray(0, 0)`, which is empty. |
| script-runner.ts `return undefined;` (signalGroup try) deleted | It is the try block's last statement; the function returns undefined either way. |
| store.ts `if (!this.insertOccurrence(...)) throw ...` deleted | Insert returns false only on a primary-key conflict, which the same immediate transaction ruled out. CHECK and NOT NULL failures throw from SQLite. |

## Failure proof (same seed, one guard removed, not committed)

The guard `the-look-back-cursor-reads-timer-rows-only` was removed from `STORE_GUARDS` (backup kept outside the worktree). The run then repeated with the same seed, narrowed to that guard's region. A first, unnarrowed requeue was stopped while still waiting for a slot, before it started, at the orchestrator's request.

Command: `bun run heavy mutation --clean-env -- env ZGW_MUTATION_SEED=2004491290 "ZGW_MUTATION_ID=MAX.due_at" bun run test:mutation scheduled-runs` (exit 1)

```
MUTATION_ID_FILTER pattern=MAX.due_at kept=1 of=121
MUTATION_SEED seed=2004491290 sample=1 candidates=121 excluded=7
MUTANT {"file":"src/store.ts","line":4085,"operator":"sql-state-swap", ... "source = 'timer'" -> "source = 'manual'", "verdict":"survived","killedBy":null}
MUTATION_RESULT seed=2004491290 killed=0/1 survivors=1 ms=493
MUTATION_FILE_FAILED file=scheduled-runs.test.ts seed=2004491290
```

In the fresh-seed run with the guard present, the same mutant was killed by `the-look-back-cursor-reads-timer-rows-only`. After the proof, the guard file was restored and `cmp` with the backup reported it identical. Result JSON: `2026-12-17T081232.300Z-scheduled-runs-seed2004491290-failure-proof-cursor-guard-removed.json`.

## Test counts (mutation guards vs plain tests)

- Existing scheduled-runs unit tests (`scheduled-run-time`, `scheduled-runs-store`, `scheduled-runs-script`, `config-timezone`): 85 executed cases, `bun test` 85 pass, 0 fail. These come from 52 `test`/`test.each` declarations. 0 of them are mutation guards.
- New mutation guards: 15 (run-time 3, script runner 6, store 6). They passed once against the real source in a light run (15 pass, 1.66 s) and as the unmutated control in each heavy run.
- Ratio: by executed cases 15 / 100 = 15%; by declarations 15 / 67 = 22.4%. The 20% target by executed cases needs 22 guards against the current 85 plain cases. Later parts' guards (todos 6-8) count toward the same total.

## Resources

- Before: `df -k ~` available 62977268 KiB (about 60 GiB); fseventsd RSS 52816 KB.
- After the fresh-seed run: available 62563608 KiB; fseventsd 66864 KB. After the proof: available 61001316 KiB; fseventsd 89200 KB.
- `~/.zigmini` (data and heavy-slots excluded): 53 new paths after the runs, 28 in `cache/node-compile-cache` and 25 in `git-guard/state`. No test home or test data. Estimated, not proven: live gateway sessions and git-guard hooks running at the same time (other works, this session's git commands) wrote them; the mutation guards use temp folders under the run's TMPDIR.
