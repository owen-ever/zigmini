# test:all with candidate engine 5.1.51-zgw (work 3ca0f87f)

- Date: 2026-10-31 KST. Branch `feat/engine-5151-3ca0f87f`, base origin/dev `86dbc841cd529ccaa8c557b8f29f96cedf1f8cec` (no dev movement since start).
- Staged tree before the run: the engine patches, manifest, compat pin, guards and docs in this branch.
- Command: clean environment (`env -i` with HOME, USER, LOGNAME, TMPDIR, PATH without agent folders),
  `ZGW_OMO_BIN=~/Developer/zigmini-omo-check-3ca0f87f/omo/5.1.51-zgw/node_modules/.bin/omo bun run heavy test -- bun run test:all`.
- Result: tsc pass; unit 3004 pass, 0 fail (182 files); contract 196 pass, 1 skip, 0 fail (62 files); exit 0.
- An earlier attempt stopped at tsc (a missing type field in the new guard file); fixed before this run.
- Changes after this run: docs/patch-notes-next.md bug 235 entry and review copies under review/ (documentation only).
