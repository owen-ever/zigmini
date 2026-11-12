# Housekeeping todo 10 (bug 282 todo 3): watcher alignment

Branch: feat/housekeeping-t10, base fd5ccdd4 (plan: housekeeping).
Worktree: ~/Developer/zigmini-gateway-wt/housekeeping-t10

## Change (src/work-watch.ts)
- `judge`: after the decision/no_command checks and ABOVE the `live.streaming === null` runtime_unknown return, a latest
  command with delivery `pending` and a non-null `error` (admission failure, src/work.ts transmit catch) returns
  `{state: "unknown", reason: "command_admission_failed", note, since, next: Infinity}`. Before: `running/runtime_unknown`
  right after a restart, `running/command_sending` on a stopped work - both forever.
- Terminal branch: a work whose `statusReason` starts with `reconcile_` gets a note (`reconcile_session_closed`,
  `reconcile_cancel_unreachable`; ko/en Text). Reason stays `reported`; other terminal reasons have no note.
- Reconcile confirm alerts (`details.source = "watcher"`, `reconcile: true`) are already excluded by `isWatchAlert`; no code change, covered by a test.
- No timers, no existing reason changed.

## TDD (test/unit/work-watch.test.ts, 5 new cases)
Command: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test <files>`

Before the src change (tests only): 24 pass, 4 fail
- fail: admission-failed pending, restart (streaming null) -> got running/runtime_unknown
- fail: admission-failed pending, stopped work -> got running/command_sending
- fail: reconcile_* terminal note -> note undefined
- fail: reconcile alert case (test bug: asserted after evaluate() had issued the status request; fixed to assert the verdict before evaluate)
- pass: pending without error still running/command_sending (failure scenario)

After: test/unit/work-watch.test.ts, test/unit/rotation-hold.test.ts, test/unit/work-status.test.ts -> 44 pass, 0 fail.
`bun run typecheck` (tsc --noEmit): exit 0. LSP diagnostics unavailable (workspace TypeScript 7.0.2 ships no tsserver.js); tsc used instead.

## QA scenarios
- happy: pending + error -> unknown/command_admission_failed (both live states). PASS
- failure: pending without error -> running/command_sending. PASS

## Mutation anchors
Existing MUTATION_REGIONS on src/work-watch.ts (bug 108 anchor, compaction anchors, rotation-hold equivalents) untouched. test:mutation not run (out of scope for this todo).
