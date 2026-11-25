# Bug 432: thinking level after a main rotation on a fallback rung

Work `a5f0edac`, branch `fix/thinking-rotation-fallback-a5f0edac`, base origin/dev `e2009e2d`.
All runs use a clean environment (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`) and the heavy test slot.
No run used the production home or the production gateway.

## Real-flow reproduction (built test engine, 5.1.79 patched)

Test: `test/contract/thinking-scope.contract.test.ts`,
"a main rotation and a new work keep main's level while a fallback rung runs at its own level".
Model fixture: `test/fixtures/thinking-fallback-model.ts` (fake-1 answers 429 "weekly limit", fake-2 answers).
Chain: `fake/fake-1` -> `fake/fake-2:medium`, configured default level high.

| Run | src | Fallback rung (`get_state`) | Main after rotation | New work |
| --- | --- | --- | --- | --- |
| Before the fix | origin/dev `e2009e2d` | fake-2, medium, source `fallback` | medium | medium |
| After the fix | this branch | fake-2, medium, source `fallback` | high | high |

Before the fix (2026-11-25 KST): `expect({ rotated, work }).toEqual({ rotated: "high", work: "high" })` failed with
`{ rotated: "medium", work: "medium" }` (0 pass, 1 fail). The `get_state` check of the rung passed in the same run.

After the fix (2026-11-25 KST): the whole file passed, 3 pass 0 fail, line
`THINKING_FALLBACK {"rung":"medium","rotated":"high","work":"high"}`.

Unit guards after the fix: `bun test test/unit/thinking-scope.test.ts` 14 pass 0 fail (4 new bug 432 guards).
Type check: `bunx tsc --noEmit` exit 0.

## Mutation run (local, fresh random seeds, tree `c28baf92`)

Command: `bun run heavy mutation -- bun run test:mutation thinking-scope.test` (clean environment,
`ZGW_MUTATION_EVIDENCE_DIR` = `mutation/` here). 2026-11-25 13:10 KST. Result line:
`MUTATION_RUN files=2 passed=2 failed=0 timedOut=0 notRun=0 seconds=14`. The filter also ran
`test/mutation/engine-5151-thinking-scope.test.ts` (bug 369 engine patch, unchanged here).

| Target | Seed | Mutants | Survivors |
| --- | --- | --- | --- |
| engine settings-manager.js (bug 369) | 1503724147 | 8 | 0 |
| engine agent-session.js (bug 369) | 512478236 | 8 | 0 |
| work start level (src/work.ts, src/thinking-scope.ts) | 1528849248 | 12 | 0 |
| rotation level carry (src/hub.ts, src/thinking-scope.ts) | 453708047 | 12 | 0 |
| level readers (src/thinking-scope.ts) | 106592300 | 12 | 0 |
| bug 432 fallback rung level (src/thinking-scope.ts, src/hub.ts, src/work.ts) | 1381463760 | 2 (all candidates) | 0 |

The bug 432 region has two candidates: the `=== "fallback"` equality flip and the deletion of the return of
`sessionThinkingLevel` (`src/thinking-scope.ts:36`). The one-line call regions in `src/hub.ts` and `src/work.ts` give
no candidate under the runner's operators. Each JSON file in `mutation/` lists the mutants and the guard that killed
them. No equivalent mutant was added.

New tests: 1 real-flow contract test, 4 unit guards (also the mutation guards), 1 mutation test entry.

## Final tree test:all (tree `62bcaf9a`, contains origin/dev `e2009e2d`)

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` in a clean environment, 2026-11-25
16:04-16:2x KST, after main's fseventsd recovery notice (command 3). Exit 0. `tsc --noEmit` passed. Unit:
`TEST_SPLIT result shared=336 alone=4 failed=none`. Contract: `TEST_SPLIT result shared=96 alone=3 failed=none`
(built test engine 5.1.79-zgw). All files together: 5936 pass, 0 fail, 1 skip. fseventsd stayed normal during the run
(a watch on CPU above 80% or memory above 1 GB never fired).

Security check before the merge: `zigmini scan` exit 0,
`didScan` true, `counts.total` 0, baseline revision 6.
