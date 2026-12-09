# Todo 18 progress (Stop, cancel and rotation bound to real evidence that owned execution stopped)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w3-t18, branch feat/agent-isolation-8a5b5044-w3-t18 from 4375088c (todo 17).
Model: claude-opus-5-5. Disk at start 112 GiB free. fseventsd RSS about 10 MB at start.
Owned scratch root: ~/Developer/zigmini-gateway-wt/.t18-root (OWNER marker inside): engine builds (rev 3, rev 7), read clone, logs, scripts.
Shared engine folder digest (find + stat size, sha256 first 16) before: fe02032d9c0e04aa, 63344 files.

## Step 3: origin/dev 54101fd7 merge (no-commit, in progress)
- One conflict: CHANGELOG.md (1 hunk: this work's two Unreleased lines + dev's three lines, both kept). docs/patch-notes-next.md, src/main.ts, web/app.js
  auto-merged. src/work.ts, src/work-watch.ts, src/store.ts and agent-control.ts came from dev without conflict.
- Shipped manifests and compat.json equal MERGE_HEAD. 0 conflict markers. `git diff --check --cached` reports trailing spaces only in dev's own
  evidence files (.omo/evidence/remove-443-3b5c9e8f/*.raw.txt), unchanged from dev.
- Real-Trash grep in test/: only dev's no-real-trash, housekeeping-trash, agent-collaboration-web-qa (0 in this work's files).
- tsc exit 0 (logs/merge-tsc.log). Units (12 files) 319/0 (logs/merge-units.log).
- Engines built in the owned root: rev 3 5.1.79-zgw.3 (patches of 5a774c7f), rev 7 5.1.79-zgw.7 (this tree's shipped manifest).
- merge-contracts run 1 (9 files): 45/2; the 2 failures were the missing rev-7 engine (omo_under_test_missing). Rerun after the rev-7 build:
  work-card-models + session-waiting-human-background 3/0 (logs/merge-contracts-rev7.log). Known-failure group 11 pass / 19 fail, the same 19 names (new 0, gone 0).

## Todo 18 design (decided from the code read; engine facts are from the rev-3 + t02..t17 read clone)
- Engine facts: `abort` stops only the turn. `interrupt { background: "stop" }` (session-control-actions-data.js) already stops the background
  jobs the interrupted turn started and answers `{ stopped, failed }` per job (run-background-jobs.js), but only bash backgrounds register, only
  inside a turn, and an idle session answers `interrupted: false` with nothing stopped. Monitors, detached eval cells, child tasks and the
  gateway's browser tabs are not stopped by any Stop. The lifecycle snapshot (`session_lifecycle` event, get_state `lifecycle`) names live
  children and background sources.
- Gateway facts: work-watch judge() closes an accepted cancel as `cancel_stopped` after settleMs with children 0 (elapsed time; background,
  eval cells and monitors not looked at). work.ts sends `abort` and records cleanupConfirmed false. store.recordWorkUpdate lets a later
  `completed` report on the cancel command replace `cancelled`. Hub.interrupt returns at `!rt.running` (verifier F2 race).
  agent-control session_shutdown does `void aside?.shutdown(...)` (not awaited).
- Engine t18 (candidate only): `interrupt { background: "session" }` = a user Stop of the whole session: stop the running turn (if any), then
  every owned execution with one receipt each; an idle session also gets session_abort (wakes hold as after a turn Stop). Owned-execution
  sources register per session in a registry on globalThis (Symbol.for("senpi.ownedExecution"), defined in run-background-jobs.js):
  terminal (sessions and watches; a managed session only its current owner's handles), eval (detached cells; an abandoned blocked worker is
  failed), task (child tasks via the task manager's cancelTask; cancel_pending/not_found is failed), browser (gateway agent-control).
- Gateway: work cancel interrupt sends the session Stop, records the receipt as an observation `owned-stop:<command id>`, then reads
  get_state; the watcher needs (a) for interrupt mode a receipt with no failure (a failure is `broken`/`cancel_stop_failed`, alerted),
  (b) a known child count of 0, (c) a lifecycle observed after the cancel's acceptance, the run's stop and the receipt that shows nothing
  running or owned. No elapsed-time close. A late `completed` report never replaces `cancelled`.


## 2026-11-27T20:41Z merge committed
- Merge commit 56046f7f0a265d12b1385d0743767d4b420b9905 (parents 4375088c, 54101fd7), owen-ever author and committer, no trailers, hooks ran.
  Before it: tsc 0, units 319/0, contracts 45/0 + 3/0 (rev 7), known failures same 19, `zigmini scan --scope tracked` exit 0 total 0 (revision 6).

## Fail-first on the pre-fix tree (merge + new test files only; logs/fail-first-contract-*.log)
- run 1: invalid (fixture defect: the script regex took the JSON envelope's closing characters into the folder name; fixed with WSTOP_END).
- run 2 (work contract + Hub contract): H (no receipt, the run went on, nothing stopped), F-block (no receipt), F-lost (no receipt), Hub F2
  (Hub saw no start, no stop command sent, B's turn finished normally, A untouched) all fail.
- run 3: A-time: pre-fix verdict cancel_stopped after 60 s while the shell, the watch and the cell were alive, no receipt (later stored
  cancelled/cancel_stopped); H-task: the child task kept running after the Stop (children 1), no receipt.

## Post-fix iteration
- contract-1: Hub F2 fixed (interrupt background session sent, B aborted, A not). Work: eval cells were not stopped (codemode registered
  its source after the runtime was created) and a stopped command watch's exit summary woke a new run. Engine fixes: eval source registered
  first at session start over the session and baseline cell managers; a session Stop holds automatic turns (as stop()). A probe on the
  read clone (removed) confirmed: receipt bash + terminal + eval stopped, lifecycle paused with no waits, the blocked child of a cell dead.
- Test fixes: transitions recorded from the watcher's changes too; F-lost asserts no watcher close and any housekeeping close after the
  jobs ended (housekeeping D1 closes an unreachable cancel only on an idle, not-waiting state read); F-block uses an injected failing source
  (test/fixtures/t18-failing-source.ts) because the engine really ends a blocked eval child; the Hub contract grants A's request tool.

## 2026-11-27T21:44Z gates in progress (after the last code edit at about 21:36Z)
- Final code: the engine session Stop holds automatic turns only for sessions that are not registered agents (a held peer request broke the
  todo-17 Hub contract "a peer agent's request does not lift it" in a superseded run: the peer's request stayed running); the gateway falls back
  to the old abort with a failed receipt item when an engine refuses `background: "session"` (agent-collaboration-stop runs on the shipped
  revision-7 engine); the registry access moved to src/engine/owned-execution.ts (engine-boundary test).
- Done after it: tsc 0; t18 guards 15/0; contracts B (11 files) 32/0 (logs/contracts-final-b.log); plan QA on a fresh home copy 169/0
  (logs/plan-qa.log; copy removed). Superseded logs: contracts-pre-a-superseded.log (a run whose files changed mid-run; not counted).
- Running: contracts A (19 files, logs/contracts-final-a2.log), Hub t18 contract (logs/hub-final.log). Next: units-final, mutation-final,
  re-derive, ownership x3, rev-7 policy-gate/registry, known failures, temp-index scan, evidence.

## 2026-11-27T21:56Z final gates (continued)
- t18 contracts (both files, final bytes): 6/6 pass (logs/t18-contracts-final.log). Hub case: owner Stop sent before the Hub saw agent_start
  (`hubSawStart:false`) produced one `interrupt {background:"session"}` with a receipt; B aborted, A untouched; C's later request to B
  ran a turn and completed (`peerRequest.state: completed, bRanATurn: true`).
- units-final 2300/0 (112 files); mutation-final seed 889222373 killed 112/112; re-derive 77/77 original, 77/77 patched, 0 mismatches,
  candidate manifest sha256 8a9d5e9e...2e54996, t18 patch sha256 86687143...cb83a7a; shipped manifest/compat.json equal dev and HEAD.
- contracts A (19 files) 75/1: `T17-H/A restore` failed at agent-goal-wake.contract.test.ts:164 (before-bind snapshot saw the job in
  `firing`, expected `pending`; wakes 0 before bind and exactly 1 after, so the guarded behavior held). The same case passed in
  merge-contracts.log and in the superseded run. Cause (confirmed by code flow): a pass of live delivery claims a due job into `firing/`,
  the todo-17 admission defers it before the bind, and runDueJobs puts it back into `pending/` (schedule-runner.js 128-134), so `firing`
  is a transient state that the test's snapshot can catch. Presumed, not reproduced: the put-back into `pending/` re-triggers the pending
  watcher (live-delivery.js 140), so before the bind the job is re-claimed repeatedly instead of waiting DEFERRED_RETRY_MS. Todo 18 does
  not change the schedule code. Rerun x3 in logs/goal-wake-x3.log. Follow-up for the plan owner (todo 17 code and test), not fixed here.
- rev-7 shipped engine: work-card-models, session-waiting-human-background, agent-collaboration-stop 6/0 (logs/rev7-final.log).
  policy-gate/registry need the shipped (rev-7) engine (they verify compat.json's manifest); the first try on the candidate engine was the
  wrong input (logs/policy-registry-wrong-engine.log, engine_hash_mismatch); rerun on rev-7 in logs/rev7-policy-registry.log.

## 2026-11-27T22:16Z gates complete (after the last edit)
- Final bytes: tsc 0; units 2300/0; t18 contracts 6/0; contracts A 75/1 (T17-H/A restore snapshot race, rerun 3/3 pass), B 32/0;
  ownership x3 48/0; agent-goal-wake x3 39/0; rev-7 6/0 and policy-gate/registry 2/0; known failures 11/19 same 19 names;
  plan QA fresh copy 169/0 (copy removed); mutation seed 889222373 112/112; re-derive 77/77/77, 0 mismatches.
- Shared engine folder digest after: fe02032d9c0e04aa, 63344 files (unchanged). No test processes left.
- Next: remove the owned root, temp-index scan, report.
- Owned root removed (158522 files). Temp-index scan: exit 0, didScan true, total 0, revision 6 (14301 files, 39 changed or new). Done; report sent to the orchestrator.

## 2026-11-27T22:20Z gates done, cleanup done
- ownership x3 48/0; agent-goal-wake x3 39/0 (T17-H/A restore passed 3 of 3: intermittent); rev-7 policy-gate/registry 2/0;
  known failures 11/19 same 19 names; plan QA on a fresh clone 169/0; tsc 0. Owned root and QA clone removed; shared engine digest unchanged.
- Remaining: temp-index scan of the final tree (result in doneclaim.json scan), then the report.
