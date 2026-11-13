# Verification ledger (work f93e1399)

All runs in the worktree `~/Developer/zigmini-gateway-wt/tool-request-f93e1399`, clean env (`env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG`).

## New tests and mutation-watch ratio

| Area | New test cases | Mutation-watch (guards run by a mutation suite) |
|---|---|---|
| Gateway/bridge `test/unit/agent-tool-request.test.ts` | 17 (11 guards + 6 tests) | 11 guards (`test/mutation/agent-tool-request.test.ts`) |
| Web `test/unit/agent-tool-names.test.ts` | 23 (12 guards + 11 tests) | 12 guards (`test/mutation/agent-tool-web-names.test.ts`) |
| Android core/app (`AgentToolPermissionTest`, `AgentToolMigrationScreenTest`, `AgentToolPermissionMutationTest`) | see Android row below | Kotlin CodeMutator suite in `AgentToolPermissionMutationTest` |

Gateway + web: 23 of 40 new cases are mutation-watch (57%), above the 20% rule.

## Mutation runs (local, new random seed, before the dev merge; not in CI)

| Suite | Seed | Result | Evidence |
|---|---|---|---|
| agent-tool-request | 1254444448 | killed 20/20 of 45 candidates, 0 survivors, 0 equivalent | `.omo/evidence/mutation/2026-11-12T151246.987Z-agent-tool-request-seed1254444448.json` |
| agent-tool-web-names | 7995265 | killed 24/24 of 108 candidates, 0 survivors | `.omo/evidence/mutation/2026-11-12T150021.272Z-agent-tool-web-names-seed7995265.json` |
| agent-tool-request (after the web fix) | 1099554198 | killed 19/20; survivor `bumpPolicy` `this.epochs(agentId);` deletion, judged equivalent and listed with its reason | `.omo/evidence/mutation/2026-11-12T160256.728Z-agent-tool-request-seed1099554198.json` |
| agent-tool-web-names (after the web fix) | 1482091873 | killed 23/24; survivor `recordedLabel` equality flip; guards now assert the chip text | `.omo/evidence/mutation/2026-11-12T160258.218Z-agent-tool-web-names-seed1482091873.json` |
| agent-tool-web-names replay | 1482091873 | killed 24/24 | `.omo/evidence/mutation/2026-11-12T160417.470Z-agent-tool-web-names-seed1482091873.json` |
| agent-tool-request replay | 1099554198 | killed 20/20 (44 candidates, 1 equivalent excluded) | `.omo/evidence/mutation/2026-11-12T160420.786Z-agent-tool-request-seed1099554198.json` |
| agent-tool-request new seed | 1784837065 | killed 20/20 | `.omo/evidence/mutation/2026-11-12T160424.272Z-agent-tool-request-seed1784837065.json` |
| agent-tool-web-names new seed | 331545584 | killed 24/24 | `.omo/evidence/mutation/2026-11-12T160425.761Z-agent-tool-web-names-seed331545584.json` |
| Android AgentToolPermissionMutationTest | 31101763848833 | 1 survivor `toolAnswerAllowed@ICONST_0#5` (an unreachable `?: return false`); code simplified | `.omo/evidence/mutation/android-agent-tool-permissions-20261113-010450-seed31101763848833.txt` |
| Android replay after the fix | 31101763848833 | 0 survivors (12 chosen per target, 3 targets) | `.omo/evidence/mutation/android-agent-tool-permissions-20261113-010724-seed31101763848833.txt` |
| Android new seed | 31277136665080 | 0 survivors | `.omo/evidence/mutation/android-agent-tool-permissions-20261113-010745-seed31277136665080.txt` |

Android mutation runs use `bun run heavy mutation -- ... ./android/build.sh mutation <seed> dev.zigmini.app.AgentToolPermissionMutationTest`
with `ZGW_HEAVY_SLOT` passed through `env -i` (build.sh takes the `mutation` slot itself otherwise and waits on its own caller).

The first agent-tool-request run (seed 1243484319) ran no mutant: its control failed because the mutant copy lacked
`host/omo-bridge` (`mutation_control_killed: load: Cannot find module .../host/omo-bridge/agent-tool-request.ts`). The spec now
copies `["src", "host/omo-bridge"]`, like `test/mutation/agent-tool-held.test.ts`.

## Contract tests (heavy test slot)

`test/contract/agent-tool-{aside-hold,engine,isolation,migration,races,resume}.contract.test.ts`: every file exit 0, 0 fail.

## Gate test:all on the tree merged with origin/dev f02a93f8 (heavy test slot)

- Run 1 (merge d9219847): unit shared 5105 pass / 2 fail, both from the web lane: `app.js` named `decisions.*` keys
  (`settings-i18n-web.test.ts:144`, `:146`) and the new phone 44px CSS line split a pinned rule pair
  (`agent-collaboration-hold-web.test.ts:72`). Fixed in da02b726.
- Run 2 (da02b726): unit shared 307 files exit 0, 4 alone files exit 0; contract shared 91 files exit 0, 3 alone files exit 0;
  `TEST_SPLIT result ... failed=none`, exit 0. The top level of `~/.zigmini` was the same before and after.
- After run 2 only test-only changes (6bd2f9d8, unit file rerun 40 pass) and one Android function (971a9242, covered by the
  Android build) were committed.

- Merged again with origin/dev dc48226f (merge c3e9bba2, no conflict). Run 3 stopped at tsc (guard module shape lacked
  `recordedLabel`; fixed in 8a4b3bcd). Run 4: unit shared 1 fail, `attachment-api.test.ts` "real WS hello reports the host-file
  capability only when declared and available" (`omo connect failed: omo_requester_unavailable`); contract shared/alone all exit 0.
- The same test alone fails the same way on this tree, on plain origin/dev dc48226f and on plain dev f02a93f8 (my own detached
  worktree), while f02a93f8 passed it in run 2 about one hour earlier: bug 339 (environment, cause not confirmed).

## Android (`./android/build.sh test`, heavy android slot)

- Run 2 (before 971a9242): BUILD SUCCESSFUL, exit 0. Run 3 (with 971a9242): BUILD SUCCESSFUL, exit 0. Run 4 (merged with dc48226f): BUILD SUCCESSFUL, exit 0.

## End-to-end web QA (heavy test slot, Aside CLI rank 1)

`test/fixtures/agent-tool-request-web-qa.ts`, run 3: `UI_QA_RESULT pass=true checks=72 failed=[]`, exit 0. Evidence in `e2e/`.
Run 1 used the package default preset `read-only` and showed bug 338; runs 2-3 use `full-access`, the preset `zigmini setup`
writes for production (`src/cli/setup.ts:372`). Run 2 failed only on the fixture's expected sort order (`web_search` sorts
before `webfetch`). Fixture fixes between runs: agent attribution (developer role), switch click by DOM click, a read file
with a nonce, the full-access preset, the sort order.
