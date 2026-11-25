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

Final tree results and the mutation run are added below.
