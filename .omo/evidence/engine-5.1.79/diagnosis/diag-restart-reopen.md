# diag-restart-reopen: five restart/reopen contract failures under the OMO 5.1.79 pin

Trees: WT = ~/Developer/zigmini-gateway-wt/engine-5179-383c012a (5.1.79 pin), BASE = WT-base (origin/dev, 5.1.51 pin),
SCRATCH = $T/scratch/diag-restart-reopen (APFS clone of WT taken at the start of this node), $T = $TMPDIR/zgw-engine-383c012a.
Logs: $T/scratch/diag-restart-reopen-logs/ (wt-*.log, base-*.log, diag-*.log, fix-*.log).
E79 = $T/omo/5.1.79-zgw/node_modules/@code-yeongyu/senpi/dist, E51 = $T/omo/5.1.51-zgw.8/node_modules/@code-yeongyu/senpi/dist.
Every run used the single-file command from the brief (clean env, heavy slot, contract-engine cache 5.1.79-6e34c7be860efb93 / the BASE cache).

## Result in one paragraph

One upstream contract change causes all five failures: senpi#6190, changelog rows C29 and C38 (with C08/C18 nearby). In 5.1.79 an RPC host records
**every open retained session** in `handover-parked/`, stamped with its own process as `residentWriter`. Any **later host on the same endpoint
(after a handoff, a SIGTERM stop, or a crash) reopens those sessions by itself at startup, with no client connection** (E79 docs/rpc.md:3414-3433).
In 5.1.51 the record only held handoff parks, it was deleted after the successor reopened the session, and a crash/stop restart reopened nothing; the gateway's
own `open_session` was the only open (E51 modes/rpc/host-handover-reopen.js:90-96). The gateway code, one engine-patch behavior (bug 151 question
capability) and four tests all assume the 5.1.51 behavior. Two test failures are harness predicates. A fix for one of them is proven (reopened-question,
pass line below). Three failures are real gateway regressions: a required question is lost after a restart, agent stale state is wrong after a restart,
and maintenance release is refused after a native restart. Fixing them needs an **operator decision** between two designs (see "Operator decision").
I did not choose for the operator, so I propose no gateway-code or engine-patch fix.

## Operator decision (blocks 3 of 5 tests, and decides the final form of the other 2)

Upstream 5.1.79 restores retained sessions after every host restart (senpi#6190, documented as intended in E79 docs/rpc.md:3414-3440). The gateway must pick one:

- **A. Adopt the upstream restore.** Adapt the gateway to host-restored sessions:
  1. src/hub.ts:4010-4019: an `attached: true` open can now be a cold reload of the current definition file, so it must not mean "never reloaded".
  2. src/maintenance.ts:184-191: a restored session holds a new routing handle that has no gateway owner yet.
  3. Questions: a required question resumed into a connection-less restored session is asked before the gateway attaches, and its answer path does not work (below). This needs an engine change in the rpc-port bug-151 hunk (E79 modes/rpc/connection-handler.js:469) or in how resumed questions are delivered to a later attachment.
  4. src/cli/rotate-main.ts:309-328 `parkedMainSessions()` now also counts the live main's resident record (GUESS: not exercised by these tests).
  5. Tests: the two predicate fixes in the diff, and a rewrite of reopened-rotation test 1.
- **B. Keep the 5.1.51 contract.** Add a gateway engine-patch hunk (rpc-port) that stops recording resident sessions and stops the startup restore after a stop or crash, keeping only the handoff park/reopen.
  The gateway code and these tests then stay as they are. This adds a new behavior override against an upstream feature, and the 5.1.79 handoff code (C38: a mid-turn retained session reopened by the successor) shares the same record. The size of B is therefore unverified (GUESS: moderate).

The changelog review already rated C29 "H: gateway recovery assumed retained sessions are gone after restart" (changelog-review.md, Check 1).
The project rule for OMO verification also requires reporting the cause, impact and scope and getting confirmation before changing gateway code or tests.

## Per test

### 1. test/contract/reopened-question.contract.test.ts
- 5.1.79 (WT): FAIL, "successor reopened the parked session did not complete within 60000ms" (wt-reopened-question.log). 5.1.51 (BASE): PASS 12523 ms (base-reopened-question.log).
- Class: **(d)**. Upstream changed the record lifecycle on purpose, the test's wait predicate is bound to the old lifecycle, and the gateway requirement (bug 151: the reopened session asks one structured `question`) is still met.
- Code flow (CONFIRMED by code and by run):
  - E51 host-handover-reopen.js:90-96: after `open(entry)` the successor calls `clearHandoverParkedSession`, so the record file is deleted.
  - E79 host-handover-reopen.js:139-145: after `open(entry)` it calls `clearInheritedParkedSession`, and E79 host-handover-parked.js:114 keeps the file when the reopen re-recorded it for this host.
  - The reopen goes through E79 session-router-open.js:204 `syncRetainedRecord` and session-router-residency.js:38/56, which rewrite the entry with `residentWriter` = the successor process.
  - The test helper `parkedRecordsCleared` waits for "no .json in handover-parked", which never happens in 5.1.79.
  - Probe (CONFIRMED, diag-reopened-question.log, scratch run without the fix): at the timeout the only record is `main.jsonl`, `writerPid` alive=true, parkedBy = the successor instance.
- Fix (in the diff): a record counts as "still waiting for the successor" only while no live process holds it, that is, it has no `residentWriter` or its pid is gone.
  This removes the cause, because the helper now tests the property the comment always described ("the successor has reopened every parked session"), in a form that is true for both engines (5.1.51 deletes the file, 5.1.79 stamps it).
  The behavioral assertions (one structured `question`, no "Anything else? (optional)") are unchanged.
  The fix only fits decision A. Under B the old predicate works again.
- Scratch before (no fix, diagnostic logging only): FAIL, diag-reopened-question.log: `error: successor reopened the parked session did not complete within 60000ms`.
- Scratch after (fix-reopened-question.log):
  `(pass) a session the new engine host reopened without a connection asks one structured question, like a fresh session [10162.95ms]` / `1 pass` / `0 fail`.

### 2. test/contract/reopened-rotation.contract.test.ts (2 tests)
- 5.1.79 (WT): both FAIL (wt-reopened-rotation.log). Test 1: "slot a reopen refused while slot b holds main did not complete within 60000ms". Test 2: "successor reopened the parked session did not complete within 60000ms".
- 5.1.51 (BASE): both PASS, 9996 ms and 6218 ms (base-reopened-rotation.log).
- Test 2 ("…gone after its owner's one close_session"): class **(d)**, the same cause and code flow as test 1 above. Probe (diag-reopened-rotation.log): at the timeout the only record is `main.jsonl`, stamped with a live writer.
  The same predicate fix is in the diff. Scratch before (no fix): FAIL (diag-reopened-rotation.log). Scratch after (fix-reopened-rotation.log; the bun test finished, while the queue script's status line was cut off when the parent stopped it):
  `(pass) a session the successor reopened with no connection is gone after its owner's one close_session [7069.85ms]`.
- Test 1 ("main rotates after a stale parked record…"): class **(d) with an open decision**. The test reproduces the 2026-10-20 production incident through its 5.1.51 failure mode: the new slot-a host must log `successor reopen parked session … failed: … held` while slot b holds main.
  In 5.1.79 that attempt never happens. Probe (CONFIRMED, diag-reopened-rotation.log):
  - At the timeout, slot a's new host lists no sessions (`DIAG_NEXTA_SESSIONS []`) and slot b lists `zgw-main.jsonl`.
  - Only one handover-parked directory exists, and it holds main stamped with a live `residentWriter`.
  - The 5.1.79 reopen watch skips any entry whose writer is alive (E79 host-handover-reopen.js:117; docs/rpc.md:3419-3423 "a host never reopens an entry whose holding process is still alive"), so no refusal is ever logged.
  - GUESS: slot b's resident record overwrote slot a's stale park in a shared daemon directory. The single directory is CONFIRMED, the sharing is inferred.
  So upstream now prevents the incident by design, and the test's intermediate "held" log cannot occur. The gateway requirement (main rotates, no phantom attachment, no `session_retirement_unconfirmed`) has to be re-expressed without that log.
  The right new observable depends on decision A/B, so this test is left unfixed. Scratch before: FAIL (diag-reopened-rotation.log). With the diff it still FAILs at the same wait, as expected (fix-reopened-rotation.log: `(fail) main rotates after a stale parked record … [67143.33ms]`).

### 3. test/contract/required-question-restart.contract.test.ts (2 tests)
- 5.1.79 (WT): both FAIL (wt-required-question-restart.log): SIGKILL test `BUG32_RESTART {"restart":3,"pending":[]}`, and SIGTERM test `BUG69_RESTART {"restart":1,"pending":[]}`.
  The full-run log failed differently ("timeout waiting for resumed question cancelled"), so the failure point varies by timing.
- 5.1.51 (BASE): both PASS, 89024 ms and 57663 ms (base-required-question-restart.log).
- Class: **(b)**. An upstream contract change broke a gateway requirement: bugs 32/69, a required question stays live through every restart as one structured, answerable question. Not a port defect: the rpc-port port of bug 69 (`interruptForHostStop` before `abortForHostShutdownWithin`, E79 modes/rpc/session-router-close.js:11-20, 252-253) is in place.
- Code flow (CONFIRMED by code and by the probe run diag-rqr.log, scratch without fix):
  1. After each native restart, the new host reopens every retained session itself (E79 multi-session-host.js:129-130 `reopenHandoverParkedSessions` → `router.reopenParked`; session-router-open.js:72).
     The probe shows `session_opened` for zgw-rr1/rr2/rr3 **before** the test's own `open_session`, and the test's open then returns `attached: true` (`OPEN rr2 {"s":"rpc-1","attached":true,…}`).
  2. That open fires `session_start` with a resume reason, and ask-user resumes the dangling question at once (E79 core/extensions/builtin/ask-user/resume.js:150-169), with no gateway connection attached.
  3. The question goes through the bug-151 branch, E79 connection-handler.js:469-471 → `sessionAdvertises` (session-router-open.js:11-25). With no attached and no registered connection it falls back to `degradeQuestion` (connection-question-bridge.js:181-199, select dialogs). When a connection is registered, it is asked on the bridge before the gateway attaches.
     Observed effects:
     - (a) The cancelled question's `cancelled: true` response, sent to the frame the attaching client received, is never settled (`timeout waiting for resumed question cancelled; saw: session_lifecycle,session_opened`). The question only resolves `cancelled` at the next host stop.
     - (b) In the SIGTERM loop the host-restored session's question is settled at the stop, and after the next restart it is not asked again (`OPEN rr4 {"attached":true,"pending":[]}`, `BUG69_RESTART {"restart":2,"pending":[]}`).
  4. In 5.1.51 nothing reopened the session before the client did, so the resume always ran inside the gateway's own open, with the capable connection attached.
  - GUESS: why the restored question's answer path and bug-69 marker fail exactly (per-connection UI routing of a question asked before the attach, and `interruptRequiredQuestionsForHostShutdown` on a resumed registration). The probe shows the effect, not the line.
- Fix: none proposed, so no rerun (NOT RERUN). It depends on the operator decision. Under A, the engine-patch change belongs to **omo-5.1.79-rpc-port.patch** (bug 151/32/69 hunks: connection-handler.js question branch and ask-user resume/interrupt), plus gateway recovery. Under B, the new rpc-port hunk removes step 1.
- Scratch before: FAIL (diag-rqr.log). After: NOT RERUN (no fix).

### 4. test/contract/agent-session-resume.contract.test.ts
- 5.1.79 (WT): FAIL at line 95. The body-only case expects `{stale:false, appliedSha:definitionSha}` and gets `appliedSha:null, stale:true, staleReason:"unknown"` (wt-agent-session-resume.log). 5.1.51 (BASE): PASS 11894 ms (base-agent-session-resume.log).
- Class: **(b)**. Gateway code must adapt to the upstream restore, or decision B.
- Code flow (CONFIRMED by code and by run):
  - After the test's SIGKILL, the new host restores the agent sessions itself (same mechanism as test 3), reloading the extension from the current definition B.
  - The gateway's `open_session` then gets `attached: true`.
  - src/hub.ts:4016-4018 treats `attached === true` as "a retained native session never reloads its creation controls". Since the previous `agent.applied` sha (A) differs from the reported `appliedSha` (B), it emits `{sha:null, mixed:true}`, and src/agent/api.ts:106-112 shows `appliedSha:null, staleReason:"unknown"`.
  - In 5.1.51 the open was a cold resume (`attached` absent, `resumed` true), so hub.ts:4019-4034 recorded sha B.
  - The model and thinking cases still pass, because they expect stale anyway (REAL_AGENT_RESUME lines).
- Fix: none proposed (operator decision). Under A, hub.ts needs a way to tell "attached to a session that stayed live in this engine process" from "attached to a session the host restored after a restart".
- Scratch before/after: NOT RERUN (the WT run is the before evidence).

### 5. test/contract/maintenance-native.contract.test.ts
- 5.1.79 (WT): FAIL with `open_session: maintenance_held` (wt-maintenance-native.log). 5.1.51 (BASE): PASS 9074 ms (base-maintenance-native.log).
- Class: **(b)**. The shown error is a masking cleanup error, not the cause.
- Code flow (CONFIRMED by the scratch probe diag-mn.log, which logs the primary error before `finally`):
  - The primary failure is at test line 72: `release` → `Error: native_owner_unverified`. Health afterwards: `maintenanceHeld:true`, `runtime.slots[0].sessions:1`.
  - After the fenced native restart, the new host restored main by itself under a new routing handle. src/maintenance.ts:184-191 (`nativeMaintenanceBlocker`) finds an interactive session whose handle is not in the gateway's owner map, because the hub dropped its handles on disconnect (hub.ts:1497-1499) and does not reopen during maintenance (hub.ts:1521-1532). It returns `native_owner_unverified`, so the release is refused and the lease stays `mutating`.
  - The test's `finally` then runs `cleanupInbox` → harness `stop()` (test/contract/harness.ts:285-298) → `open_session`, which the bridge refuses while maintenance is held (host/omo-bridge/maintenance.ts:31-38, bridge.ts:514-522). That `maintenance_held` replaces the original error.
  - In 5.1.51 `list_sessions` after the restart was empty, so the loop had no rows and the release passed.
- Fix: none proposed (operator decision). Under A, the maintenance blocker must accept or adopt a host-restored main/agent session (by path and context) before release. Under B the restore does not happen.
- Scratch before: FAIL (diag-mn.log). After: NOT RERUN (no fix).

## Not port defects, not harness binding (checked)
- No hard-coded 5.1.51 path, installed engine source, or old hash is involved. Every 5.1.79 run used the contract cache `5.1.79-6e34c7be860efb93/omo/5.1.79-zgw`, and the bridge log shows that binary.
- The patched and stock 5.1.79 trees share the reopen/record code. The gateway patch hunks in session-router-open.js (`releaseUnowned`, line 200), session-router-close.js (bug 69) and connection-handler.js (bug 151) are present as the port notes describe. The divergence is upstream code, not a lost hunk.

## Proposed diff
$T/lab/p2/diag-restart-reopen.diff: the wait-predicate change for reopened-question and reopened-rotation (helpers only, assertions unchanged). It applies only under decision A.
- reopened-question: proven (pass line above).
- reopened-rotation test 2: proven (pass line above).
- reopened-rotation test 1: still fails with this diff by design (see above).
The scratch copy also shows other files differing from WT (src/hub.ts and two contract tests). Those are later edits by other nodes in WT after the clone and are not part of this proposal.

## Cleanup
Scratch tree and logs are left in place for the parent ($T/scratch/diag-restart-reopen, $T/scratch/diag-restart-reopen-logs). `ps` shows no process of this node, and no monitors or background sessions remain.
