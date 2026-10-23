# Task 5 stored timestamp boundary correction

The first delta audit confirmed all original blockers closed at `3decaca2324f03a95b1fa74122414c0811008949`. It found one malformed-data boundary: a finite observation timestamp outside JavaScript's Date range could make verdict formatting throw `RangeError: Invalid Date`.

The parent extended the existing actual Store-reopen guard with a public observation containing `at: 1e100`. The focused pre-fix run failed with that RangeError and exit 1. One production line now checks the constructed Date's time value, rather than merely checking that the input number is finite. Invalid observations are ignored; valid failure state, duplicate timestamps and persisted reset behavior stay covered by the same guard.

## Changed-input checks

- `bun test test/unit/hub.test.ts test/unit/work-watch.test.ts`: 139 passed, exit 0.
- `bun run typecheck`: actual compiler passed, exit 0. Language-server absence is unchanged.
- Existing mutation runner under the shared mutation slot: fresh seed `987704998`, eight sampled code mutants from 44 candidates, eight killed, no survivors or equivalent exclusions, exit 0. Per-file and total execution limits are 150 seconds after slot acquisition; the lock is task-local.
- The corrected staged tree passed the existing fixed tracked-file/history/package security checks: three passed, zero failed, exit 0. The staged set included the updated guard, watcher predicate, CHANGELOG, DoneClaim, this receipt, the preserved delta audit and the fresh mutation artifact. No scanner or allowlist changed.

The owned parent root was `/tmp/zgw-compaction-watch-date-lCHgf5`. After all checks exited, the process probe found zero references to that root. It was removed with an explicit absence receipt. No live provider, gateway service, browser, Android process or operating DB was used. The original independent delta report is retained unchanged. The atomic commit containing this receipt binds the correction; a scoped independent confirmation remains required before task5 acceptance.
