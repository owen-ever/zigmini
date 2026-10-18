# Final cleanup verification

Confirmed on 2026-10-18. Final cleanup held the shared Mac heavy-command lock
for its full lifetime and exited **0**. Captured output:
[`cleanup-result.txt`](cleanup-result.txt).

- Before deletion, the exact owned-install command-path ps filter returned no
  remaining processes. Every driver finally block had stopped its immediate
  model and host processes. All exact-PID shard cleanup monitors exited 0.
- Removed `/tmp/zgw77.ac9Z18`, including stock/patched installations, isolated
  home/cache and heavy-slot state.
- Removed the six recreated owned run roots: `zgw77-run-BBYvNX`,
  `zgw77-run-Ds4PKS`, `zgw77-run-udUUYz`, `zgw77-run-vo4sSi`,
  `zgw77-run-hUfzRZ` and `zgw77-run-fr9Qgp`.
- Removed the six proven-owned public socket roots: `omo-rpc-0c0a38a1`,
  `omo-rpc-6a1e4a19`, `omo-rpc-94137c44`, `omo-rpc-fe5a86f9`,
  `omo-rpc-f0259eb4` and `omo-rpc-ae65505e`.
- Known owned internal socket directories were already absent after supervisor
  shutdown. Final cleanup checked their absence again. Other agents' global
  socket/internal directories were not deleted.
- Removed only this worktree's temporary `node_modules` symlink after confirming
  its target was the main checkout's node_modules. The target was not modified.
- The final command checked every listed owned path was absent and printed
  **`OWNED_CLEANUP_COMPLETE`**.
- Final fseventsd RSS was **8,368 KiB (8.172 MiB)**, below 200 MiB.
  Available disk was **60 GiB**. Production PID 25645 was never signalled.

The earlier disposable install `/tmp/zgw77.qR5mDV`, orphan supervisor **62429**
and child **62518** were cleaned in the original attempt. Ownership was proven
by their unique disposable-install command paths and parent-child relationship;
PPID 1 alone was not used. Their exact-PID cleanup monitor exited 0. The same
proof and the later shard groups are recorded in
[`orphan-ownership.md`](orphan-ownership.md).

The shared coordination helper `/tmp/zgw77/heavy.sh` is retained for the parent
and other work. It is not an experiment installation or exclusively owned
candidate directory. The requested worktree and evidence remain. Part 1 is
committed as `de48a0f`; the final experiment evidence remains in the worktree.
No merge, push, version change or production service action was performed.
