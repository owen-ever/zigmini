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

- The default cache moves from `$TMPDIR/zgw-contract-engine` to `zgw-contract-engine` in the user cache folder
  (`$XDG_CACHE_HOME`, else `~/.cache`). `ZGW_CONTRACT_ENGINE_CACHE` still wins.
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

## Tests

- `test/unit/contract-engine.guards.ts`: 22 guards; 15 are new for bug 449 and replace the 3 of bug 367. All of them also
  run against seeded code mutants (`test/mutation/contract-engine.test.ts`), so every new guard is a mutation guard.
  `bun test ./test/unit/contract-engine.test.ts`: 22 pass.
- Mutation runs (`bun run heavy mutation -- bun scripts/mutation-run.ts contract-engine`, `ZGW_MUTATION_COUNT=64`, random
  seed each run; `contract-engine-seed*.json` in this folder hold seed, mutants and survivors; the `*.log` files stay local):

| Run | Seed | Result | What changed after it |
| --- | --- | --- | --- |
| 1 | 240411801 | 42/48 killed, 6 survived | guards for an EPERM owner (pid 1), an unreadable lock (EISDIR), an old generation of a key without a link; `link` rethrows other errors in the `throw` form; `force` removed where the path must exist |
| 2 | 1308169281 | 62/64 killed, 2 survived (key detection of `.link-` temp links) | guard: a publisher's temp link and generation under its held lock stay untouched |
| 4 | 1452691733 | 64/64 killed, 0 survived (all 64 candidates) | none |

  Run 3 (replay of 1308169281) was stopped while it waited for the mutation slot; run 4 covered every candidate.
  Excluded as not observable (1): the stale-lock `rmSync(lock, { force: true })` in `acquireEngineLock`; only another
  process taking the same stale lock over between the read and that line can remove it first. The rethrow of a non
  EEXIST `link` error has no guard: it needs a file system without hard links.
