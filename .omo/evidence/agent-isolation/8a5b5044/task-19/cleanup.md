# Todo 19 cleanup

## Removed (rm, after checking the absolute path and the OWNER marker)
Owned scratch root `~/Developer/zigmini-gateway-wt/.t19-root` (OWNER: "owned by agent-isolation todo 19 (8a5b5044)"), 245510 entries, 4.6G
(APFS clones, so freed space is small). Command: `chmod -R u+w` (the launch package copies are 0400) then `rm -r`; both exit 0; the folder no
longer exists. Entries per item before removal:

| Item | Entries | What it was |
| --- | --- | --- |
| omo/ | 70288 | rev-3 engine build (omo/5.1.79-zgw.3) for the candidate runs |
| zgw-contract-engine/ | 70301 | own ZGW_CONTRACT_ENGINE_CACHE (rev-7 contract engine) |
| read/, read19/ | 35149 each | candidate read clones (t02..t18, t02..t19) |
| prefix/ | 16979 | pre-fix copy of 39bcd9d2 plus the new tests (fail-first peer case, pre-fix pair run) |
| qa-copy/ | 16997 | fresh scratch copy of the final tree for the plan QA command |
| typescript/ | 156 | copy of typescript@6.0.3 (T10_TYPESCRIPT_PACKAGE) |
| ast/ | 5 | pinned ast-grep 0.45.0 sg (T10_AST_GREP_SG) |
| patchwork/, patches3/ | 35, 86 | patch-authoring copies |
| probe-sb/, bindprobe/ | 135, 118 | sandbox-profile and binding probes |
| logs/ | 100 | full run logs (filtered copies kept in logs/ here) |
| scripts/ | 8 | run.sh, rederive.ts, hashes.sh, build-engines.ts, clone19.ts, qjs.ts, bindprobe.ts |
| OWNER, cleanup-draft.md, shared-digest-before.txt | 1 each | markers and notes |

Earlier in the work: system-temp launch roots `zgw-agent-exec-wIK8p1` (fail-first run 2) and `zgw-agent-exec-Ei9MtD` (unit iteration),
attributed to my runs by their log lines, removed with rm. Leftover processes of a cancelled slot waiter and a mis-launched code-tools run
were stopped after checking their working folder.

## Checked, not removed
- Processes whose command line names the owned root or the worktree: 0.
- Shared engine folder `~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine` (read-only): digest before
  fe02032d9c0e04aa / 63344 files, after fe02032d9c0e04aa / 63344 files (find + stat name and size, sorted, sha256 first 16).
- System temp: 61 empty `zgw-agent-exec-*` folders, created in pairs from 2026-11-28 00:34Z to 2026-11-29 11:09Z (40 of them before this
  work started). None names the worktree or the owned root, and none can be tied to my runs (todo 21 ran tests at the same time), so
  none was removed. Follow-up: some test leaves empty launch roots in pairs (cause not investigated).
- `~/.zigmini` (data/ pruned and not opened): files newer than the worktree's .git file: heavy-slots 2 (the slot pid files, allowed),
  logs 2 (gateway.log, bridge-b.log, production services), cache/node-compile-cache 3900 (mtimes 10:12Z-10:28Z). The production
  bridge gives its engine that cache folder (host/omo-bridge/bridge.ts:93); my test commands run under `env -i` with a per-test owned
  cache (test/fixtures/test-compile-cache.ts). Attribution to the production bridge (this session itself runs under it) is an estimate,
  not proven.
- The worktree's node_modules (gitignored) is left in place for the orchestrator's verification.
