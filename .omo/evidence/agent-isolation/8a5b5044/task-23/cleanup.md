# Todo 23 cleanup

All commands ran in the foreground; no process, monitor or watcher of this task is left (ps check after the last gate: none).

## Removed (rm, each path checked to be inside my own run root ~/Developer/zigmini-gateway-wt/.t23-root)
- worktree node_modules symlink (to .t23-root/node_modules)
- .t23-root/head-tree (388512 KiB)
- .t23-root/qa (60212 KiB)
- .t23-root/rederive (650188 KiB)
- .t23-root/e2r3 (1304892 KiB)
- .t23-root/zgw-contract-engine (1304896 KiB)
- .t23-root/zgw-attachment-engine (1157936 KiB)
- .t23-root/node_modules (41940 KiB)
- .t23-root/patches-r3 (544 KiB)
- Earlier scratch: .t23-scratch-headsrc (HEAD-source copy for the D1/D3 fail-first), .t23-root/headsrc (HEAD-source copy for the t23 guards fail-first).

## Kept
- ~/Developer/zigmini-gateway-wt/.t23-root/{OWNER, logs/, scripts/, collab-1.txt, collab-2.txt, known-19.txt}: gate logs and the scripts the
  reports cite (heavy.sh = task 22's heavy2.sh with my paths; build-engine.ts; count-mutants.ts).
- task-23 evidence (this folder), including mutation-runs/*.json of every run.

## Checks
- Shared read-only engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: digest (name, size, mtime of every file)
  before 253e8d125a8a32c2 (63344 files), after 253e8d125a8a32c2 (63344 files): unchanged. Its stock 5.1.79 was only cloned (cp -c).
- TMPDIR: no t22-engine-*, t23p-engine-*, q07*-engine-*, f41-engine-*, collaboration-store-*, zgw-collab-tool-* or t06-scratch-* folder newer than
  the start of this attempt. Older folders there (t22-engine-fcv9Ei of 2026-11-30, zgw-adapters-*) are not mine and were left alone.
- ~/.zigmini outside data/, logs/, heavy-slots/ and secrets/ (not opened): ~/.zigmini/cache/node-compile-cache
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/eebd37222e534ea0
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/418b3895c48cde88
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/1b0bd938a60959df
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/4a809491a3a50b1a
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/294ea8277ec611c2
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/a35ae70ee6262545
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/901425fa8eda6c0d
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/b0dc8d72c2fcd3d0
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/e3bb51301926bdee
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/77c206acda6f8c5c
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/f572ea142d06ae4e
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/014b304f9efb3e09
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/fa070abdae8bb147
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/ac209b7ca225e530
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/f4568a4d57f97300
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/036e43bc0cd9ecc3
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/09706346a97ff206
~/.zigmini/cache/node-compile-cache/v1.4.2-aarch64-744846f84-501/16b5ddb9b0e7c5e8
.
- Production: no call except none; this task made no production request (the scan's read-only revision check is listed in doneclaim.json).
- Worktree: only the 15 changed/new files and this evidence folder; the temporary node_modules link was removed.
- Disk free at the end: 90 GiB.
