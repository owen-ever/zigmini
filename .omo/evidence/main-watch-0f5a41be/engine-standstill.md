# The cache keep-alive made the engine stand still (work 0f5a41be, 2026-12-28 and 29)

The second full test of the bundle (commit eb0d247f4, 22:26 to 23:30) failed in two contract tests that the bundle does not change:

- `session-waiting-human-background`: `isStreaming` was still true at the engine's `waiting_human` signal.
- `init-deep-work`, first test: the engine's Init-deep card never came.

Nothing else heavy ran at that time, and both failures came again when the two files ran alone. So they were not chance.

## Which part does it

The same two tests on the commits of the bundle in order, and on the last one with one part taken out. Two runs each, engine 0.0.3-beta.

| Code | Waiting test | Time until the card (ms) |
|---|---|---|
| dev 2f6318f37 | pass, pass | 594, 578 |
| + question cards, + cleanup notice, + waves, + engine commit | pass in all 8 runs | 562 to 595 |
| + gateway commit of this work | fail, fail | 789, 794 |
| the last commit | fail, fail | 782, 760 |
| ... without main's goal rest | fail, fail | 803 (one run had no card) |
| ... without the cleanup look | fail, fail | 758, 745 |
| ... without the cache keep-alive | pass, pass | 585, 591 |

Engine 0.0.4-beta and 0.0.3-beta give the same results with the same gateway code.

## Why

At the end of main's first turn the keep-alive asked the engine how long the prompt cache lives, and loaded the engine's whole model library for it (110 to 294 ms alone).
All sessions share one engine process, so every session stood still. The earlier fix (`turn-end-wait.txt`) stopped waiting for the load, but the load itself stayed.

Loading only the one file that has the answer (2 ms) brought the card back. The waiting test still failed 9 of 9 times, because even a small file that is loaded while a turn
ends puts that end off. With the file read when the session opens it passes.

## Result

| Code | Waiting test | Init-deep card missing | Time until the card (ms, middle) |
|---|---|---|---|
| whole library at the end of the turn | 0 of 8 passed | 7 of 54 runs | 772 |
| no keep-alive (dev, and the parts before it) | 8 of 8 passed | 0 of 45 runs | 572 |
| one file at the end of the turn | 0 of 9 passed | 0 of 30 runs | 593 |
| one file when the session opens (the final code) | 8 of 8 passed | 0 of 25 runs | 595 |

The tests were not changed. Two guards in `test/unit/cache-warm.guards.ts` fail when the whole library is loaded or when a turn's end loads anything, and
`test/contract/cache-warm.contract.test.ts` checks that the installed engine has the file. All 223 mutants of the keep-alive are killed (seed 653696337).

## Not known

At which step the card got lost. In 12 runs with traces in a copy of the engine it was never lost, so no trace shows it. That the load caused it follows from the
runs above only.
