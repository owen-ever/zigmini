# task-1 E2 attempt 2 cleanup

| Created or side effect | Trash |
| --- | --- |
| ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2/node_modules | ~/.Trash/node_modules-ee8386d6 |
| $TMPDIR/zgw-t01e2a2-cache | ~/.Trash/zgw-t01e2a2-cache-977de3af |
| .omo/evidence/agent-collaboration-292/takeover-56c69b17/gaps/read/f3-receipts.jsonl (after-contracts; restored) | ~/.Trash/f3-receipts-contracts-fb5d66a3.jsonl |
| ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-t01e2/.omo/evidence/attachments-293/runtime/model-logs (after-known; trashed) | ~/.Trash/model-logs-ed745e00 |
| $TMPDIR/zgw-t01e2-scan-index-a2-1 / -a2-2 (temporary scan indexes) | see ../../doneclaim-e2-attempt-2.json scan |

- Each real-engine run (policy-gate a2-r4..r11, the registry run inside a2-r13) moved its own clone folder to the Trash and reported processesLeft 0.
- The cache folder held only a symlink to the e2port engine folder; the engine tree is kept.
- f3-receipts.jsonl was restored from HEAD after the contract run (the rewritten copy is in the Trash); git status is clean there.
- Left: processes 0, launchd labels 0, temp entries 0. No command is running or queued. No commit was made. CHANGELOG.md, docs/patch-notes-next.md, the plan and the crosswalk are untouched. ~/.zigmini was not written (except heavy slots) and ~/.zigmini/data was not opened. The production gateway was not called, apart from scan's read-only baseline revision GET.
