# task-1 cleanup receipt

- Marker: `$TMPDIR/zgw-t01-F2CWaE/marker`, created 2026-11-20T07:57:35Z before the first test run.
- `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` after the last run: 7 paths, **0 caused by this task**:
  - `~/.zigmini/logs/gateway.log`, `~/.zigmini/logs/bridge.log`, `~/.zigmini/data/gateway.sqlite`, `~/.zigmini/data/gateway.sqlite-wal`: the running production gateway/bridge (pids from launchd `com.zigmini.gateway`/`com.zigmini.bridge`), which also serves this orchestrated session. This task never opened them.
  - `~/.zigmini/heavy-slots` (the folder itself; its children are excluded by the pattern): the shared heavy-slot bookkeeping every command used.
  - `~/.zigmini/git-guard/state/denials` and one file in it (at 2026-11-20T08:01:24Z): a commit denial for another repository (`notes/facts/2026-11.md`, mode commit). This task made no commit and that file is not in this worktree.
- Processes left: 0 (`pgrep -fl agent-isolation-8a5b5044-w1` and `pgrep -fl 'zgw-t01|test:mutation|heavy-slot'` empty). No PTY, browser tab, monitor or gateway fixture was started.
- launchd test labels left: 0 (only the production `com.zigmini.bridge`, `com.zigmini.gateway`, `com.zigmini.updater` are listed; none was touched).
- Temp folders left: 0. The only folder this task created, `$TMPDIR/zgw-t01-F2CWaE` (logs copied to `task-1/logs/` first), was checked as an absolute path under `$TMPDIR` and moved to the Trash with `/usr/bin/trash` (exit 0, gone afterwards). `setup()` scratch folders are removed by `disposeSetups`; mutation children ran in the runner's own temp folders. Pre-existing `$TMPDIR/zgw-mutant-tmp-*` (2026-11-19) and `zgw-mutation-runner-guard-*` (2026-11-12) predate this task and were left alone.
- Left in the worktree on purpose: `node_modules/` (gitignored), installed with `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun install --frozen-lockfile` (exit 0, `logs/bun-install.log`) because `tsc` needed `@types/bun`; the runner's mutation JSON files under `.omo/evidence/mutation/` (5, untracked).
