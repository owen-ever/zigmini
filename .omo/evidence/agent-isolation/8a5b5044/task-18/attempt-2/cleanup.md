# Task 18 attempt 2 cleanup

Owned locations (created by this attempt):
- ~/Developer/zigmini-gateway-wt/.t18-a2 (OWNER marker): my contract-engine cache built from the read-only shared stock (revision 3 and 7),
  read clones with the candidate patches, staged before/after copies for the t17/t18 patch regeneration, the pre-tree used for fail-first,
  scripts, logs, measurement output and mutation runs.
- ~/Developer/zigmini-gateway-wt/.t18-qa-a2: APFS clone of the worktree for plan QA.
- Temporary probe files in the worktree: test/contract/zz-t18a2-restore-spin.contract.test.ts (verifier probe P2 copy),
  zz-t18a2-f2probe.contract.test.ts, zz-t18a2-workprobe.contract.test.ts, and a root .t18a2-readclone.ts helper.

Removed (rm, after checking each absolute path was inside a location above):
- .t18-a2: 190255 files (3.7 GB), after the needed logs and outputs were copied here (logs/, out/, mutation-runs/) with `~`. Earlier in
  the attempt: pre-tree 15554 files, read clones 31675 and 31674 files.
- .t18-qa-a2: 15555 files, after plan QA 169/0.
- All zz-t18a2-* probe files and the readclone helper (0 left in test/contract).

Checks:
- Shared engine folder ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine (read only): digest (find + stat size,
  sha256 first 16) fe02032d9c0e04aa before and after, 63344 files.
- My engine builds before removal: revision 3 unchanged (d01e2a5abc0b4fa3, 31672 files); revision 7 5f553e9db1a1fc43 -> 576c15ca47b081b5
  (+1 file `.omo-engine-prepared` and a touched rpc-mode.js: OMO's first-launch preparation of my own build).
- Processes: 0 left from my roots; `sleep 600` test children 0.
- ~/.zigmini (names only; data/ and heavy-slots/ not read): entries changed since this attempt began: cache/node-compile-cache (75),
  git-guard/state (6), logs/gateway.log, logs/bridge-b.log. The logs belong to the production gateway. Whether the compile-cache and
  git-guard entries come from this attempt's runs or from production activity was not established (presumed: compile cache from engine
  processes my runs started). No test used ~/.zigmini as its home.
- Worktree: nothing staged; no commit of todo-18 code.
