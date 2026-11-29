# Todo 17 verify attempt 2: progress and resume point

Verifier: independent adversarial verifier (Claude Opus 5.5). Tree under test: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t17,
HEAD e475e13d + uncommitted todo 17 attempt 2 (patch sha256 39e160ba..., candidate manifest d1258399..., equal to attempt-2/doneclaim.json).
Nothing in the worktree is written except this folder and verify-attempt-2.json.

## Setup (done)
- Own root $TMPDIR/v17b-root: revision-3 build (5a774c7f patches, manifest 4bd5aba1...) and revision-7 build (this tree, a08207ad...) in ONE
  ZGW_CONTRACT_ENGINE_CACHE (both revisions, so harness contracts find rev 7). Shared engine folder hashed before: 002aa45f..., 63344 files.
- Home scratch copies ~/Developer/zigmini-gateway-wt/.v17b-post-<id> (byte copy of the worktree) and .v17b-pre-<id> (fail-first: attempt-1 logic).
- PRE = attempt 1 rebuilt from the attempt-2 patch (agent-session.js and runner.js sections and agentOwnerInput removed, attempt-1
  direct-input-lifecycle hunk restored): patch sha256 2d9a2150... and candidate manifest sha256 4a74e520..., both byte-equal to the attempt-1
  digests recorded in doneclaim.json / verify-attempt-1. Proves attempt 2 changed only those pieces.
- POST manifest re-derive: 13 patches, 72 files, original 72/72, patched 72/72, 0 unlisted.

## Heavy runs done before the safe point (all foreground heavy.sh; df >= 119 GiB; fseventsd RSS 3.6-9.3 MB, CPU <= 38%, logs/fsev-manual.txt)
1. PRE (fail-first, attempt-1 logic) logs/pre-run1.log: agent-goal-wake 9/2 (owner and peer input; stopped schedule) and agent-goal-wake-hub 0/1
   (release after peer 1). My engine probe: V1 V2 V2b V3 V5 V6 V7 pass (attempt-1 fixes); E1 fail (the peer prompt released the stop, the
   job due while stopped was delivered); E3 fail (any input released); E4 fail (see below). My Hub probe: own setup error (session lookup
   before B had a session), rerun as 2.
2. PRE my Hub probe logs/pre-hub.log: H1 peer collaboration prompt (receipt null) wrote agent-wake-release, after-peer prompt delivered; H2 counts
   1,1,1; H3 the Hub sends "/goal resume" with receipt human, no release, the goal continuation refused agent_wake_stopped_by_user.
3. POST logs/post.log, 21/2: executor agent-goal-wake 11/0 (owner/peer/owner 1,2,1 of 3) and agent-goal-wake-hub 1/0; my V1-V7 pass; E1 pass
   (peer 0, delegated 0, replayed or id-less receipt rejected by the engine, /goal resume 0, "." 0, job due while stopped refused, queued peer
   steer 0, queued owner follow_up 1, then the job delivered); E3 pass (raw unauthenticated socket client with a forged human receipt released 1;
   the agent's own shell: socket listed, no reply, 0 releases, agent dir and secrets Operation not permitted); E4 FAIL (same as PRE); my Hub probe
   H1 pass (peer receipt null, release 0, after-peer prompt refused, owner receipt human released, owner prompt delivered), then timed out in H2
   from my own probe bug (request picked by list position, the store lists newest first; fixed in v17b-hub.contract.test.ts.txt, not yet rerun).
4. tsc on POST exit 0 (light, not a heavy slot).

## Findings so far
- F1 (attempt-1 finding): fixed on the real Hub path (H1 POST, executor Hub contract), fail-first reproduced (PRE).
- NEW (todo-17 defect, medium): after the owner's /goal resume of a goal the agent blocked, the blocked audit does not restart: the agent's next
  goal turn re-blocks at once (E4 PRE and POST: 4 audit entries, 0 releases, accepted in the first goal turn after resume). The engine runs the
  extension command before any input event (agent-session.js prompt: _tryExecuteExtensionCommand returns before emitInput), so neither attempt
  sees it; agentGoalBlockedTurns breaks only at a release, another goal or another blocker, not when the goal became active again.
- Point 3: an owner's /goal resume after a Stop does not release the stop (H3, E1): the goal shows active while its continuation is refused until
  the owner's next ordinary message. Same root as the finding above.
- Receipt trust: peers, extensions, scheduled prompts, delegated receipts, replayed/mismatched receipts and the agent's own shell cannot make an
  input count as human; an unauthenticated same-user client of the host socket can (pre-existing: the host accepts unauthenticated clients).

## Safe point (orchestrator main command_seq 297, about 00:4x KST): no new heavy command until the second notice that work 47ab61b9's full test
## finished. Scratch trees .v17b-post-<id>, .v17b-pre-<id> and $TMPDIR/v17b-root are kept for the resume.

## Resume order (after the second notice; every step: df -k ~ >= 28 GiB, fseventsd before/during/after, foreground heavy.sh)
1. My fixed Hub probe (v17b-hub.contract.test.ts) on POST, then on PRE (H2 owner -> peer -> owner counts, H3 /goal resume after a Stop).
2. Call-path units on POST (27 files: the executor's 20 + engine-compaction-preservation (compaction pin), engine-5148-compaction,
   engine-5179-account-hold-recheck, engine-5179-resume-release-barrier, engine-5179-settle-order, engine-request-rules, compaction-original-input).
3. Call-path contracts on POST (18 files incl. agent-goal-wake-hub and harness-cleanup); provider-process: record whether it matches the pre-t17
   pattern (extra main-stream SDK send at :250/:255) only.
4. Rev-7 policy-gate + registry (AGENT_SRC = rev-7 build).
5. Plan QA on the home scratch copy: bun test test/contract/agent-tool-engine.contract.test.ts test/unit/work-watch.test.ts.
6. Regressions: ownership contract x3 (separate runs) + task-16 round-5 probes (agent-thread-verify5 + t16z-hub).
7. Known-failure group (6 files), compare with the 19 names.
8. Mutation, fresh seed (heavy mutation): 0 survivors, sentinels >= 20%, at least one wiring mutant killed.
9. Evidence: verify-attempt-2.json, task-17-manual-qa.md, logs; shared folder hash after; cleanup; temp-index zigmini scan --scope tracked incl.
   untracked (total 0).

## Kept for a possible attempt-3 verification (orchestrator order; do not delete yet)
- ~/Developer/zigmini-gateway-wt/.v17b-post-ff393e (POST scratch copy of the attempt-2 worktree + my probes)
- ~/Developer/zigmini-gateway-wt/.v17b-pre-ff393e (PRE: attempt 1 rebuilt byte-exact, patch 2d9a2150..., manifest 4a74e520...)
- $TMPDIR/v17b-root (zgw-contract-engine: revision 3 5.1.79-4bd5aba13b689e01 and revision 7 5.1.79-a08207ad32a97e5e in one cache; read-post clone;
  scripts incl. the fixed Hub probe; logs; shared-files-before.txt for the after-hash). An attempt-3 tree needs a fresh POST copy (the worktree will change).

## 2026-11-27 verdict written (light work only, hold still applies): verify-attempt-2.json needs-fix (F6 /goal resume and the blocked audit,
## F7 same root after a Stop); the gates listed there as not run were not run because of the 47ab61b9 hold.
