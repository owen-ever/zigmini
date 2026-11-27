# Bug 354: a delegated original input rechecks a held provider account (work 1e1c0eb0)

2026-11-27 KST. Engine OMO 5.1.79 / senpi 2026.11.18-3. Manifest revision 6 (`5.1.79-zgw.6`) before, revision 7
(`5.1.79-zgw.7`) after. Tests ran in a clean environment (`env -i`) through `bun run heavy`, on the built contract
engines in the user cache folder, never on `~/.zigmini`.

## Cause (confirmed by code flow and the run below)

- The prompt preflight in `core/agent-session.js` (revision 6 lines 4975-5030) refuses a turn while the session holds
  its provider for a usage limit (`core/retry-fallback/unusable.js` key `account:<provider>`), with the stored limit
  text and before any request.
- Upstream already rechecks that hold, but only on a person's turn (attribution `user`): fresh usage read (senpi#6536),
  release of a guessed-length hold (senpi#5568), hand-off of a Claude hold to its pool (senpi#6727), no weekly family
  hold (senpi#5596). Automated turns keep the hold (senpi#3131).
- RPC input is the user's only from a connection that declared `interactive_user` (`core/input-origin.js:10-16`,
  `modes/rpc/client-input-handler.js:75-76`). The gateway's connection declares `question` and `extension_events` only
  (`src/omo/client.ts:197`), so the operator's "continue" was an automated turn.

## End to end (`test/contract/account-hold-recovery.contract.test.ts`)

| Engine | Start turn | Watcher status request after recovery | Operator continue after recovery |
|---|---|---|---|
| revision 6 (`e2e-before-zgw6.txt`) | fails on the usage limit | rejected, no provider request | **rejected** with the old limit text, no provider request |
| revision 7 (`e2e-after-zgw7.txt`) | fails on the usage limit | rejected, no provider request | accepted, one provider request, the work answers |

## Mutation (`test/mutation/engine-5179-account-hold-recheck.test.ts`, local only)

- Seed 802499421 (fresh random): 3 sampled of 22 candidates, 3 killed, 0 survivors (`mutation/run-seed802499421.log.txt`).
- Full sweep, seed 243630407 (`ZGW_MUTATION_SLICE=1/1`): 22 of 22 killed, 0 survivors (`mutation/full-seed243630407.log.txt`).
- No equivalent mutants were excluded.
- New tests: 9 unit guards and 1 contract test, plus 3 mutation sentinels (3 of 13, 23 %).

## Final gate (2026-11-27 KST)

- Tree: `2ab76666` = bug 354 commit `e3a0fe74` + origin/dev `be22dce5` (bugs 464-468, 334) + bug 471 branch tip `48dd8c29` (work 82478317, merge notice: merge before the final test).
- `bun run heavy test -- bun run test:all` in a clean environment (`env -i` with HOME, PATH, USER, LOGNAME, SHELL, TMPDIR):
  tsc pass; unit `shared=353 alone=5 failed=none`; contract `shared=106 alone=3 failed=none` on the revision 7 contract engine
  (`5.1.79-zgw.7`); `TREE_CHECK result clean`; exit 0. The private-data Git check passed with the bug 468 batch reader.
- Security scan (operator decision 2026-11-27, same substitute as work ad9fe476 until bug 468 ships in the installed package):
  repository `sh bin/zigmini scan <tree>` (full scope) and installed `zigmini scan <tree> --scope tracked`: both exit 0,
  `status complete`, `didScan true`, `total 0`, baseline revision 6 `verified`.
- An earlier test:all on `0e63aece` was stopped before its result because the private-data Git check could only fail on
  bug 468 there; it is not used.
