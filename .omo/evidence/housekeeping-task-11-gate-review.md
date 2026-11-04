# Gate review - housekeeping todo 11 (= submitted-work-gc todo 4), commit 947a9eaf (merged 0aeb0864)

recommendation: APPROVE
blockers: []

## originalIntent
Wire the evidence-only reconcile classifier (todo 8) and Store.closeByReconcile (todo 9) into WorkRouter at work events
(T1-T4, no timers, no command sending), so bug-282 leftovers either close on decidable evidence or produce exactly one
confirm alert through main; expose the result as the `reconcile-work` collector with audit lines and `confirm_through_main`.

## desiredOutcome
Cases (a)-(i) of submitted-work-gc todo 4 hold under the new names; one audit line per closure/confirm; an operator pick of a
reconcile id returns `confirm_through_main`; `prior_command_unknown` guard unchanged; Must NOT list respected.

## userOutcomeReview
The shipped router behaviour matches the plan. Production effect is partial until todo 5: `children` is not wired in
src/main.ts, so close rows (D1/D2) and A2/A3 keep with children unknown; only A1/A4 confirms fire in production. Worker
recorded this in task-11.md "Decisions"; todo 5 (src/main.ts, engine build) depends on 11 and is the natural place.

## Checks (reproduced)
- Unit: `bun test test/unit/work.test.ts test/unit/reconcile-collector.test.ts` on merged tree, clean env: 101 pass, 0 fail.
- Neighbours (9 files: reconcile-work, reconcile-store, housekeeping-engine, work-watch, work-reconnect, work-question-handoff,
  work-status, work-store, decision-reconcile): 178 pass, 0 fail.
- `bun run typecheck`: exit 0.
- Contract `work-routing ... -t "native main precomment"`: fails identically on base 597b438d (git archive copy) and merged
  0aeb0864 (`message.stats` expected length 1, received 0, test file line 530). Pre-existing claim confirmed. Full 292/13-file
  count not re-run as a whole; the components above were.
- (a): diff to work.test.ts only adds a `setup` extra-options parameter and appends tests; :593-608 / :1043-1089 untouched, pass.
- (b)-(i), d', T2, children-active, children-unknown: present in work.test.ts (appended block), all pass.
- `prior_command_unknown`: src/work.ts:362, 375 identical in body to base 597b438d:343, 356; diff does not touch them.
- No timers: diff adds no setTimeout/setInterval; existing setTimeout at src/work.ts:470-487 is the pre-existing ACK timeout.
- No sending: reconcileAfterDispatch only calls `this.reconcile` (readEvidence: ensure + get_state/entries), classify,
  closeByReconcile / recordWatchAlert. `ensure` may open_session (plan-sanctioned "fresh read for cancels").
- Audit: applyVerdict writes one line per closure (ok or `close_refused`) and one per new confirm alert (duplicate alert -> none).
  Tests (b) second restart and (h) assert exactly one.
- confirm_through_main: reconcile-collector.test.ts drives engine.clean with two reconcile ids -> both `failed`/`confirm_through_main`,
  two audit lines. HTTP POST not tested because routes arrive in todo 5.
- Must NOT: no schema change, no new WorkStatus, no Android, no production DB/gateway touched (tests use mkdtemp stores).

## Worker choices judged
- (g) via `unbind` deleting `lastState`: acceptable. Plan's evidence freshness rule says after a closed event G3 ignores a state
  read before it; deleting the read on unbind is a strict superset and keeps parked sessions `unread` -> keep. Scratch mutation
  removing the delete makes all three (g) tests fail, so the choice is guarded.
- Reconcile list in memory only: acceptable; work rows and alerts are the durable record, T2 re-evaluates on restart.
- Collector not registered and `children` not wired: deviation from todo 11 "What to do" ("register collector") and bug-282
  todo 4 ("wired in src/main.ts"), but not in either Acceptance criteria list. registry deps need the WorkRouter instance built
  in src/main.ts, which todo 5 owns. NOTE, must be carried to todo 5 explicitly.

## Notes (non-blocking)
- N1 test strength: T2 (schedule in onStatus catch), T3 (agent_settled -> schedule) and T4 (session_closed/parked -> schedule)
  are not guarded by committed tests. Scratch copy: removing each schedule call leaves all 20 "reconcile" tests green, because
  the `settled()` helper calls `router.dispatch` directly. Behaviour itself verified: scratch tests that only emit the event and
  await the router's own flight pass on the real code (closure via T4, no_report alert via T3) and fail with T3/T4 removed.
  Recommend todo 15 (mutation guards) adds event-only cases.
- N2 handoff to todo 5: register `reconcile-work` in the engine with `items: () => router.reconcileItems()`, wire
  `children` from the watcher's live child count, `audit` sink, and `onReconciled` -> `scan("work_event")`.
- N3 slop pass: no tautological or deletion-only tests; collector tests assert machine-consumed values (ids, verdicts, errors,
  audit fields). `toMatchObject` on collector static props is light but cheap. No unnecessary extraction in production.
- Code review report with remove-ai-slops/programming coverage was not provided to this gate; direct check above stands in.

## Checked artifact paths
src/work.ts, src/housekeeping/collectors/reconcile-work.ts, src/housekeeping/registry.ts, test/unit/work.test.ts,
test/unit/reconcile-collector.test.ts, .omo/evidence/housekeeping/task-11.md, .omo/plans/housekeeping.md (todos 1, 5, 11),
.omo/plans/submitted-work-gc.md (table, triggers, todo 4), test/contract/work-routing.contract.test.ts (base vs merged).

## Evidence gaps
- Full 292-test/13-file run not reproduced as one command (components reproduced).
- No HTTP-level `confirm_through_main` (routes are todo 5).
- No code review report artifact supplied.
