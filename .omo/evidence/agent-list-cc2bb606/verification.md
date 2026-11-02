# Bug 261 verification

## Scope and result

CONFIRMED: legacy bindings migrate without removing `persona_id`; existing
bindings win collisions, including hidden rows. Repeated opens retain all rows
and values. Ordinary conversations remain in the database with their visibility
unchanged.

CONFIRMED: constructor-driven file migration uses same-home renames. It keeps
collisions, dangling destinations and unknown entries untouched. It moves
definitions, defaults, active history, defaults history and archived agents.
Definition bytes remain unchanged. The old root and archive containers remain.

CONFIRMED: new and clone API paths allocate fresh ids; restore unhides the
existing conversation. The HTTP lifecycle contract passes with the new duplicate
binding guard. Sources: `src/agent/api.ts:111`, `src/agent/api.ts:140`,
`src/agent/api.ts:162`, `test/contract/agent-api.contract.test.ts:68`.

## Commands and counts

All test commands used this clean environment prefix:

```sh
env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8
```

Final behavior command:

```sh
bun test test/unit/agent-migration.test.ts test/unit/agent-files.test.ts test/unit/store.test.ts test/unit/agent-api.test.ts test/contract/agent-api.contract.test.ts
```

Result: **52 pass, 0 fail, 5 files, exit 0**. The earlier run before three
additional collision guards had **49 pass, 0 fail**.

`bunx tsc --noEmit`: exit 0. The final run followed the additional guard imports
and condition simplifications. LSP diagnostics could not initialize because the
installed TypeScript 7.0.2 package has no `tsserver.js`; the compiler check passed.

Mutation commands:

```sh
bun test test/mutation/agent-migration.test.ts test/mutation/agent-store-columns.test.ts test/mutation/agent-files.test.ts
bun test test/mutation/agent-migration.test.ts test/mutation/agent-store-columns.test.ts
```

| File | Successful seed | Killed / sampled | Survivors |
| --- | ---: | ---: | ---: |
| agent-files | 840365645 | 8 / 8 | 0 |
| agent-store-columns | 1256894060 | 14 / 14 | 0 |
| agent-migration | 687075759 | 21 / 21 | 0 |

The final two-file mutation run passed 2 tests, exit 0. Complete generated
mutation records, original/mutated lines and killing guards for those files are
in `mutation-rerun.txt`. All nine new regression cases live in mutation guards,
above the 20% requirement. The file-only watcher passed on its first run; its
source and guards did not change afterwards.

The file-only sample killed these operators/targets:

- retention-shift: history pruning `entries.slice(20)`.
- logical-flip: listing directory or symlink condition.
- boolean-flip: listing `withFileTypes`.
- statement-deletion: `return this.checked(id)`.
- negation-removal: restore's invalid-id guard.
- statement-deletion: restore's `return id`.
- boolean-flip: recursive history directory creation.
- statement-deletion: eight-hex-digit id guard.

Existing file watcher equivalent: changing the top-level list filter to include
dot entries or files cannot change output; the checked read rejects their ids or
non-directory paths. Store watcher equivalent (also used by the new watcher):
removing the unreachable post-insert lookup failure cannot change a supported
non-null-id input after INSERT OR IGNORE succeeds. No new behavioral mutant is
classified as equivalent.

## Preserved initial mutation failure

First combined mutation run: 1 pass, 2 fail, exit 1.

- Store seed 1372464: 13/15 killed. The equality-flipped duplicate guard survived
  because the old guard suite lacked duplicate-agent coverage. Adding the
  duplicate attempt killed it. LIMIT 1 to LIMIT 2 was behaviorally equivalent
  because `.get()` returns a single row; removing the unnecessary LIMIT removed
  this candidate rather than exempting it.
- Migration seed 420803502: 17/21 killed. Three survivors exposed missing tests
  for unknown entries and non-directory archive/root collisions. The new guards
  cover those cases. Redundant symlink alternatives were removed because lstat
  already reports symlinks as non-directories. The fourth survivor was the
  existing unreachable post-insert failure check described above.
- File seed 840365645: 8/8 killed; unchanged afterwards.

## Review and cleanup

CONFIRMED: no UI, Android, main/hub, release-note or operator-document edits.
The assigned branch alone contains the changes; no push or merge was performed.
No production gateway or production home was accessed.

New fixture homes move intact to macOS Trash in `finally`. Existing test and
mutation harnesses retain their repository cleanup routines. Every command and
gateway process started for validation has exited.

New production migration module: 45 pure lines. New regression guards: 201 pure
lines (warning band; split by database/files responsibility before further growth).
The existing Store is 2492 pure lines; the requested column block and creation
method were changed in place without a broad refactor.

Architectural review: the migration module owns legacy file movement; the Store
owns binding persistence. No definition parsing, YAML rewrite, new untrusted
domain values, tagged unions, type assertions, suppressions, fallback layers,
parameter bundles or parameter mutation were added. The exported migration helper
serves the requested constructor hook and keeps migration logic separate from
ordinary agent file operations. The constructor calls it once per open. Count-only warnings
identify skipped migration work without logging paths, ids or file content.
The regression guards fail on the pre-fix implementation and pass on the fix.
The existing final lookup failure follows the Store's existing error convention.

Independent child review was unavailable because this task is at the nesting
limit. The implementation and its tests were reviewed directly. Residual limits:
no UI QA or broader suite was run, as instructed. No open bug 261 issue remains
in the tested scenarios.
