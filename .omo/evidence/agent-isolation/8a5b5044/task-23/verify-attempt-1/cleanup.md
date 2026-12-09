# Todo 23 verify attempt 1: cleanup

- Removed (rm after an absolute-path check against my own root ~/Developer/zigmini-gateway-wt/t23-verify1-root, OWNER file present):
  head, final, pre, post, prepost, qa (git clones + APFS node_modules clones, about 425 MiB each), engines (own rev-3, rev-7 x2, attachment
  caches, about 4.8 GiB), the temporary scan index.
- Kept: ~/Developer/zigmini-gateway-wt/t23-verify1-root/{OWNER, logs/, probes/, notes/} (raw logs and scripts); this evidence folder (logs and
  probe sources with the home folder written as ~).
- Shared read-only engine ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine: digest (path, size, mtime) d43a4023e3bfcaed with
  70291 entries before and after; only cloned from (cp -c).
- Worktree: no product or test file was edited; only this verify-attempt-1 folder and verify-attempt-1.json were written. The real git index hash is
  unchanged across both scans.
- Processes: chains I started were stopped as recorded in logs/chain-gates.out (process groups killed and checked empty); no process of mine runs.
  Other works' heavy-slot processes were never touched. The heavy-slot lease left by my chain that the Stop killed (pid 5644) belonged to a
  dead process; the launcher takes over dead owners itself, so I did not remove it.
- TMPDIR: the only matching engine folder is t22-engine-fcv9Ei (2026-11-30, not mine), left alone. The 3417 zgw-test-*/collaboration-store-*/
  zgw-collab-tool-* entries counted at the restart cannot be attributed to this run and were left alone.
- ~/.zigmini: written only under heavy-slots (launcher); data/ never opened; production calls: only the scan's read-only revision check.
