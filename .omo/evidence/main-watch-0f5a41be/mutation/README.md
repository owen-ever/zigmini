# Mutation runs of work 0f5a41be, 2026-12-28

The JSON files here are the last run of `bun run test:mutation` on the tree that holds this work, e1ca8ff1, 3733c3bb and dev 2f6318f37, plus the results of the
engine patches `monitor-own-stop` and `parked-transcript`. Each has its seed, its mutants and its survivors. Earlier runs are summed up below.

| Run | What ran | Result |
|---|---|---|
| 1, 18:33 | the tests that watch the changed lines (59 files), this work alone | 9 files failed with 13 survivors, all of them in tests of this work or on lines it changed |
| 2, 20:58 | every mutant of those 9 files instead of a sample | 33 survivors, and one new guard expected a wrong state |
| 3, 21:20 to 21:27 | the mutants of these lines again, and every mutant of the stall rules | all killed, except two that cannot change behavior. They are listed with the reason in `test/mutation/work-check.test.ts` |
| 4, 21:38 | the tests that watch the changed lines (105 files), new seeds, anchors of all files (5,003 checked, none missing) | 4 files failed with 5 survivors, see below |

The files that print `MUTATION_RESULT` killed 1310 of 1315 mutants in run 4.

| Survivor of run 4 | Line | What was done |
|---|---|---|
| `work-watch-verdict` (seed 845408210) | `src/work-watch.ts`, the key of an alert about a broken work | changed by this work. A check was added; it passes on the code and catches the mutant |
| `message-line` (seed 556333126) | `src/omo/client.ts`, `goesAgain` | in 3.3.0-beta already: bug 870 |
| `message-line` (same seed) | `src/hub.ts`, `item.text === data.wire_message` | in 3.3.0-beta already: bug 873 |
| `forced-takeover` (seed 1948777888) | `host/omo-bridge/continuity-control.ts`, the check of `mode` | in 3.3.0-beta already: bug 873 |
| `private-strings` (seed 244365126) | `src/security/repo-scan.ts`, `hit.value.length > 0` | in 3.3.0-beta already: bug 873 |

No file was run again with another seed to make it pass.
