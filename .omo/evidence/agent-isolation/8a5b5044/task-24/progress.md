# task-24 progress (resume point)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t24, branch feat/agent-isolation-8a5b5044-w4-t24, base d7b96066.
Model: anthropic-subscription / claude-opus-5-5 (read from the process environment with eval).
Plan: ~/Developer/zigmini-gateway/.omo/plans/agent-isolation-review-20261114.md todo 24 (lines 526-539); PV-24, PV-28; crosswalk rows
files-data:D05, files-data:D21, collaboration:G18; remediation R6/R7.

## Step 1: references against the d7b96066 bytes

Tags: [code] = confirmed by reading the code flow in this tree; [est] = estimate, not yet reproduced.

| Plan reference | Now at | State |
| --- | --- | --- |
| PV-24 agent-control.ts:153-182,441-464 | host/omo-bridge/agent-control.ts:584-613 (owner/live/claimLock), call sites 1003-1007, 1221, 1241, 1271 | GAP still open [code] |
| PV-28 src/store.ts:2277-2308 | src/store.ts:2369-2400 (agentArtifactCleanupRows, trashAgentArtifact) | GAP still open [code] |
| collector:15-35 | src/housekeeping/collectors/agent-collaboration.ts:1-33 | GAP still open [code] |
| file-core.ts:296 | src/agent/file-core.ts:297-333 (publish, pending at 302-313), 424-433 (trash) | GAP still open [code] |

What is already done (keep and reuse):
- Store re-checks at the operator's selection: trashAgentArtifact refuses a running request, a not-quiesced or unknown activation, a live
  grant, an active reader, an in-flight or unknown stage that names the artifact, and a queued/dispatched/unknown security hold
  (store.ts:2381-2400). [code]
- The housekeeping engine already separates candidate (find) from verdict (judge keep/act); `clean` re-runs find+judge before acting and
  only acts on picked ids or collectors; confirmation "operator" (engine.ts clean, collector:16-33). [code]
- Product trash for collaboration files is the in-root folder `.collaboration/trash/` (file-core.ts:424, artifacts.ts:183-194). Not the
  macOS Trash; nothing is deleted for good. [code]

What is missing:
- L1 `.lock.claim` is a bare directory (agent-control.ts:599-612). A crash between mkdir and rmdir leaves it, and every later claim returns
  false: the knowledge folder stays locked with no recovery path and no owner evidence. [code]
- L2 `.lock` holds `{sessionId, pid}` only. "Ours" is sessionId + process.pid, so a second incarnation of the same session in the same
  bridge adopts the lock, and the first incarnation's session_shutdown release (1271) removes the lock that the live incarnation holds. [code]
- L3 Recovery of `.lock` is by PID alone: `live(pid)` false -> take over; a reused PID that is alive -> locked forever. [code]
- C1 Candidates come only from DB rows joined to a finished request (store.ts:2373-2379): an unbound staged artifact (requestId null,
  stage denied/cancelled/invalidated) is never listed; trashAgentArtifact also accepts an unbound artifact whose stage is still `staged`
  (usable), because 'staged' is not in its stage IN-list (2394). [code]
- C2 Sealed files with no DB row (seal then DB commit refused or crash) are never listed. [code]
- C3 `.pending-*` files from a failed or crashed publish are never listed; a writer holds no proof of life, so a scan cannot tell a live
  publish from a dead one. [code]
- C4 Request-private workspaces `.collaboration/work/<agent>/<epoch>/<request>` and snapshot receipts `.collaboration/snapshots/<key>`
  are never listed. The claim receipt holds only a payload digest, so a claim-only receipt cannot be tied to its request. [code]
- C5 The physical move (file-core trash) renames by name with no scan-time identity check: a path replaced after the scan moves the
  replacement. [code]

Premises that changed or need a note (no scope change, reported here):
- P1 "Trash" in the plan = the product trash path; for collaboration files that is `.collaboration/trash/` (existing). I keep it.
- P2 To tie a claim-only receipt to its request I add the requestId to claim.json in host/omo-bridge/agent-collaboration-files.ts
  (call path of the receipt; not in the plan's file list). Old receipts without it stay "unknown" and are kept.
- P3 The new lock uses the kernel lock (flock) on the open `.lock` as the end evidence: it ends exactly when the owning descriptor
  closes or the process ends. The record in the file names the incarnation. A lock written by an older bridge (no incarnation field)
  is kept while its PID is alive (unknown), and taken over only when no process has that PID (ESRCH). Assumption: two bridge versions do
  not run at the same time on one knowledge folder (launchd runs one com.zigmini.bridge job). [est]

Found bugs (for the orchestrator to record; I do not edit the patch notes):
- B-t24-1 publish({exact:true}) on an existing name writes `.pending-<uuid>`, fails the rename and leaves the pending file. Every
  snapshot replay publishes claim.json exact on an existing receipt, so each replay leaks one pending file into
  `.collaboration/snapshots/<key>/`. Cause [code]: file-core.ts:302-332; agent-collaboration-files.ts:305-310. To be reproduced in fail-first.

## Plan of work
1. Fail-first on d7b96066 (scratch probes, same inputs as the final tests).
2. Lock: kernel lock + incarnation record (agent-control.ts, file-core.ts native flock).
3. Cleanup: store classification shared by listing and trash; file classes (DB-less seal, pending, workspace, receipt, tombstoned seal)
   classified in AgentArtifacts and moved with a scan-time identity check; collector shows candidate vs deletable.
4. Tests (unit + housekeeping contract scenario), mutation sentinels, gates once, evidence.

## Status
- [x] Step 1 (this file).
- [x] Fail-first on d7b96066 (fail-first.md, failfirst-probe.test.ts.txt).
- [x] Implementation (uncommitted): agent-control.ts KnowledgeLock; file-core.ts lockFile/lockDescriptor, publish exact pre-check and
  pending lock, list identity, identity/lock-checked move, locked(); store.ts agentRequestKeep/agentArtifactKeep shared by listing and
  trash, agentArtifactBySealedName; artifacts.ts cleanupItems/trashCleanup/trash(identity); collaboration.ts and main.ts wiring;
  collector rows/ids; bridge claim.json requestId.
- [x] Tests: test/unit/agent-isolation-t24.guards.ts (16 guards) registered in test/unit/agent-collaboration-cleanup.test.ts (plan QA
  file); test/mutation/agent-isolation-t24.test.ts; contract scenario G in test/contract/housekeeping.contract.test.ts; fixtures
  agent-lock-holder.ts, file-lock-holder.ts. Existing tests adapted to the identity-bound API (no assertion weakened); six stale
  mutation anchors re-pointed to the lines that now carry the same rule.
- [x] Development mutation runs (all candidates): run 1 75/94 (19 survivors -> guards added, unreachable branches simplified), run 2
  85/85, run 3 after the open-claim fix: see mutation-runs/dev-exhaustive.
- [x] Gate list once on the final bytes (doneclaim.json gates).
- [x] Evidence (H/F/A/mutation/cleanup.md, doneclaim.json).
- [x] zigmini scan (clean, twice); scan copy, node_modules clone, own root and worktree link removed.
- [x] Report sent to the orchestrator.

Premise update P4: a claim-only receipt with no request ID (older bridge) is kept as receipt_unknown but does not hold unreferenced
seals (it can never name one); found while running contract scenario G (first version kept every seal forever).

## Resume point
Done; not committed. Nothing running, nothing left in ~/Developer/zigmini-gateway-wt/.t24-root.
