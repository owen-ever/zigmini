# Bug 450: code paths that move files into the macOS Trash

Base: origin/dev `1ad33b11`. Search: `git ls-files` code files with `.Trash`, `/usr/bin/trash`, `moveToTrash`, `moveOwnedTempToTrash`, Finder `osascript`.

## Product paths (operator data, unchanged)

| Path | What goes to the Trash | Test seam |
| --- | --- | --- |
| `src/housekeeping/trash.ts` `moveToTrash` | the single product Trash call: `ZGW_TRASH_BIN` (test only) -> `/usr/bin/trash` -> Finder `osascript` | `ZGW_TRASH_BIN`, `TrashTools` |
| `src/gc.ts` `systemGcDeps` | housekeeping cleanup (db backups, temp, update folders) | `trash` argument |
| `src/attachments/service.ts:419` | attachment cleanup | `o.trash` option |
| `src/housekeeping/collectors/worktree.ts:191` | worktree collector | `options.trash` |
| `host/omo-bridge/agent-execution.ts` `moveToTrash` | `/usr/bin/trash` on one temp folder; in dev only tests call it (the isolation branch 8a5b5044 makes it the execution host's `trash`) | none |

## Test and check paths (before this fix)

| Kind | Files | Way |
| --- | --- | --- |
| rename into `homedir()/.Trash` (or `REAL_HOME`, `realHome`, `actualHome`, `home`) | engine clones `test/fixtures/agent-tool-engine.ts`, `test/contract/agent-tool-{aside-hold,engine,migration,resume}`, attachment fixtures under `test/fixtures/attachments/**`, `test/mutation/attachment-*`, `test/mutation/document-prepare`, `test/native/attachment-q03-*`, `test/unit/attachment-*`, `test/unit/profile-prompt*`, `test/unit/agent-migration.guards`, `test/unit/document-package.native` | `renameSync` |
| `Bun.spawn(["/usr/bin/trash", root])` | collaboration fixtures and contracts (`test/fixtures/agent-collaboration-*`, `test/contract/agent-collaboration-*`), `test/mutation/agent-collaboration-*`, `test/unit/agent-collaboration-*`, `test/unit/hub-collaboration-closed.guards`, `test/unit/housekeeping-{api,engine}.test` | trash command |
| bug 384 helper `test/fixtures/owned-trash.ts` (`~/.Trash` default) | `test/fixtures/agent-collaboration-rig.ts`, `agent-draft295-qa.ts`, `agent-ux-qa.ts` | `renameSync` |
| host helper `agent-execution.ts moveToTrash` | `test/contract/agent-tool-isolation.contract.test.ts`, `test/unit/agent-tool-execution.test.ts` | trash command |
| product `moveToTrash` with the real default | `test/unit/attachment-lifecycle.guards.ts` "Q16 the real macOS Trash ..." and `test/unit/housekeeping-trash.test.ts` "a real temp file goes to the macOS Trash and is moved back out" | product |
| Python | `test/fixtures/attachments/runtime/q03-sdk-proxy-check.py` (`$HOME/.Trash`) | `os.rename` |

## After this fix

- Every test path above removes its own temp folder with `test/fixtures/owned-temp.ts` `removeOwnedTemp` (absolute, no `..`, no symlink, own uid, strictly inside the os temp folder or `/private/tmp`; locked folders get u+rwx first). The Python check uses `shutil.rmtree` on its own `mkdtemp` folder.
- `test/preload.ts` sets `ZGW_TRASH_BIN` to `test/fixtures/refuse-real-trash.sh` (exit 97), so product code run by a test cannot reach the real Trash. The attachment Q16 scenario sets its own `ZGW_TRASH_BIN` to a folder in its world. The real-Trash round-trip unit test is removed.
- `test/unit/no-real-trash.test.ts` (was `no-finder-trash.test.ts`) fails when tracked test or check code names `.Trash` or `/usr/bin/trash` outside two listed exceptions:
  - `scripts/fresh-install-check.ts`: pre-publish install check, run folder in `~/.zigmini/qa`, once per publish.
  - `test/fixtures/agent-collaboration-web-qa.ts`: manual browser QA, files the browser saved in `~/Downloads`.

## Found at run time (not visible to a code search)

- Test gateway children run product cleanup (attachments, housekeeping) through `src/housekeeping/trash.ts`. Children whose launcher drops
  inherited `ZGW_*` values (`test/contract/question-notifications.harness.ts`, `work-question-handoff`, `startup-generations`,
  `update-restart-continuity`, `bug-fix-schedule`, `test/unit/generation-snapshot-load.guards.ts`) had no `ZGW_TRASH_BIN`, so their
  product trash was `/usr/bin/trash`. `test/fixtures/inbox-server.ts` children inherited the test process environment. Confirmed case:
  J01-revoke in `test/contract/attachment-flow.contract.test.ts`. Now each launcher passes `testTrashEnv` and `guardSpawn` refuses a
  gateway child without `ZGW_TRASH_BIN`.
