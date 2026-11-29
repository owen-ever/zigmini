# Todo 15 verify attempt 1: cleanup receipt

- Processes left naming the owned temp root or a contract world (`zgw-t13-*`): 0 (ps after the last run). Every contract world printed `processesLeft 0` and moved itself to the Trash (`V15_CLEANUP`, `V15S_CLEANUP`, `T15_CONTRACT_CLEANUP`, `T14P_CONTRACT_CLEANUP` lines in the logs).
- Launchd test labels: 0 (none created).
- Shared engine `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine` (read and APFS-cloned only): 91/91 stock, 91/91 revision-1 patched, ZIGMINI-MODIFIED.md sha256 e2d89492..., 0 entries newer than the run marker, before and after (logs/shared-before.txt, logs/shared-after.txt).
- Worktree: no product or test file edited; `git status --short` 12 lines before and after (the executor's 6 modified + 6 untracked paths). Verifier writes: this folder and `../verify-attempt-1.json` only.
- f3-receipts (`.omo/evidence/agent-collaboration-292`): unchanged (git status 0 lines), nothing restored.
- model-logs: the known-failures run (attachment-flow) wrote 9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json`; that untracked folder (0 tracked files) was moved to the Trash (absolute path checked, one rename).
- `~/.zigmini` newer than the marker (names only, nothing opened): logs/gateway.log, logs/bridge-b.log, the heavy-slots folder itself, data/transcripts/main/2026-11-26.jsonl, data/gateway.sqlite-wal, all written by the running production gateway and the shared heavy-slot tool; no test used `~/.zigmini`. No production API was called.
- Owned temp root `$TMPDIR/v15-root` (revision-3 engine build, re-derivation clones, worktree clones `wt`, `wt-pre`, `wt-oldloaders`, scratch tests, logs, run marker): moved to the Trash after the final scan (absolute path checked, one rename, no `..`); the Trash was not emptied.
