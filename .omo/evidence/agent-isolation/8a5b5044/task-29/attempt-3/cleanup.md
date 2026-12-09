# task-29 attempt 3 cleanup

- node_modules (APFS clone, made with a fresh home variable) removed with rm after a real-path check.
- web/app.js restored to the exact final bytes after each hand mutant (hash checked); the temporary full copy was removed.
- Probe script removed after keeping a ~-redacted .txt copy.
- Heavy commands (all heavy test slots, all finished): mutant-M-A, mutant-M-B, tsc, units; exit files in gates/.
- Leftover check after the runs:

```
ls: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t29/node_modules: No such file or directory
---zigmini
~/.zigmini/logs/gateway.log
~/.zigmini/logs/bridge.log
```
- Scan: temporary GIT_INDEX_FILE (read-tree HEAD, git add without -f of the changed files and the task-29 evidence), ~/.bun/bin/zigmini scan <worktree> --scope tracked; result in scan-final.txt.
