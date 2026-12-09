# Todo 28 cleanup

| Resource | Owner | State |
| --- | --- | --- |
| Fixture gateway (Bun.serve 127.0.0.1:<free port>) | this todo | stopped in every run (fixture-*.json last entry: serverStopped true); no process left (ps: 0) |
| Fixture temp root `$TMPDIR/zgw-t28-grant-pages-*` (Store, worlds) | this todo | removed by removeOwnedTemp in every run (tempRemoved true); 0 left |
| Isolated homes `$TMPDIR/t28home*` (ZIGMINI_HOME/ZGW_HOME of each gate) | this todo | rm -rf after each run; 0 left |
| Android build containers (label zigmini.android.build) | this todo | 0 running |
| Heavy slots | shared | each run released its slot (launcher exit) |
| `node_modules` in the worktree (bun install --frozen-lockfile, for tsc) | this todo | removed with rm -rf after an absolute-path check, after the scan |
| android/*/build (Gradle output) | worktree | gitignored, never staged |
| Production gateway | not touched | only the scan's read-only revision check |

New entries under ~/.zigmini during this todo (names only; data, logs, heavy-slots not walked):
- cache/node-compile-cache/v1.4.4-...: written by the bun 1.4.4 engine processes, not by this todo (this todo's bun is 1.4.2).
- cache/node-compile-cache/v1.4.2-...: 3 entries at 18:03, 18:25, 18:27, the times of heavy-slot launches. The prescribed outer command keeps the session's NODE_COMPILE_CACHE (~/.zigmini/cache/node-compile-cache) for `bun heavy-slot.ts`; the clean-env test processes write none (checked with an env -i bun run). Finding for the orchestrator; nothing deleted there.
- cache/security-scan/clean-objects, git-guard/state/*: state of the existing scan and git guard.
