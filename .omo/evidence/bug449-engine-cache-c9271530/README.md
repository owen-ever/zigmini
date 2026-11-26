# Bug 449: shared contract engine cache lost files; the bug 367 check did not notice

Work c9271530, 2026-11-26 KST. Branch `fix/bug449-engine-cache-c9271530` from dev `51db60c1`.

## Who deleted the files (confirmed)

- System log (`log show`, read only), 2026-11-26:
  - 03:35:04 `UserEventAgent: Running StartCalendarInterval: com.apple.bsd.dirhelper`
  - 03:35:04 `dirhelper: Cleaning T/ older than 3 days`, then `Cleaning /var/folders/<user dir>/T` (our `$TMPDIR`)
  - 03:38:15 dirhelper goes on to the next user's folder. The cache folders' change time 03:37 is inside this window.
- `/System/Library/LaunchDaemons/com.apple.bsd.dirhelper.plist`: `StartCalendarInterval` 03:35 daily, `CLEAN_FILES_OLDER_THAN_DAYS=3`.
- dirhelper source (system_cmds `dirhelper.tproj/dirhelper.c`, `clean_files_older_than`): it unlinks a regular file when
  `st_birthtime < cutoff && st_atime < cutoff`. Folders and links are kept.
- All 7 cache folders under `$TMPDIR/zgw-contract-engine` changed at 03:37 on 11-26. The three 5.1.51 folders changed
  at 03:39 on 11-23 (same daily run): bug 367 was the same cause.

## Why a cache built 10 hours earlier lost files (confirmed by reproduction)

`installStock` runs `bun add`. Bun clones files from its package cache (`~/.bun/install/cache`), and the clone keeps the
birth and access times of the cached copy (for the SDK executable: 2026-11-21 03:08, the cache entry date).

Reproduction: a fresh `bun add omo-ai@5.1.79` into an owned folder, then a compare against the damaged stock tree of
`5.1.79-4bd5aba13b689e01`, with the dirhelper cutoff of that run (2026-11-23 03:35:04 KST):

| Set | Files |
| --- | --- |
| fresh install | 31,670 |
| fresh files with birth and access time before the cutoff | 28,844 (list not kept, 2.5 MB; `find . -type f -exec stat -f '%B %a %z %N' {} +` on the fresh tree) |
| files missing in the shared tree | 1,011 (`dirhelper-missing-files.txt`) |
| missing files outside the predicted set | 0 |

The 30,659 files left in the shared tree all have an access time of 2026-11-25 (something read them after the build).
So dirhelper deleted exactly the files that met its rule and that no run had read yet, the 323 MB SDK executable
`@anthropic-ai/claude-agent-sdk-darwin-arm64/claude` among them. No code of the repository deletes single files there
(the only delete is `rmSync` of the whole cache folder).

## Fix

- On macOS the default cache moves from `$TMPDIR/zgw-contract-engine` (`/var/folders/<id>/T/`) to `zgw-contract-engine`
  in the user's cache folder (`getconf DARWIN_USER_CACHE_DIR`, `/var/folders/<id>/C/`). dirhelper cleans `T/` daily
  and wipes it at every boot; it cleans `C/` only at a safe boot (dirhelper.c `main`: the periodic and boot lists).
  Elsewhere the default stays in the OS temp dir. `ZGW_CONTRACT_ENGINE_CACHE` still wins. Not `~/.cache`: see
  "Second final test" below.
- A build writes `inventory.json` (every regular file). Before reuse, a listed file that is gone or no longer a regular
  file, or a manifest hash mismatch, makes the cache "damaged" and it is built again. This also covers an explicit cache
  in a temp folder. Sizes are not compared (see "First final test" below).
- `<cache>/<version>-<key>` is a link to a generation folder `<version>-<key>.gen-*`. A rebuild runs under a lock file
  (`<version>-<key>.lock`, taken over when its owner process is gone), builds a new generation, and switches the link
  with one rename. The old generation keeps its files and gets a `retired` mark.
- Pruning: a generation no link points to is removed after 3 days unused, at once if its build died; a cache key unused
  for 3 days loses its link and generation. A cache whose lock is held is skipped.

## Before and after (owned temp copies, not the shared cache)

Commands from `~/Developer/zgw-wt/...`, each under `bun run heavy test --`, clean env. `$TMPDIR/zgw-bug449-repro-BxL8VH`
held the copies.

Before (dev `51db60c1`, `ZGW_CONTRACT_ENGINE_CACHE=<repro>/before/zgw-contract-engine`):

1. `bun test/fixtures/contract-engine.ts` builds: `CONTRACT_ENGINE .../5.1.79-4bd5aba13b689e01/omo/5.1.79-zgw.3/node_modules/.bin/omo`, exit 0.
2. Move the SDK executable (323,686,048 bytes) of both trees to the Trash.
3. Same command again: the same `CONTRACT_ENGINE ...` line, no rebuild line, exit 0. The check passed the damaged cache.
4. `ZGW_OMO_BIN=<that omo> bun test ./test/unit/engine-compaction-original-claude.test.ts`: `Unhandled error between tests`,
   `Cannot find module '@anthropic-ai/claude-agent-sdk-darwin-arm64/claude'`, 0 pass, 1 error, exit 1.

After (this branch, `ZGW_CONTRACT_ENGINE_CACHE=<repro>/after/zgw-contract-engine`):

1. Build: link `5.1.79-4bd5aba13b689e01 -> 5.1.79-4bd5aba13b689e01.gen-iuud2C`, exit 0.
2. Move the SDK executable of both trees to the Trash.
3. Same command again: `CONTRACT_ENGINE damaged cache rebuilt .../5.1.79-4bd5aba13b689e01`, link now points to
   `.gen-bZwJeA`; `.gen-iuud2C` stays with a `retired` mark. Exit 0.
4. The same test: 3 pass, 0 fail, exit 0.
5. A third run reuses the cache (no rebuild line).

Two processes at once on an empty cache (`<repro>/concurrent`, one heavy slot running both): both exit 0 with the same
engine path, and the root holds one generation, so it was built once.

## First final test (66e7da3b, stopped)

The first version also compared file sizes. `test:all` on 66e7da3b passed the unit stage (`shared=340 alone=4
failed=none`), but the contract stage started with `CONTRACT_ENGINE damaged cache rebuilt`. Cause (confirmed): the only
listed file with another size was `5.1.79-zgw.3/node_modules/@code-yeongyu/senpi/dist/modes/rpc/rpc-mode.js`
(13,694 -> 14,179 bytes, changed 2 s after the inventory). The omo-ai launcher does this on purpose at the first engine
start: `bin/lib/launcher.js` calls `ensureEnginePrepared` (`bin/lib/engine-prepare.js`), which rewrites senpi's
`rpc-mode.js` (`rpc-stream-errors.js`, a guarded serializer), may change more files (`compile-safe-engine.js`), and
writes `.omo-engine-prepared`. So every stage would have rebuilt the cache. The check now compares presence only; the
run was stopped, the cache built with the old inventory format was moved to the Trash, and the final test ran again.

## Second final test (17054ca2, stopped)

The second version put the cache in `~/.cache/zgw-contract-engine`. `test:all` on 17054ca2 passed the unit stage
(`shared=340 alone=5 failed=none`) and reused the cache at the contract stage (no rebuild, so the presence check
works with a used engine), but 4 contract tests failed: the two `init-deep-run-claim` runs and
`init-deep-work` ended with `INIT_DEEP_..._E2E_FAILURE {"decisions":[{"scope":"security:main","status":"pending"...}]}`,
and one more failed in its cleanup after them. Probe (`probe-path-username.log`, local), same test file
`test/contract/init-deep-run-claim.contract.test.ts`, only `ZGW_OMO_BIN` changed:

| Engine | Result |
| --- | --- |
| built in `/var/folders/<id>/C/zgw-contract-engine-bug449-probe` | 2 pass, 0 fail |
| `~/.cache/zgw-contract-engine` | 0 pass, 2 fail, each with `INIT_DEEP_RUN_CLAIM_E2E_FAILURE` and a pending `security:main` decision |

Confirmed by this probe: the failure depends only on where the engine lives. Mechanism (likely, not traced to the
exact message): the test gateways run with an isolated HOME, so they do not write the real home as `~`, while their
private-data check knows the real user name; an engine path under the real home in a scanned message opens a
security decision and the init-deep flow waits. `$TMPDIR` and `C/` paths hold no user name.

## Later final tests and the final one

- 820fd78d (this work with bugs 405 and 450 and release 1.3.0-beta merged in before they reached dev): only
  `J01-revoke` failed (`attachment_trash_failed`). Cause (code flow): bug 450's `test/preload.ts` set `ZGW_TRASH_BIN`
  to a refusing script and the contract harness passed it to the test gateway. Bug 450 fixed it (a2facc5f).
- 621aa60a: `J01-revoke` and the init-deep tests passed; 4 Q-10 restart tests failed on bug 450's spawn guard
  (`test_real_trash`, a gateway child without `ZGW_TRASH_BIN`), fixed by bug 450 in 89f6fb99, and the bug 118 restart
  test failed once with `kill() failed: ESRCH` (bug 450 ran that file alone 10 times, all passed).
- The branch was then rebuilt without bug 405, which merges after this work: `fix/bug449-engine-cache-c9271530-v2`
  = origin/dev 9114edd4 (bug 450 merged) + this work's commits only. Code files are the same as on the earlier branch.
- Final: `test:all` on e616a57c passed: unit `shared=340 alone=5 failed=none`, contract `shared=101 alone=3
  failed=none`, `TEST_ALL_EXIT=0`. The contract stage reused the engine in `/var/folders/<id>/C/zgw-contract-engine`
  (no rebuild line), and the init-deep real-gateway tests passed with it.

## Tests

- `test/unit/contract-engine.guards.ts`: 24 guards; 17 are new or rewritten for bug 449 and replace the 3 of bug 367.
  All of them also run against seeded code mutants (`test/mutation/contract-engine.test.ts`), so every new guard is a
  mutation guard. `bun test ./test/unit/contract-engine.test.ts`: 24 pass.
- Mutation runs (`bun run heavy mutation -- bun scripts/mutation-run.ts contract-engine`, `ZGW_MUTATION_COUNT=64`, random
  seed each run; `contract-engine-seed*.json` in this folder hold seed, mutants and survivors; the `*.log` files stay local):

| Run | Seed | Result | What changed after it |
| --- | --- | --- | --- |
| 1 | 240411801 | 42/48 killed, 6 survived | guards for an EPERM owner (pid 1), an unreadable lock (EISDIR), an old generation of a key without a link; `link` rethrows other errors in the `throw` form; `force` removed where the path must exist |
| 2 | 1308169281 | 62/64 killed, 2 survived (key detection of `.link-` temp links) | guard: a publisher's temp link and generation under its held lock stay untouched |
| 4 | 1452691733 | 64/64 killed, 0 survived (all 64 candidates) | none |
| 5 | 915678408 | 64/64 killed, 0 survived (presence check, after the first final test) | none |
| 7 | 1406366009 | 64/64 killed, 0 survived of 70 candidates (final code: `C/` default root) | none |

  Run 3 (replay of 1308169281) was stopped while it waited for the mutation slot; run 4 covered every candidate. Run 6
  hit its own time limit while it waited for the mutation slot (exit 142, no mutant ran); run 7 repeated it with a longer
  limit.
  Excluded as not observable (1): the stale-lock `rmSync(lock, { force: true })` in `acquireEngineLock`; only another
  process taking the same stale lock over between the read and that line can remove it first. The rethrow of a non
  EEXIST `link` error has no guard: it needs a file system without hard links.
