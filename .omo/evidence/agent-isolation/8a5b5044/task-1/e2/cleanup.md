# task-1 E2 cleanup

Created by this work and moved to the Trash (absolute path checked inside the worktree or $TMPDIR, no '..'):

| Created | Trash |
| --- | --- |
| ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2/test/contract/zz-scratch-t01e2-record.contract.test.ts | ~/.Trash/zz-scratch-t01e2-record.contract.test.ts-1ff45e0b |
| ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2/.omo/evidence/attachments-293/runtime/model-logs | ~/.Trash/model-logs-83446898 |
| ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2/node_modules | ~/.Trash/node_modules-e55fd67d |
| $TMPDIR/zgw-t01e2-cache | ~/.Trash/zgw-t01e2-cache-404762bb |
| $TMPDIR/zgw-t01e2-record | ~/.Trash/zgw-t01e2-record-fb367d0e |
| $TMPDIR/zgw-t01e2-scan-index-1 (temporary git index of scan 1) | ~/.Trash/zgw-t01e2-scan-index-1-1f49d799 |
| $TMPDIR/zgw-t01e2-scan-index-2 (temporary git index of scan 2) | see doneclaim-e2.json scan.final |

- The registry contract runs r0, r1 and r4 each moved their own `zgw-agent-tool-registry-*` clone to the Trash (`AGENT_TOOL_REGISTRY_CLEANUP processesLeft 0` in each log). The unit `setup()` folders are removed by `disposeSetups`.
- node_modules came from `bun install --frozen-lockfile --ignore-scripts` (5 locked dev dependencies, needed for tsc) and was moved to the Trash.
- The cache folder held only a symlink to the e2port engine folder. Moving the folder moved the link, and the engine tree is kept (`node_modules/omo-ai/bin/omo.js` present).
- `.omo/evidence/attachments-293/runtime/model-logs/` (9 untracked files written by attachment-flow.contract.test.ts in r8) was moved to the Trash.
- The tracked `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl` was not rewritten: no test that writes it was run, and git status is clean there.
- Left after cleanup: processes 0 (ps over the worktree path, zgw-t01e2, zgw-agent-tool-registry-, zgw-adapters-), labels 0 (no launchd label was created), temp entries 0 (`$TMPDIR/zgw-t01e2*`, `$TMPDIR/zgw-agent-tool-registry-*`), and no command still running or queued.
- Not touched: ~/.zigmini (except the heavy slots the runner takes), ~/.zigmini/data, the production gateway API (only scan's read-only baseline revision GET), the plan, the crosswalk, CHANGELOG.md and docs/patch-notes-next.md. No commit was made. Logs under `logs/` are git-ignored (`.gitignore:72 logs/`), so they stay local, as in todo 1.
