# Task 3 - cleanup receipt

- Marker: created in my scratch folder (`$TMPDIR/agent-isolation-t03-scratch-yzw1a4y7/marker`) before the first test run.
- `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` after the last run: 8 paths, 0 caused by this task:
  - `~/.zigmini/logs/gateway.log`, `~/.zigmini/logs/bridge.log`, `~/.zigmini/data/gateway.sqlite`, `~/.zigmini/data/gateway.sqlite-wal`: written by the running production gateway and bridge (I did not open them; listed by path only).
  - `~/.zigmini/heavy-slots`: the shared slot folder itself.
  - `~/.zigmini/git-guard/state/denials/` and two denial files: commit attempts in the memory repository by other sessions (mode `commit`, repo `repo`); this task made no commit.
- Tests used isolated temp homes only (fixture `startAgentToolEngine`, `withWorld`, `test/preload.ts`). No production API, launchd, gateway, bridge or engine was touched.
- Processes left: 0 (no process command line names my scratch folder, the origin fixture or this worktree).
- launchd test labels left: 0.
- Temp folders left: 0. The engine fixtures moved their roots to the Trash (`AGENT_TOOL_FIXTURE_CLEANUP` / `AGENT_TOOL_RESUME_CLEANUP` lines in the logs). My scratch folder (t02-patched engine sources, applier scripts, the pre-change scratch clone for the failing-first run) was moved to `~/.Trash/agent-isolation-t03-scratch-yzw1a4y7-1795176136`. Nothing was deleted with rm, and the Trash was not emptied.
- Evidence files were rewritten with `~` for the home folder and `$TMPDIR` for the temp root; a search for the expanded home path, the user name and the expanded temp root in `EVIDENCE/task-3` returns none.
