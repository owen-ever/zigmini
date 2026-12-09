# Todo 21 cleanup

- Owned root ~/Developer/zigmini-gateway-wt/.t21-root (OWNER marker; contract engine rev 7, attachment candidate 5.1.51-zgw.4, E2 revision-3
  build, patch set of 5a774c7f, re-derive scratch, QA copy, logs): absolute path checked, removed with rm, 233912 files.
- Every test gateway, bridge and engine came from the fixtures (isolated homes and ports) and stopped with its test; after the runs no process
  matched the worktree or the owned root, and $TMPDIR had no t21-engine-* or attachment-api-* folder left.
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read only): digest fe02032d9c0e04aa, 63344 files,
  before and after. My E2 revision-3 build digest fd4c366e73770792 before and after the runs (then removed with the root).
- Production home: nothing opened under ~/.zigmini/data; no production API other than the scan's read-only revision GET. Finding: the
  production compile cache ~/.zigmini/cache/node-compile-cache changed during the session (v1.4.2 folder 3898 newer files, last 19:28 KST;
  v25.5.0 folder 6 files, 19:12 KST). Cause (confirmed by environment): this agent session inherits NODE_COMPILE_CACHE pointing there from the
  production bridge (host/omo-bridge/bridge.ts), so the hosting engine and my non-clean commands (bun install, bunx tsc, one model probe)
  write there; which files came from my commands is presumed, not attributed. All test runs used env -i (test/preload.ts own cache). Shared
  production cache: not deleted.
- fseventsd: RSS 3 to 15 MB throughout; CPU spikes of 30 to 88% right after engine runs and the APFS copy, back to under 10% between runs.
