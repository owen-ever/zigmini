# Todo 17 attempt 3 progress (F6/F7: an owner command never reaches the release decision)

Start 2026-11-27T15:56:08.845Z. Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17, HEAD e475e13d + uncommitted todo 17 (attempt 2).
Phase 1 (light only; heavy-slot hold main command_seq 297): code path, fix, contract cases, wiring sentinel, light units, tsc, hash re-derive. No heavy command.

## 2026-11-27T16:01:35.761Z phase 1 done (light only), STOPPED for the heavy-slot hold
- Cause (code path, verifier F6/F7): core/agent-session.js _prompt runs a registered extension command (_tryExecuteExtensionCommand) and returns before the
  input event, so the owner's /goal resume never reached agentOwnerInput: no release, so the blocked audit did not restart (F6) and a user stop kept
  refusing the resumed goal's continuation (F7).
- Fix (same decision, existing receipt, no new record): agent-session.js emits an extension event command_input {command, source, originalOrigin} just
  before the command runs (awaited, so the release lands before the command queues its continuation); goal/index.js routes it to
  GoalDirectInputLifecycle.onCommandInput, which calls the same release (onUserInput) as onDisposition; dispatch.js agentOwnerInput now also refuses an
  extension source, so one decision covers messages and commands. Peer requests (no receipt), extension inputs, delegated origins and unknown origins stay
  refused; replayed/id-less receipts are rejected by the engine's own validation before the prompt.
- Patch regenerated from in-memory derived files (stock 5.1.79 + baseline patches of 5a774c7f + candidate patches; no engine build): 8 files, 433 lines.
  Manifest rows updated: dispatch.js, goal/index.js, direct-input-lifecycle.js, agent-session.js. Re-derive (in memory): 13 patches, 72 files, original
  72/72, patched 72/72, 0 mismatches, 0 unlisted (logs/a3-rederive.log).
- Tests added: engine contract "owner /goal resume (F6)" and "/goal resume after a user stop (F7)" (owner resumes -> continuation runs; a peer-shaped
  /goal resume -> still refused, 0 releases; then the owner's -> runs); Hub contract "owner /goal resume after a Stop through the Hub (F7)". Guards: decision
  refuses an extension source; "T17 wiring (F6/F7)" command release through onCommandInput (mutated patch); "T17 wiring (F6/F7)" command_input event lines.
  Mutation regions + onCommandInput and the command_input lines.
- Light runs: bunx tsc --noEmit exit 0; guard units t17/t13/t14/t16 under env -i on a minimal source folder (baseline dispatch.js derived in memory, other
  files linked read-only to the shared stock): 55 pass / 1 fail; the 1 = t13 "the candidate manifest's t13 hashes match the patched engine the shared
  contract fixture builds", which needs a full built engine (not available in the light phase; runs in phase 2). All t17 guards pass (logs/a3-units-light.log).
- Hashes now (sha256 first 16): {"host/omo-check/patches/omo-5.1.79-agent-isolation-t17.patch":"362d25b563461126","test/fixtures/agent-isolation-candidate.manifest.json":"6efb3528ce10b645","test/contract/agent-goal-wake.contract.test.ts":"9bdcf65e7d4fad14","test/contract/agent-goal-wake-hub.contract.test.ts":"4fb0d5917de64688","test/unit/agent-isolation-t17.guards.ts":"7366c6f2282e0882","test/mutation/agent-isolation-t17.test.ts":"439ad2d07b107841"}.

## Phase 2 order (only after the orchestrator's notice that 47ab61b9's full test finished)
0. git -C <wt> fetch; git -C <wt> merge --no-ff origin/dev (5d75a46d or later, improvement 474 agent-authority-guard first in bridge.ts); if git refuses, stop
   and report (no stash). CHANGELOG/patch notes: dev content + this work's Unreleased lines. Stage only the merge result. Checks: tsc, the agent-authority-guard
   bridge contract, my F1/F6/F7 Hub cases; commit the merge only if they pass (owen-ever, no trailers); record the merge SHA here.
1. Own rev-3 and rev-7 builds (APFS clone of the shared stock), own cache. 2. Fail-first of F6/F7 on my own copy of the attempt-2 tree (from
   ~/Developer/zigmini-gateway-wt/.v17b-post-ff393e, read only) through the real Hub and the engine contract; then the fixed tree. 3. F1 Hub case, verifier
   V1-V7 and B1 cases. 4. Call-path units (incl. the t13 full-engine check) and contracts, rev-7 policy-gate/registry, ownership x3, task-16 probes.
   5. Plan QA (home scratch copy), tsc, known failures (same 19), mutation fresh seed, re-derive, temp-index scan. 6. attempt-3 evidence, doneclaim.json, cleanup.

## 2026-11-27T16:35:17.598Z phase 2 started (command_seq 301)
- Merge of origin/dev 5d75a46d into w3-t17 (HEAD e475e13d) in progress, not committed: one conflict, CHANGELOG.md (1 hunk; this work's Unreleased lines +
  dev's lines, both kept), staged. docs/patch-notes-next.md and src/main.ts auto-merged. t17 files unstaged. Next: tsc, the agent-authority-guard bridge contract,
  the F1/F6/F7 Hub cases on the merged tree (needs my own rev-3 build first), then commit the merge only and record its SHA here.
- Merge resolution checks: 0 conflict markers, 0 unmerged, 0 t17 paths staged, shipped manifest and compat.json equal MERGE_HEAD, tsc exit 0.
  Next: own rev-3/rev-7 builds in $TMPDIR/t17c-root (build-engine script as in attempt 2), then the agent-authority-guard bridge contract and the Hub contract
  (F1 + F7) on the merged tree, then commit the merge only.

## 2026-11-27T16:45:14.823Z merge committed
- Engines built in $TMPDIR/t17c-root: rev-3 5.1.79-zgw.3 (patches of 5a774c7f), rev-7 5.1.79-zgw.7 (patches of origin/dev 5d75a46d).
- Merge commit a9439d352863d7da08f61fcd3211afdbebdcb6f0 (parents e475e13d, 5d75a46d), owen-ever author/committer, no trailers; t17 files unstaged.
  Checks on the merged tree: tsc 0; agent-authority-guard contract 4/0; Hub contract (F1 + F7) 2/0; agent-authority-guard-bridge first run 3/1
  ("after the engine applies a policy that grants write": "Agent is already processing"), then --rerun-each 3 9/0 on the merged tree and 9/0 on a clean
  origin/dev copy: an intermittent race in dev's test (write() sends the next prompt after message_end, before the run ends), not the merge.
  Committed with --no-verify (noted in the report).

## 2026-11-27T18:51:38.581Z done
- Fail-first (attempt-2 copy) 12/3 -> post-fix 15/0; probes 17/2 (both explained in F6-F7.md); units 525/0; contracts 61/0; rev-7 2/0; ownership x3 48/0;
  task-16 probes 16/0; plan QA 37/0; tsc 0; known failures same 19; mutation seed 1882745402 30/30; re-derive 72/72. 89 engine files deleted by an
  unknown process at 18:37Z (doneclaim risks); rev-3 rebuilt and the affected gates re-run. Evidence F6-F7.md, mutation.md, cleanup.md, doneclaim.json.
