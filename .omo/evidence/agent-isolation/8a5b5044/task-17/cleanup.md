# Task 17 cleanup

- Contract worlds: every run removed its own world (T17_CONTRACT_CLEANUP processesLeft 0, action remove, in each contract log).
- Processes naming $TMPDIR/t17-root, the worktree or the home scratch copy after the last run: 0.
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read only): hash of every file before = after
  (002aa45f4ed40ec1..., logs/shared-engine-hash.txt).
- Removed with rm after checking the absolute path is one I created: ~/Developer/zigmini-gateway-wt/.t17-qa-<id> (plan QA scratch copy) and
  $TMPDIR/t17-root (rev-3 and rev-7 builds, read clone, staged engine files, pre-fix scratch copy, temp HOME of the invalid plan-QA run, logs, scripts).
  Logs were copied into task-17/logs first (home path as ~, $TMPDIR for the temp folder). Both paths are gone.
- ~/.zigmini (names listed only; data/ and heavy-slots/ not read): 19 new entries since the start (logs/zigmini-home-new-entries.txt): 9 under
  cache/node-compile-cache and 10 under git-guard/state (inferred: the installed zigmini CLI's compile cache from the scans, the session's git guard of
  my git commands). Not deleted.
- fseventsd during the final heavy runs (sampled before, every 2 minutes, after; logs/*.fsev.json): RSS 5.9-11.4 MB, CPU at most 83.6% in one sample, never
  two high samples in a row.
