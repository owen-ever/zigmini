# Todo 20 cleanup

## Removed (rm, after checking the absolute path and the OWNER marker "owned by agent-isolation todo 20 (8a5b5044)")
Owned scratch root `~/Developer/zigmini-gateway-wt/.t20-root`: 274642 entries, 5.2G (APFS clones), `chmod -R u+w` then `rm -r`, both exit 0,
the folder no longer exists. It held: omo/ (stock 5.1.79 clone and the rev-3 build 5.1.79-zgw.3), patches3/ (patches of 47607f41),
zgw-contract-engine/ (own ZGW_CONTRACT_ENGINE_CACHE, rev-7 5.1.79-zgw.7), prefix/ (pre-fix copy of 3d7344f8 + the new tests), qa-copy/,
qa-copy2/, qa-final/ (scratch copies of the final tree), rederive/ (candidate clones), ev-*/ (contract evidence; filtered copies kept in
logs/), logs/ (full run logs; filtered results in logs/gate-runs.json), scripts/ (run.sh, build3.ts, probe.ts, rederive.ts, enum.ts,
eqcheck.ts), units.txt, OWNER, shared-digest-before.txt.
Contract temp folders (`agent-tool-aside-*` under the system temp dir) were removed by the tests themselves (removeOwnedTemp): 0 left.
One orphaned fseventsd sampler subshell of my run final-known (parent pid 1, child `sleep 60`; its run.sh died with an interrupted eval
cell) was stopped with kill after checking its command line; the test it watched had already finished.

## Checked, not removed
- Processes whose command line names the scratch root or its copies: 0.
- Shared engine folder `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine` (read-only): digest (find + stat name and size,
  sorted, sha256 first 16) before 8672cc4e1b46f927 / 70291 entries, after 8672cc4e1b46f927 / 70291 entries: unchanged.
- System temp: 121 `zgw-agent-exec-*` / `agent-tool-aside-*` entries exist, none `agent-tool-aside-*` newer than this worktree; the
  `zgw-agent-exec-*` folders are not attributable to my runs (other lanes test at the same time; same finding as todo 19), not removed.
- `~/.zigmini` (data/ pruned, never opened): files newer than this worktree exist in cache, generations, git-guard, logs, omo, run, secrets,
  update and rules.md; that pattern is a production install/update by other work during the day. All my commands ran under `env -i` with
  test homes (bridge harness temp homes, isolated gateways only through the harness), so none is attributed to me; not proven either way.
- The worktree's node_modules (gitignored) is left for the orchestrator's verification.
