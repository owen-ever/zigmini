# Todo 20 attempt 2 cleanup

- Removed (rm after checking the absolute path and the OWNER marker): owned scratch root ~/Developer/zigmini-gateway-wt/.t20-root, 215566 entries,
  4.0G: frozen attempt-1 copy (attempt1/, attempt1-newtests/), rev-3 engine build (omo/), patches of 47607f41 (patches3/), own
  ZGW_CONTRACT_ENGINE_CACHE (rev-7), scratch copies (qa-plan, qa-plan2, qa-gates), re-derive clones, contract evidence dirs (filtered copies
  kept in logs/), full run logs (filtered results in logs/gate-runs.json), scripts (run.sh, build3.ts, real-aside.ts, real-aside-v1.ts,
  rederive.ts). chmod -R u+w then rm -r, exit 0; the folder no longer exists.
- Temp folders the new and changed tests make (zgw-contract-gateway-host-*, agent-tool-aside-*, zgw-gateway-hosts-*) left in $TMPDIR: 34
  (the tests remove their own).
- Real Aside browser: every tab was opened by the harness's own adapter session and closed by it (close_owned or adapter shutdown);
  the leftover check found 0 tabs on the test port in both runs. No user tab, cookie, focus or setting was touched. The LAN test server and
  the two loopback servers stopped with their harness.
- Processes naming the scratch root or its copies: 0 before removal.
- Shared engine folder (read-only): digest before 8672cc4e1b46f927 / 70291 entries, after 8672cc4e1b46f927 / 70291 (unchanged).
- ~/.zigmini: not written (heavy-slots only, by the heavy runner); data/ never opened. Production gateway: no request.
- The worktree's node_modules (gitignored) is left for the orchestrator's verification.

- Second owned root (same path, made again after the scan-literal fix to rerun the affected gates: rev-3 and rev-7 engines, logs, run.sh): 140691 entries, 2.5G, removed with rm after the OWNER check, exit 0. Shared engine after: 8672cc4e1b46f927 / 70291 (unchanged).
- Amendment scratch root (engines, pre-amendment copy, plan-QA copy, logs, runner): 172649 entries, removed with rm after the OWNER check, exit 0.
