# Task 5 - API, event triggers and doctor

Plan: .omo/plans/housekeeping.md todo 5 (GAP-6, IS-10). Branch feat/housekeeping-t5 (contains todos 1-4, 6-11), worktree ~/Developer/zigmini-gateway-wt/housekeeping-t5.

## Change
- `src/housekeeping/api.ts` (new):
  - `view(kind, reports)` builds the report `{kind, roles: {reconcile, gc}}`. Each role has `{total, bytes, counts, candidates, kept, collectors}`:
    - `candidates` are the open `act`/`confirm` verdicts, each with verdict, confirmation and reversibility. Items an auto collector already acted on are left out.
    - `kept` lists `keep` verdicts with `why`, `bytes` and reversibility (for example the docker build cache, `shared_with_other_projects`).
    - `counts` has one entry per collector of the role. `total`/`bytes` count `candidates` only.
  - Adapters: `gcView` returns the old `GcReport` (six old kinds only), and `gcCleanResult` returns the old `GcCleanResult`. A picked id that a rule now keeps comes back in `failed` as `kept:<why>`.
  - `parseSelection` reads `{ids?, collectors?}`. It returns 400 `selection_required` for a non-object, non-string entries, or an empty selection, and 400 `unknown_collector` for an unknown name.
  - `serialize(housekeeping)` puts every scan and clean on one promise chain (no timers), so two triggers never run collectors at once. A scan of a trigger that is already queued (not yet started) joins that queued promise, so a burst of work events gives one `work_event` scan. A rejected call does not block the next one.
  - `handleHousekeeping(req, api)` serves these routes:
    - GET /api/housekeeping runs `scan("web_open")`; `?trigger=doctor` runs `scan("doctor")`; any other value is 400 `bad_trigger`.
    - POST /api/housekeeping/clean cleans with actor `operator`.
    - GET /api/housekeeping/audit?limit=N: default 100, capped at 1000; a value that is not a positive integer is 400 `bad_limit`.
    - GET /api/gc runs `scan("web_open")` and returns the old shape.
    - POST /api/gc/clean takes the old `{ids, kinds}` and maps it to `{ids, collectors: kinds}`.
- `src/housekeeping/registry.ts`: `RegistryDeps` now has `gc`, `orphan`, `worktree`, `docker` and `reconcile`. **Order: the existing order is kept and the new collectors are appended** (not the plan's collector-table order): db-backup, agent-trash, omo-version, update-file, temp-dir, rpc-daemon, orphan-test-process, worktree, docker-image, docker-build-cache, reconcile-work. The six old kinds stay first, in the old /api/gc order, so the adapter lists candidates in the same order as before.
- `src/main.ts`:
  - It builds one engine with `registry(...)`, the audit file `createAudit(auditPath(<runtime home>))` (= `<home>/logs/housekeeping.jsonl`, the folder of gateway.log), and `serialize`.
  - Real deps:
    - orphan: `systemOrphanDeps({home, kind})`.
    - worktree: `systemWorktreeDeps`. `workRepos` is the distinct work cwd values from `store.listConversations()`/`listWorks()` (read in this process), and `[]` on a checkout install (collector table: npm only). `unfinishedWorkCwds` is the cwds of works that are not completed/failed/cancelled.
    - docker: `{installKind, run: systemDockerRun, now}`.
    - reconcile: `items: () => work.reconcileItems()`.
  - WorkRouter options:
    - `children: (id) => watcher.children(id)`. This is a new `WorkWatcher.children` accessor over the same `live.children` signal the watcher uses.
    - `audit`: the same audit sink.
    - `onReconciled`: `scan("work_event")`.
  - The old inline /api/gc routes are replaced by one `handleHousekeeping` call in the trusted (web port) branch.
- Triggers:
  - `start`: `scan("start")` once, right after the "listening" line.
  - `web_open`: GET /api/housekeeping (and GET /api/gc).
  - `doctor`: `?trigger=doctor`.
  - `work_event`: `onReconciled`.
  - `update_end`: see below.
  - No new timer. The gc role never notifies chat; it only writes the audit and the web count.
- `src/cli/doctor.ts`:
  - It fetches GET /api/housekeeping?trigger=doctor once per run (memoized promise; timeout 60 s, was 30 s, because a doctor scan also runs git/lsof/docker).
  - New `housekeepingCounts(body)` reads `roles.reconcile.total` and `roles.gc.total`.
  - New dep `reconcileCandidates` and report field `reconcileCandidates`. Items: `gc` "정리 후보 (회수)" and `reconcile` "정리 후보 (상태 정리)", each `N개`, status info.
  - `gcCandidates` and `gcTotal` keep their meaning (gc role total), so cli-doctor.guards.ts is unchanged.

## Where update_end hooks in
`src/update/handoff-system.ts:211-213` (`rpc-host-gc.ts stop`) runs in the update helper process, not in the gateway, so it is not an in-process point. The in-process point is `UpdateWatcher` in the gateway (src/update/state.ts): it publishes one `update.result` per finished update. The gateway that announces it is the new or restored one, after the helper restarted it. src/main.ts wraps that publish: when `e.type === UPDATE_RESULT`, it also runs `scan("update_end")`. This uses the existing 1 s `updateTick`; no new timer. A result older than `recentMs` (10 min) is not announced. In that case the post-update `start` scan covers the same collectors.

## Tests (TDD)
Clean env: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL=/bin/zsh TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun test ...`
- Red: before the implementation, `bun test test/unit/housekeeping-api.test.ts test/unit/cli-doctor.test.ts test/unit/work-watch.test.ts` failed. housekeeping-api.test.ts could not load (`Cannot find module '../../src/housekeeping/api.ts'`), and 3 new cases failed: doctor per-role counts, doctor items, and `WorkWatcher.children`. Result: 60 pass, 4 fail.
- Green: `bun test test/unit/housekeeping-*.test.ts test/unit/gc*.test.ts test/unit/cli-doctor.test.ts test/unit/rpc-host-gc.test.ts test/unit/work.test.ts test/unit/work-watch.test.ts` gave 290 pass, 0 fail, 13 files.
- `bun run typecheck` (tsc --noEmit): exit 0, no errors. The LSP tool cannot start here (TypeScript 7.0.2 has no tsserver.js), so tsc stands in for it.
- test/unit/housekeeping-api.test.ts (11 cases):
  - registry order;
  - GET /api/gc deep-equals the base `gc.report()` of src/gc.ts for a fixture home (6 candidates, no daemons);
  - POST /api/gc/clean with `kinds` uses the old shape and `missing`, and 400 on an empty or unknown-kind body;
  - GET /api/housekeeping roles, counts, kept build cache and reconcile candidate;
  - `?trigger=doctor` scans doctor collectors only, and other values give `bad_trigger`;
  - POST /api/housekeeping/clean validation (`selection_required` x7 bodies, `unknown_collector`), picked id cleaned, reconcile id `confirm_through_main`, build cache kept when picked;
  - audit default 100, cap 1000, `bad_limit`;
  - unhandled paths return null;
  - serialize order and join, using deferred promises (no sleeps), and a rejected scan does not block the queue.
- Updated: cli-doctor.test.ts (+2 cases: one fetch with `?trigger=doctor` for both counts, and per-role items); work-watch.test.ts (+1: `children` null -> 2 -> 0 -> null after pause); gc.test.ts (the main.ts source check now asserts one `handleHousekeeping` call in the trusted branch and no `GC_PATH` left in main.ts); housekeeping-engine/ported tests bind `GC_COLLECTORS` directly, because `registry()` now needs every collector's deps.

Intended difference from base /api/gc: GET now scans at `web_open`, so an old rpc daemon is stopped automatically (N-2) and is not listed. Base listed it read only. The deep-equal fixture therefore has no daemons.

## QA (isolated gateway)
Command, from the worktree: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun <scratch>/qa.ts <worktree> <out>`. The scratch script lived outside the repo and is now in the Trash. It did the following:
- made a temp root `$TMPDIR/hk5-qa-*` with ZIGMINI_HOME/ZGW_HOME inside it, free ports (never 8700), and a closed OMO port;
- created 11 fixture backups `data/backups/predeploy-NN.sqlite` aged 40-50 days (one outside the newest 10);
- started `bun src/main.ts` (a checkout install);
- ran curl;
- stopped the gateway with SIGTERM;
- moved the temp root to the Trash.

The first run exited at src/main.ts:258 because the QA environment had no OMO token file (an existing startup requirement, not related to this change). The second run added a dummy `secrets/omo-ws-token`. No production gateway API was called.

Output (temp paths as `$TMPDIR`):
```
temp root: $TMPDIR/hk5-qa-jngy2f
ports: web 62044, app 62045, omo (closed) 62046
gateway pid 10174 ready=true
$ curl -i http://127.0.0.1:62044/api/housekeeping
HTTP/1.1 200 OK
Content-Type: application/json;charset=utf-8
Date: Wed, 04 Nov 2026 07:44:25 GMT
Content-Length: 2569

{"kind":"checkout","roles":{"reconcile":{"total":0,"bytes":0,"counts":{"reconcile-work":0},"candidates":[],"kept":[],"collectors":[{"name":"reconcile-work","confirmation":"operator_via_main","reversibility":"state_reopen","scannedAt":"2026-11-04T07:44:26.012Z","trigger":"web_open","error":null}]},"gc":{"total":1,"bytes":4096,"counts":{"db-backup":1,"agent-trash":0,"omo-version":0,"update-file":0,"temp-dir":0,"rpc-daemon":0,"orphan-test-process":0,"worktree":0,"docker-image":0,"docker-build-cache":0},"candidates":[{"id":"db-backup:$TMPDIR/hk5-qa-jngy2f/data/backups/predeploy-10.sqlite","collector":"db-backup","target":"$TMPDIR/hk5-qa-jngy2f/data/backups/predeploy-10.sqlite","reason":"Outside the newest 10 and older than 30 days","ageMs":4320000227,"bytes":4096,"verdict":{"kind":"act","why":"rule_holds","evidence":{"rule":"db-backup","reason":"Outside the newest 10 and older than 30 days","ageMs":4320000231}},"confirmation":"operator","reversibility":"trash"}],"kept":[],"collectors":[{"name":"db-backup","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"agent-trash","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"omo-version","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"update-file","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"temp-dir","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"rpc-daemon","confirmation":"auto","reversibility":"process_none","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"orphan-test-process","confirmation":"auto","reversibility":"process_none","scannedAt":"2026-11-04T07:44:26.011Z","trigger":"web_open","error":null},{"name":"worktree","confirmation":"operator","reversibility":"trash","scannedAt":"2026-11-04T07:44:26.012Z","trigger":"web_open","error":null},{"name":"docker-image","confirmation":"operator","reversibility":"irreversible","scannedAt":"2026-11-04T07:44:26.012Z","trigger":"web_open","error":null},{"name":"docker-build-cache","confirmation":"operator","reversibility":"irreversible","scannedAt":"2026-11-04T07:44:26.012Z","trigger":"web_open","error":null}]}}}

$ curl -i -X POST -H content-type: application/json -d {} http://127.0.0.1:62044/api/housekeeping/clean
HTTP/1.1 400 Bad Request
Content-Type: application/json;charset=utf-8
Date: Wed, 04 Nov 2026 07:44:25 GMT
Content-Length: 30

{"error":"selection_required"}

$ curl -i http://127.0.0.1:62044/api/housekeeping?trigger=bogus
HTTP/1.1 400 Bad Request
Content-Type: application/json;charset=utf-8
Date: Wed, 04 Nov 2026 07:44:25 GMT
Content-Length: 23

{"error":"bad_trigger"}

$ curl -i http://127.0.0.1:62044/api/gc
HTTP/1.1 200 OK
Content-Type: application/json;charset=utf-8
Date: Wed, 04 Nov 2026 07:44:25 GMT
Content-Length: 487

{"kind":"checkout","total":1,"bytes":4096,"counts":{"db-backup":1,"omo-version":0,"update-file":0,"temp-dir":0,"rpc-daemon":0,"agent-trash":0},"candidates":[{"id":"db-backup:$TMPDIR/hk5-qa-jngy2f/data/backups/predeploy-10.sqlite","kind":"db-backup","target":"$TMPDIR/hk5-qa-jngy2f/data/backups/predeploy-10.sqlite","reason":"Outside the newest 10 and older than 30 days","ageMs":4320000257,"bytes":4096}]}

$ curl -i http://127.0.0.1:62044/api/housekeeping/audit?limit=5
HTTP/1.1 200 OK
Content-Type: application/json;charset=utf-8
Date: Wed, 04 Nov 2026 07:44:25 GMT
Content-Length: 12

{"lines":[]}

gateway stopped: exit 0, signal none
gateway output (housekeeping lines):
zigmini-gateway listening on http://127.0.0.1:62044 and device-login LAN http://127.0.0.1:62045 (omo ws://127.0.0.1:62046)
temp root moved to Trash: exit 0, still exists: false
```
Receipts: gateway exit 0 after SIGTERM; temp root moved to the Trash (`/usr/bin/trash` exit 0, fixture file gone); afterwards `ls $TMPDIR | grep -c hk5-qa-` = 0, and no `src/main.ts` process of this worktree is running.

## Decisions taken from context
- The report `candidates` hold open act/confirm verdicts only; `keep` verdicts go to `kept`, so web todo 13 can show info rows (the build cache) disabled without listing them as candidates.
- `/api/gc` GET counts as a web open (it is the old web's 정리 view), so it runs the `web_open` scan.
- Old `/api/gc/clean` ids are not limited to the six kinds (ids are opaque; the engine re-judges every pick).
- Worktree collector off on checkout installs is wired in main.ts (`workRepos` empty); the collector file is unchanged.
- `children` is null until the watcher has seen an `omo.task.updated` for the work in this OMO generation. Per bug 282 G4, null keeps the close rows (D1/D2/A2/A3) and allows only the confirm rows A1/A4. This follows the plan ("same source the watcher's live.children uses").

## Not done here
web/** (todo 13), i18n reconcile labels (todo 12), CHANGELOG.md and docs/patch-notes-next.md (orchestrator), mutation guards (todo 15). test:all and test:mutation were not run (per assignment).
