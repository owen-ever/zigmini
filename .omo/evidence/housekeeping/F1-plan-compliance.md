# F1 - Plan compliance audit: .omo/plans/housekeeping.md

Reviewer: omo-native-gate-reviewer (st_01a1a5b4), read only (this file is the only write).
Tree: ~/Developer/zigmini-gateway-wt/plan-housekeeping, branch feat/housekeeping, HEAD 76b21387 (contains origin/dev 959e1606).
Diff: `git diff origin/dev...HEAD` (105 files, +11300/-343).
No ulw attempt dir is in use for this audit (as with the earlier housekeeping gate reviews), so the report is at the path the task names.

## recommendation

**APPROVE**

blockers: [] (no plan row fails on evidence I could reproduce or read; see "Evidence gaps" for the pre-merge items the plan's Commit strategy still owes)

## originalIntent

The operator wants one feature, "정리 / Housekeeping", with two roles:
- **Reconcile (bug 282):** close stuck unfinished works only on recorded evidence, with no time limit, and ask the operator through main when the evidence is ambiguous.
- **GC (improvement 66):** find unused resources at events. Act only on what the operator picks in the web list, except auto SIGTERM for old RPC daemons and orphan test processes. Move files to the macOS Trash instead of `rmSync`.

Every act is audited. A new target is one collector file plus one registry line. The feature runs no timers and never touches anything that is still in use.

## desiredOutcome

- Web settings "정리" shows two groups (상태 정리 / 회수) with counts, an irreversible badge on Docker images, disabled info rows, and a 20-line log.
- `/api/housekeeping` (+ `/api/gc` alias) and `zigmini doctor` show per-role counts.
- Worktrees and gateway Docker images are offered; the build cache size is shown only.
- Removals go to the Trash, and an audit JSONL is written.
- Docs, CHANGELOG and patch notes describe all of this, and bug 286 records the old `rmSync` defect.

## userOutcomeReview

The shipped tree delivers this.
- I read the engine, the contract, all 11 collectors, the API, the main.ts wiring, the doctor and the web module. They match the normative contract and the collector table row by row.
- The isolated-gateway QA in task-5.md and task-13.md shows the real API and web screen working end to end: fixture backup to the fake Trash, docker image rm, audit lines, and a build cache that cannot be selected.
- task-14.md shows the restart contract (A-C plus D on darwin): it fails on base and passes after.

Two user-facing deviations are acceptable but worth knowing (NOTE-1 and NOTE-2 below).
- The 회수 list also shows every kept item of every collector as a muted row.
- Opening the old `/api/gc` now auto-stops eligible daemons and orphans.

## Requested judgements (a)-(d)

| # | Question | Verdict | Evidence |
| --- | --- | --- | --- |
| a | Worktree test removes its own temp root with `rmSync` (test/unit/housekeeping-worktree.test.ts:11-16) vs plan Verification "All spawned processes and temp folders are stopped / moved to Trash" | **PASS (NOTE)** | Todo 2 of the same plan says: "so no test except the single real case touches ~/.Trash". CI ubuntu has neither `trash` nor osascript (todo 2). Read together, the Verification line means QA/contract temp roots (task-5/13 QA moved their roots with `/usr/bin/trash`), not every unit-test mkdtemp root. 15 changed/new test files use `rmSync` on their own temp roots, which is the repo norm. The Must NOT `rmSync` row is scoped to "anywhere in housekeeping" = production `src/housekeeping/**`, where the only `rmSync` is trash.ts:49 (the documented checkout db-backup fallback). Suggest rewording the Verification line so it no longer contradicts todo 2. |
| b | GET /api/gc counted as `web_open` (src/housekeeping/api.ts:153-155) | **PASS (NOTE-2)** | N-2 lists "web 정리 open" as an event. `/api/gc` is the old web's 정리 view (IS-10: old clients keep working). Effect: an old client's GET now auto-SIGTERMs rpc-daemon/orphan when their rules hold, and those rows drop out of the list. Base GET was read only. This is consistent with N-2's auto exception, it is documented (task-5.md "Intended difference", docs/operator.md "a call to GET /api/gc counts as opening Cleanup"), and src/gc.ts `report()` itself still never signals (todo 3 guard). |
| c | Kept items of every gc collector shown as muted rows (web/gc.js:105-125, style.css `.gc-row.readonly`) | **PASS (NOTE-1)** | The Must have row asks for "disabled rows for keep-only info candidates" (the build cache). Showing all kept items is a superset that the plan neither requires nor forbids. Group counts and the summary count open candidates only (gc.js:126-129), and select-all uses `:enabled` (app.js:4302, 4323), so kept rows can never be cleaned. UX risk: on an npm install every linked worktree of a work repo that fails a rule (e.g. `younger_than_7_days`, `not_merged_into_dev`) and every live test runner that names a `zgw-` temp path (`has_parent`) shows up as a muted row, which can be noisy. task-13.md records this and proposes a disclosure as a follow-up. This is a scope/UX choice, not a plan violation. |
| d | update_end hook location (src/main.ts:1031-1035: `UpdateWatcher.publish`, `e.type === UPDATE_RESULT` -> `scan("update_end")`) | **PASS** | Todo 5 says: hook "next to src/update/handoff-system.ts:211-213; if no in-process point exists, the post-update gateway start covers it - record which in evidence". handoff-system runs in the helper process. The chosen in-process point is the gateway's update-result announcement, which adds no timer (it reuses the existing 1 s `updateTick`). The start scan (main.ts:1058) is the fallback when the result is older than 10 min. Both are recorded in task-5.md "Where update_end hooks in". |

## Todos 1-16

| Todo | Verdict | Code | Evidence |
| --- | --- | --- | --- |
| 1 Contract, engine, audit | PASS | types.ts:1-19 matches the plan contract verbatim (+ BoundCollector :22-31). engine.ts:74-90 scan: trigger filter, auto-only act. :92-119 clean: re-survey, keep->kept, confirm_through_main, missing. :47-57 throw isolated + one error line. :60-71 one audit line per act. audit.ts:29-31 `<home>/logs/housekeeping.jsonl`, :26-27 tail 100/1000. No WorkRouter/Store import, no timers. | task-1.md (16 cases, red/green); housekeeping-wave1-gate-review.md |
| 2 Trash executor | PASS | trash.ts:36-42 order ZGW_TRASH_BIN -> /usr/bin/trash -> osascript `on run argv` (path as argv). :45 relative/`..` rejected. :47-51 no tools: rmSync only for db-backup, `deleted`/`no_macos_trash`. :54 non-zero -> ok false. gc.ts systemGcDeps `remove` -> injected trash (no rmSync import). | task-2.md (red on base gc.ts, real Trash case with EPERM handling, skipIf) |
| 3 Port six kinds | PASS | collectors/{db-backup,omo-version,update-file,temp-dir,agent-trash,rpc-daemon}.ts; shared.ts:114-149 gcCollector (judge re-runs the rule, PROTECTED_SEGMENTS :23, guarded :73). registry.ts:29. gc.ts re-exports only; `report()` never acts. | task-3.md; t3-t4-t6-t7 gate review (rules textually identical to base). I checked all 1133 MUTATION_REGIONS anchors across test/unit/*.guards.ts against HEAD: 0 missing (scratch script outside the repo, trashed). |
| 4 Orphan test process | PASS | orphan-test-process.ts:59-111: npm only, ppid 1, same user, temp path ENOENT, protected pids (launchctl labels + omo/current, :181-200), ps/stat failure -> keep, SIGTERM only (:202). | task-4.md (19 cases); contract D in task-14.md |
| 5 API, triggers, doctor | PASS | api.ts:133-162 routes, `bad_trigger`, `selection_required`/`unknown_collector`, audit cap 1000. gcView/gcCleanResult adapters :68-81. main.ts:1058 start, :1034 update_end, :704 web routes, :351 work_event. doctor.ts per-role counts via `?trigger=doctor`. No gc notify. | task-5.md (isolated-gateway curl QA, deep-equal of old /api/gc); t5-t12 gate review |
| 6 Worktree | PASS | worktree.ts:72-101 judge order: linked, not locked, mtime > 7 d, no unfinished work cwd, merge-base --is-ancestor dev, clean status, ignored `.omo/evidence`/`secrets` empty, lsof+ps (:182-190). :135-143 act: re-judge, trash, `git worktree prune`. No `worktree remove`, no branch deletion. workRepos from store in-process (main.ts:107-123, npm only). | task-6.md (real temp git repo, 14 cases) |
| 7 Docker | PASS | docker-image.ts:68-114: npm + `docker info`, protected dev/previous/<none>, `ps -a --filter ancestor` empty, `image rm` without -f, reversibility irreversible. docker-build-cache.ts: judge always keep `shared_with_other_projects`, act `info_only`. | task-7.md |
| 8 Reconcile classifier | PASS | reconcile/work.ts:59-119: guards then rows D1, D2, A3, A1, A4, A2, K; no clock. | task-8.md (49 cases incl. A4); wave1 gate review |
| 9 Store.closeByReconcile | PASS | store.ts closeByReconcile (diff +1552-1579): immediate transaction, expectedSeq, settles pending/sending/unknown, observation `reconcile:<reason>:<id>`, no schema change. | task-9.md |
| 10 Watcher alignment | PASS | work-watch.ts:217 `command_admission_failed`; :193 reconcile_* note; RECONCILE_NOTES :121. | task-10.md |
| 11 Reconcile wiring | PASS | work.ts:889 children, :923 closeByReconcile, :931-933 alert `reconcile: true`, `source: "watcher"`, :944 audit actor `reconcile`, :841 reconcileItems. reconcile-work.ts collector (operator_via_main, act -> confirm_through_main). Registered registry.ts:50; children wired main.ts:349. | task-11.md (cases a-i); task-11 gate review |
| 12 Reconcile labels | PASS | work-watch.ts:130 RECONCILE_CONFIRM_SUMMARIES ko/en; work.ts uses `say(...)`. | task-12.md; t5-t12 gate review |
| 13 Web "정리" | PASS | web/gc.js:83-129 (rowFlags, candidateRow, keptRow, gcView), app.js:4302/4323 `:enabled`, :4408/4442/4462 housekeeping paths, index.html:256-259 audit button/list, i18n/gc.js:14-18, 80-84. | task-13.md (16 gc-web cases, 4 new guards, mutation seed 97365169 16/16, Aside QA log, 11 screenshots). The PNGs are gitignored and exist in ~/Developer/zigmini-gateway-wt/housekeeping-t13/.omo/evidence/housekeeping/ (11 files), not in this worktree. |
| 14 Restart contract | PASS | test/contract/housekeeping.contract.test.ts: A-C on all platforms, D `test.if(darwin)`, npm kind from `generations/g1`, fake ZGW_TRASH_BIN. | task-14.md: 2 pass twice; base `0 pass, 2 fail` at the A alert step and D start-stop step (both as the plan requires) |
| 15 Mutation guards | PASS | 4 guard files + 4 suites (test/unit/housekeeping-{engine,collectors}.guards.ts, reconcile-{work,store}.guards.ts; test/mutation/*.test.ts). | mutation.md: fresh seeds, 20/20 killed in every suite, same-seed replay identical, weakened-guard failure QA, 1 equivalent mutant with a concrete reason, per-mutant limits unchanged. Guard share: mutation.md gives 49/218 = 22.5 % for todos 1-12. Recounted with todos 13-14: gc-web.test.ts 6 -> 9 plain (+3), gc-web.guards.ts 3 -> 7 (+4), contract +2, so 53/227 = 23.3 % >= 20 %. |
| 16 Docs | PASS (NOTE-3, NOTE-4) | docs/operator.md:383 "Housekeeping" + operator.ko.md "정리" (same commit 0e0ac8f9), manual/README both languages, task-routing-design.md section 9, CHANGELOG Unreleased (66, 282, 286), patch-notes 66 decisions N-1..N-4 + answers 1-7, 282 status, new bug 286 (number checked against origin/dev). | task-16.md. Its 3 private-string findings in plan files: the tracked-files privacy test now passes (my run, see below). |

## Must have

| Row | Verdict | Pointer |
| --- | --- | --- |
| All bug 282 Must have under the new names | PASS | classifier + closeByReconcile (todos 8, 9); alerts `source: "watcher"`, `reconcile: true` (work.ts:933); observation sourceKey `reconcile:<reason>:<commandId>` (store.ts closeByReconcile); dedupe via recordWatchAlert (work.ts:931); S1 `command_admission_failed` (work-watch.ts:217); ko/en labels (work-watch.ts:121,130) |
| src/gc.ts re-exports, no duplicated logic | PASS | gc.ts diff: rules removed, `export { ... } from "./housekeeping/collectors/..."` |
| /api/housekeeping (GET/POST clean/GET audit), /api/gc old shape, /api/gc/clean `{ids, kinds}` | PASS | api.ts:133-162; report shape `{kind, roles:{reconcile, gc:{total, bytes, counts, candidates}}}` + `kept`/`collectors` (superset) :22-30 |
| Web: two groups, select-all/tooltips kept, disabled keep-only rows, irreversible badge, audit 20 lines | PASS | gc.js:83-129, app.js:4302/4323/4442, i18n/gc.js:14-18/80-84; task-13 Aside log |
| Natural ko/en strings for every new label | PASS | i18n/gc.js, main.js `settings.gc.audit*`, work-watch.ts Text entries; tsc/dictionary parity tests (task-13) |

## Must NOT have

| Row | Verdict | Pointer |
| --- | --- | --- |
| No setInterval/setTimeout scheduler, no age threshold for works | PASS | grep over src/housekeeping: none. serialize() is a promise chain (api.ts:100-122). reconcile/work.ts has no clock. update_end reuses the existing `updateTick`. |
| No SIGKILL; no signal to current gateway/bridge/OMO | PASS | grep: SIGKILL only in a comment (rpc-daemon.ts:6). The orphan collector protects self, launchd pids and omo/current (orphan-test-process.ts:181-200). The rpc-daemon rule is unchanged from base (bug 62 `stop` verdict). |
| No rm -rf / rmSync / worktree remove / branch -d / builder prune / image rm -f in housekeeping except checkout db-backup | PASS | the only rmSync is trash.ts:49 (db-backup gate :48); none of the others appear |
| No production DB from another process; reconcile and worktree cwd reads in-process | PASS | main.ts:107-123 `workCwds` via the in-process store; reconcile `items: () => work.reconcileItems()` |
| No new WorkStatus, no schema change, no Android change | PASS | the diff has no CREATE/ALTER and no WorkStatus edit; `git diff --stat -- android` is empty |
| No auto act for operator collectors; no new inbox decision type | PASS | engine.ts:79 acts only for `confirmation === "auto"`; no inbox/decision-type additions in the src diff |
| No change to production gateway, engine, a2a758aa | PASS (by evidence) | every task file records isolated homes, free ports and fake trash/docker. I found no counter-evidence. |

## Decisions

| Row | Verdict | Pointer |
| --- | --- | --- |
| D-1 no time limit | PASS | reconcile/work.ts header + no clock; worktree age applies only to resources (IS-7) |
| D-2 failed/cancelled + reason, no schema change | PASS | closeByReconcile `status: "failed" \| "cancelled"` |
| D-3 decidable -> close with evidence, ambiguous -> confirm via main | PASS | classify close/confirm; work.ts:923/931 |
| D-4 existing leftovers handled by the same code | PASS | T2 restart reconcile (task-11 case b, contract A) |
| N-1 names, /api/gc alias, section title 정리 | PASS | api.ts paths; Names table applied (reconcile_* everywhere); index.html section unchanged. The English role label is "Work state" (i18n/gc.js:14); N-1 names only the Korean label and the code name. |
| N-2 events only, operator picks, auto SIGTERM for rpc-daemon/orphan, no timer, no night notification | PASS | triggers main.ts:1058/1034/704/351, doctor; confirmations shared.ts:126, orphan :63 |
| N-3 retention values + worktree 7 d | PASS | shared.ts:15-20, worktree.ts:15 |
| N-4 worktree + docker image scope, build cache info only | PASS | todos 6, 7 |

## Remove-ai-slops / programming pass (direct)

- **Tests:** no deletion-only or tautological tests found in the diff. The static property tests (worktree :77, orphan) pin values the engine consumes. Source-text checks of app.js/main.ts in gc.test.ts and gc-web.test.ts continue an existing repo pattern and are brittle, but cheap.
- **Production:** no speculative abstraction. `serialize` is justified by multiple trigger sources. `gcTotal` in doctor.ts is now dead in production (tests only), which is minor maintenance burden (noted already in the t5-t12 gate review).
- **Code review report:** none was supplied to this audit, so I cannot confirm that its skill-perspective coverage exists. The check above stands in for it.

## Notes (non-blocking)

- **NOTE-1 (c):** all kept items are muted rows. This can be noisy on an npm install with many worktrees or live test runners; a follow-up could add a disclosure.
- **NOTE-2 (b):** GET /api/gc is no longer read only (it runs the web_open scan, with auto SIGTERM). This is intended and documented.
- **NOTE-3:** the docs/patch-notes-next.md commit hashes are stale. Entries 66, 282 and 286 cite 6f401beb, 35849701, 47abb952, 947a9eaf, 2cec6fff, f6160f0b, 2a6d62f9, d3018be7, 8c428555, 829f8f74, 96edb021 and 605bed1e. Each exists as an object, but `git merge-base --is-ancestor <c> HEAD` fails for all 12, because the branch history was rewritten. The commits that actually landed are, for example, 08daf483, a12e18cf, 6544f215, 6d8bc125, d0ca68a1, 75ae0c23, 1aafe54d, 23ccc2f1 and efe004ce. Once the old branches are deleted, these references dangle. Fix this before the dev merge. Todo 16 does not require hashes, so this is not a blocker.
- **NOTE-4:** commit 76b21387 edits only English docs (manual.md, operator.md) to match the UI labels "Work state" and "Main will ask you to confirm". The Korean docs already use 상태 정리, so the pair stays consistent. The project rule "change both in the same commit" is about content changes; this is a one-language label fix. Wording drift: manual.ko.md:303 says "main이 어떻게 할지 묻습니다", while the UI note is "main이 확인을 요청합니다". The meaning is the same.
- **NOTE-5:** registry order is the old /api/gc order with the new collectors appended, not the table's row order. The table has no order contract.
- **NOTE-6:** the Verification line "temp folders moved to Trash" contradicts todo 2's rule that no test except the real case touches ~/.Trash. Reword the plan line (see judgement a).

## Privacy check run by this reviewer

Command: `env -u ZIGMINI_HOME -u ZGW_HOME bun test test/unit/private-strings.test.ts` (single unit file; not test:all).

- "every file git tracks has no private string, home folder path or user name of this Mac": **pass** (49.8 s). The 3 plan-file findings recorded in task-16.md no longer reproduce.
- "every commit, tag and file reachable from the refs ...": **pass** (252.8 s).
- "the files npm would pack and the APK sources have no private string": **timed out (5000 ms limit, 7.7 s)** in the full-file run while another session ran the same test file in parallel. Rerun alone (`-t "files npm would pack"`): **pass in 3.3 s**. This matches task-16.md. It is a load-sensitive 5 s timeout, not a finding, and it is not in the base failure list, so the dev-merge test:all should run with no other heavy job in parallel.
- Totals of the full-file run: 27 pass, 1 fail (the timeout above). Log was in /tmp and was moved to the Trash.

## Evidence gaps (exact)

1. **test:all on HEAD 76b21387:** not recorded. Todos 12 and 16 name test:all in their acceptance, and the plan's Commit strategy requires `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all` before the dev merge. baseline-test-all.md has only the base run (3465 pass / 3 known failures). I was told not to run it.
2. **Full `bun run test:mutation` (fresh seed) on HEAD:** not recorded. mutation.md covers the 4 new suites on the t15 branch (todos 1-12). task-13.md covers gc-web on the t13 branch. Neither run was on the merged HEAD with origin/dev. My static anchor check (1133 anchors, 0 missing) rules out `mutation_anchor_missing`, but not survivors.
3. **Screenshots:** they are not in this worktree (gitignored). They exist only in the housekeeping-t13 worktree.
4. **Code review report and manual QA matrix:** not supplied. F2/F3 own them.
5. **Real Finder/osascript fallback:** exercised only through injected tools (todo 2).

## Checked artifact paths

- `.omo/plans/housekeeping.md`, `.omo/plans/submitted-work-gc.md` (Must have / Must NOT)
- `src/housekeeping/{types,engine,audit,registry,trash,api}.ts`, `src/housekeeping/collectors/*.ts`, `src/housekeeping/reconcile/work.ts`
- diffs of `src/main.ts`, `src/gc.ts`, `src/cli/doctor.ts`, `src/store.ts`; `src/work.ts` (reconcile lines), `src/work-watch.ts`
- `web/gc.js`, `web/app.js` (cleanup block), `web/index.html`, `web/style.css` diff, `web/i18n/gc.js`
- `test/unit/housekeeping-worktree.test.ts`, `test/fixtures/mutation.ts` (region), every `test/unit/*.guards.ts` (anchor scan), `test/mutation/` listing
- docs diff (CHANGELOG, patch-notes-next, task-routing-design), commits 0e0ac8f9 and 76b21387
- `.omo/evidence/housekeeping/task-{1..14,16}.md`, `mutation.md`, `baseline-test-all.md`
- `.omo/evidence/housekeeping-{wave1,t3-t4-t6-t7,task-11,t5-t12}-gate-review.md`
