# Todo 17 progress (goal, todo, schedule and the real wake bound to owned state)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, branch feat/agent-isolation-8a5b5044-w3-t17 from fec0cc83 (todo 16).
Model: anthropic-subscription / claude-opus-5-5 (eval PI_PROVIDER/PI_MODEL). Disk at start 98.0 GiB.

## Step 3: origin/dev eadff372 merge (not committed yet)
- Conflicts (8): CHANGELOG.md (this work's two Unreleased lines + dev's 8 new lines), web/agents.js (both imports kept: dev's subjectName and this
  work's agentModelLaneError), agent-tool-aside-hold / migration.inproc / resume.inproc / isolation contracts (dev's bug 471 imports; this work's
  unused SOURCE const dropped; isolation keeps testTrashEnv), agent-tool-engine.contract.inproc.ts (ours; it already carried the 5.1.79 Cursor
  bridge options dev added for bug 471), test/fixtures/agent-tool-engine.ts (ours: rev-3 baseline + candidate applier; dev's lazy engineSource()
  replaces the module-level ENGINE_SOURCE so importing never throws; our engineDescription with candidate digest kept, dev's duplicate removed).
- test/fixtures/contract-engine.ts auto-merged into two contractEngineRoot exports; this work's copy removed, dev's (env, inputs, exists) kept.
  The home guard uses it with exists = () => true (paths it gets are filtered by existsSync anyway). test/unit/agent-isolation-t06.guards.ts
  uses fixture.engineSource().
- Shipped manifest and compat.json equal MERGE_HEAD. diff --check exit 0. Real-Trash grep in test/: only dev's no-real-trash, housekeeping-trash,
  agent-collaboration-web-qa (0 in this work's files). tsc exit 0 (logs/merge-tsc.log).
- Engines (own temp root, see cleanup): shared folder hash before 002aa45f... (read-only); rev 3 (patches of 5a774c7f, manifest sha256 4bd5aba1...)
  and rev 7 (this tree's shipped manifest) built with the t16 verifier's build script.
- Merge checks (logs in the owned temp root, copied to logs/ at the end): merge-contracts (engine, isolation, resume, migration, aside-hold on the
  rev-3 build + candidate t02..t16) 18/0 exit 0; merge-units (14 files: agent-tool-request, contract-engine, account-hold-recheck, compaction-original-package,
  manual-layout, private-git-scope, tour-web, turn-started-web, work-state-line-web, agent-web, agent-tool-web, t10, t16, t01-gate) 329/0;
  merge-rev7-contracts (policy-gate, registry, account-hold-recovery on my rev-7 build) 3/0. Known-failure group running.

## Todo 17 design (engine, governed sessions only)
- dispatch.js: agentWakeAdmission(session, "goal"|"schedule", id): undefined ungoverned; deny on a user stop marker (agent-wake-stop newer than
  agent-wake-release), on a pending deadline stop, and without the current grant of create_goal / schedule_prompt; defer while the policy is pending.
  agentGoalBlockedTurns/agentGoalBlockedRefusal: blocked refused while a channel is live, then before 3 distinct goal turns of the same blocker
  since the goal became active (goal id) or the user last spoke (release marker).
- goal/index.js: turn id per agent run; audit entry per blocked attempt; stop marker on a user abort (agent_end aborted by the user, session_abort);
  release marker on the user's own input (direct-input lifecycle, non-extension source, not rejected). Channels: the goal lane's live wake
  sources + this session's pending scheduled prompts.
- goal/tool-registration.js: update_goal blocked asks agentBlockedRefusal. goal/lifecycle-helpers.js: admitAndQueueGoalContinuation asks the
  admission first (refusal leaves an agent-wake-refused entry). schedule/live-delivery.js: deliver asks the admission (defer -> runner deferral,
  deny -> failed occurrence + agent-wake-refused entry).
- Not changed: the loop extension's schedule_wakeup ticks (only a user's /loop starts a dynamic loop), the out-of-process `senpi schedule run`
  runner (the gateway runs none), host/omo-bridge/agent-tool-adapters.ts (self_state already scopes to the caller's own session; no gap found).

## Fail-first (first test bytes) on the pre-fix candidate (logs/fail-first-contract.log)
- Attacks that succeeded: restore wake delivered before the Hub's bind (wakes 1, job gone); blocked accepted with a pending scheduled prompt and
  with a live monitor; blocked accepted in the first goal turn; the scheduled prompt fired after a user abort; revoked grants: test timed out.
- Test bugs found (not engine behaviour): a thrown tool error comes back as outcome "ran" with isError true; goal continuation type is
  "goal-continuation". Fixed in the test; fail-first is re-run on a scratch copy of the pre-fix tree with the final test bytes.
- Patch installed: host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch (6 files), candidate manifest +t17 (5 new rows, dispatch.js
  patched hash updated). t13 guards LINKED + turn-deadline.js (dispatch.js now imports it).

## 2026-11-27T10:57:46.127Z merge committed, contract green, STOPPED on fseventsd memory
- Known-failure group on the merge tree: 11 pass / 19 fail, the same 19 names (logs/merge-known-failures.log, merge-known-names.txt: new 0, gone 0).
- zigmini scan ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17 --scope tracked (installed ~/.bun/bin/zigmini): exit 0,
  SECURITY_SCAN_SUMMARY didScan true, total 0 (logs/merge-scan-tracked.log).
- Merge committed: e475e13dae250abae38ccb8fb017b120b8aa4410 (parents fec0cc83, eadff372), owen-ever author and committer, no trailers; index held
  only the merge (todo 17 files unstaged/untracked).
- Todo 17 after the patch: units t17+t13+t14+t16 51/0 (logs/units-t17.log); contract agent-goal-wake 10/0 exit 0 (logs/contract-2.log; contract-1 was
  the first post-fix run, 6/4, the 4 were test assertions on isError: executeTool reports a thrown tool error as text with isError false).
- STOP: fseventsd RSS was 16-19 MB in every pre/post check up to 10:3x UTC, then 1,045,696 KiB at the contract-2 pre-check (10:55:53Z) and still
  rising after it (1,180,320 -> 1,215,648 KiB over ~20 s). Cause not confirmed (inferred candidates: the APFS clone of the worktree into the owned
  scratch copy for fail-first, the tracked scan, another task's heavy test slot that held test-1/total-1 the whole time). No process of mine runs.
- ~/.zigmini new entries since the start (listing only, data/ and heavy-slots/ not read): 9 node-compile-cache entries and 1 git-guard/state/pass
  entry (inferred: the installed zigmini CLI's compile cache from the scan, and the git guard of the merge commit). Not deleted.
- Owed on resume: fail-first-final on the scratch copy (pre-fix code, final test bytes), call-path units/contracts (git grep callers), plan QA command
  (agent-tool-engine contract + work-watch unit) on a fresh home scratch copy, tsc, known failures, mutation (fresh seed), manifest re-derive log,
  temp-index scan incl. untracked, evidence H/F/A/mutation/cleanup, DoneClaim, cleanup of the owned temp root.

## 2026-11-27T11:05:39.781Z partial resume (command_seq 277), light work only, then STOP
- fseventsd at the start: about 9 MB, CPU 0.1%. No heavy command, contract, engine build or APFS clone was run in this step.
- Callers: callpath.md (engine callers of the changed functions, fixture callers, the exact unit and contract lists). Found: the bundled copies of the
  goal and schedule code (dist/bundle/chunks) run only in the compiled binary; the npm install uses the patched dist modules.
- Manifest re-derive (applyPatch in memory + sha256, no build): 13 patches, 72 files, original 72/72, patched 72/72, 0 mismatches, 0 unlisted;
  shipped manifest and compat.json equal e475e13d (logs/rederive.log).
- Contract change: the stored-grant case now judges the scheduled prompt first and records it before the goal outcome (the first fail-first run timed
  out on the goal outcome and never read the schedule outcome). tsc exit 0 (logs/tsc-3.log). The four t17 test files were copied into the pre-fix
  scratch copy ($TMPDIR/t17-root/ff-scratch: t17 patch absent, candidate manifest of HEAD), cmp equal.
- Drafts written: H.md, F.md, A.md (pending rows marked), cleanup.md (plan).

## Resume order (only after the orchestrator's second notice that work 255bdded's test:all finished)
Every heavy step: df -k ~ >= 28 GiB right before; ps -axo pid,%cpu,rss,command | grep fseventsd before, every few minutes during, after; stop and
report if RSS > 500 MB or CPU stays near 100%.
1. Fail-first final: contract on $TMPDIR/t17-root/ff-scratch (pre-fix code, final test bytes) -> logs/fail-first-final.log.
2. Post-fix contract once more only if the stored-grant split changed its result (same command as contract-2) -> logs/contract-3.log.
3. Call-path units (callpath.md list) -> logs/units-final.log.
4. Call-path contracts on the candidate engine (callpath.md list) -> logs/contracts-final.log.
5. Policy-gate + registry on the rev-7 build -> logs/rev7-final.log.
6. Plan QA on a fresh home scratch copy: bun test test/contract/agent-tool-engine.contract.test.ts test/unit/work-watch.test.ts -> logs/plan-qa.log.
7. bunx tsc --noEmit -> logs/tsc-final.log.
8. Known-failure group -> logs/known-failures-final.log, compare with the 19 names.
9. Mutation: heavy mutation, bun test test/mutation/agent-isolation-t17.test.ts, fresh seed, 0 survivors -> mutation.md + mutation-runs/.
10. Manifest re-derive again if any patch byte changed; temp-index zigmini scan --scope tracked including untracked files (SECURITY_SCAN_SUMMARY).
11. Evidence H/F/A final, mutation.md, cleanup.md executed, doneclaim.json; qa-index rows.

## 2026-11-27T12:35:21.653Z heavy resume (command_seq 280) done
1 fail-first-final 4/6 (expected). 3 units 395/0. 4 contracts 82/1: the 1 = agent-tool-provider-process line 250 (an extra main-stream Claude SDK send);
  the same assertion fails on the pre-fix scratch copy (provider-prefix 1/0, provider-prefix-x3 0/3) and on the t17 tree (provider-postfix 0/1, probe 1/0,
  provider-postfix-x3 1/2): intermittent and not caused by t17 (cause not confirmed). 5 rev-7 2/0. 6 plan QA 37/0 (home scratch copy; the temp-HOME run is
  invalid). 7 tsc 0. 8 known failures 11/19 same 19. 9 mutation seed 1765235783 23/23. 10 re-derive reused (no patch byte changed since logs/rederive.log).
  11 evidence and doneclaim.json written; cleanup done; temp-index scan after the last write (result in the report).
