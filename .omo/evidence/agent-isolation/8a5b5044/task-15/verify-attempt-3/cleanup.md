# Todo 15 verify attempt 3: cleanup receipt

Cleanup rule: operator rule of main command_seq 204 (garbage this verifier created is deleted with rm, only after checking its absolute path is inside a location it created).

- Processes left naming my temp root or one of my contract worlds: 0. (The only `zgw-t13-*` process at the end was the todo 16 verifier's own engine clone into its root; not mine.)
- Launchd test labels: 0. Monitors: 0.
- Contract worlds created by my scratch file (`$TMPDIR/zgw-t13-*`, one per world): deleted by its afterAll after checking the path is a `zgw-t13-` folder inside the OS temp dir (`V15C_CLEANUP ... "action":"deleted"`, processesLeft 0 each). Worlds of the executor's own tests that ran in my commands moved themselves to the Trash (their code; not edited).
- Shared engine folder (read and APFS-cloned only): 91/91 stock, 91/91 revision-1 patched, ZIGMINI-MODIFIED.md e2d89492..., 0 entries newer than the run marker, before and after. The shared contract-engine cache was never used (bug 449); every run used my own cache.
- Worktree: no product or test file edited; `git status --short` 13 lines before and after; verifier writes are this folder and `../verify-attempt-3.json` only. f3-receipts (`.omo/evidence/agent-collaboration-292`): unchanged, nothing restored.
- model-logs: the known-failures run (attachment-flow) wrote 9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json` (0 tracked files in that folder, path checked): deleted with rm.
- `~/.zigmini` newer than the marker (names only, nothing opened): data (3), git-guard (20), the heavy-slots folder, logs (2): the running production gateway, its git guard and the shared heavy-slot tool. No test used `~/.zigmini`; no production API was called.
- Owned temp root `$TMPDIR/v15d-root` (revision-3 engine build in my own cache, four re-derivation clones, worktree clones `wt`, `wt-a2`, `wt-a1`, scratch tests, logs, marker, scan indexes): deleted with rm after the final scan (absolute path checked to be `<OS temp>/v15d-root`).
- Earlier pause (before the resume): `$TMPDIR/v15c-root` (1.4 MB) was moved to the Trash under the then-current rule.
