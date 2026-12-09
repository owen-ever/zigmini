# Todo 15 verify attempt 2: cleanup receipt

- Processes left naming the owned temp root or a contract world (`zgw-t13-*`): 0 (ps after the last run). Every contract world printed `processesLeft 0` and moved itself to the Trash (`V15B_CLEANUP`, `V15_CLEANUP`, `T15_CONTRACT_CLEANUP`, `T14P_CONTRACT_CLEANUP` lines).
- Launchd test labels: 0 (none created). Monitors: 0.
- Shared engine `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine` (read and APFS-cloned only): 91/91 stock, 91/91 revision-1 patched, ZIGMINI-MODIFIED.md e2d89492..., 0 entries newer than the run marker, before and after. The shared contract-engine cache under `$TMPDIR/zgw-contract-engine` was never used or touched (bug 449); every run used my own cache.
- Worktree: no product or test file edited; `git status --short` 13 lines before and after (the executor's 7 modified + 6 untracked paths). Verifier writes: this folder and `../verify-attempt-2.json` only.
- f3-receipts (`.omo/evidence/agent-collaboration-292`): unchanged (git status 0 lines), nothing restored.
- model-logs: the known-failures run (attachment-flow) wrote 9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json`; that untracked folder (0 tracked files, path checked) was moved to the Trash.
- `~/.zigmini` newer than the marker (names only, nothing opened): data (4), git-guard (15), the heavy-slots folder, logs (2): the running production gateway, its git guard and the shared heavy-slot tool; no test used `~/.zigmini`; no production API was called.
- One queued command (pre-t15 provider repeats) was killed by my own outer time limit while still waiting for a slot, before it started anything (log kept as logs/provider-head-x4-killed-in-queue.txt); it was re-queued and ran.
- Owned temp root `$TMPDIR/v15b-root` (revision-3 build, re-derivation clones, worktree clones `wt`, `wt-a1`, `wt-head`, scratch tests, logs, run marker): moved to the Trash after the final scan (absolute path checked, one rename, no `..`); the Trash was not emptied.
