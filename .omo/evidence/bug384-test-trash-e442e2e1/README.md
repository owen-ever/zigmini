# Bug 384 fix evidence (work e442e2e1)

Branch `fix/bug384-test-trash-e442e2e1`, base dev `1562eb52`. Paths use `~` for the home folder and `$TMPDIR` for the per-user temp folder.

## Cause (system log, 2026-11-21 KST)

`/usr/bin/log show` lines of `Finder`, `osascript`, `authd`, `SecurityAgent` (user name removed):

| Time | Event |
| --- | --- |
| 14:47:26.159 | Finder: `Trash being emptied = yes` |
| 15:00:31 / 15:00:42 / 15:00:52 | three `osascript` processes start, 10 s apart (fixture limit 10 s per test) |
| 15:18:28.809 | Finder: `Trash being emptied = no` (31 min) |
| 15:18:28.853-.859 | three queued `TDSHelperCopyMoveOperation::Move` (names 33 chars, last letters J, c, e), `movingToTrash: true`, `needsAuthentication: false`, empty `resultingPath` |
| 15:18:28.857-.862 | authd: three requests for right `com.apple.desktopservices.scripted` |
| 15:18:29 | SecurityAgent password window (Touch ID not available, lid closed) |
| 20:02:06 / 20:02:47 / 20:02:50 | the operator typed the password; retried moves (`needsAuthentication: true`) still have an empty `resultingPath` |
| 20:03:35 | Finder: `Trash being emptied = yes` |

Same order as 2026-11-19 (bug 384 note). The prompt appears only when a test's Finder request overlaps a Trash emptying.

## Before the fix (dev 1562eb52)

- `before-fake-osascript.log`: a fake `osascript` first in PATH (records argv and the count of entries without owner write permission, exits 0, never calls Finder). The collaboration fixture test called `tell application "Finder" to delete POSIX file ...` 3 times; `NOT_WRITABLE_COUNT 0` for all three folders (116, 110, 100 entries).
- `before-test-output.raw.txt`: the run itself (T1 happy fails because the fake does not move the folder).
- `before-no-finder-guard.raw.txt`: the new guard `test/unit/no-finder-trash.test.ts` on a dev 1562eb52 checkout fails and lists `agent-collaboration-rig.ts`, `agent-draft295-qa.ts`, `agent-ux-qa.ts`.

## After the fix

- `after-fake-osascript.log` is empty (0 calls); `after-test-output.raw.txt`: 3 pass, 0 fail; no `zgw-contract-collaboration-*` folder left in `$TMPDIR`.
- `test/unit/owned-trash.test.ts` 8 pass, `test/unit/no-finder-trash.test.ts` 3 pass, `tsc --noEmit` exit 0.

## Mutation (local, `bun run heavy mutation -- bun run test:mutation owned-trash`)

| Seed | Sample / candidates | Killed | Note |
| --- | --- | --- | --- |
| 2874772287 | 16 / 25 | 16 | first code version |
| 4119671066 | 25 / 25 | 24 | survivor: negation removal on `process.getuid!()` (TypeScript non-null mark, same runtime). Fixed by using `userInfo().uid`, not by an EQUIVALENT entry |
| 2179902897 | 24 / 24 | 24 | final code, every candidate, no survivor |

Replay: `ZGW_MUTATION_SEED=<seed> ZGW_MUTATION_COUNT=<n>`. Files in `mutation/`.

New tests: 8 guards in `owned-trash.guards.ts` (all mutation-watch), 3 tests in `no-finder-trash.test.ts`, 1 mutation suite. Mutation-watch share: 8 of 11 test cases (73%).

## Cleanup

The before run left 3 owned folders (`zgw-contract-collaboration-O57r0Q`, `-zCHmJL`, `-RvMG4B`); they and the probe folder `zgw-bug384-probe-*` and the dev comparison checkout `zgw-bug384-before-*` were moved to `~/.Trash` with rename. The comparison worktree was pruned.
