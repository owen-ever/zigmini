# Task 14 - Restart contract test: housekeeping of works and resources

Plan: .omo/plans/housekeeping.md todo 14 = .omo/plans/submitted-work-gc.md todo 6 (scenarios A-C) plus scenario D.
Branch feat/housekeeping-t14, worktree ~/Developer/zigmini-gateway-wt/housekeeping-t14, base of the branch ff25e7ac (feat/housekeeping with todos 1-12).

## Change
One new file: `test/contract/housekeeping.contract.test.ts`, with two tests. No production code was changed, and no fixture file was added; the fixture scripts are written into the test's temp root.

### Test 1: A-C (every platform)
It runs the real bridge, OMO and gateway (`src/main.ts`, checkout kind) on the fake model, with the harness of `test/contract/update-restart-continuity.contract.test.ts`. The gateway runs with `ZGW_WATCH_SETTLE_MS=1000` and `ZGW_TRASH_BIN` set to a fake script.

1. Gateway 1 starts works A, B and C in one main turn. The fake model reuses the `zgw_work_start` call ids in a main session, so a second start in the same session is refused with `request_key_conflict`; that is why all three start together. All three complete.
2. C gets a real `send` through `/internal/work` (`fixture:hold:<gate>`), so its model call is held across the restart.
3. Gateway 1 stops. Only then does the test open the isolated DB:
   - A gets a new instruct set to `sending` and then `unknown` (`ack_timeout`). It was never in the session.
   - B gets a new `pending` instruct with no error.
4. Gateway 2 starts.
   - A: the test waits for the audit line `actor reconcile, verdict confirm, target A`, with id `reconcile:reconcile_confirm_undelivered:<lost command>`.
   - B: completes. Its instruct was sent exactly once.
   - C: the gate is released, and C completes by its own report.
5. A: main's `cancel` goes through the real `/internal/work`. The board shows A `cancelled` (the existing `cancel_stopped` path). The cancel reaches the work's model, followed in the fake model log. The card is dismissed, which empties its slot.
6. The gateway restarts twice (gateways 3 and 4), with a main ping after each. A's card does not return.
7. Final checks, with no gateway running:
   - A is `cancelled`, with exactly 1 reconcile alert: sourceKey `reconcile:reconcile_confirm_undelivered:<lost>`, details `{source: "watcher", reconcile: true, requiresUserAction: true}`.
   - The lost instruct was sent 0 times, the cancel 1 time, B's instruct 1 time. "Sent" counts the user messages that carry the command envelope in any one model request.
   - B and C are `completed`, with no reconcile alert or observation.
   - The audit has exactly one reconcile line: `[A, confirm]`.

### Test 2: D (`test.if(darwin)`)
It runs an npm-kind gateway from `<home>/generations/g1/` (a copy of src, host, scripts, assets and package.json, with node_modules symlinked), so `installKind()` returns npm. The setup:
- a valid consent record (`writeConsent` + `newRecord` + `loadNotice`);
- a closed OMO port;
- `TMPDIR=<root>/tmp/` and `ZGW_TRASH_BIN` pointing at a fake script that moves its argument into `<root>/Trash`.

Fixtures:
- 11 backups aged 40-50 days. Only `predeploy-10.sqlite` is outside the newest 10.
- `omo/current -> 5.1.0-new`.
- An old daemon at `omo/5.0.0-old/node_modules/@code-yeongyu/senpi/dist/modes/rpc/host-lifecycle.js`.
- An orphan whose argv names `<root>/tmp/zgw-gone-<uuid>/marker`, a folder that does not exist.

Both fixtures are detached through `sh ... &`, so their ppid is 1 (asserted). Their output goes to a log file. A python kqueue `NOTE_EXIT` watcher gives the exact exit signal.

Checks:
- After start, the audit has `trigger start, actor auto, verdict act, method sigterm, ok` for both `rpc-daemon` and `orphan-test-process`.
- Both fixtures log `sigterm` and exit.
- The backup is still on disk and is listed as a db-backup candidate. The report kind is `npm`.
- After `POST /api/housekeeping/clean {ids:[db-backup:<path>]}`, the backup is in `<root>/Trash`, 10 backups are left, and the audit has `actor operator, collector db-backup, method trash, ok`.

The orphan collector only sees the gateway's own `TMPDIR`, so no process outside this test matches it.

## Things found while making it pass (all in the test, none in production code)
- On macOS, Bun `stdout: "pipe"` is a unix socketpair. A daemon fixture that inherited the test's pipe was judged `live-client` by `host/omo-bridge/rpc-host-gc.ts` (`liveClients`), which is correct rule behaviour. The fixtures now write to a log file instead.
- A macOS `fs.watch` missed appends that another process made to the audit file. Waits now follow files with a `tail -n +1 -F` child process, which is stopped in `finally`.
- Bun's `toMatchObject(... expect.any(String) ...)` wrote the matcher object into the received object (`cancelBody.command.id`). The test reads the id first and then asserts plainly.
- `/api/work-status` keeps the 10 most recent finished works in `items`; a dismiss empties the card (`slots`). The test therefore checks `slots`.

## Verification
Clean env for every run: `env -i HOME PATH USER LOGNAME SHELL=/bin/zsh TMPDIR LANG=en_US.UTF-8 bun run heavy test -- bun test test/contract/housekeeping.contract.test.ts`, run in the worktree.
- After the change, two consecutive runs: `2 pass, 0 fail` (19.98 s and 23.99 s; A-C took 14.9 s and 18.3 s, D took 5.0 s and 5.7 s).
- `bun run typecheck` (tsc --noEmit): exit 0. The LSP cannot start here (TypeScript 7.0.2 has no tsserver.js), so tsc stands in for it.
- Fails on base: `git archive fd5ccdd4` was unpacked into a scratch copy, this test file was copied in, node_modules was symlinked, and the same command was run there: `0 pass, 2 fail` (257.73 s).
  - A-C: `step A alert: Error: scenario A reconcile confirm alert did not complete within 120000ms; audit []`. Base has no reconcile, so there is no alert. The run stops at the alert step.
  - D: `rpc-daemon stopped at start did not complete within 120000ms; audit []`. Base has no housekeeping, so nothing is stopped at start and nothing is audited.
  - The scratch copy was moved to the Trash afterwards (`/usr/bin/trash` exit 0; the path no longer exists).
- Not run: `test:all` and `test:mutation` (not part of this assignment; mutation guards are todo 15).

## Cleanup receipts
- Every D run printed `HOUSEKEEPING_CLEANUP`. Fixtures alive at the end: `[]` in every run, including the failing ones. Gateway exit 0. The kqueue watchers exited (exit 0, or SIGTERM in the base run, where the fixtures were stopped in `finally`).
- Pids checked as gone after all runs (`kill -0` fails for each one): 17212, 17214, 17217, 19380, 19381, 19386, 19388, 19393, 35361, 35362, 35364, 35365, 35368, 41259, 41260, 41264, 41265, 41272, 50725, 50726, 50729, 50730, 50734, 51588, 51589, 51592, 51593, 51597, 52692, 52693, 52696, 52697, 52701.
- A `ps` scan for `zgw-contract`, `hk14-base`, `housekeeping-t14`, `host-lifecycle.js` and `orphan.js` found only processes of other owners: the production OMO host, and a harness of another worktree (housekeeping-t11). None of them were touched.
- Temp roots: the A-C harness roots are removed by `h.stop()`. The D roots `zgw-contract-housekeeping-*` are removed in `finally` once no fixture is alive. None of this task's roots are left in `$TMPDIR`. Other `zgw-contract-*` folders there belong to other runs and were not touched.
- Nothing used ~/.zigmini or the real Trash: every gateway used an isolated home and the fake `ZGW_TRASH_BIN`. Only the base scratch copy and the scratch log folder went to the real Trash, as the assignment asks. Ports were free ports, never 8700.

## Decisions taken from context
- A's cancel closes through the existing `cancel_stopped` watcher path (the short settle window), which the plan names. The fake worker also reports `cancelled` later. The test asserts the stored status `cancelled`, not a particular reason.
- "Exactly one alert" is checked in the DB after the two extra restarts, and the reconcile audit line is checked to be unique.
- C runs as a streaming instruct on an existing work (main's `send`), not as a new start, because of the fake model's fixed tool-call ids.
