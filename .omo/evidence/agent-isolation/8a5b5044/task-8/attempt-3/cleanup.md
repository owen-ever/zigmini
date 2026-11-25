# Task 8 attempt 3 - cleanup

- Processes from my runs left: 0 (ps over the worktree path, my temp root and the fixture MCP server). Listening sockets of my runs: 0. launchd test labels: 0 (none created).
- Temp folders I created: 2. Both are in the macOS Trash after an absolute-path check, so 0 are left:
  - my work root $TMPDIR/zgw-t08a3-vJlCkg (logs, marker, replay driver) -> ~/.Trash/zgw-t08a3-a1d5544c-014f-454e-9fc4-a36e58d9944c (logs and driver copied, home paths written as ~, to attempt-3/logs first);
  - an empty file $TMPDIR/t08a3-plan-copy-not-used that a tool call of mine created at the start -> ~/.Trash (0 bytes).
- Folders the fixtures make (zgw-t08-engine-*, zgw-t08-clone-*, zgw-adapters-*, zgw-contract-agent-tool-network-*): 0 left (the fixtures remove them or move them to the Trash themselves; AGENT_TOOL_FIXTURE_CLEANUP receipts in the contract logs). Mutation temp dirs (/tmp/zgw-mutant-run-*): 0.
- Not mine, left untouched: the shared contract-engine cache $TMPDIR/zgw-contract-engine (born 2026-11-12, modified 12:45 by the mutation runner's contract engine step).
- Home isolation (marker made 12:36:41 KST before the first run; names and stat times only, nothing under ~/.zigmini/data opened): 418 names under ~/.zigmini and ~/.senpi were born after the marker:
  - ~/.senpi/agent/cache/extension-modules/*.json: 414, in two batches of 207 born at 12:39 and 12:45. The 12:39 batch came before my first test run (12:41), and the test engines use temp agent folders (SENPI_CODING_AGENT_DIR) and the contract home sandbox. Inferred: a senpi host process, not my tests.
  - ~/.zigmini/git-guard/state/pass/<hash>: 4, born 12:44:52, 12:58:40, 12:59:01, 13:15:40. Writer not identified. My git commands use /usr/bin/git directly and my tests use isolated homes. Inferred: another session's guarded git operation.
  - Modified existing names (not new): production gateway/bridge logs, gateway.sqlite and its WAL, today's main transcript, ~/.senpi/agent. Inferred: the live production gateway, the bridge and senpi hosts.
- Disk: free space fell from 29 GiB to 14 GiB during the attempt (13 GiB at the end). My runs used about 0.5 MB of temp space. The rest is inferred to be other processes. Two re-runs were not started: paused: disk.
- verify-attempt-*.json: never written by me (my tools only read them). verify-attempt-2.partial.json shows a modification at 2026-11-21 12:29:22 KST: the first minute of this session, before any edit of mine, while the stopped verifier's mutation run (pid 30437) was still running. Inferred: written by that verifier while it stopped. verify-attempt-1.json: 04:13:54 KST (attempt-1 verifier).
- Disk at the end: 13 GiB free.

## Redaction for the Git security check (2026-11-21)

The repository's Git security check (`zigmini scan`) refused the commit. In the prior evidence files below, only each flagged value was replaced with a typed placeholder (`<redacted-ipv4>`, `<redacted-email>`, `<redacted-ipv6-internal>`). Nothing else changed: seeds, mutant ids, counts and verdicts are the same, and every JSON file still parses with the same keys. Reason: Git security check. Total 24 values in 13 files.

| File | Rule and count |
| --- | --- |
| task-8/A.md | ipv4 1 |
| task-8/F.md | ipv4 1 |
| task-8/attempt-2/mutation-runs/2026-11-20T193316.563Z-agent-isolation-t08-gateway-seed1008982723.json | ipv4 1, email 2 |
| task-8/attempt-2/mutation-runs/2026-11-20T194017.044Z-agent-isolation-t08-engine-seed421813955.json | ipv6-internal 1, email 1 |
| task-8/attempt-2/verify-mutation-runs/2026-11-21T032748.939Z-agent-isolation-t08-engine-seed504120173.json | email 1 |
| task-8/attempt-3/mutation-runs/2026-11-21T034933.965Z-agent-isolation-t08-gateway-seed1731026468.json | email 2 |
| task-8/attempt-3/mutation-runs/2026-11-21T035353.299Z-agent-isolation-t08-engine-seed536985494.json | ipv6-internal 1 |
| task-8/attempt-3/mutation-runs/2026-11-21T035739.975Z-agent-isolation-t08-gateway-seed1197168135.json | email 1 |
| task-8/mutation-runs/2026-11-20T182428.518Z-agent-isolation-t08-gateway-seed138415940.json | email 2, ipv4 1 |
| task-8/mutation-runs/2026-11-20T183109.605Z-agent-isolation-t08-engine-seed22087742.json | email 1, ipv6-internal 1 |
| task-8/mutation-runs/2026-11-20T183407.135Z-agent-isolation-t08-gateway-seed34178321.json | email 2, ipv4 1 |
| task-8/mutation-runs/2026-11-20T184047.804Z-agent-isolation-t08-engine-seed1413072613.json | email 1, ipv6-internal 1 |
| task-8/verify-attempt-3.json | ipv4 2 |
