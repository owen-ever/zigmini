# Todo 19 attempt 2 cleanup

## Removed (chmod -R u+w, then rm -r, after checking the absolute path and the OWNER marker "owned by agent-isolation todo 19 attempt 2")
Owned root ~/Developer/zigmini-gateway-wt/.t19b-root: 192197 entries, 3.8G (APFS clones); both commands exit 0; the folder no longer exists.
| Item | Entries | What it was |
| --- | --- | --- |
| OWNER | 1 | scratch file |
| zgw-contract-engine | 140588 | own ZGW_CONTRACT_ENGINE_CACHE: rev-3 (5.1.79-4bd5aba13b689e01) and rev-7 (5.1.79-a08207ad32a97e5e) builds from the read-only shared stock |
| prefix | 17099 | attempt-1 bytes (hash-checked) + final tests: fail-first copy |
| typescript | 156 | TypeScript 6.0.3 copy (T10_TYPESCRIPT_PACKAGE) |
| table-diff.json | 1 | scratch file |
| patches3 | 76 | patch folder of 5a774c7f (rev-3 build input) |
| patchwork | 88 | engine files before/after the t19 patch |
| qa-copy | 17101 | fresh scratch copy of the final tree (plan QA, task-16 probes) |
| head | 16978 | export of HEAD 39bcd9d2 + node_modules clone (pre-existence check of the unit-batch errors) |
| manifest.new.json | 1 | scratch file |
| t19-attempt1.patch | 1 | scratch file |
| logs | 91 | full run logs (filtered copies in logs/ here) |
| scripts | 7 | run.sh, build-engine.ts, state.ts, rederive.ts, table-diff.ts |
| manifest-attempt1.json | 1 | scratch file |
| ast | 6 | ast-grep 0.45.0 provisioned by the engine's install.sh in an isolated home (T10_AST_GREP_SG) |
| manifest.final.json | 1 | scratch file |
Earlier in this attempt: 30 `t19-diff-*` temp folders made by my table-diff script, removed with rm after checking the name and that they were in
$TMPDIR. Test runs remove their own temp roots (removeOwnedTemp); no `t19-*`, `zgw-t19-*` or `t19b-*` folder is left in $TMPDIR.

## Checked, not removed
- Processes naming the owned root or the worktree: 0.
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read-only): fe02032d9c0e04aa / 63344 files after (same as
  the attempt-1 record fe02032d9c0e04aa / 63344; find + stat name and size, sorted, sha256 first 16).
- $TMPDIR: 71 empty `zgw-agent-exec-*` folders (61 before this attempt). They are created in pairs by some test; todo 21 ran tests at the
  same time, so none is attributed and none removed (follow-up from attempt 1).
- ~/.zigmini (data/ pruned and not opened), files newer than the owned root: heavy-slots 2 (slot pid files), logs 2 (gateway.log, bridge-b.log of
  the production services), git-guard/state/pass 8 (14-byte pass markers at the times this session ran git). The production bridge sets the
  engine's git to its guard hooks through the environment (host/omo-bridge/bridge.ts:63-65) and this session's eval runs inside that engine, so
  the markers are estimated to be the production guard recording this session's own git calls (estimate from the mechanism and times, not
  proven). Not touched.
- The worktree's node_modules (gitignored) is left for the orchestrator.
