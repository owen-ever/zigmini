# Task 8 attempt 2 - cleanup

- Marker: a file in my attempt-2 work root made before the first run. `find ~/.senpi ~/.zigmini -newer <marker> -not -path '*/heavy-slots*'` (names; stat of birth/modify times only, nothing under ~/.zigmini/data opened):
  - before: ~/.zigmini/data/gateway.sqlite-wal.
  - after: ~/.zigmini/logs/gateway.log, ~/.zigmini/logs/bridge-b.log, ~/.zigmini/data/gateway.sqlite, ~/.zigmini/data/transcripts/main/2026-11-21.jsonl, ~/.zigmini/data/gateway.sqlite-shm, ~/.zigmini/data/gateway.sqlite-wal.
  - New names: 0. Every listed entry was created before my runs (births 2026-09-25 .. 2026-11-21 00:05) and only modified since: production gateway/bridge activity (inferred; my runs used isolated homes and every fixture receipt is 0). This corrects attempt 1's wording ("one new name"): that -shm file was also a modified existing file (verifier F5).
  - ~/.senpi: 0 names.
- Processes from my runs: 0. Listening sockets from this worktree: 0. launchd test labels: 0. Fixture MCP server processes: 0 (fixture receipt processes 0; ps).
- Fixture roots and the contract's MCP log root (zgw-contract-agent-tool-network-mcp-*) were moved to ~/.Trash by the tests themselves.
- Moved to the macOS Trash by me (path checked under $TMPDIR, no '..', never emptied): $TMPDIR/zgw-t08b-I6XyEv (base engine clone, patch a/b trees, scratch probes and their logs) -> ~/.Trash/zgw-t08b-I6XyEv-000c9613-3af7-4c53-9eba-5bb80c23a71e.
- Temp folders with my prefixes left: 0.
