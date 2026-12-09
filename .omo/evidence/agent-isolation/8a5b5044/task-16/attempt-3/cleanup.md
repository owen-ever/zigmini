# Todo 16 attempt 3: cleanup

Rule (main command_seq 204): my own garbage is deleted with rm after an absolute-path check.
- Processes left from this worktree, its scratch trees or the t16c temp root: 0. Launchd test labels: 0. Monitors: 0.
- Deleted (rm -rf, each path checked to start with ~/Developer/zigmini-gateway-wt/.t16c- or $TMPDIR/t16c-): ~/Developer/zigmini-gateway-wt/.t16c-before-c7f80a04 (fail-first scratch), .t16c-post-433cdd72 (probe, plan QA and tsc scratch), .t16c-head-4796989a (clean HEAD tree for item 7), $TMPDIR/t16c-sgzcwH (engine clone, cache, helper scripts). Left: 0.
- Deleted 9 model-log files .omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json written by my known-failure run (newer than my marker, not tracked by git).
- .omo/evidence/agent-collaboration-292: git status 0 entries.
- Shared engine folder: 91/91 (revision 1) after the runs; 0 entries newer than my marker.
- ~/.zigmini entries newer than my marker (names only; nothing under data/ opened): data/gateway.sqlite, -wal, data/transcripts/main/2026-11-26.jsonl, logs/gateway.log, logs/bridge-b.log, git-guard/state/** (production gateway and its git guard), heavy-slots. No test used ~/.zigmini. Production API: none (scan with ZGW_PORT=1).
- Logs under attempt-3: home and temp paths rewritten to ~ and $TMPDIR.
