# The branches after 4.3.0-beta, merged and tested (work 22b6769f)

January 3, 2027, KST. Branch `integ/next-after-4.3.0-22b6769f`, started at `origin/dev` `fac9d32e3`.

## What was merged

| Branch | Last commit | Merge | What |
| --- | --- | --- | --- |
| fix/late-programs-368049e6 | b4fcd031f | 680589c39 | 1078, 1085, and 1067, 1070 to 1077 from the branches under it |
| fix/recorded-bugs-11429b50 | 03124f0a0 | 6e019121f | 713, 880, 987 |
| fix/chat-copy-test-1107-b2dc703a | 9519613a3 | 6f92f113e | 1105, 1107 |
| fix/swipe-hold-5ce4d2d0 | 79127aa32 | a097f3698 | 1120 |
| feat/tool-format-bfc50599 | 2037a7408 | f8bc4924b | 1115 |

Only CHANGELOG.md and docs/patch-notes-next.md conflicted. Both sides' new lines stayed. The entries about narrow web pages (288, 945, 1106) did not come back.

## What ran

| Test | Commit | Result |
| --- | --- | --- |
| `test:all`, its unit part | a73389231 | 10,995 passed, 2 failed, 12 skipped; the contract part did not start |
| The 22 unit test files that use the changed code, with the failed one | 0bc3182f1 | 705 passed, 0 failed; the type check passed |
| `test:contract` | 0bc3182f1 | 658 passed, 0 failed, 13 skipped |
| `./android/build.sh test` | a73389231 (0bc3182f1 changes nothing under `android/`) | 2,070 passed, 0 failed, 11 skipped |
| `test:parked` | 0bc3182f1 | 230 passed, 1 failed (below); the failed file and `agent-tool-registry` passed after the fix, so all 231 passed |
| `test:mutation`, the files that watch a changed line | 0bc3182f1 | 50 of 51 files passed, 404 mutants, 0 survived; all 6,075 anchors were found |
| `agent-android` once more, seed 1092455583 | 0bc3182f1 | passed, 12 of 12 mutants killed |
| `./android/build.sh mutation`, all of it | 0bc3182f1 | 105 tests passed, 94 records, 0 survived |

So 11,655 tests of the gateway and the web page passed, counting the two that passed after the fix, and 25 were skipped.

## The three failures

`test/unit/windows-hide.test.ts` failed twice. Every program that `src` and `host` start has to hide its console window on Windows, and `src/runtime/search-path.ts:73` (bug 1085) started the user's shell without that option. The shell starts on a Mac only, as Windows reads the PATH from the registry, so no user could see it. 0bc3182f1 starts it as `src/cli/access.ts` starts its program. The test and its list of exceptions are as they were.

`agent-android` ran out of its 240 seconds, because the app was built from nothing in a new worktree. The build went on and ended well right after, and its record shows all 12 mutants killed. This is the case that the patch notes describe (found on December 31, 2026 and January 1, 2027).

`agent-tool-policy-gate`, a test of the registered agents, found one process after it had ended the engine: `senpi-desktop-engine`. All its other checks had passed. What happens, seen in 5 of 5 runs with the times of each process: 0.2 to 0.3 s after SIGTERM the engine starts this program and a helper, both run for about half a second, and they end 25 to 55 ms before the engine. The engine doesn't wait for a slower one.

| The test | The desktop program | Result |
| --- | --- | --- |
| as it was, 10 runs | ends in time | passed |
| as it was | held for 2.5 s | failed with the error of the full run |
| fixed | held for 2.5 s | passed |
| fixed | held for 20 s, so it stays | failed, as it should |

The fixed test waits for the exit of what is listed (`awaitExits`, the kernel's exit event, 10 s at most) and then looks again. It sends no signal. `agent-tool-registry` looked at the list in the same way and got the same change. That the engine starts the program when it's told to end is 1124 in the patch notes.

The mutation tests ran in a second worktree of the same commit, because a file that appears in the folder during `test:all` fails that run.
