# Task 15 cleanup

- Processes left (commands naming the owned temp root or the contract worlds `zgw-t13-*`): 0 (ps after the last run). Every contract world
  printed `processesLeft 0` and moved itself to the Trash (`T15_CONTRACT_CLEANUP`, probe `T15PROBE cleanup`).
- Launchd test labels: 0 (none created).
- Shared E2 engine (only read and APFS-cloned): 91/91 stock and 91/91 revision-1 hashes and ZIGMINI-MODIFIED.md sha256 e2d89492... before and
  after; 0 entries newer than the run marker.
- ~/.zigmini newer than the marker (names only, nothing opened): logs/gateway.log, logs/bridge-b.log, data/gateway.sqlite-shm,
  data/gateway.sqlite-wal, all written by the running production gateway. No test used ~/.zigmini; ~/.senpi: 0.
- f3-receipts: unchanged (git status shows no change under .omo/evidence/agent-collaboration-292); no model-logs written.
- The candidate manifest was set to its HEAD text for the fail-first runs and restored byte for byte (checked equal) each time.
- Moved to the Trash (absolute path checked, one rename each, no `..`): the reading clones `read14`, `fresh15`, `fresh15-old` and the scratch
  probes in `$TMPDIR/t15-root`; the worktree `node_modules` (APFS clone of the main checkout's, same bun.lock, used for tsc; git-ignored);
  9 untracked `.omo/evidence/attachments-293/runtime/model-logs/host-selector-*-ocr.json` that attachment-flow (group D) wrote; after the final
  scan, the owned temp root `$TMPDIR/t15-root` itself (revision-3 build, scan index, run marker).
- Final check after the resumed runs: processes naming the temp root or the worlds: 0; shared E2 91/91 stock, 91/91
  revision-1, ZIGMINI-MODIFIED.md e2d89492...; ~/.zigmini newer than the marker (names only): logs/gateway.log, logs/bridge-b.log, data/gateway.sqlite, data/transcripts/main/2026-11-26.jsonl, data/gateway.sqlite-shm, data/gateway.sqlite-wal, all
  written by the running production gateway.
