# Work 06a6d328: bugs 426-430 and the bug 343 addition (evidence)

Worktree branch `fix/init-deep-cards-06a6d328`, base origin/dev `e2009e2d`. Commands ran in a clean environment
(`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`). Heavy commands ran through `bun run heavy <kind>`.

## Unit and guard tests: fail before, pass after

Before = the origin/dev `e2009e2d` source (`git archive`) with the new test files copied in. After = this branch.

| Test | Bug | Before | After |
|---|---|---|---|
| `test/unit/work.test.ts` "an answered extension dialog card of a work is delivered by the engine's reply" | 426 | fail | pass |
| `test/unit/work.test.ts` "a refused dialog answer leaves the card unconfirmed; ... ledger read delivers a lost reply" | 426 | fail | pass |
| `test/unit/work.test.ts` "a work whose session waits for child tasks or background work stays running" | 343 | fail | pass |
| `test/unit/work-watch.test.ts` "an answered card waiting for its engine receipt is not input waiting" | 427 | fail | pass |
| guards `bug-426-*` (5) and `bug-343-a-session-waits-*` in `work-question-handoff.guards.ts` | 426, 343 | fail | pass |
| guards `bug-428-*` (2) in `main-question-guard.guards.ts` | 428 | fail | pass |
| guard `bug-427-428-*` in `reconcile-store.guards.ts` | 427, 428 | fail | pass |
| guard `bug-343-a-session-waiting-*` in `reconcile-work.guards.ts` | 343 | fail | pass |

Runs (2026-11-24 KST): before 12 fail / 231 pass over `work`, `work-watch`, `work-question-handoff`, `reconcile-work`,
`reconcile-store`, `main-question-guard`; before 2 fail in `housekeeping-guards`; after 0 fail in all of them.

## Engine patch (bugs 429, 430)

`engine-before-after.txt`: the same behavior guards against the advisor block without the child check and without the
run claim (stock behavior) fail 4 of 5 (the fifth is the "do not refuse a new HEAD" control), and all pass with the
patch. `contract-engine-build.log`: the contract engine `5.1.79-zgw.2` built from manifest revision 2.

## Mutation (new random seeds, local)

| Suite | Seed | Killed |
|---|---|---|
| work-question-handoff | 14545436 | 16/16 |
| reconcile-store | 215869863 | 20/20 |
| reconcile-work | 418973016 | 20/20 |
| main-question-guard | 1581042399 | 24/24 |
| engine-5179-init-deep-advisor | 950209941 | 22/22 (12 named + 10 seeded generic) |

Files: `mutation/*.json`. `mutation/engine-5179-init-deep-advisor-seed1490109155.json` is the first run of that suite,
which stopped before any mutant (the suite's site count check failed: generic operators also apply); the suite was
corrected and rerun as seed 950209941. No mutant is listed as equivalent.

## End to end: isolated gateway, real bridge and engine, scripted model

`test/contract/init-deep-work.contract.test.ts` (fixture `test/fixtures/init-deep-model.ts`): main starts a work in a
repository without AGENTS.md; the stock advisor shows its Init-deep card in the work; the work reads the init-deep skill
(explicit run) and runs one isolated child task; then the user answers "Run now".

| Run | Engine | Result |
|---|---|---|
| Before (`e2e-before.log`): origin/dev `e2009e2d` tree + the new test | `5.1.79-zgw` (revision 1) | fail: card `needs_review` / `receipt_unknown` (bug 426 reproduced) |
| First after run (kept in history only, see below) | `5.1.79-zgw.2` | fail: the main permission card fell to `receipt_unknown` |
| After (`e2e-after.log`) | `5.1.79-zgw.2` | pass: card `delivered` / `dialog_receipt`, follow-up read refused, completed report accepted, one Init-deep card |

The first after run found a second cause of bug 426 (CONFIRMED by code flow and this run): the bridge between the gateway
and the engine (`host/omo-bridge/bridge.ts`) keyed an answer by its frame `id`, so the long form (`id` = command id,
`uiRequestId` = request) was refused as `unknown_extension_ui_request`, and the refusal had no `id`. The bridge now keys
by `uiRequestId` when present and answers the command id.

Bug 429 end to end: no child card appeared in the before run either (the child ran in an isolated copy and finished).
So the child-card symptom was not reproduced end to end; the fix is covered by the engine guards and their mutants only.

## Final gates (2026-11-25 KST)

| Gate | Tree | Result |
|---|---|---|
| test:all, first | 46b44d34 | fail: 9 (hub dialog answer tests, gc reason labels: this work; one attachment WS test under load) |
| test:all, second | effa5f0f | fail: engine-5179-failover guard replay (this work) |
| test:all, third | 91c30be1 | fail: git-guard "engine git's sessionless denial" (fails on origin/dev e2009e2d too: fseventsd at 100% CPU delivered no fs.watch events from other processes); engine cache lost its Claude SDK binary |
| test:all, final (`test-all.log`) | 4660853a (this branch + fix/thinking-rotation-fallback-a5f0edac 62bcaf9a), after fseventsd restart | pass: unit shared=337 alone=4 failed=none, contract shared=97 alone=3 failed=none |
| merge-check | 4660853a vs origin/dev 051aba2b | exit 0, docs_only (1 file) |
| full test:mutation | 46b44d34 (`test-mutation-full-46b44d34.log`) | 15 of 271 files failed: 2 by this work (fixed, reruns in `mutation-rerun.log`, 0 survivors), the rest recorded bugs or bug 431 |
