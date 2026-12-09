# cleanup (facts fix)

- Processes: every contract reports `processesLeft 0` (FACTS_CONTRACT_CLEANUP, T11 cleanup); a `ps` check after the gates found no process of my worlds (`zgw-facts-contract`, `zgw-t11-`) or engines. Every heavy command ran in the foreground (Bun.spawn of the slot wrapper) and ended with HEAVY_DONE. The first fail-first run and a grep wait loop had been moved to background sessions by the harness after the foreground window; both ended on their own (the wait loop was gone when checked; nothing was killed or restarted).
- Disk: free >= 58.6 GiB in every pre/post check (logs). fseventsd RSS <= 14.3 MB; post-run CPU waits <= 3 s.
- Engines: own engines only, under ~/Developer/zigmini-gateway-wt/.facts-root (E2 r3 digest c2d9d69d... unchanged pre/post in every run; my contract engine cache changed only by the fixture's own first-use preparation in its generation folder). Shared engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine digest 253e8d12... at start and after the gates.
- node_modules: APFS clone of the int worktree's node_modules was placed in the worktree for the gates and removed after them (path checked).
- Scratch probe test/mutation/zz-facts-line-probe.test.ts: created and removed (path checked).
- Mutation evidence written to facts/mutation/ (ZGW_MUTATION_EVIDENCE_DIR), not the default .omo/evidence/mutation.
- Scratch root ~/Developer/zigmini-gateway-wt/.facts-root (engines, scripts, logs copy, scan copies): removed with rm after the final scan, after an absolute-path check; result in the final report. Test temp folders are removed by the tests themselves (removeOwnedTemp).
- ~/.zigmini: written only by the heavy-slot launcher (heavy-slots) and the scan; ~/.zigmini/data never opened; production only through the scan's read-only revision check. Real ~/.Trash and /usr/bin/trash not used. No commit; worktree index unchanged across the scans.
