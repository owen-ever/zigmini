# Todo 8 on E2: cleanup

Created by this work and moved to the Trash after the runs (absolute path checked, no '..', not a symlink root):
- $TMPDIR/zgw-t08e2-port -> ~/.Trash/zgw-t08e2-port-t08e2-8eea87d1-81c6-4030-9581-9c29be1dd30c
- $TMPDIR/zgw-t08e2-port-cache -> ~/.Trash/zgw-t08e2-port-cache-t08e2-0a804223-f138-44da-a99b-f2c7359f34c3
- ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w2e2/node_modules -> ~/.Trash/node_modules-t08e2-de96d2da-e298-4f37-ac9d-aa35e2b075ba
- .omo/evidence/attachments-293/runtime/model-logs/ (9 files written by attachment-flow.contract.test.ts in run section-a-19; absent before the runs) -> ~/.Trash/model-logs-t08e2-1795278436666
- The scratch root held: the E1/E2 port stages, merged and resolved files, the stage/build scripts, the fail-first scratch tree and test, raw logs (sanitized copies are in logs/), home-marker lists. The cache folder held only the zgw-contract-engine symlink; the E2 engine folder it pointed to is intact (kept for todos 9-12).
- The temporary scan index is moved to the Trash after the scans (doneclaim-e2.json SecurityScan).

Left: processes 0 (ps sweep for zgw-t08e2 and the worktree path), launchd labels 0 (none created), owned temp roots 0 ($TMPDIR/zgw-t08*), heavy slots held 0, queued heavy commands 0.
Not touched: test-owned temp folders in the shared $TMPDIR that the repository's own tests leave behind (collaboration-store-*, api-world-*, retired-zgw-agent-session-*, mutable-core-*, admission-world-*, artifact-core-*: 325 newer than this work's first run, 6,404 in total since earlier days, so they cannot be attributed to this work alone; existing test behaviour, not created by this work's code), /tmp/omo-rpc-* sockets of running engines, other works' temp roots, the other work's $TMPDIR/zgw-contract-engine cache (never read).
~/.zigmini: only heavy-slots used by bun run heavy; ~/.zigmini/omo/5.1.51-zgw.8 read as the E1 merge base; ~/.zigmini/data never opened. Production gateway: only the scan's read-only baseline revision GET.
Home markers (names only: `ls -A ~`, `ls -A ~/.zigmini` without data/): before 118 names, after the same, +0/-0.
Tracked .omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl: unchanged (git status clean).
