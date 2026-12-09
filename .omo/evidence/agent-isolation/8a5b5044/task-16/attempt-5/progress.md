# Todo 16 attempt 5: progress

Start 2026-11-27T00:43:44.058Z. Branch feat/agent-isolation-8a5b5044-w3-t16, HEAD fb53d08f, 18 modified + 6 untracked (attempts 1-4). Processes 0. Disk 47.1 GiB.
Scope: F14 (creation decided by the Hub's existsSync before the engine's open: race), F15 (pre-change agent file with no record: permanent refusal, rotation refused, misleading message).

## 2026-11-27T00:55:23.627Z
- Design (from the engine source): open_session takes `durableSessionId`, applied only when that open creates the session (session-manager: an existing file keeps its header id; a caller-chosen id writes the file at once). F14: the Hub chooses the id (claimAgentSessionIdentity), records it in omo_ledger before the open and passes it; a file planted in the gap keeps its own id and is refused. F15: admission names unrecorded vs mismatch with honest messages; rotateSession retires a refused or unrecorded file without opening it (retireRefusedAgentFile, like openFreshSession) and the new file gets a fresh Hub-chosen id. Scope: managed agents (agentTools), where the thread fence applies.
- Engine clone $TMPDIR/t16e-zwtxpx: shared 91/91 rev1, own build 91/91 rev3. units-t16-2.log 20/0.
- Fail-first on a rebuilt attempt-4 tree (home scratch): ff-a4-contracts.log: my race case bound as X and read TX's secret; verifier RACE bound as X (tx leaked); UPG refused; ff-a4-units.log: verifier H1 (rotation refused, mismatch message), H2 (planted id recorded and bound); my new Hub guards fail there.

## 2026-11-27T03:42:23.014Z
Done on this tree:
- Probes on a home scratch copy (v1234-post-final.log, verifier rounds 1-4 + Hub probe): every forged form refused with 0 forged leaks (the only secrets read are genuine owners reading their own threads: G, restored A, Z4 X, Z8 B); RACE refused (agent_session_identity_mismatch, nothing read, record is not X); H2 refused; the probes' failing asserts pin the attempt-4 behaviour (one refusal code, copies "mismatch" now "unrecorded"; H1 expects the old message; ROT emulates the attempt-4 admit signature; round-3 Z4 deletes X's record by hand).
- Ownership contract --rerun-each 3: contract-x3-final.log 48/0 (16 cases x 3).
- Fake engines that create managed agent sessions now take durableSessionId like the real engine: test/fixtures/agent-session.ts (2 unit failures in agent-tool-production.test.ts found and fixed that way), t02 withHub default.
- Hub: claimAgentSessionIdentity keeps the id already chosen for the same file (an attach after a gateway restart, found by agent-session.contract stale QA 2 / RPC failure); managedAgent() shared by openSession and unrecordedAgentFile; an admitted open clears identityRefused.
- Mutation: first runs left survivors in the recovery code (no guard reached unrecordedAgentFile or the catch); a recovery guard was added (unrecorded with no open, mismatch through its own open, genuine file and new file not retired, main not retired, other errors rethrown). Final: fresh seed 427050064 38/38, sweep 294854604 180/180, 0 survivors (mutation-fresh-3.log, mutation-sweep-3.log).
- After the last code edit: units-final.log 1624/0 (73 files), contracts-final.log 89/0 (19 files). Known failures 11/19 same 19 (known-failures.log). Manifest re-derived 67/67, 0 mismatches; shipped manifest and compat.json unchanged; shared engine 91/91 after.
## paused: disk (23.6 GiB < 28 GiB)
Owed: plan QA on the refreshed home scratch (plan-qa-final.log) and bunx tsc --noEmit there (tsc-final.log) — both last ran before the recovery guard and the managedAgent refactor (plan-qa-home.log 65/0, tsc.log exit 0); then evidence files and DoneClaim, temp-index scan (--scope tracked) after the last edit, one default-scope scan record, cleanup (rm $TMPDIR/t16e-zwtxpx and ~/Developer/zigmini-gateway-wt/.t16e-post-af5e4c88).

## 2026-11-27T04:49:28.835Z dev merge first (orchestrator, operator decision 3e6c8c31, main command_seq 258)
Step 1, prepared, not committed:
- New worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t16d, branch feat/agent-isolation-8a5b5044-w3-t16d from fb53d08f; w3-t16 untouched (no stash, no commit).
- `git merge --no-ff --no-commit origin/dev`, origin/dev = MERGE_HEAD = 61a89523 (merge base 5a774c7f). Conflicts in 11 files, all resolved and staged; 0 unmerged.
- 7 agent-tool files (aside-hold, engine.inproc, isolation, migration.inproc, resume.inproc contracts, fixtures/agent-tool-engine.ts, unit/agent-tool-execution.test.ts): neither side changed them since the devsync inputs (47607f41 -> fb53d08f: no diff; 9114edd4 -> 61a89523: no diff), so the devsync worktree's resolved file was copied byte-for-byte (cmp equal). The same holds for the other 17 files of devsync's real-trash-fix.md (agent-execution.ts, agent-exec-host.py, reaper, t06/t07/t10/t11/t13, code/media/memory/terminal-handles/network/policy-gate/provider-process/registry contracts); copied the same way.
- test/contract/harness.ts: both sides kept (our mcpServers mcp.json write and dev's agentFiles loop).
- test/fixtures/contract-engine.ts: dev's imports and bug 449 comment; our contractEngineRoot kept, its call moved to dev's new signature contractEngineOmo(env, inputs, exists) (dev dropped the temp argument for bug 449).
- test/fixtures/agent-terminal-engine.ts (changed by fb53d08f): devsync's testTrashEnv(join(temp, "trash")) added before our ...options.env.
- CHANGELOG.md: dev's content plus this work's two Unreleased lines (agent isolation wave 1 of 5, wave 2 of 5), no number change.
- docs/patch-notes-next.md: dev's removal of shipped bug 405 taken; this work's items kept unchanged: 410, 411, 434, 435, 436, 437, 438, 439, 440 (none exists on dev).
- Shipped manifest omo-5.1.79-gateway-port.manifest.json and src/engine/compat.json equal dev's (git diff --quiet MERGE_HEAD). Candidate manifest and the t02..t14 patches stay ours (re-derive later on dev's revision 6).
Step 2: fb53d08f's real-Trash uses converted to removeOwnedTemp: test/unit/agent-isolation-t14.test.ts:9, test/contract/agent-process-children.contract.test.ts:94,98 (world roots and blocked files in $TMPDIR), test/contract/agent-native-children.contract.test.ts:66; cleanup logs now action "remove". agent-child-engine.ts starts no engine child (grep), so it needs no test trash.
Step 3: `git merge-base --is-ancestor 89f6fb99 MERGE_HEAD` true (also 8036629b, bug 451); index owned-temp.ts blob 457d1fdd = 89f6fb99's. grep -rn "\.Trash\|/usr/bin/trash\|owned-trash" test/: hits only in dev's no-real-trash.test.ts, housekeeping-trash.test.ts, agent-collaboration-web-qa.ts (all listed in no-real-trash's own exception list); 0 in this work's files.
Step 4 light: no conflict markers in resolved files (3 older evidence md files quote conflict blocks, unchanged from fb53d08f); git diff --check of my resolutions vs fb53d08f exit 0; worktree diff --check exit 0; the other diff --check hits exist before the merge (dev evidence files, our patch files' diff context, two EOF blank lines already in fb53d08f).
Still owed for the attempt-1..5 diff from w3-t16 (applied in step 4): its real-Trash uses (agent-thread-ownership contract, t16 test, policy-gate/registry re-adds, process-children).
Disk now 21.9 GiB (< 28): heavy checks on hold.

## 2026-11-27T07:31:43.402Z merge 1 committed (resume command_seq 260)
- Merge of origin/dev 61a89523 committed on feat/agent-isolation-8a5b5044-w3-t16d: 75667a7721318279698183db21738ae452a58159 (parents fb53d08f, 61a89523), owen-ever author/committer, no trailers.
- Before the commit (logs in attempt-5/logs-t16d/): merge-units.log 197/0 (12 files); merge-contracts.log 52/9 on 17 files, the 9 explained and re-run with their inputs: code-tools needs T10_TYPESCRIPT_PACKAGE (TypeScript 6.0.3 APFS copy from the Bun cache) + T10_AST_GREP_SG (ast-grep 0.45.0, sha256 92b5c91b..., by the clone's install.sh --method=github) + short TMPDIR -> merge-code-tools-2.log 3/0; turn-stats needs explicit ZGW_OMO_BIN -> merge-turn-stats.log 3/0 on the revision-6 engine; policy-gate/registry verify the engine against the shipped manifest, now revision 6 -> merge-policy-registry-rev6.log 2/0 with AGENT_TOOL_ENGINE_SOURCE = my revision-6 build; T07 launch (agent-tool-isolation) failed for real: devsync's agent-execution.ts now trashes through the product call, which test/preload.ts refuses -> fixed in the test with testTrashEnv for the release (restored after), plus an assert that the root landed in the test's own trash -> merge-isolation.log 5/0.
- tsc 0 (merge-tsc-2.log), no-real-trash 5/0 (merge-no-real-trash-2.log), zigmini scan --scope tracked total 0 didScan true (merge-scan-tracked.log). ~/.Trash test-named entries 0 before and 0 after the contract run.

## 2026-11-27T07:37:12.267Z merge 2 committed (command_seq 262)
- origin/dev dea0753c merged and committed: 3eb1391a4db9d4837ff4e32dd62947112f94a09e. Only CHANGELOG conflicted (dev's bug 469/471 lines + this work's two Unreleased lines). dea0753c is an ancestor.
- Checks: merge2-tsc.log 0; merge2-units.log 88/0 (test-split + agent-session guards); merge2-agent-session-contract.log 21/1, the failure "stale QA 11/12/13: real engine restart retains file controls" is known failure 18 of 19 (task-12 known-failure-names.txt:18); merge2-scan-tracked.log total 0 didScan true.

## 2026-11-27T08:57:01.795Z attempts applied on the newest dev, checks done
- Attempts 1-5 from w3-t16 (git diff --binary fb53d08f + 126 untracked files) applied uncommitted on 3eb1391a4db9d4837ff4e32dd62947112f94a09e; one conflict
  (agent-terminal-engine.ts env: test trash and OMO_RPC_SOCKET both kept). Real-Trash uses in t16 unit and ownership contract converted.
- Checks on this tree (logs-t16d/): units 1634/0 (74 files); contracts 87/0 + policy-gate/registry 2/0 on revision 6; ownership x3 48/0;
  plan QA 65/0 (home scratch copy); tsc found a type error in my recovery guard (reconnect helper typed Promise<void>), fixed to
  Promise<unknown>, tsc 0 and t16 units 21/0; known failures 11/19 same names; mutation fresh 1865967561 38/38, sweep 1121300772 180/180;
  candidate manifest 67/67 (rederive-t16d.json); shipped files equal origin/dev; shared engine 91/91.
- Evidence F.md, H.md, A.md, mutation.md, cleanup.md, doneclaim.json and 2 qa-index rows written. Scans after this edit: final report.
