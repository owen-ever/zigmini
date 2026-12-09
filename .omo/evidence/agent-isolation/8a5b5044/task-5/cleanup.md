# Task 5 - cleanup

- Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w1-t05 (branch feat/agent-isolation-8a5b5044-w1-t05), HEAD 862a13889f6a7e78470c2ddc207e186360a9b4c4 (todos 1,2,3,4,6), changes uncommitted.
- Engine: no native patch for todo 5 (no host/omo-check/patches/omo-5.1.51-agent-isolation-t05.patch), so no candidate manifest or hash applies. The installed E1 5.1.51-zgw.8 was read only, to trace the skill shapes (core/skills.js loadSkillFromFile, agent-session.js getCommands and _expandSkillTokens, extensions/builtin/mcp/skills.js) and, for the t04 regression, as AGENT_TOOL_ENGINE_SOURCE.
- `git diff --stat`:
```
 host/omo-bridge/agent-control.ts | 253 +++++++++++++++++++++++++++++++++++++--
 src/hub.ts                       |  20 +++-
 2 files changed, 254 insertions(+), 19 deletions(-)
```
  New files: test/unit/agent-isolation-t05.guards.ts, test/unit/agent-isolation-t05.test.ts, test/mutation/agent-isolation-t05.test.ts.
- sha256 of the final files: {"host/omo-bridge/agent-control.ts": "84ec20d685d6d0d74072b80402f4a5dfff4b8786c2559d7efc16e92e4d454da6", "src/hub.ts": "534432bf6a6df5c6c5f9c7a39269b28c36241ce8b1776145afb86ea91f8d3b18", "test/unit/agent-isolation-t05.guards.ts": "8603f74e3de9bfa2b70ddbb5962cc60ec0390664d9d2f5d38ca595111c3e8b33", "test/unit/agent-isolation-t05.test.ts": "dbdd55109ef0ca062d3ee409d2c0a726ac6cb01bc537adc128e85968f1e58438", "test/mutation/agent-isolation-t05.test.ts": "4e62ec241189615f5dca05129a0b15e071e4d966b09e1483ac9140b6c3350966"}
- Logs: .omo/evidence/agent-isolation/8a5b5044/task-5/logs/ (temp prefixes shown as $TMPDIR, home as ~).

- Marker: created in my run temp root before the first test run. `find ~/.zigmini -newer <marker> -not -path '*/heavy-slots/*'` listed 2 entries: ~/.zigmini/heavy-slots (the shared slot folder itself, written by `bun run heavy`) and ~/.zigmini/data/gateway.sqlite-wal (written by the running production gateway; never opened by this task, tests use isolated homes from test/preload.ts and the fixtures). Entries attributable to this task's tests: 0.
- Processes left: 0 (every command ran in the foreground in its own heavy slot; `pgrep -fl "agent-isolation-t05|test:mutation|heavy-slot"` printed nothing). No PTY, monitor, browser or gateway fixture was started. The t05 Hub fixture stops its client, Hub, RPC server and store in `finally`.
- Test launchd labels left: 0 (none created).
- Own temp folders: two run roots ($TMPDIR/zgw-t05-run-*, each with the marker and a HEAD scratch copy from git archive) were moved to the macOS Trash with /usr/bin/trash after their absolute paths were checked. Left: 0. zgw-agent-skills-*, zgw-t05-hub-* and retired-zgw-t05-hub-* in $TMPDIR: 0 (the extension removes its snapshot roots on restart, shutdown and failed reload; the guards check this).
- Disk: `df -g ~` checked before every heavy command; available 68-70 GiB (never below 15).
- Not staged or touched: .omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl (git status shows no change), CHANGELOG.md, docs/patch-notes-next.md.
