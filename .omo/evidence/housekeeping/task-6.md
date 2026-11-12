# Task 6 - Worktree collector

Plan: .omo/plans/housekeeping.md todo 6 (collector table row `worktree`, IS-3, IS-4, IS-9, GAP-5). Branch feat/housekeeping-t6, base 597b438d.

## Change
- `src/housekeeping/collectors/worktree.ts` (new): collector `worktree` (role gc, triggers web_open/doctor, confirmation operator, reversibility trash) and `systemWorktreeDeps({workRepos, unfinishedWorkCwds, trash?})`.
  - Deps: `now`, `workRepos()` (distinct store work cwds, wired in-process by todo 5), `unfinishedWorkCwds()`, `git(args)` (argument array, `Bun.spawn`, no shell, `GIT_OPTIONAL_LOCKS=0` so `git status` does not refresh the index), `mtimeMs`, `usedByProcess(path)` (`lsof -t +D <wt>`, then `ps -axww -o command=` args naming the path; any failure -> null), `trash` (default `moveToTrash` from src/housekeeping/trash.ts).
  - find: `git -C <cwd> worktree list --porcelain` per work cwd, repos deduplicated by main worktree, main worktree, bare and prunable entries never listed; non-git cwd -> skipped.
  - judge (in order, first failing rule keeps): still a linked worktree (`not_a_worktree`), not locked, mtime readable and older than 7 days (`younger_than_7_days`), no unfinished work cwd equal to or inside it (`unfinished_work_inside`), `git merge-base --is-ancestor <branch|detached HEAD> dev` exit 0 (exit 1 -> `not_merged_into_dev`, other -> `git_failed`), `git status --porcelain --untracked-files=all` empty (`uncommitted_changes`), `git status --porcelain --ignored --untracked-files=all -- .omo/evidence secrets` empty (`evidence_or_secrets_present`), process check false (`in_use_by_process`, null -> `process_check_failed`). Any git non-zero -> keep `git_failed`.
  - act: re-judge (non-act -> `{ok:false, error:"kept:<why>"}`, nothing touched), `trash(wt, "worktree")` (failure -> ok false, folder and registration kept), then `git -C <repo> worktree prune` (failure -> `method:"git_prune"`, ok false). Never `git worktree remove`, never a branch deletion.
- Not touched: registry.ts, src/gc.ts, src/main.ts (wiring is todo 5).

## TDD
Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/housekeeping-worktree.test.ts`
- Red (test written first, module absent): exit 1, `Cannot find module '../../src/housekeeping/collectors/worktree.ts'`, 0 pass 1 fail.
- First green run: 13 pass 1 fail. The re-judge test wrote `late.txt` at the worktree top level, which bumps the folder mtime, so the collector kept it as `younger_than_7_days` before reaching the dirty check. The collector was right; the test now writes into a subfolder.
- After: 14 pass, 0 fail, 72 expect() calls.
- `bun run typecheck` (tsc --noEmit): exit 0. The LSP tool cannot start here (workspace TypeScript 7.0.2 has no tsserver.js), so tsc stands in for it.

## Acceptance cases (test/unit/housekeeping-worktree.test.ts, real temp git repo under $TMPDIR)
- merged clean old worktree -> act; after act the folder is in the fake Trash (`<temp root>/Trash`), `git worktree list --porcelain` no longer shows it, `refs/heads/feat/merged` still resolves, find returns nothing.
- unmerged branch -> keep `not_merged_into_dev`; detached HEAD ancestor of dev -> act, one commit ahead -> keep.
- untracked file (nested) and modified tracked file -> keep `uncommitted_changes`.
- ignored `.omo/evidence/x/shot.png`, ignored `.omo/evidence/run.log`, ignored `secrets/token.log` -> keep `evidence_or_secrets_present` (plain status is empty for them); an ignored `build.log` elsewhere does not keep.
- process inside (fake) -> keep `in_use_by_process`; process check null -> keep; real case: a `sleep` with cwd inside the worktree is seen by the system `lsof +D` check, then false after it exits.
- unfinished work cwd equal to or inside the worktree -> keep; sibling `<wt>-other` does not count.
- younger than 7 days -> keep `younger_than_7_days`.
- main worktree never listed (even old and clean).
- git failure (merge-base 128) -> keep `git_failed`; non-git, missing and duplicate work cwds list each worktree once; failing git everywhere -> no candidates.
- QA failure: worktree turned dirty between find and act -> act returns `kept:uncommitted_changes`, file and registration untouched; trash failure -> ok false, folder and registration kept.

## Cleanup
- Tests use a fake trash (rename into the test temp root); nothing reaches ~/.Trash. `afterEach` kills the spawned `sleep` and removes only the test's own `zgw-worktree-test-*` root; after the run `ls $TMPDIR | grep -c zgw-worktree-test-` printed 0.

## Not done here
- Wiring `workRepos`/`unfinishedWorkCwds` from the store and registering the collector: todo 5.
- Mutation guards for this collector: todo 15 (no mutation run in this todo, per assignment).
- `lsof +D` walks the whole worktree (node_modules included) and may be slow on large worktrees; it only runs after all git checks pass.
