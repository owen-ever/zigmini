# task-29 attempt 2 cleanup

- node_modules (APFS clone) removed with rm after a real-path check; the first clone try created nothing (F.md incident).
- Heavy commands: fail-first x2, tsc x2 (first exit 127 before the clone), units x1, all in heavy test slots, all finished; exit files in gates/.
- $TMPDIR: no zgw-*, zigmini-* or t29-* entry newer than this attempt's progress.md.
- ~/.zigmini: no file written by this attempt's tests. New entries under ~/.zigmini/git-guard/state/ are the gateway's git guard records for git commands run in this session (fetch); gateway-owned, not touched. gateway.log and bridge.log are the production services'.
- No browser or server was started in this attempt.
- Scan: temporary GIT_INDEX_FILE (read-tree HEAD, git add without -f of the changed files and task-29 evidence), `~/.bun/bin/zigmini scan <worktree> --scope tracked`; result in scan-final.txt (this folder).
