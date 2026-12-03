# Todo 23 attempt 3 - cleanup
- Removed with rm after a path check inside ~/Developer/zigmini-gateway-wt/.t23-root: .t23-root/qa (60244 KiB), .t23-root/head-tree (388512 KiB), .t23-root/rederive (650248 KiB), .t23-root/e2r3 (1304892 KiB), .t23-root/zgw-contract-engine (1304896 KiB), .t23-root/zgw-attachment-engine (1158008 KiB), .t23-root/node_modules (41940 KiB), .t23-root/patches-r3 (6768 KiB), .t23-root/a2p (60200 KiB);
  scratch copies mutA, mutW, mutC (hand removals) and chk (verifier probe re-check), right after use; the worktree node_modules link.
- Kept: .t23-root/{OWNER, logs/, scripts/, collab-1.txt, collab-2.txt, known-19.txt}. scripts/heavy.sh now names the rebuilt rev-3 source key.
- Shared engine (read-only stock): digest 6aa52164013ba773 / 63344 files before = after.
- TMPDIR: no t23*/t22/v23*-engine, collaboration-store or zgw-collab-tool folder newer than the start of this attempt left.
- No process of mine running (ps after the last gate). Nothing committed or pushed.
