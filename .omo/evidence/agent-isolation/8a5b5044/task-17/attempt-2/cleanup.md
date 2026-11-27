# Todo 17 attempt 2 cleanup

- Contract worlds and the Hub rig removed themselves (T17_CONTRACT_CLEANUP processesLeft 0; the rig's stop) in every run; my processes after the last run: 0.
- Shared engine folder (read only): hash before = after (002aa45f4ed40ec1..., logs/shared-engine-hash.txt).
- Removed with rm after checking the absolute path is one I created: ~/Developer/zigmini-gateway-wt/.t17a2-qa-<id> (plan QA scratch copy) and $TMPDIR/t17b-root
  (rev-3/rev-7 builds, read clones, staged files, logs, scripts). Logs copied to attempt-2/logs first (~ and $TMPDIR in place of the paths).
- ~/.zigmini, names newer than attempt-2/progress.md (data/ and heavy-slots/ not read): 99 (87 cache/node-compile-cache, 9 git-guard/state, gateway.log,
  bridge.log, housekeeping.jsonl). Inferred: the running production gateway and bridge, the installed zigmini CLI's compile cache and the session's git
  guard; no test wrote there (tests use isolated homes). Nothing deleted.
