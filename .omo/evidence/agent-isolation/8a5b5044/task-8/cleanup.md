# Task 8 - cleanup

- Marker: a file in my temp root, made before the first test run. `find ~/.senpi ~/.zigmini -newer <marker> -not -path '*/heavy-slots*'` (names only; nothing under ~/.zigmini/data was opened):
  - before my first run: 7 names, all production activity (~/.zigmini/git-guard/state/pass + one entry, ~/.zigmini/logs/gateway.log, ~/.zigmini/logs/bridge-b.log, ~/.zigmini/data/gateway.sqlite, ~/.zigmini/data/gateway.sqlite-wal, ~/.zigmini/data/transcripts/main/2026-11-21.jsonl).
  - after my last run: 8 names; the one new name is ~/.zigmini/data/gateway.sqlite-shm, the production gateway's SQLite shared-memory file next to the database and WAL that were already changing before my runs (inferred: production gateway activity; my runs used isolated homes, every fixture receipt reports 0, and no run of mine opened that folder). ~/.senpi: 0 names.
- Processes left from this worktree: 0 (`ps`). Listening sockets from this worktree: 0 (`lsof`). launchd test labels: 0.
- Fixture receipts (every contract run): {"servers":0,"processes":0,"external":0,"engineChanged":0,"temp":0}; each fixture root was moved to ~/.Trash by the fixture itself.
- Defect found and fixed in my own test: test/unit/agent-isolation-t08.test.ts did not call disposeSetups, so each run left 3-4 `zgw-adapters-*` folders (23 in total, every birth time inside one of my t08 unit runs). Added `afterAll(disposeSetups)`; the re-run (logs/final-unit-t08-cleanup.log, 17 pass) left 0 new folders.
- Moved to the macOS Trash (absolute paths checked under $TMPDIR, no '..', never emptied): my work root $TMPDIR/zgw-t08-RTZ1o3 (candidate clone, patch a/b trees, probes, a throwaway self-signed test certificate) and the 23 `$TMPDIR/zgw-adapters-*` folders: 24 moved, 0 failed.
- Not mine, left untouched: $TMPDIR/zgw-mutant-tmp-5j4U0j and $TMPDIR/zgw-mutant-tmp-BGSJOt (created 2026-11-19, before this task).
- Remaining temp folders created by my runs: 0.
