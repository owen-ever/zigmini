# Task 8 - Reconcile classifier (bug 282 todo 1, renamed)

Plan: .omo/plans/housekeeping.md todo 8 = .omo/plans/submitted-work-gc.md todo 1 with the "Names" mapping.
Branch: feat/housekeeping-t8 (worktree ~/Developer/zigmini-gateway-wt/housekeeping-t8), base fd5ccdd4.

## Delivered
- src/housekeeping/reconcile/work.ts: `ReconcileEvidence`, `ReconcileVerdict`, `ReconcileReason`
  (`reconcile_cancel_unreachable`, `reconcile_session_closed`), `ReconcileConfirmReason`
  (`reconcile_confirm_undelivered`, `reconcile_confirm_no_report`, `reconcile_confirm_unreachable`),
  `classify(e)`, `retryableRefusal(code, retryAfterMs)`.
- Guards G1-G8 first, then rows in the order D1, D2, A3, A1, A4, A2, K.
- No clock input: no `Date.now`/`new Date()`/timers; timestamps in the evidence are compared only with each other.
- Imports only types from src/store.ts; no store instance, no OMO client.

## Tests (TDD)
Command (clean env):
`env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test test/unit/reconcile-work.test.ts`

- Before the module existed: 0 pass, 1 fail (`Cannot find module '../../src/housekeeping/reconcile/work.ts'`).
- After: 49 pass, 0 fail, 74 expect() calls.
- Coverage: one or more cases per row (D1, D2, A3, A1, A4, A2, K), one case per guard on a close and on a confirm
  (G1-G7), G8 retryable refusal, `children === null` (keeps closes/A2/A3, allows A1/A4), row-order cases
  (cancel + closed -> D1; closed + rejected -> D2; refused + unknown -> A3), retryable refusals
  `host_memory_pressure` and `session_closing` -> keep, freshness (state read before acceptance, close event before
  the latest command, state read before the close event).
- QA happy: a cancel not accepted on an idle readable session -> close cancelled/reconcile_cancel_unreachable.
- QA failure: the same evidence with isStreaming true -> keep (`streaming`).

Diagnostics: `tsc --noEmit` exit 0 (the editor LSP cannot start: TypeScript 7 ships no tsserver).
Not run in this task (per assignment): test:all, test:mutation (mutation guards are todo 15).

## Decisions taken from context
- Keep verdicts carry `why` (`{kind:"keep", why}`) to match the housekeeping `Verdict` shape; a superset of the
  bug 282 plan's `{kind:"keep"}`.
- "Absent from session evidence" (A1, A4) means `inSession === false` from a readable state read at or after the
  latest command's `createdAt`; an unread or older read never proves absence (keep).
- The close event reasons `handoff_parked` and `generation_ended` are filtered in the classifier as well; the caller
  (todo 11) must still not pass synthetic generation closes.
- A work with no command is kept (`no_command`).
