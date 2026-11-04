# Task 2 - Trash executor replaces permanent deletion

Plan: .omo/plans/housekeeping.md todo 2 (IS-3, GAP-3, E-2). Branch feat/housekeeping-t2, base fd5ccdd4.

## Change
- `src/housekeeping/trash.ts` (new): `moveToTrash(path, collector, tools)`. Order: test-only `ZGW_TRASH_BIN` -> `/usr/bin/trash <path>` -> `osascript -e 'on run argv' -e 'tell application "Finder" to delete (POSIX file (item 1 of argv))' -e 'end run' <path>`. The path is always one argv entry (Bun.spawn argument array, no shell, never inside the AppleScript text). Relative paths and paths with a `..` segment -> `{ok:false, error:"path_rejected"}` before anything runs. Non-zero exit -> `{ok:false, error:"trash_exit_<code>: <stderr>"}`; a command that cannot start -> `ok:false`. Neither trash nor osascript: `db-backup` -> `rmSync`, `{ok:true, method:"deleted", why:"no_macos_trash"}`; every other collector -> `{ok:false, error:"no_macos_trash"}`, file kept.
- `src/gc.ts`: `GcDeps.remove(path, kind)` may be async; `clean` awaits it. `systemGcDeps(packageRoot, rpcEnv, trash = moveToTrash)`; `remove` calls the injected trash and throws its error, so a trash failure lands in `failed`. `rmSync` is no longer imported by src/gc.ts. src/main.ts keeps calling `systemGcDeps(root, env)`, so production uses `moveToTrash`.
- Tests: `test/unit/gc.guards.ts` exports `fakeTrash(bin)` (renames into a folder in the test's temp root). Both guard calls of `m.systemGcDeps` and both `gc.systemGcDeps` calls in `test/unit/gc.test.ts` inject it; the 15-backup test now also asserts that 5 files arrived in the fake Trash. New `test/unit/housekeeping-trash.test.ts` (6 cases).

## TDD (red on base, green after)
Command (clean env): `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test <files>`

- Base tree (no src/housekeeping): `bun test test/unit/housekeeping-trash.test.ts` -> exit 1, `error: Cannot find module '../../src/housekeeping/trash.ts'`, 0 pass 1 fail.
- trash.ts present but base `src/gc.ts` (git show HEAD:src/gc.ts, restored afterwards): exit 1, 5 pass 1 fail - `(fail) systemGcDeps.remove hands the path to the injected trash instead of deleting it, and a trash failure fails the clean` (Expected -6 / Received +1: base `remove` ran `rmSync`, nothing reached the injected trash).
- After: `bun test test/unit/housekeeping-trash.test.ts test/unit/gc.test.ts test/unit/gc.guards.ts` -> exit 0, 32 pass, 0 fail, 77 expect() calls ("Ran 32 tests across 2 files": gc.guards.ts is not a test file by name; its 18 guards run through gc.test.ts as `guard (unmutated): ...`).
- `bun run typecheck` (tsc --noEmit) -> exit 0. The LSP diagnostics tool could not start (workspace TypeScript 7.0.2 has no tsserver.js), so tsc stands in for it.

## Real Trash case
- `/usr/bin/trash` exists here, so the case ran (it is `test.skipIf` when absent, e.g. CI ubuntu).
- A temp file `zgw-trash-real-<pid>-<ms>.txt` in the test temp root went through `moveToTrash` (default tools): result `{ok:true, method:"trash"}`, gone from its folder.
- Reading `~/.Trash` fails with EPERM (this process has no Full Disk Access), so the listing assertion is skipped and logged: `housekeeping-trash: reading ~/.Trash failed with EPERM (no Full Disk Access); asserted gone-from-source + ok`.
- Moving back by known name works despite the listing EPERM: `housekeeping-trash: moved the file back out of ~/.Trash to the test root`, then the temp root is removed.
- The first two runs (before the move-back-by-name fix) left `zgw-trash-real-80721-1793776511958.txt` and `zgw-trash-real-81061-1793776572651.txt` in ~/.Trash. Located with Finder (`get name of every item of trash`, read only), renamed out to a temp folder and removed; both confirmed moved back. No other Trash item was touched.

## QA scenarios
- happy: temp file moved to Trash (real case above; fake-trash case in systemGcDeps test).
- failure: path with `..` -> `path_rejected`, file untouched, no command run.

## Not done here / risks
- `GcDeps.remove` signature changed (adds `kind`, may return a Promise); the only implementations are systemGcDeps and the test fakes. Todo 3 moves this into collectors.
- `trash` / Finder may prompt or fail when the gateway runs without a GUI session; a failure is reported as `failed` with the error, never a silent delete.
- No mutation run (out of scope for this todo; todo 15).
