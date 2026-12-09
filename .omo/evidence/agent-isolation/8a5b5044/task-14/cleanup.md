# Task 14 cleanup

- Processes left (commands naming the owned temp root, the contract worlds `zgw-t13-*`, the short root or the contract file): 0. Every contract run printed
  `processesLeft 0` and moved its own two worlds to the Trash (`T14_CONTRACT_CLEANUP`).
- Launchd test labels: 0 (none created).
- Moved to the Trash (absolute path checked, one rename each, no `..`), 19 entries:
  - 7 probe worlds of my diagnosis scripts (`$TMPDIR/zgw-t13-{1ley1L,EEvgRw,uCogxa,IiYg3y,pd1cbp,N8F2OX,Q6IixI}`, each holding `runtime/agents/agent-t14`);
  - `$TMPDIR/zgw-contract-wsFYqm` (left by the call-path run that the 300 s eval-cell budget killed at agent-media-tools; its files refer to this worktree);
  - 9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json` that attachment-flow (known-failure group) wrote;
  - the owned short root `/tmp/zt14c.*` (ast-grep 0.45.0 install home and sg, TypeScript 6.0.3 copy, T10 TMPDIR);
  - the worktree `node_modules` (APFS clone of the main checkout's, same bun.lock, for tsc; git-ignored).
- The owned temp root `$TMPDIR/t14-1px9gymt` (revision-3 build, engine clone for reading, probe scripts, the scan index) goes to the Trash right after the final scan;
  the final report records it.
- Not touched (creator not provable from content): `$TMPDIR` entries newer than the run marker without a reference to this work (`zgw-t09-engine-*`, `zgw-t09-runtime-*`,
  `zgw-t12-media-*`, engine runtime folders `senpi-codemode-*`, `senpi-rpc-host-*`, `senpi-py-authority-*`, `senpi-bind-*`, `omo-host-warmup-*`,
  `typescript-language-server501`). Left for their owners and reported.
- Shared E2 engine (only read and cloned): 91/91 revision-1 patched hashes and 91/91 stock hashes before and after, `ZIGMINI-MODIFIED.md` sha256 e2d894921e308d76...
  unchanged, 0 entries newer than the marker.
- Home check (`find ~/.zigmini ~/.senpi -newer <marker> -not -path '*/heavy-slots*'`, names only): 7 names, all files the running production gateway and its git guard
  own and update themselves (logs/gateway.log, logs/bridge-b.log, data/gateway.sqlite, data/gateway.sqlite-wal, data/transcripts/main/<today>.jsonl, git-guard/state/pass
  and one entry in it). No test used ~/.zigmini as a home (every engine and gateway world is an isolated temp folder); nothing under ~/.zigmini/data was opened. ~/.senpi: 0.
- `.omo/evidence/agent-collaboration-292/**/f3-receipts.jsonl`: unchanged (`git status` 0 entries).
- The candidate manifest was set to its HEAD text for the fail-first runs and restored byte for byte right after (checked equal).
