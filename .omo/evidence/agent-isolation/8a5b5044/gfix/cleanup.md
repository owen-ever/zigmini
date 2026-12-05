# gfix cleanup

- Processes: every heavy command ran in the foreground of its own cell and finished before the next started; the provider-process contract's own teardown reports `processesLeft: 0` for each run (logs/g-provider-x10.log). No watcher or detached process of this task is left.
- Scratch root ~/Developer/zigmini-gateway-wt/.gfix-root (own engines e2r3 and zgw-contract-engine, scratch trees n9 and qa, scan copy, probes, raw logs) is removed with `rm -rf` after the zigmini scan, after checking its absolute path is exactly that folder (created by this task). The sanitized logs needed as evidence are copied into logs/ first.
- The worktree's node_modules (APFS clone of ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-int/node_modules) is removed after the scan with the same absolute-path check.
- Shared read-only stock engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/.../omo/5.1.79: digest 0c69e1e4... before and after the offline engine builds; never written.
- Production: never written or called, except the read-only revision check `zigmini scan` makes. ~/.zigmini was written only by the slot launcher (heavy-slots) and the scan; ~/.zigmini/data was never opened. No real network tool, tailscale CLI, ~/.Trash or /usr/bin/trash was used by this task's commands.
- Git: no commit, no stage in the worktree's own index (the scan uses a temporary GIT_INDEX_FILE in a separate clone); hooks and hook settings not read or changed.
