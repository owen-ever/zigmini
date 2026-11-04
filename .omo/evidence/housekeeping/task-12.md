# Task 12: reconcile labels (bug 282, GC todo 5)

Findings (before this change): `RECONCILE_NOTES` (reconcile_session_closed, reconcile_cancel_unreachable) and NOTE_ADMISSION_FAILED (command_admission_failed) already had ko/en text in src/work-watch.ts. The three confirm alerts stored the raw reason as the summary.

Change:
- src/work-watch.ts: exported `RECONCILE_CONFIRM_SUMMARIES` (ko/en) for reconcile_confirm_undelivered, reconcile_confirm_no_report, reconcile_confirm_unreachable. Each tells main to ask the operator: cancel, or send a new instruction; send cancel first on prior_command_unknown.
- src/work.ts: the confirm alert summary now uses `say(...)` of that text (raw reason as fallback).
- test/unit/work-watch.test.ts: new test for the key set, ko/en text and the cancel-first rule.

Tests (env -i clean environment, ~ as home):
- Before (src reverted): bun test test/unit/work-watch.test.ts -> 0 pass, 1 fail (export RECONCILE_CONFIRM_SUMMARIES not found).
- After: bun test work-watch, server-text, reconcile-work, reconcile-collector -> 89 pass, 0 fail.
- bun run typecheck -> exit 0.

Android: not changed; renders the server note/summary text as-is (not re-verified in this task).
