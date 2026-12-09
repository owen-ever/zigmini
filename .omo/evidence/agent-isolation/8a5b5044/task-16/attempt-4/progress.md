# Todo 16 attempt 4: progress

Start 2026-11-26T14:03:23.015Z. Branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f, 19 modified + 6 untracked (attempts 1-3). Processes: 0. Disk 38.3 GiB.
Scope: F1c (identity record before the bind, written when the gateway creates the agent's session file; refuse a registered-agent open with no matching record), F12 (decide by that record, not first-come rows), rotation (a retired file's copy cannot bind).

## 2026-11-26T14:14:50.609Z
- Design: admitAgentSessionIdentity (src/hub.ts) records the conversation's file and id in omo_ledger when the Hub's open created the file (resumed false), before any bind; every other registered-agent open must be exactly that file and id. ledgerConversationsOf removed (holders rule caused F12). Fixture mirrors it with the path and creation of the latest open call.
- Engine clone $TMPDIR/t16d-CUOABW: shared 91/91 (rev 1), own build 91/91 (rev 3).
- units-t16-2.log 20/0.
- Fail-first: verifier round-3 probe on a rebuilt attempt-3 tree (scratch, reverse of this attempt's 3 source edits): logs/v3-attempt3-tree.log 3/4 (Z2, Z3, Z4, Z8 fail as the verifier saw).
- Fixed tree: v3-post.log 6/1 (only Z4 fails: the probe deletes X's creation record by hand, so X has no identity by design); v3-post-no-delete.log 7/0 (same probe without that delete). First run found the fixture admitting by the attached live session's handle (swapB bound as B); fixed to use the latest open's own path and creation, as the Hub does.

## 2026-11-26T14:57:22.596Z
Done: contract-x3.log 45/0 (15 cases x 3); f1c-fail-first.log on the rebuilt attempt-3 tree: new case fails (Z2 bound as TM, Z8 genuine B refused, Z4 genuine X refused); v12-post.log 18/1 (W7 = refusal, as in attempt 3); units.log 1623/0 (73 files, units.txt); contracts18.log 68/0; plan-qa-home.log 65/0; tsc.log exit 0; known-failures 11/19 same 19; rederive.json 67/67, 0 mismatches; shipped manifest and compat.json unchanged; shared engine 91/91 after, 0 newer.
Mutation first run: fresh seed 117899821 37/38, sweep 1424504857 158/159: the survivor was the statement-deletion of `return null;` after the created record in admitAgentSessionIdentity (equivalent: the following check reads the row just written). Removed that early return (one decision path). After it: units-t16-3.log 20/0, units-2.log 1623/0.
## paused: disk (27.5 GiB < 28 GiB)
Owed (each needs >= 28 GiB): ownership contract once after the refactor (contract-after-refactor.log), tsc on the scratch (tsc-2.log), mutation fresh + sweep (mutation-fresh-2.log, mutation-sweep-2.log), then evidence, temp-index scan, cleanup (rm $TMPDIR/t16d-CUOABW and ~/Developer/zigmini-gateway-wt/.t16d-post-e81b02db).

## Final (2026-11-26T15:19:33.092Z)
Resumed by main (35 GiB): contract-after-refactor 15/0, tsc-2 exit 0, mutation fresh 588809653 38/38, sweep 1722966810 157/157. Evidence, DoneClaim and qa-index rows written; temp folders deleted. Last step: temp-index scan.

## Scan (2026-11-26T15:25:07.523Z)
- Temp index (read-tree HEAD + add -A, 117 changed paths incl. untracked), zigmini scan --scope tracked, ZGW_PORT=1: exit 0, SECURITY_SCAN_SUMMARY status complete, didScan true, counts.total 0. Real index untouched.
- The default scope (files + git objects) and --scope git both end exit 2, status incomplete, error scan_execution_failed (installed zigmini 1.3.0-beta). The file part is clean; the failure is in the git-object part (refs: HEAD fb53d08f, dev ffd751c7, origin/dev f3489eee, 54 tags), which my uncommitted work does not change. Not investigated further (outside todo 16); reported to main.
