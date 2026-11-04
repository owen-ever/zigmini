# Task 11 - Reconcile wiring and reconcile-work collector (bug 282 todo 4, renamed)

Plan: .omo/plans/housekeeping.md todo 11 = .omo/plans/submitted-work-gc.md todo 4 with the "Names" mapping.
Branch: feat/housekeeping-t11 (worktree ~/Developer/zigmini-gateway-wt/housekeeping-t11), base 597b438d.

## Delivered
- src/work.ts (WorkRouter):
  - Options `children?(workId): number | null` (absent/null = unknown, which never allows a closure), `audit?: AuditSink`
    (housekeeping audit module from todo 1, injectable), `onReconciled?()` (todo 5 wires it to `scan("work_event")`).
  - Per-generation evidence maps, cleared on every generation change (`onStatus` not ready, `stop`): `refused`
    (error + retryable flag via `retryableRefusal`: `retry_after_ms` or `host_memory_pressure`/`session_closing`),
    `admissionFailed` (command ids), `lifecycle` (real `session_closed` loss), `lastState` (isStreaming, read time,
    command ids matched in queue/user entries). `refused`, `admissionFailed` and `lifecycle` are deleted when `ensure`
    binds a session; `lastState` is deleted whenever the binding is dropped (parked, closed, disconnected, stopped).
  - `collect(workId)` fills `ReconcileEvidence` as the field comments say: `inSession` = matched by the last state read
    (null when no read), `admissionFailed` = admission of that command failed this generation, `reported` = a work report
    (not observation, not watcher alert) on that seq, `blockedBy` = the latest earlier `unknown` command when the latest
    is `pending`, `lifecycle` only for `session_closed` whose reason is not `handoff_parked`/`generation_ended` and not
    `synthetic`, `evaluatedAfterDispatch` = same generation as the dispatch, `inFlight` = `flights.has`.
  - Triggers, no timers: T1 runs in `dispatch` as part of the stored flight, after the flight is removed (awaiting a
    dispatch therefore awaits its reconcile); a cancel that is not accepted on an unfinished work first gets one fresh
    `reconcile` (an error records `refused`). T2: `onStatus("ready")` reconcile failure records `refused` and still calls
    `schedule`. T3: `agent_settled` reconcile completion calls `schedule`. T4: `session_closed`/`session_parked` call
    `schedule`. No command is ever sent by reconcile; the `prior_command_unknown` guard is unchanged.
  - Verdicts: close -> `store.closeByReconcile` then `notify` (one update); confirm -> `recordWatchAlert` with sourceKey
    `reconcile:<reason>:<commandId>`, details `{...evidence, source: "watcher", reconcile: true, requiresUserAction: true}`,
    `onUpdate` only for a new alert. Audit (actor `reconcile`, collector `reconcile-work`, trigger `work_event`): one line per
    closure (`verdict: "act"`, `method: "state"`, ok; a refused closure writes ok false / `close_refused`) and one per new
    confirm alert (`verdict: "confirm"`, `method: null`).
  - `reconcileItems()`: closures (while the work still carries that reason) and confirms of unfinished works.
- src/housekeeping/collectors/reconcile-work.ts (exported, NOT registered; registry.ts, src/gc.ts, src/main.ts untouched):
  role reconcile, triggers work_event/start/web_open, confirmation operator_via_main, reversibility state_reopen;
  `find` maps `items()`; `judge` returns act while the item is current, else keep `no_longer_current`; `act` returns
  `{ok:false, method:"state", error:"confirm_through_main"}`. An operator clean of a reconcile id comes back in `failed`
  with `confirm_through_main` (engine rule from todo 1) and is audited.

## Case (g)
The classifier gives A2 for an idle accepted command without a report regardless of a `handoff_parked` close (todo 8).
The wiring never feeds it that evidence: `unbind` deletes `lastState`, so after `session_parked`, `session_closed`
(handoff_parked) or a synthetic `generation_ended` close the session is `unread`, idle cannot be proven, and the verdict
is keep. `handoff_parked`, `generation_ended` and `synthetic` closes are also not recorded as `lifecycle`. The classifier
table is unchanged. Test: the same work had an idle state read after acceptance (the A2 evidence) right before the event.

## Tests (TDD)
Clean env: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test ...`

Red (new tests, base src): reconcile-collector.test.ts cannot load (module missing); in work.test.ts 9 fail - (b), (c),
(d) both variants, (e), (i), (h), T2 refused restart; (f), all three (g), children-active and children-unknown pass on
base (they assert absence of an alert/closure, which base also satisfies; they guard the wiring).

Green:
- `bun test test/unit/work.test.ts test/unit/reconcile-collector.test.ts`: 101 pass, 0 fail.
- `bun test test/unit/reconcile-work.test.ts reconcile-store.test.ts housekeeping-engine.test.ts work-watch.test.ts work-reconnect.test.ts work-question-handoff.test.ts work-status.test.ts work-store.test.ts decision-reconcile.test.ts`: 178 pass, 0 fail.
- `bun test test/contract/blocked-work-question.contract.test.ts`: 3 pass.
- `bun test test/contract/work-routing.contract.test.ts`: 12 pass, 1 fail - "a native main precomment reaches chat ...",
  `message.stats` length 0. Pre-existing: the same case fails on base 597b438d with this change stashed. Not related
  to work reconcile (main chat statistics); not fixed here.
- `bun run typecheck`: exit 0.

Case map (work.test.ts, "reconcile ..."): (a) existing tests :593-608 and :1043-1089 pass unchanged (whole file green);
(b) one `reconcile_confirm_undelivered`, second restart no new alert/audit/prompt; (c) restart delivers pending -> no
alert; (d) cancel with lost receipt -> cancelled/`reconcile_cancel_unreachable`, no unsettled command, one cancelled update,
one audit line, then a new instruct is accepted and the work is submitted; (d') OmoCommandError rejection -> same; (e)
session_closed -> failed/`reconcile_session_closed`, restart sends nothing; (f) state read before acceptance -> no alert;
(g) three events -> no alert, no closure; (h) two agent_settled -> exactly one `reconcile_confirm_no_report`; (i) new
instruct after (e) reopens the session, accepted, stays submitted. Extra: children 2 -> nothing; no children source ->
no closure; T2 refused restart -> one `reconcile_confirm_unreachable`. Collector file: props, find/judge/act, scan never
acts, operator clean -> `confirm_through_main` + audit lines.

Determinism: evidence freshness is ordered with `setSystemTime` (bun:test) and the fake's `stateHook`; awaits use the
dispatch flight (which includes T1), never sleeps.

## Decisions taken from context
- `src/main.ts` is not edited (assignment): the `children` option exists but is not wired yet; until todo 5 wires it,
  production reconcile only raises A1/A4 confirms (closures and A2/A3 keep with `children_unknown`).
- Alert summary is the reason code (`reconcile_confirm_*`); todo 12 adds the ko/en labels.
- Both closures and confirms are reconcile-work candidates with verdict act, so any operator pick of a reconcile row
  returns `confirm_through_main`; closures are listed until the work is reopened.
- A T1 on an already settled work skips the fresh cancel read (G7 keeps anyway).

Not run (per assignment): test:all, test:mutation (mutation guards are todo 15).
