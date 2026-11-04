# F4 - Ideal-state fidelity (housekeeping + bug 282)

Reviewed tree: ~/Developer/zigmini-gateway-wt/plan-housekeeping, branch feat/housekeeping, HEAD 76b21387. This was a read-only review: no gateway, test:all or mutation run. I wrote only this file.

## recommendation

REJECT. There is one blocker, and it is a documentation fix. Every behavioural ideal-state row is met in code and tests. Two evidence gaps should go to F3.

## blockers

| # | violatedCriterion | Observation | evidencePointer |
| --- | --- | --- | --- |
| B1 | GAP-7 (housekeeping todo 16 = bug 282 todo 8: "patch note 282 status ... with commits"; E-2 bug entry) | docs/patch-notes-next.md cites fix commits that are not on the shipped branch. The cited hashes are 6f401beb, 35849701, 47abb952, 947a9eaf, d3018be7, 2a6d62f9, 8c428555, 829f8f74, 96edb021, 605bed1e and f6160f0b. All 11 exist only on the `feat/housekeeping-t*` worktree branches, which are not ancestors of HEAD. feat/housekeeping was rebuilt: for example, 6f401beb is 08daf483 at HEAD and 2a6d62f9 is 1aafe54d. After the dev merge, the bug 282, bug 286 and improvement 66 records would point at commits that dev cannot reach. | docs/patch-notes-next.md:180 (bug 282), :1244 (improvement 66), bug 286 "근거" line (2a6d62f9). I checked each hash with `git merge-base --is-ancestor <hash> HEAD`: all 11 report NOT in HEAD. `git merge-base --is-ancestor feat/housekeeping-t13 HEAD` also reports NOT in HEAD. |

Fix: replace the hashes with the matching commits on feat/housekeeping (`git log dev..HEAD`: 08daf483, a12e18cf, 6544f215, 6d8bc125, 23ccc2f1, 1aafe54d, efe004ce, ...).

## originalIntent

The operator wants one "정리 / Housekeeping" feature. It has two parts:
- **Role A (reconcile):** works stuck in submitted/running, like a2a758aa, close from evidence only, with no timer. When the evidence is ambiguous, main asks the operator.
- **Role B (gc):** finds unused resources: the 6 old kinds plus worktrees, Docker images and orphan test processes. It moves only what the operator picks to the Trash, and it auto-stops just the two process kinds.

Both roles share one plugin-style collector contract, one audit log and the web screen. /api/gc stays compatible.

## desiredOutcome

- Leftover works stop showing as running.
- Decidable works close with a reason, and ambiguous ones raise one confirm alert to main.
- Nothing living is touched.
- Every removal can be undone (Trash), except the three permanent cases.
- Every act is audited.
- The operator sees both roles in web "정리".
- No timers.

## userOutcomeReview

The resource side (role B) works end to end. Contract scenario D runs a real npm-kind gateway and shows:
- at start, the rpc daemon and the orphan get SIGTERM;
- the backup stays until the operator picks it, then goes to Trash;
- the audit lines are written.

The task-13 browser QA with fixture candidates shows the grouping, the irreversible badge, the disabled build-cache row, select-all, clean and the audit log. I opened 01-ko-desktop-dark.png in ~/Developer/zigmini-gateway-wt/housekeeping-t13/.omo/evidence/housekeeping/ myself. The screenshots are gitignored and are not in this worktree.

The reconcile side is proven in the real gateway only for the confirm path. Contract A shows exactly one `reconcile_confirm_undelivered` alert that survives two restarts, a card that does not return, and no command sent again. The two closing rows (D1 and D2) are proven only with unit fakes that pass `children: 0` (see N1). The closure decision itself follows the spec.

## Per-row verdicts

### Housekeeping IS / GAP

| Row | Verdict | Evidence |
| --- | --- | --- |
| IS-1 | Met | Contract types: src/housekeeping/types.ts:1-31. find/judge/act and the static props are there. registry.ts:43-52 adds one line per collector. Each collector needs its own deps field in `RegistryDeps` and its wiring in main.ts:117-123, which is reasonable. |
| IS-2 | Met | Role A runs in WorkRouter (src/work.ts `reconcileAfterDispatch` / `applyVerdict`, triggers T1-T4). Role B runs in the engine (engine.ts). The roles are reported separately (api.ts:58-60) and shown in one web feature. An operator pick of a reconcile row returns `confirm_through_main` (engine.ts:106-111; housekeeping-api.test.ts:145). |
| IS-3 | Met (see N4) | Every removal path, listed below. |
| IS-4 | Met | Every act re-runs find+judge right before it acts. Details below. |
| IS-5 | Met (see N4) | Every engine act writes one line (engine.ts:60-71), including a throw (method null). A find/judge throw writes an `error` line (engine.ts:52-55). A refused `confirm_through_main` is audited (engine.ts:108). Reconcile closures write a line, with ok or `close_refused`, and new confirm alerts write a line (work.ts `audit`, actor `reconcile`). `GET /api/housekeeping/audit` has a default of 100 and a cap of 1000 (api.ts:147-152). Contract D and the task-13 receipts show real lines with method `trash`, `sigterm` and `docker_rmi`. |
| IS-6 | Mostly met (see N2, N3) | Web: two groups with counts, read-only reconcile rows with notes, disabled kept rows, the irreversible badge, and a 20-line audit view (web/gc.js:81-125; task-13.md; screenshot 01 checked). Confirm alerts reach main: `recordWatchAlert` stores kind `failed`, which `unreportedWorkUpdates` returns (store.ts:1726), and `onUpdate` -> `hub.notifyWorkUpdates` wakes main (main.ts:334-339). Board note for closed works: work-watch.ts:192-195 (`RECONCILE_NOTES`). |
| IS-7 | Met | `setInterval`, `setTimeout` and `SIGKILL` do not occur in src/housekeeping, src/gc.ts or the diff to work.ts, work-watch.ts or main.ts. Triggers: start (main.ts:1058), update_end on the published `UPDATE_RESULT` (main.ts:1034, which rides the existing UpdateWatcher tick), web_open/doctor on GET (api.ts:136-141), and work_event through `onReconciled` (main.ts:351). The classifier has no clock input (reconcile/work.ts:3-7, 57; it only compares timestamps with each other). `serialize` is a promise chain (api.ts:100-122). |
| IS-8 | Met in code (see N1) | See the bug 282 table below. `children` is wired in production (main.ts:349 -> `WorkWatcher.children`, work-watch.ts:344-346). |
| IS-9 | Met | worktree: collectors/worktree.ts:72-143, trash + prune, never `worktree remove` or `branch -d`. docker-image: docker-image.ts:68-114, protected tags, ancestor `ps -a`, `image rm` without `-f`. Build cache: info only, judge always keep (docker-build-cache.ts:22-28). Tests: housekeeping-worktree.test.ts with a real git repo, and housekeeping-docker.test.ts. |
| IS-10 | Met (see N5) | `/api/gc` and `/api/gc/clean` adapters: api.ts:153-161, gcView limited to GC_KINDS (api.ts:68-72). housekeeping-api.test.ts:85-90 checks the GET response deep-equals the base `GcReport`, and :95-105 covers the old `{ids, kinds}` clean. |
| GAP-1..GAP-6 | Closed | As above. |
| GAP-7 | **Not closed** | Docs exist: operator.md/.ko.md "Housekeeping/정리", manual, README, CHANGELOG (3 entries), patch notes for 66, 282 and the new bug 286 for E-2. The commit references are wrong (B1). |

#### IS-3: every removal path

1. The 5 file kinds (db-backup, omo-version, update-file, temp-dir, agent-trash) go through `gcCollector.act` -> `deps.remove` (shared.ts:146) -> `systemGcDeps.remove` -> `moveToTrash` (gc.ts `remove`). This throws on failure.
2. In `moveToTrash` (trash.ts:44-58):
   - `ZGW_TRASH_BIN` (tests only), then `/usr/bin/trash`, then osascript with argv. The path is always one argv entry, never passed to a shell.
   - Relative paths and `..` are rejected.
   - `rmSync` runs only when neither tool exists AND the collector is `db-backup` (trash.ts:47-50). That is recorded case 1.
3. worktree: re-judge, then `deps.trash` (moveToTrash), then `git worktree prune` (worktree.ts:135-143). That is recorded case 3.
4. docker-image: `docker image rm zigmini-gateway:<tag>` (docker-image.ts:110), shown as "되돌릴 수 없음". That is recorded case 2.
5. The old `src/gc.ts clean()` now runs `collector.act`, so it takes the same paths.
6. rpc-daemon and orphan only send SIGTERM. reconcile-work `act` is a no-op.

The only `rmSync` in production housekeeping is trash.ts:49.

#### IS-4: re-judge before act, per collector

- **Engine:** `clean` calls `survey` (find+judge) on fresh data and acts only on `act` (engine.ts:97-115). Auto acts in `scan` follow that scan's own judge (engine.ts:78-83).
- **gc kinds:** judge re-runs the rule and keeps unless it still finds the id (shared.ts:132-138). Root guard plus PROTECTED_SEGMENTS (`.omo/evidence`, `secrets`).
- **orphan:** re-reads ps and checks:
  - the args are the same (pid reuse);
  - the user;
  - ppid 1;
  - the protected pids: self, the launchd gateway and bridge, and processes under `omo/current`;
  - stat ENOENT.

  Any failure keeps (orphan-test-process.ts:80-101).
- **worktree:** judge checks git list, locked, mtime over 7 days, unfinished-work cwd, merged into dev, a clean status, ignored evidence/secrets, and lsof/ps. `act` runs judge again (worktree.ts:72-101, 136).
- **docker-image:** judge re-lists images (same tag+id) and checks `ps -a --filter ancestor` (docker-image.ts:92-105).
- **Reconcile:** guards G1-G8 (reconcile/work.ts:64-76). `closeByReconcile` checks the expected seq and the decisions inside one transaction (store.ts closeByReconcile).
- The worktree cwds and reconcile items are read in-process (main.ts:108-118), so the production DB is never opened from another process.

### Bug 282 IS (submitted-work-gc.md, renamed)

| Row | Verdict | Evidence |
| --- | --- | --- |
| IS-1 | Met in code; unit-proven only (see N1) | D1/D2 classifier: reconcile/work.ts:105-110. `closeByReconcile` sets status, reason and an observation `reconcile:<reason>:<cmd>` and settles pending/sending/unknown commands to rejected. work.test.ts cases (d), (d') and (e) cover it (task-11.md). |
| IS-2 | Met | Dedupe by sourceKey `reconcile:<reason>:<commandId>` (work.ts applyVerdict -> recordWatchAlert, which returns null on a duplicate). Contract A has exactly 1 alert after 2 more restarts (task-14.md). |
| IS-3 | Met | Guards G1-G8, children null keeps the close rows, and freshness rules (reconcile/work.ts:59-126). Contract C leaves a streaming work untouched. |
| IS-4 | Met | work-watch.ts:214-218 `command_admission_failed` comes before `runtime_unknown`. Tested in work-watch.test.ts (task-10.md). |
| IS-5 | Met | Contract A: across restarts 3 and 4 the card does not return, the status stays cancelled, and the lost command is sent 0 times. |
| IS-6 | Met | The classifier is pure (no clock); mutation guards killed 20/20 with seed 149519414 (mutation.md). |
| IS-7 | Met | E-IN-2 is unchanged. Cases (d) and (i) show an instruct after a reconcile closure is accepted and leaves the work submitted. `stillClosed` drops the item once the reason changes (work.ts reconcileItems). |

## Notes (not blockers)

- **N1 (IS-8 / bug 282 IS-1, evidence gap):**
  - What the code does: in production, the closing rows D1/D2 need `children !== null`. `WorkWatcher.children` stays null until the watcher has seen an `omo.task.updated` extension_event for that bound work in the current OMO generation (work-watch.ts:344-346, 454-458; `pause()` clears it). The router drops non-UI events that arrive while the session is not bound (work.ts:693-702).
  - What OMO does: the installed OMO (~/.zigmini/omo/current, omo-task.js) emits a snapshot at session_start after its recovery and on store changes. It drops a snapshot that equals the one it sent last.
  - What is not proven: no contract or runtime test shows a real OMO work session making `children` non-null. Contract A's cancel closed through the existing `cancel_stopped` path, not D1. task-5.md:136 admits that null blocks closure.
  - Why it is not a blocker: the spec says null means keep (bug 282 G4), and I cannot prove that production never closes.
  - What F3 should do: verify D1 through a real gateway and OMO. Use a work with no children, a cancel that is not accepted, and an idle session, and check that it ends `cancelled / reconcile_cancel_unreachable`. Also check this after a gateway-only restart (OMO still up), which is the a2a758aa shape.
- **N2 (IS-6):** a reconcile closure is stored as an `observation` (spec-mandated, so a later report still applies). `unreportedWorkUpdates` filters out observations (store.ts:1726). Main is therefore not woken by a closure: it sees the closure in its work list, on the board note and in the web 상태 정리 row. The IS-6 wording ("closures ... reach main as alerts") is stricter than the normative bug 282 design. Confirm alerts do reach main.
- **N3 (IS-6):** Android was not changed and was not re-verified for rendering the reconcile note (task-12.md: "not re-verified"). The plan asked for this to be checked. Leave it to F3.
- **N4 (IS-3/IS-5):** the plan's default says the checkout fallback records `method: "deleted", why: "no_macos_trash"` in the audit. `AuditLine` has no `why`, and engine.ts:67-68 copies only `method` and `error`. So the audit shows `method: "deleted"` but not the why. The case is still identifiable.
- **N5 (IS-10):** GET /api/gc now runs `scan("web_open")`, which auto-SIGTERMs qualifying rpc daemons. The old read-only GET listed them as candidates, so old clients no longer see rpc-daemon rows. This matches N-2.
- **N6:** the last full `test:all` on record is the base baseline (baseline-test-all.md). There is no test:all or full mutation receipt at HEAD 76b21387. That belongs to F1/F3 and the dev-merge gate.

## Slop / overfit pass (remove-ai-slops, programming)

The skill files were not available in this session, so I applied their criteria directly.
- **Tests:** no deletion-only or tautological tests found in the new suites.
- **Source-text checks:**
  - gc-web.test.ts includes source-text checks on app.js and CSS. These are brittle and implementation-mirroring.
  - gc.test.ts asserts "no GC_PATH left in main.ts". This is a removal-verifying source check.

  Both are low value but follow the repository's existing pattern. Note only.
- **Production code:** `parseProcesses`, `parseLaunchctlPid`, `parseDockerSize` and `jsonLines` are justified boundary parsing. No unneeded extraction found.
- **Code review report:** I was not given an F2 code review report. I cannot confirm that it covers the same skill perspective (evidence gap).

## Checked artifact paths

- .omo/plans/housekeeping.md, .omo/plans/submitted-work-gc.md
- src/housekeeping/{types,engine,audit,registry,trash,api}.ts; collectors/{shared,orphan-test-process,worktree,docker-image,docker-build-cache,reconcile-work,rpc-daemon,db-backup}.ts; reconcile/work.ts
- diffs of src/main.ts, src/gc.ts, src/cli/doctor.ts, src/work.ts, src/work-watch.ts, src/store.ts (dev...HEAD)
- src/hub.ts:1115-1160 (notifyWorkUpdates), src/store.ts:1590-1599, 1725-1728
- web/gc.js (grouping and flags); test/unit/housekeeping-api.test.ts
- .omo/evidence/housekeeping/task-5.md, task-11.md, task-12.md, task-13.md, task-14.md, task-16.md, mutation.md, baseline-test-all.md
- ~/Developer/zigmini-gateway-wt/housekeeping-t13/.omo/evidence/housekeeping/01-ko-desktop-dark.png (viewed)
- docs/patch-notes-next.md (:180, :1244, bug 286), CHANGELOG.md diff
- ~/.zigmini/omo/current/node_modules/omo-ai/plugin/extensions/omo-task.js (read only, for when `omo.task.updated` is emitted)

## Exact evidence gaps

1. No real-OMO proof that D1/D2 can close a work in the production wiring (N1).
2. Android rendering of the reconcile notes was not verified (N3).
3. No test:all or full test:mutation receipt at HEAD 76b21387 (N6).
4. No F2 code-review report was given to me to cross-check slop coverage.
