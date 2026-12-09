# Todo 23 attempt 2 - cleanup
- Removed (rm, paths checked inside ~/Developer/zigmini-gateway-wt/.t23-root): .t23-root/head-tree (388512 KiB), .t23-root/qa (60232 KiB), .t23-root/rederive (652384 KiB), .t23-root/e2r3 (1304892 KiB), .t23-root/zgw-contract-engine (1304896 KiB), .t23-root/zgw-attachment-engine (1157968 KiB), .t23-root/node_modules (41940 KiB), .t23-root/patches-r3 (544 KiB); the worktree node_modules link;
  scratch probe copies test/unit/zz-v23-probe.test.ts, test/contract/zz-v23-engine.probe.test.ts, test/fixtures/zz-v23-t22-guard.ts (originals
  stay in verify-attempt-1/probes); the temporary ZGW_T23_DIAG lines and the T22-A diagnostic record (both removed, files back to intent).
- Kept: .t23-root/{OWNER, logs/, scripts/, collab-1.txt, collab-2.txt, known-19.txt}.
- No process of mine left (ps check after the last gate). The shared engine was only cloned read-only (cp -c of stock 5.1.79).
