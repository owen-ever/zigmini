# Gate review - housekeeping wave 1 (todos 1, 2, 8, 9, 10)

Reviewer: omo-native-gate-reviewer (task st_01a1a56f), read-only. Tree: ~/Developer/zigmini-gateway-wt/plan-housekeeping, branch feat/housekeeping, diff fd5ccdd4..597b438d.
Attempt dir: `agentToolkit.status().result.currentAttemptDir` returned none, so this report is at the fallback path.

## recommendation
APPROVE (all five todos: confirmed). No blockers.

## originalIntent
Operator wants one extensible housekeeping feature (improvement 66 + bug 282): a collector contract/engine/audit (t1), Trash instead of permanent deletion (t2), and the evidence-only reconcile pieces for stuck works (classifier t8, atomic store closure t9, watcher that no longer shows admission-failed commands as running t10), with no timers, no schema change, and the names from the "Names" table.

## desiredOutcome
Wave 1 delivers pure, tested building blocks that later todos (3-7, 11-12) wire up. Nothing user-visible changes yet except: GC removals now go to the Trash, and the watcher shows admission-failed commands as `unknown/command_admission_failed`. The watcher also adds a note to works closed by `reconcile_*`.

## userOutcomeReview
The shipped artifact matches the wave-1 slice. Production `/api/gc/clean` now calls `systemGcDeps(root, env)` with the default `moveToTrash`, so files go to the Trash (src/main.ts:97, src/gc.ts:301,345-348). The reconcile classifier and `closeByReconcile` are not wired yet (todo 11), which is expected for this wave.

## blockers
none

## Per-todo AdversarialVerify

### Todo 1
```json
{"verdict":"confirmed","failure_class":null,
 "evidence":["src/housekeeping/types.ts:1-31 (contract verbatim + BoundCollector)","src/housekeeping/engine.ts:76-91 scan: trigger filter, auto-only act","src/housekeeping/engine.ts:93-119 clean: re-survey, keep->kept, operator_via_main->confirm_through_main, missing","src/housekeeping/engine.ts:47-57 throw isolated + one error line","src/housekeeping/engine.ts:60-72 perform: exactly one audit line incl. thrown act","src/housekeeping/audit.ts:27-60 path <home>/logs/housekeeping.jsonl, tail default 100 max 1000","test/unit/housekeeping-engine.test.ts (16 cases map 1:1 to the acceptance criteria)"],
 "repro":"env -i ... bun test test/unit/housekeeping-engine.test.ts (part of 273/273 pass run)",
 "confidence":0.9}
```
Must NOT: there is no WorkRouter/Store import and no timer (grep over src/housekeeping found only the trash.ts rmSync). The registry is empty, as the todo requires.
Notes (not blockers): `clean` runs find+judge on every collector, not only the picked ones, so an unpicked collector that throws still writes an audit error line during a clean. This is defensible because ids are opaque, and it is recorded in task-1.md. Concurrent scan/clean calls are not serialized; no caller exists yet.

### Todo 2
```json
{"verdict":"confirmed","failure_class":null,
 "evidence":["src/housekeeping/trash.ts:36-42 ZGW_TRASH_BIN -> /usr/bin/trash -> osascript `on run argv`, path is last argv entry","src/housekeeping/trash.ts:45 relative/.. rejected","src/housekeeping/trash.ts:47-51 no tools: rmSync only for db-backup, method deleted/why no_macos_trash; others ok:false","src/housekeeping/trash.ts:53-55 non-zero exit -> ok:false","src/gc.ts:1 rmSync import removed; src/gc.ts:345-348 remove -> injected trash, failure throws -> clean.failed","test/unit/gc.guards.ts:100,301 and test/unit/gc.test.ts:62,116 inject fakeTrash","test/unit/housekeeping-trash.test.ts:96-125 fails on base gc.ts (3rd arg ignored, rmSync, calls empty)","test/unit/housekeeping-trash.test.ts:127 test.skipIf(!existsSync('/usr/bin/trash')) real case with EPERM handling"],
 "repro":"env -i ... bun test test/unit/housekeeping-trash.test.ts test/unit/gc.test.ts",
 "confidence":0.9}
```
Must NOT: no shell is used. The path never enters the AppleScript text (the test asserts this at :68). The only rmSync is the documented db-backup checkout fallback.
Notes: the osascript fallback is checked only through injected tools; it was not run against the real Finder. The worker removed two leftover test files from the real ~/.Trash by name and recorded this in task-2.md. If renaming back out of ~/.Trash hits EPERM, the test leaves its own file in the Trash and logs it.

### Todo 8
```json
{"verdict":"confirmed","failure_class":null,
 "evidence":["src/housekeeping/reconcile/work.ts:58-90 guards G1-G8 then rows; children null -> keep except A1/A4","src/housekeeping/reconcile/work.ts:96-118 row order D1, D2, A3, A1, A4, A2, K","src/housekeeping/reconcile/work.ts:97 idle = state read strictly after acceptedAt ?? createdAt","src/housekeeping/reconcile/work.ts:121-125 close event must be real loss (not handoff_parked/generation_ended) and after latest.createdAt","src/housekeeping/reconcile/work.ts:61 G3 ignores a state read before the close event","no Date.now/new Date/timer in file; imports types only","test/unit/reconcile-work.test.ts: per-row, per-guard on close and confirm, retryable host_memory_pressure/session_closing, row-order, A4"],
 "repro":"env -i ... bun test test/unit/reconcile-work.test.ts",
 "confidence":0.85}
```
Judging the worker's decisions: (a) `keep` carrying `why` is a superset of `{kind:"keep"}` and matches the housekeeping Verdict, so it is acceptable. (b) A session that was not read gives keep for A1/A4: the plan requires the command to be "absent from session evidence", and an unread session proves nothing. Admission failures with a refused session still reach A3, so a2a758aa-type leftovers are still covered. Acceptable. (c) Ignoring handoff_parked/generation_ended matches the binding-event definition. (d) No command gives keep, which is row K. Acceptable.
Note: `retryableRefusal` is exported and tested but `classify` does not call it; it is meant for the caller in todo 11. This is a small, justified extraction.

### Todo 9
```json
{"verdict":"confirmed","failure_class":null,
 "evidence":["src/store.ts:1559-1579 closeByReconcile next to closeStoppedCancel, .immediate() transaction","src/store.ts:1562-1564 null on missing/terminal/waiting_input/stale seq/open decisions","src/store.ts:1565-1566 pending/sending/unknown -> rejected (transition table src/store.ts:1697-1699 allows all three)","src/store.ts:1567-1573 observation sourceKey reconcile:<reason>:<latestId>, details incl. settledCommandIds; no terminal kind","no CREATE/ALTER in diff (no schema change)","test/unit/reconcile-store.test.ts: 6 cases cover every acceptance item incl. IS-7 reopen"],
 "repro":"env -i ... bun test test/unit/reconcile-store.test.ts",
 "confidence":0.9}
```
Judging the worker's decision: storing the command error as the reason itself (`reconcile_cancel_unreachable`) follows the intent of the Names row (`gc_<reason>` -> `reconcile_<reason>`, where bug-282 reasons already carried the prefix). A double prefix would be the misreading, so this is acceptable. `setWorkCommandDelivery` is used instead of a direct UPDATE because its transition table permits these moves, which the plan allows.

### Todo 10
```json
{"verdict":"confirmed","failure_class":null,
 "evidence":["src/work-watch.ts:182-183 decision/no_command checks precede","src/work-watch.ts:197-199 pending+error -> unknown/command_admission_failed, next Infinity, above runtime_unknown (:201)","src/work-watch.ts:173-176 terminal reconcile_* note, reason stays 'reported'","src/work-watch.ts:119-124 ko/en Text","test/unit/work-watch.test.ts:521-579: restart (streaming null) and stopped cases fail on base; no-error pending still command_sending; reconcile note; reconcile alert excluded by isWatchAlert -> stopped_without_report/request_status"],
 "repro":"env -i ... bun test test/unit/work-watch.test.ts test/unit/work-status.test.ts test/unit/rotation-hold.test.ts",
 "confidence":0.85}
```
Notes: while a pending command that still carries an old admission error is being re-dispatched, the watcher shows `command_admission_failed` until the command moves to `sending`. This is transient and follows the plan's rule (`pending` and error non-null). The reconcile-alert test is a non-regression test (it passes on base), which the acceptance criterion asks for. The check sits above the `live.streaming` branch, which the plan's placement implies.

## Overfit / slop pass (remove-ai-slops, programming criteria applied directly)
- Tests: no tautological or deletion-only tests. Each new test asserts behaviour that a regression would break (missing module, base rmSync, base watcher states, wrong row/guard). The guard matrix in reconcile-work is table-driven rather than copied case by case. There is no implementation-mirroring beyond asserting reason strings, which machines consume.
- Production code has no unnecessary parsing or normalization. `audit.tail` skips unparsable lines, a reasonable defence at the file boundary. `BoundCollector`/`bind` is required by the engine design and is not speculative.
- Scope: no drift. The changes are limited to the files named in the todos plus the required test injections.
- The code review report was not provided to me, so I could not confirm its skill-perspective or overfit coverage (see evidence gaps).

## Checked artifacts
.omo/plans/housekeeping.md (Decisions, Names, Contract, Trash executor, Must NOT, todos 1/2/8/9/10); .omo/plans/submitted-work-gc.md (state table, todos 1-3); full src diff; test/unit/{housekeeping-engine,housekeeping-trash,reconcile-work,reconcile-store}.test.ts; diff of test/unit/{work-watch.test.ts,gc.guards.ts,gc.test.ts}; .omo/evidence/housekeeping/task-{1,2,8,9,10}.md; src/store.ts:1688-1712; src/work.ts:420-426; src/work-watch.ts:170-245.

## Verification run by reviewer
`env -i HOME PATH USER LOGNAME SHELL=/bin/zsh TMPDIR LANG=en_US.UTF-8 bun test` over housekeeping-engine, housekeeping-trash, reconcile-work, reconcile-store, work-watch, gc, work, work-status, store, work-store, rotation-hold: 273 pass, 0 fail, exit 0.
Guardrail greps: src/housekeeping has no setTimeout/setInterval/shell, and its only rmSync is trash.ts:49 (the db-backup fallback). Evidence files contain no `/Users/` path or user name.

## Evidence gaps
- The code review report and manual QA matrix were not in my input, so I could not cross-check that the report covered the overfit/slop criteria.
- I did not rerun tsc --noEmit (the brief says it already passed). I did not run test:all or mutation (not allowed); the mutation-guard share belongs to todo 15.
- The red-on-base claims in the evidence files were checked by reading the code (for example, base `systemGcDeps` ignores the third argument and calls rmSync), not by checking out base.
