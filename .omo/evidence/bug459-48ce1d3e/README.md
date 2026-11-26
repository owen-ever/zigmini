# Bug 459 evidence (work 48ce1d3e)

Home paths are written as `~`, the per-user temp and cache folders as `$TMPDIR` and `$DARWIN_USER_CACHE_DIR`.

## 1. End to end (`test/contract/resume-release-barrier.contract.test.ts`)

| File | Engine | Result |
| --- | --- | --- |
| `e2e-before-zgw5-repause.txt` | 5.1.79-zgw.5 (dev revision 5), mode `repause`, second of two runs | fail: the second Resume answered `{resumed: true, pauseSeq: 4, turnStarted: true}`, the only `session-hold` release was the first one (`session_hold:1`, run fence), `session_hold:3` and the second run fence stayed, the child did not complete in 60 s. The first run failed the same way (80.6 s). |
| `e2e-after-zgw6.txt` | 5.1.79-zgw.6 (revision 6), all four modes | 4 pass. In `repause` the second Resume released `session_hold:3` and the run fence, the child completed and `task_send` answered `revived`. `repause-late`, `compaction` and `plain` also completed with `revived`. |

## 2. Unit guards (`test/unit/engine-5179-resume-release-barrier.test.ts`)

6 pass on the built revision 6 contract engine (and on the revision 5 engine tree with the revision 6 patch replayed).

## 3. Mutation (`mutation/`, `bun run test:mutation engine-5179-resume-release-barrier`, local only)

| File | Seed | Run |
| --- | --- | --- |
| `engine-5179-resume-release-barrier-seed368797154.json`, `mut5.log.txt` | 368797154 | new random seed, 3 sentinels, 3/3 killed |
| `engine-5179-resume-release-barrier-seed1315776621.json`, `mut6.log.txt` | 1315776621 | all 9 candidates (`ZGW_MUTATION_SLICE=1/1`), 9/9 killed |

Candidates are the added lines of the patch only (a mutated context or removed line just stops the patch from applying).
The three identical `+        this.lowerBarrier();` lines share one mutant id, so only the first one (`abandonRelease`) is a
candidate; the guard `releaseSettled is pending ... at each settle point` checks all three.

Earlier rounds, kept as they ran:

- `round1/`: seed 1351375265 stopped at the control run (`mutation_control_slow: 3460 ms`); seed 1536587785 killed 12/12, but
  its candidates still included context lines (killed only because the patch no longer applied) and four mutants that loop
  without yielding were killed only by the 30 s timeout.
- `round2/`: seeds 2049981547 and 1510033365 stopped at the control run (3366 ms, 3506 ms). The control imported the whole
  engine (`agent-session.js`) in a cold child. The guards now compile only the patched `beginResume` method, and a wait loop
  that spins over 100 times throws, so those mutants are killed at once instead of by the timeout.
