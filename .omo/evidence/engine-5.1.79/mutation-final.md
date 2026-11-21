# Engine 5.1.79: dev-merge mutation run (work 383c012a)

Tree: `d59692e8` (work commit `053badd3` + origin/dev `2ae64e81`), contract engine `5.1.79-zgw` (manifest key `6ba5b04bd562aab0`).
Command: `bun run heavy mutation -- bun run test:mutation` (clean env, fresh random seeds), 2026-11-21 17:05-17:46 KST.
Result: `MUTATION_RUN files=269 passed=264 failed=5 timedOut=0 notRun=0 seconds=2493`. Every per-file result JSON of the run (seed, mutants, verdicts) is in `mutation-full/`.

## The five failures and their replays (same seed, `ZGW_MUTATION_SEED`, one file at a time)

| File | Seed | Survivor or error | This branch | Clean origin/dev `2ae64e81` | Verdict |
|---|---|---|---|---|---|
| required-question-resume | 1196867060 | `resume.js` boolean-flip#1 (`unavailable: false` in the state passed to `startQuestion`) | fail before the fix; after the fix 15/15 killed, excluded=2 | n/a (5.1.51 line) | Caused by this work, fixed (below) |
| agent-tool-resume | 1199813002 | `src/agent/tool-delivery.ts` equality-flip#1 (`outcome.state === "resumed" \|\| ...`) | 19/20 | 19/20, same survivor | Pre-existing, bug 374 |
| agent-web (model-select bundle) | 831032803 | `web/agents.js:756` logical-flip; first bundle also loses `web/agents.js:912` `saved: true` | 23/24 and 11/12 | same | Pre-existing, bugs 395 and 414 |
| work-bounds | 898326720 | `src/work.ts:431` `this.sendNotices(merges.notices);` deleted | 19/20 | 19/20, same survivor | Pre-existing, bug 415 |
| agent-collaboration-extension | fresh | `mutation_control_slow` (control 1032 ms, limit 1000 ms) | 1026 ms fail | 979 ms pass, 1003 ms fail | Pre-existing timing margin, bug 416 |

This branch does not change `src/agent/tool-delivery.ts`, `web/agents.js`, `src/work.ts` or `host/omo-bridge/agent-collaboration.ts` (`git diff origin/dev HEAD` lists none of them).

## required-question-resume: cause and fix

- The test keys its EQUIVALENT list by the exact source line. OMO 5.1.79 adds `escapeResidue: freshEscapeResidueRetry()` to the state object that `resume.js` passes to `startQuestion`, so the two 5.1.51 keys matched nothing and the two equivalent boolean flips came back as candidates.
- Still equivalent on 5.1.79 (code, `ask-user/tool.js`): inside `startQuestion` (line 59) the state is only written (`state.timedOut = true`, line 99) and rebound (line 156). `state.timedOut`, `state.unavailable` and `state.escapeResidue` are read only in the tool's `execute` (lines 319, 323, 335), on the tool's own state from `createAskUserTool` (line 281). 5.1.51 has the same structure (lines 316, 320).
- Fix: `test/mutation/required-question-resume.test.ts` EQUIVALENT keys now use the 5.1.79 line, with that reason in a comment.
- After the fix: seed 1196867060 (the failing seed) 15/15 killed, excluded=2; a fresh seed 1885928996 also 15/15 killed.

## check-omo (procedure step 4-1)

See `check-omo.md` in this folder.
