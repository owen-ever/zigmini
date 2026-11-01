# Work c0651869: bugs 255 and 256, cleanup reason name

Branch `fix/test-isolation-c0651869`, merged with origin/dev 16d54199. Test engine:
`ZGW_OMO_BIN=~/Developer/zigmini-omo-check-ad0b0974/omo/5.1.51-zgw.3/node_modules/.bin/omo`.
Heavy commands ran as `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy <test|mutation> -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 ...`.

## Before the fix fails, after the fix passes

- Bug 255, with the new preload and the old test: `bun test test/runtime/session-continuity-protection.test.ts`
  -> 0 pass, 2 fail with `test_production_home: src/main.ts would run on ~/.zigmini` before any gateway child started
  (`before-fix-protection.txt`). After the fix, the six runtime files -> 12 pass, 1 fail (`after-fix-runtime.txt`).
- The remaining runtime failure (task7-gateway permission expiry, `work_http_409`) also fails on a separate origin/dev
  16d54199 worktree (`base-dev-task7-permission-expiry.txt`); recorded as bug 258, not caused by this work.
- Bug 256: `bun test test/unit/gc.test.ts` alone on origin/dev -> 24 pass, 1 fail (expected Korean, got
  "Archived agent folder"); after the fix -> 26 pass, 0 fail.
- First test:all found one false positive of the guard (`tar -xzOf ... package/src/main.ts` in update-helper.test.ts);
  the guard now checks only bun processes, with a guard case for it.

## Gate

- `bun run test:all`: tsc pass, unit 3391 pass / 0 fail, contract 198 pass / 1 skip / 0 fail (`test-all.txt`).
  The security check used the default baseline lookup (no override).
- `bun run test:mutation` with fresh seeds (`mutation/`): gc 1730362949 20/20, isolated-home 299042863 15/15 (before
  the bun-only change) and 971655500 16/16 (final), rpc-host-gc 1659547392 12/12 (picked by the `gc.test` filter),
  settings-text 383538512 8/8. No survivors, no EQUIVALENT entries.
- New tests: 5 mutation guards (isolated-home.guards.ts) of 8 new tests (guards, preload check, 2 GC tests) = 62%.

- Security check tests on the final tree (private-strings, private-git-scope, secret-scan, private-dex, security-check): 139 pass, 0 fail (`security-final.txt`).

## Production home

- `find ~/.zigmini` (without heavy-slots) before the first runtime run and after the final gate: 291520 paths each,
  no path added or removed.
