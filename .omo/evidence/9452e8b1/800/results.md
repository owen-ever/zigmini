# Bug 800 results (after the fix)

All runs went through `env -u ZIGMINI_HOME -u ZGW_HOME bun host/heavy-slot.ts run <kind> --clean-env --` from the worktree.

- `bun test ./test/unit/update-*.test.ts ./test/unit/updater-rerun.test.ts`: 145 pass, 0 fail, 145 tests across 8 files.
- `bun run typecheck`: exit 0.
- `bun run test:mutation "update-helper"`, first run, seed 706940800: killed 364/367. The 3 survivors were on lines this fix did not change.
  - helper.ts wrong version after a reinstall: new guard `bug-513-a-reinstall-that-leaves-another-version-installed-is-reported-and-is-not-a-rollback`.
  - install-list.ts `return null;` and helper.ts `let fromRegistry = false;`: equivalent, reasons in test/mutation/update-helper.test.ts.
- Second run, seed 436620646: killed 365/365, 4 equivalent excluded.
- The mutation operators make no mutant of `resolving.add` or `resolving.delete`. A temporary script deleted each line in a mutant copy (runMutant):
  - without `resolving.add`: killed by bug-800-a-second-request-while-the-first-resolves-...
  - without `resolving.delete`: killed by a-refused-request-changes-nothing-and-a-failed-launch-is-recorded
