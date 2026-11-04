# Gate review: housekeeping todos 5 and 12

recommendation: APPROVE (both todos)

blockers: []

## originalIntent
- Todo 5: expose the housekeeping engine through `/api/housekeeping` (report, clean, audit), keep `/api/gc` and `/api/gc/clean` working for old clients for one version (IS-10), and fire scans on events only (start, update_end, web_open, doctor, work_event; IS-7). Doctor prints per-role counts.
- Todo 12 (bug 282 todo 5 under the Names table): add ko/en text for the reconcile confirm alerts. Each text tells main to ask the operator to cancel or send a new instruction, and to send the cancel first when `prior_command_unknown` comes back.

## desiredOutcome
The operator and doctor see candidate counts per role. Old web/app clients keep working through `/api/gc`. No timer-driven cleanup is added. Main gets natural-language confirm alerts instead of raw reason keys.

## userOutcomeReview
- Todo 5 meets this. The report shape, routes, adapters and triggers match the plan, and main.ts wires `children`, `audit` and `onReconciled` (src/main.ts:349-351).
- Todo 12 meets this. The alert summary for main is now localized text that states the cancel-first rule (src/work.ts:931-932, src/work-watch.ts:125-143).

## Checked artifacts
- Commits f6160f0b and 2cec6fff (`git show`), plus merge ff25e7ac (HEAD).
- Source: src/housekeeping/api.ts, src/housekeeping/registry.ts, src/main.ts (diff hunks), src/cli/doctor.ts, src/work-watch.ts, src/work.ts:905-944, src/update/state.ts:150-165, base src/gc.ts exports.
- Tests: test/unit/housekeeping-api.test.ts, cli-doctor.test.ts, work-watch.test.ts, gc.test.ts, housekeeping-engine.test.ts, housekeeping-ported.test.ts.
- Evidence: .omo/evidence/housekeeping/task-5.md, task-12.md.
- Plans: .omo/plans/housekeeping.md (todos 5 and 12, Must NOT list, IS rows), .omo/plans/submitted-work-gc.md todo 5.

## Reproduced
- Command: `env -i HOME PATH USER LOGNAME SHELL=/bin/zsh TMPDIR LANG=en_US.UTF-8 bun test` over housekeeping-api, cli-doctor, work-watch, gc, housekeeping-engine, housekeeping-ported, reconcile-collector and work. Result: exit 0, 225 pass, 0 fail, 8 files.
- IS-7 (no timers): grepping src/housekeeping and src/cli/doctor.ts for setTimeout/setInterval finds only the existing socket connect timeout at doctor.ts:240. `serialize` is a promise chain with no timers. update_end reuses the existing 1 s `updateTick` and adds no new timer.
- Must NOT list: grep finds no SIGKILL, `worktree remove`, `branch -d` or `builder prune`. The only `rmSync` is trash.ts:49, the documented checkout fallback for db-backup. The gc role sends no chat notify.

## Per-criterion findings, todo 5
- **IS-10 / deep-equal:** housekeeping-api.test.ts "GET /api/gc deep-equals the base GcReport shape" compares against `gc.report()` (6 candidates) and passes. The QA curl in task-5.md shows the old keys `kind/total/bytes/counts/candidates`, with counts in GC_KINDS order. `/api/gc/clean` takes `{ids, kinds}` and keeps the old result keys `cleaned/failed/missing`.
- **Body validation:** `selection_required` covers 7 bodies; `unknown_collector` and `bad_trigger` are tested. `bad_limit` and the audit cap of 1000 are tested (1005 lines in, 1000 out).
- **Serialization:** a test uses deferred promises (no sleeps) to prove one-at-a-time order, that a queued scan of the same trigger is joined, and that a rejected scan does not block the queue. Note: `report()` itself is not serialized, so a GET can read results while a later scan runs. This is harmless because results are per collector.
- **Doctor:** one fetch of `?trigger=doctor` serves both counts, and items "정리 후보 (회수)" and "정리 후보 (상태 정리)" are printed. The plan's acceptance criterion "cli-doctor.test.ts updated for per-role counts" is met.
- **Wiring note from todo 11:** present (main.ts:349-351). `children` comes from the new `WorkWatcher.children` (work-watch.ts:324-327), which a test covers (null, 2, 0, then null after pause).

## Worker decisions, todo 5
All four decisions are accepted.
- **update_end on the `update.result` announcement:** handoff-system.ts runs in the helper process, and the plan explicitly allows the fallback; task-5.md records the choice. Watch-out: the watcher announces once per state id, and only within 10 minutes (state.ts:162-165). After an update the start scan and the update_end scan both run, one after the other, which is redundant but harmless.
- **GET /api/gc counts as web_open:** this matches N-2 (rpc-daemon is auto at web_open). Behavior change: old GET was read-only, and now it SIGTERMs eligible old rpc daemons and drops them from the list. This is documented in task-5.md and the test fixture.
- **Doctor timeout 30 s to 60 s:** reasonable, since the doctor scan now runs git, lsof and docker.
- **Candidates only actionable, kept items listed separately:** consistent with the plan's "disabled rows for keep-only info" requirement for todo 13.

## Per-criterion findings, todo 12
- Acceptance is "`tsc --noEmit` and test:all pass with new keys". tsc exit 0 is reported in task-12.md and by the orchestrator. The targeted tests pass (my rerun).
- The text reads naturally. Korean: "마지막 명령을 작업 세션이 받았는지 확인하지 못했습니다. 운영자에게 이 작업을 취소할지, 새 지시를 보낼지 물어봐 주세요. 새 지시가 prior_command_unknown으로 거부되면 취소를 먼저 보내 주세요." The English is natural too.
- The `Text` type makes a missing `en` key fail tsc, which satisfies the QA failure scenario.

## Evidence gaps (not blockers)
1. Todo 12's acceptance names test:all, but no test:all run on the merged tree is recorded in the evidence. I was told not to run it. It must run before the dev merge anyway (project rule), so this is deferred, not failed.
2. Todo 12 says "check web status board and Android render the server note". task-12.md says Android was "not re-verified" and does not mention the web board. The confirm text is an alert summary for main, not a `note`, so the risk is low. F3 should still look at it.
3. No test asserts that src/work.ts:932 stores the localized summary. The work-watch test pins only the dictionary, so a revert of the work.ts line would pass. This is not a stated criterion.

## Slop / overfit pass (remove-ai-slops, programming)
I applied these criteria directly; no skill files were loaded.
- `gcTotal` (doctor.ts:259) is now used only by gc.test.ts and is dead in production. Small, but it is maintenance burden.
- The work-watch test name says "the first line of both languages differs", but the test checks that the three English texts are distinct. The name is misleading.
- `toContain("prior_command_unknown")` pins a protocol token, not prose, so it is acceptable.
- gc.test.ts checks main.ts source text, which continues an existing pattern and is brittle. housekeeping-ported and engine tests were adapted to `GC_COLLECTORS` with no loss of coverage.
- No unnecessary extraction found. `housekeepingCounts` validates input at a system boundary (the HTTP response), which is appropriate.
- No code review report was provided in this task's input, so I could not confirm that one covers these skill checks. That is an evidence gap for the orchestrator.

## AdversarialVerify
```json
[
  {"todo": 5, "verdict": "PASS", "failure_class": null,
   "evidence": ["src/housekeeping/api.ts:105-160", "src/main.ts:349-351", "src/main.ts:1031-1035", "test/unit/housekeeping-api.test.ts:84-90"],
   "repro": "env -i ... bun test test/unit/housekeeping-api.test.ts test/unit/cli-doctor.test.ts ... -> 225 pass / 0 fail",
   "confidence": 0.88},
  {"todo": 12, "verdict": "PASS", "failure_class": null,
   "evidence": ["src/work-watch.ts:125-143", "src/work.ts:931-932", "test/unit/work-watch.test.ts:580-595"],
   "repro": "same run; tsc exit 0 per task-12.md (not rerun); test:all not recorded",
   "confidence": 0.82}
]
```
