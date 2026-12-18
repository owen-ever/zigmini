# Verification, work 6f7ef2d9 (improvement 628)

Raw logs (`*.log`) in this folder stay local: `.gitignore` keeps logs and screenshots out of the repository.
This file holds the results that are committed.

## A. Tests that fail before the change and pass after

| Run | Before | After |
|---|---|---|
| `test/unit/forced-takeover.test.ts` (guards on hub, bridge, config) | 16 fail (`before-fix-forced-takeover.log`) | pass (`after-fix-unit.log`) |
| Wait notice names the kinds in words (found in the web check) | 1 fail: "(eval_cells, tool_calls)" (`before-fix-waiting-notice.log`) | 33 pass with `hub-text` (`after-fix-waiting-notice.log`) |
| Web module `test/unit/force-session-web.test.ts` | module missing, 1 fail 1 error (web lane) | 19 pass |
| Android `ForceSessionTest` (core) | `:core:compileTestKotlin FAILED` (Android lane) | 16 pass |
| CLI `test/unit/rotate-main.test.ts` | 20 tests before the lane (no failing-first run recorded) | 30 pass; CLI mutation seed 915050629, 20 of 20 killed |
| Command 2: preview `blockers` (why a plain New session is held) | 2 fail (`before-fix-blockers.log`) | 24 pass (`after-fix-blockers.log`) |
| Command 2: held refusal codes `turn_running` / `rotation_held` (`rotateRefusal`) | 1 fail, function missing (`before-fix-refusal-code.log`) | 25 pass (`after-fix-refusal-code.log`) |
| Existing tests pinned to the old limits (`hub.test.ts` age sweep, `hub-text.guards.ts` reason labels) | 2 fail in the unit pre-run | pass with 3 h / 20 MB / 5 |

New tests, command 1: 52 TypeScript (40 mutation guards: forced takeover 24, web 11, CLI 5; 12 plain tests) and 39 Android
(10 mutation guards). Command 2: 2 server guards, 21 new or changed web tests (7 guards), 15 Android tests (4 guards).
Mutation guards overall: 63 of 129 (49 %).

## B. Isolated test gateway, contract engine, scripted model

`test/contract/forced-takeover.contract.test.ts` with `test/fixtures/forced-takeover-model.ts`, contract engine
5.1.79-zgw.19, temp gateway home and engine agent folder, temp HOME (see the deviation below). Run 7 (after command 2) passed (`contract-forced-takeover.log`, `contract-forced-takeover.json`).

| Case | Result |
|---|---|
| (1) Force during a held main turn | `turn.completed` seq 12 and the answer seq 10 come before `session.rotated` (manual_force) seq 14 |
| (2) Force with a running category child | the child (`st_...`) is reconnected with `task_send(all_scope: true)`; the new main gets the memo turn, then the child's completion notice after `session.rotated` |
| (3) Detached eval cell and background terminal | `session.force` waiting with `waitUntil`; rotation at or after it; the memo names the cell and terminal ids; the terminal process is gone right after |
| (4) Open question of main | a settled turn in between does not rotate; `/api/health` shows the schedule and the `question` blocker; closing the question rotates |
| (3b) Unfinished todo list | preview `blockers` lists `todo`; a plain New session is refused with a held code (the engine's todo continuation runs a turn, so `turn_running`); the forced change is not held by it and the memo carries "FT todo item" |
| Plain New session while held | case (1): code `turn_running` and `blockers` with `main_turn`; case (2): `children`; case (3): `eval_cells`, `terminals` |
| (5) New limits | a 20 MB session file rotates main at the next sweep with reason `size` and "20 MB" in the notice |

Deviation: the harness keeps its own temp HOME. With the real HOME the engine would read the real `~/.omo/omo.json`,
which routes category children to subscription models; the work forbids calling them.

## C. Screens

See `web-qa.md` (Aside CLI, desktop and phone width, English and Korean) and the Android captures from
`ForceSessionScreenTest` (Robolectric, Korean 390 and 320 dp, English 390 dp). Files:
`~/Documents/zigmini-output/force-rotate-6f7ef2d9/screens/`.

## D. Final gates

Tree: commit `bcd1fddc` on `origin/dev` `b57d73aa` (origin/dev did not move during the work, so nothing to merge).

| Gate | Result |
|---|---|
| `test:all` (heavy test slot, clean env, real security baseline) on commit `29248a72` | exit 0 (12:43-14:02 KST): unit 432 shared + 5 alone, contract 153 shared + 3 alone, 0 failures, `TREE_CHECK result clean`. The run before it on `bcd1fddc` had 0 failures too but exit 1, because I edited this file while it ran (TREE_CHECK caught it); the evidence was then committed and the run repeated. |
| Mutation, server-side watchers (59 files, fresh seeds, run 10:48-11:06 KST) | 59 passed, 0 failed, 0 not run, 0 survivors, 1128 s (`mutation-server-files.log`). The watched server files were hash-checked unchanged before the commit (`server-files-at-mutation.sha256`), as main's command 5 allowed. |
| Mutation, remaining watchers on the final commit (13 web files) | 13 passed, 0 failed, 0 not run, 84 s (`mutation-web-files.log`) |
| Android gate `./android/build.sh test` (Android lane, on an `android/` tree equal to the commit) | exit 0: core 221 tests (1 skipped), app 744 (10 skipped, the two live-fixture classes), 0 failures, debug APK built |
| Android mutation `ForceSessionMutationTest` | full sweep seed 644481097: 412 mutants, 139 excluded, 273 killed, 0 survivors; fresh seed 878524017: 20 chosen, 20 killed (`.omo/evidence/mutation/android-force-session-*`) |
