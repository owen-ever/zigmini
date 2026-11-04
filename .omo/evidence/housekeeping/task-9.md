# Housekeeping todo 9 - Store.closeByReconcile (bug 282 todo 2, renamed)

Branch: feat/housekeeping-t9 (worktree ~/Developer/zigmini-gateway-wt/housekeeping-t9), base fd5ccdd4.

## Change
- `src/store.ts`: `closeByReconcile(workId, expectedSeq, status: "failed"|"cancelled", reason, evidence): WorkItem | null`, placed next to `closeStoppedCancel` and using the same immediate-transaction pattern.
  - Returns null when the work is missing, terminal or waiting_input, when the latest command seq != expectedSeq, or when the work has unresolved decisions.
  - Otherwise, in one transaction, it sets every `pending`/`sending`/`unknown` command of the work to `rejected` with error = reason through `setWorkCommandDelivery` (its transition table allows pending/sending/unknown -> rejected, so the plan's direct-UPDATE fallback is not needed; the nested call runs inside the same transaction). It then records an `observation` update (sourceKey `reconcile:<reason>:<latestCommandId>`, commandSeq expectedSeq, details `{status, previousStatus, previousReason, evidence, settledCommandIds}`) and sets status/status_reason.
  - It writes no terminal `work_updates` kind and does not touch decisions.
- `test/unit/reconcile-store.test.ts`: 6 cases, using an isolated temp DB (`mkdtemp` under TMPDIR, removed in afterEach).

## Naming decision
The Names table maps the command error `gc_<reason>` to `reconcile_<reason>`. Because callers pass the full reason (`reconcile_session_closed` / `reconcile_cancel_unreachable`), the error stored is the reason itself, e.g. `reconcile_cancel_unreachable`, not a double prefix like `reconcile_reconcile_...`.

## TDD
- Red (base tree, test added first): `0 pass, 6 fail` - `TypeError: t.store.closeByReconcile is not a function`.
- Green: `env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun test test/unit/reconcile-store.test.ts test/unit/store.test.ts test/unit/work-watch.test.ts test/unit/rotation-hold.test.ts` -> `42 pass, 0 fail, 141 expect() calls` (rotation-hold runs the closeStoppedCancel guards).
- `bun run typecheck` (tsc --noEmit): no errors. The LSP server could not start in this worktree (TypeScript 7 ships no tsserver.js), so tsc stands in for lsp diagnostics.

## QA scenarios
- Happy: a work whose latest cancel is `unknown`, with an earlier pending and an earlier sending instruct, closes to cancelled/reconcile_cancel_unreachable. All three commands become rejected, the accepted start is untouched, exactly one observation is recorded, main is not woken (`unreportedWorkUpdates` empty), and a second call returns null.
- Failure: a stale expectedSeq (older or newer) returns null; work, command delivery and updates are unchanged.
- Also covered: an open decision -> null and the decision is unchanged; missing/completed/waiting_input -> null; after closure a new instruct reopens the work as submitted, and a completed report on that newer seq applies (IS-7).

## Not run (per assignment)
test:all and test:mutation (mutation guards belong to housekeeping todo 15).
