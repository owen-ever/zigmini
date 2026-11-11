# Bug 304 gates (work a96ee2a1, 2026-11-11 KST)

Branch `fix/bug304-a96ee2a1` (commits 0134d6e0, e703e56f) on origin/dev 653df59f. origin/dev did not move during the work, so the branch tree is "latest dev + change".
Base comparison tree: detached worktree at 653df59f. All runs used `bun run heavy <kind>` with ZIGMINI_HOME, ZGW_HOME and ZGW_OMO_BIN unset.

## Reproduction before the fix (653df59f, fresh worktree) - CONFIRMED

| Test file | Result | Message |
|---|---|---|
| test/unit/attachment-engine.test.ts | 0 pass, 1 fail | Cannot find module `.omo/evidence/attachments-293/task-5/attempt-4/<sha>/omo/5.1.51-zgw.4/.../pi-ai/dist/types.js` |
| test/contract/attachment-engine.contract.test.ts | 1 pass, 24 fail | same missing candidate tree |

## After the fix - CONFIRMED

| Test file | Result |
|---|---|
| test/unit/attachment-engine.test.ts | 9 pass, 0 fail (cold cache, engine built from npm stock + tracked patches) |
| test/contract/attachment-engine.contract.test.ts | 25 pass, 0 fail |
| test/unit/attachment-candidate.test.ts (new) | 7 pass, 0 fail |
| test/unit/attachment-live-q03-cli.test.ts | 5 pass, 0 fail (after the lazy-build fix in e703e56f) |
| test/unit/attachment-live-q03-secret.test.ts | 4 pass, 0 fail |
| test/mutation/attachment-candidate.test.ts (new watcher) | seed 3277493025: 6 mutants, 0 survivors; same seed replay identical |
| test/mutation/attachment-engine.test.ts | passed inside test:mutation, 0 survivors |

New tests: 8 (7 unit + 1 mutation). The 6 guards are mutation watchers (75%).

## Gate results - FAILED, not merged

| Gate | Result |
|---|---|
| test:all (unit stage) | exit 1: 4236 pass, 7 fail. Contract stage not reached. |
| contract stage alone (`bun scripts/test-split.ts contract`) | exit 1: 91+ fail |
| test:mutation | exit 1: files=192 passed=186 failed=6 |
| new-test mutation watcher | pass, 0 survivors |
| zigmini scan --scope all | exit 0, 0 findings (before commit 0134d6e0) |

## Failure table

| Test | Failure summary | Survivor location | Same seed alone | Fails on 653df59f | Cause |
|---|---|---|---|---|---|
| unit attachment-api: real WS hello reports the host-file capability | omo bridge exited before ready: "slot b is not starting or active in runtime-slots.json" | - | n/a (fails alone) | yes (34 pass, 1 fail) | GUESS: bridge runtime-slot start state on dev |
| unit attachment-live-q03-cli (5 tests) | timeout 5 s, exit 143 | - | n/a | no (5 pass) | CONFIRMED: caused by commit 0134d6e0 (top-level build on import); fixed in e703e56f, now 5 pass |
| unit bridge-omo-pin: bridge without a pinned omo stops | bridge exit code 0 instead of non-zero | - | n/a | yes (0 pass, 1 fail) | GUESS: host environment lets the bridge find an omo |
| contract stage (reopened-rotation, update-restart-continuity, work-routing, shared files) | same "slot b is not starting" bridge failure; request-rules, turn-stats and diagram contracts require an explicit ZGW_OMO_BIN | - | n/a | yes (reopened-rotation 0 pass, 2 fail on base) | CONFIRMED for ZGW_OMO_BIN requirement (code); GUESS for slot b |
| mutation agent-definition | survivor | src/agent/fields.ts boolean-flip#2 (schema field `hidden`) | seed 63108876: fails | yes | GUESS: missing watcher |
| mutation agent-rules | 2 survivors | src/agent-rules.ts equality-flip (`unknown_id` filter; `install.status === "used"`) | seed 1817880524: fails | yes | GUESS: missing watcher |
| mutation release-publish | mutation_control_killed: Cannot find module `../src/security/repo-scan.ts` in mutant copy | - | seed 1730195457: fails | yes | GUESS: mutant copy misses a file (runner) |
| mutation security-check | survivor | src/security-allow.ts relational-flip (`start >= match.index`) | seed 1100911684: fails | yes | known bug 303 family |
| mutation security-web | mutation_control_killed: Cannot find module `./i18n.js` in mutant copy | - | seed 77587083: fails | yes | GUESS: mutant copy misses a file (runner) |
| mutation ui-language | survivor | web/i18n.js logical-flip (`root.matches` guard) | seed 617196471: fails | yes | GUESS: missing watcher |

CI (ubuntu) and another Mac: the candidate builds from `omo-ai@5.1.51` on the npm registry with the same fixed hashes, in `$TMPDIR/zgw-attachment-engine/<manifest-sha>`; network access is needed on the first run. Not run on CI in this work (CI runs only on dev->main PRs).
