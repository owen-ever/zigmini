# Todo 16 attempt 2: cleanup

- Processes left from this worktree, its scratch trees or t16b temp roots: 0 (ps). Launchd test labels: 0. Monitors: 0.
- Every contract world: T16_CONTRACT_CLEANUP receipts in the contract logs (processesLeft 0), roots moved to ~/.Trash by the test.
- Moved to ~/.Trash (absolute paths checked first, rename into ~/.Trash, Trash never emptied): /private/tmp/zz-ignore (my scratch apply output); ~/Developer/zigmini-gateway-wt/.t16b-scratch-head-da15678b (clean HEAD tree for the aside-hold comparison); ~/Developer/zigmini-gateway-wt/.t16b-scratch-post-5f51209c (plan QA and tsc copy); $TMPDIR/t16b-LkTkRJNj (engine clone and helper scripts, previous executor's and mine). Temp folders left: 0.
- 9 model-log files .omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json written by the known-failure run: moved to ~/.Trash. .omo/evidence/agent-collaboration-292: git status 0 entries (f3-receipts.jsonl not rewritten).
- ~/.zigmini entries newer than my marker (names only; nothing under data/ opened): data/gateway.sqlite, -shm, -wal, data/transcripts/main/2026-11-26.jsonl, logs/gateway.log, logs/bridge.log, git-guard/state/** (production gateway and its git guard), heavy-slots. No test used ~/.zigmini.
- Production API: none called (the scan runs with ZGW_PORT=1).
- Logs under attempt-2: home and temp paths rewritten to ~ and $TMPDIR (24 files); none holds the home path or the user name.
