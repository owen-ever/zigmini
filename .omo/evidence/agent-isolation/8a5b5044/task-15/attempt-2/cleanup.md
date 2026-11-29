# Task 15 attempt 2 cleanup

- Processes left (commands naming the owned temp root or the contract worlds `zgw-t13-*`): 0. Every contract world moved itself to the Trash.
- Launchd test labels: 0 (none created). Monitors: 0.
- Shared E2 engine (only read and APFS-cloned): 91/91 stock, 91/91 revision-1, ZIGMINI-MODIFIED.md e2d89492... before and after; 0 entries newer
  than the run marker.
- ~/.zigmini newer than the marker (names only, nothing opened), counted by top folder: ~/.zigmini/data (6), ~/.zigmini/generations (322), ~/.zigmini/git-guard (15), ~/.zigmini/logs (4), ~/.zigmini/omo (34904), ~/.zigmini/run (6), ~/.zigmini/secrets (2), ~/.zigmini/update (7). These are the production update to 1.2.1-beta
  the orchestrator ran during the safe point (engine install under omo/, logs, data journal); no test used ~/.zigmini; ~/.senpi: 0.
- f3-receipts: unchanged.
- Moved to the Trash (absolute path checked; a helper that refuses any path outside the worktree or the temp root): the worktree `node_modules` (APFS clone
  for tsc), 9 attachment-flow model-logs (group D), the temporary copy of the verifier's contract; after the final scan the owned temp root
  `$TMPDIR/t15b-root` (revision-3 build, read tree, fresh clone, scratch, scan index, marker).
- Incident (no effect): the first call of my own trash helper passed the script path as the home argument; its first rename target was the home folder
  and the rename failed with ENOTDIR before anything moved (verified: home, worktree and node_modules in place). Fixed before any move.
- The candidate manifest and t15 patch were set to their attempt-1 text for each fail-first run and restored byte for byte (checked equal).
