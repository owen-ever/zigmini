# Task 18 cleanup

Owned locations (created by this task, OWNER marker inside the root):
- ~/Developer/zigmini-gateway-wt/.t18-root: scripts (heavy.sh, build-engine.ts, read-clone.ts), my engine builds (revision 3 and 7, own
  ZGW_CONTRACT_ENGINE_CACHE), the read clone with the candidate patches, pristine copies, drafts, logs, mutation runs.
- ~/Developer/zigmini-gateway-wt/.t18-qa-<id>: APFS clones of the worktree for plan QA on the final bytes.

Removed (rm, after checking each absolute path is inside a location above):
- .t18-qa-final (15448 files), after plan QA 169/0. The earlier plan-QA copy was removed the same way after its run.
- probe test files (test/contract/zz-t18-probe.contract.test.ts) and their temp homes, after the engine probes.
- .t18-root: 158522 files (3.1 GB) removed with rm -rf after checking the path and the OWNER marker (after the needed logs were copied to logs/ here as filtered extracts with `~`).

Kept on purpose: the worktree and its branch (the orchestrator commits todo 18), this evidence folder.

Checks:
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read-only): digest (find + stat size, sha256 first
  16) before fe02032d9c0e04aa, after fe02032d9c0e04aa; 63344 files before and after; 0 entries newer than the task start.
- Processes: `sleep 600` test children left 0; engine/bridge processes from my roots left 0 after the last run.
- ~/.zigmini: entries changed since the task start (names only, data/ and heavy-slots/ not read): cache/node-compile-cache (2, from the
  `zigmini scan` runs), logs/gateway.log and logs/bridge-b.log (written by the production gateway, not by this task). No test used it as home.
- Worktree: nothing staged; only the todo-18 files listed in doneclaim.json and this evidence folder are changed or new.
