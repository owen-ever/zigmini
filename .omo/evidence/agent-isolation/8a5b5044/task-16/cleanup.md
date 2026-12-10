# Task 16 cleanup

- Processes left: 0. Every contract world moved itself to the Trash with `processesLeft 0` (`T16_CONTRACT_CLEANUP`, `T14P_CONTRACT_CLEANUP` and the other
  contracts' receipts in logs/contract-2.log, logs/contracts-B.log, logs/contract-process-children.log, logs/fail-first*.log); the three diagnosis probes moved their
  worlds to the Trash (`PROBE_CLEANUP` processesLeft 0). No background session or eval cell of this task is left running.
- Launchd test labels: 0 (none created).
- Moved to the Trash (absolute path checked, one rename each, no `..`): 9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json`
  that the known-failure group (attachment-flow) wrote; the worktree `node_modules` (APFS clone of the main checkout's, same bun.lock, for tsc; git-ignored); the
  owned temp root `$TMPDIR/t16-Ov9zUjaa` (revision-3 build, the read clone, edit copies, probe scripts and logs, the HEAD scratch copy, the scan index) after the
  final scan. Temp folders of this task left: 0.
- Not touched (no reference to this worktree in their content; some created by the parallel todo 15 run while this one checked): `$TMPDIR` entries
  `zgw-adapters-*`, `zgw-t10-guard-*`, `zgw-t10-unit-*`, `zgw-t09-*`, `senpi-codemode-*`, `senpi-bind-*`, `senpi-rpc-host-*`, `senpi-py-authority-*`. Left for their owners.
- Shared E2 engine (only read and cloned): 91/91 revision-1 patched hashes and 91/91 stock hashes before and after, `ZIGMINI-MODIFIED.md` sha256 e2d894921e308d76...
  unchanged, 0 entries newer than the marker.
- Home check (`find ~/.zigmini ~/.senpi -newer <marker> -not -path '*/heavy-slots*'`, names only): 4 names, all files the running production gateway updates itself
  (logs/gateway.log, logs/bridge-b.log, data/gateway.sqlite-shm, data/gateway.sqlite-wal). No test used ~/.zigmini as a home; nothing under ~/.zigmini/data was opened.
  ~/.senpi: 0.
- `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (git status 0 entries).
- The candidate manifest was never set back to HEAD in the worktree; the fail-first runs used a HEAD scratch copy (git archive HEAD + the new test files).
