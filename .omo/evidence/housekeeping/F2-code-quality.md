# F2 - Code quality review and AdversarialVerify of todos 13-16 (housekeeping)

Worktree `~/Developer/zigmini-gateway-wt/plan-housekeeping`, branch `feat/housekeeping`, HEAD `76b21387`, range `git diff origin/dev...HEAD` (origin/dev fetched 2026-11-04). Reviewer: omo-native-gate-reviewer (st_01a1a5b5). This was a read-only review. The only file written is this report.

## recommendation

**REJECT.** There are two blockers: one for todo 13 and one for todo 16. Todos 14 and 15 pass.

## originalIntent

The operator asked for one "정리 / Housekeeping" feature with two roles.
- **Reconcile** closes stuck works on evidence (bug 282).
- **GC** reclaims unused resources. Reclaimed files go to the Trash (bug 286), so nothing is deleted permanently.

The feature runs on events only, with no timers, and every action is audited. It must be visible in a natural Korean/English web screen. The docs, CHANGELOG and patch notes must describe exactly what shipped.

## desiredOutcome

1. The web "정리" screen shows the two groups and the reasons in natural text.
2. Only the 회수 rows can be picked, and irreversible rows carry a badge.
3. A restart contract test proves A-D.
4. The mutation guards hold.
5. EN/KO docs match each other and the UI.
6. The patch notes and CHANGELOG cite real commits and a correct status.

## userOutcomeReview

The web screen is mostly right. It groups by role, read-only rows and disabled rows behave correctly, the badge appears, and select-all ignores rows that cannot be picked.

The problem is the "kept" rows. Every candidate a rule keeps is sent to the UI, and the UI only knows a hand-picked subset of reason codes. On the operator's Mac, a running test suite or a failed stat therefore shows rows like `남은 시험 프로세스 | has_parent · 크기 알 수 없음` in the Korean UI.

The patch notes would mislead a release reviewer in two ways:
- All 12 commit hashes they cite are unreachable from the branch.
- Improvement 66 has two status lines that contradict each other: "fixed, waiting for release" and "worktree/Docker/test processes not started".

## blockers

### B1 - todo 13: raw reason codes appear in the UI
- **violatedCriterion:** plan Must have "Natural polite Korean and natural English strings in web i18n and server-text dictionaries for every new label"; todo 13 "Natural polite Korean / natural English".
- **Observation:** `roleView` sends every keep verdict to the UI as a kept row (src/housekeeping/api.ts:41-43). The web view shows `reasonLabel(k.why)`, which falls back to the raw code (web/gc.js:63). `REASON_CODES` (web/gc.js:19-24) does not list these keep codes that collectors emit:
  - orphan-test-process (src/housekeeping/collectors/orphan-test-process.ts:81-98): `has_parent`, `temp_path_exists`, `gone`, `pid_reused`, `other_user`, `no_temp_path`, `protected`, `protected_unreadable`, `stat_failed`, `ps_unreadable`, `not_npm_install`.
  - worktree (src/housekeeping/collectors/worktree.ts:78-98): `not_a_worktree`, `stat_failed`, `process_check_failed`.
  - docker (docker collectors): `docker_images_failed`, `docker_ps_failed`, `unreadable_candidate`.
- **Why it is reachable:** orphan-test-process `find` lists every own process with a `$TMPDIR/zgw-*` path in its arguments, whatever its parent (orphan-test-process.ts:66-77). Its triggers include `web_open`. So any running zgw test suite produces `has_parent` / `temp_path_exists` kept rows when the operator opens 정리.
- **Why the test misses it:** the gc-web test "reason codes read as natural text" checks only 13 hand-picked codes (test/unit/gc-web.test.ts, `for (const code of [...])`). It never compares the codes collectors emit with the dictionary, so it gives false confidence.
- **evidencePointer:** a scratch repro (not committed) with `bun -e`, `setLanguage("ko")` and `gcView` on a report with kept `why` values. Output:
  ```
  남은 시험 프로세스 | has_parent · 크기 알 수 없음
  남은 시험 프로세스 | temp_path_exists · 크기 알 수 없음
  남은 시험 프로세스 | stat_failed · 크기 알 수 없음
  남은 시험 프로세스 | process_check_failed · 크기 알 수 없음
  남은 시험 프로세스 | docker_ps_failed · 크기 알 수 없음
  ```
- **Possible fixes:** add labels for every keep code, or stop sending process kept rows to the UI. Either way, add a test that collects the keep codes from collectors and requires a label for each.

### B2 - todo 16: patch notes cite commits that are not on the branch, and improvement 66 has a contradictory status
- **violatedCriterion:** todo 16 "improvement 66 decisions 1-7 recorded with the answers above and status, bug 282 status"; task check "CHANGELOG/patch notes accuracy (bug numbers 282, 286, improvement 66)".
- **Observation 1:** the cited commits are unreachable. `git merge-base --is-ancestor <c> HEAD` fails for all 12 hashes the notes cite:
  - docs/patch-notes-next.md:180 (bug 282): 6f401beb, 35849701, 47abb952, 947a9eaf, 2cec6fff, f6160f0b.
  - :250 (bug 286): 2a6d62f9.
  - :1244 (improvement 66): d3018be7, 2a6d62f9, 8c428555, 829f8f74, 96edb021, 605bed1e, 947a9eaf, f6160f0b.

  The commits with the same subjects on this branch are:

  | Change | Cited | On the branch |
  | --- | --- | --- |
  | watch | 6f401beb | 08daf483 |
  | closeByReconcile | 35849701 | a12e18cf |
  | classifier | 47abb952 | 6544f215 |
  | reconcile wiring | 947a9eaf | 6d8bc125 |
  | i18n | 2cec6fff | d0ca68a1 |
  | API | f6160f0b | 75ae0c23 |
  | engine | d3018be7 | 23ccc2f1 |
  | trash | 2a6d62f9 | 1aafe54d |
  | port | 8c428555 | efe004ce |
  | orphan | 829f8f74 | c73da90a |
  | worktree | 96edb021 | 53bcd277 |
  | docker | 605bed1e | d2106371 |

  The improvement 66 list also leaves out the bug 282 commits and the todo 12-16 commits (web b9a7dfa0, contract 7f3befb8, mutation dca981f6, docs 0e0ac8f9).
- **Observation 2:** two status lines contradict each other. docs/patch-notes-next.md:1244 adds "수정 완료·배포 대기". The old line :1245 was kept unchanged. It still says "작업 카드…, worktree, Docker 이미지·캐시, 테스트 잔여 프로세스는 위 사용자 결정 1~7이 정해지지 않아 미착수입니다" and "나머지는 미배정 / 미정". That is now false.
- **evidencePointer:** the `git merge-base --is-ancestor` loop printed `inbranch=n` for each hash. `git log --oneline origin/dev..HEAD` shows the real hashes. See docs/patch-notes-next.md:180, :250, :1244 and :1245.

## AdversarialVerify

```json
{"todo":13,"verdict":"FAIL","failure_class":"user-visible raw codes (i18n coverage gap) + test that cannot catch it","evidence":"web/gc.js:19-24,63; src/housekeeping/api.ts:41-43; src/housekeeping/collectors/orphan-test-process.ts:66-98; src/housekeeping/collectors/worktree.ts:78-98","repro":"bun -e: setLanguage('ko'); gcView({roles:{reconcile:{candidates:[],kept:[]},gc:{candidates:[],kept:[{collector:'orphan-test-process',target:'pid 4: bun test /var/folders/x/zgw-contract-1/a',why:'has_parent',bytes:null}]}}}) -> sub 'has_parent · 크기 알 수 없음'","confidence":"high"}
{"todo":14,"verdict":"PASS","failure_class":null,"evidence":"test/contract/housekeeping.contract.test.ts:23 (no fixed sleep; waits use tail -F, line and exit events), :192 (A-C on every platform), :422 test.if(darwin) D, :496 ZGW_TRASH_BIN fake, :506-536 auto SIGTERM audit + operator trash audit, :538-549 finally cleans up (SIGTERM only); .omo/evidence/housekeeping/task-14.md base run 0 pass/2 fail at the alert and start-stop steps","repro":"not re-run (contract runs are out of scope); read the code and the evidence","confidence":"medium"}
{"todo":15,"verdict":"PASS","failure_class":null,"evidence":"test/unit/housekeeping-guards.test.ts (runs 49 guards unmutated); test/mutation/{housekeeping-engine,housekeeping-collectors,reconcile-work,reconcile-store}.test.ts, same template as gc.test.ts, per-mutant limit unchanged, one EQUIVALENT with a concrete reason; .omo/evidence/housekeeping/mutation.md (seeds, 20/20 killed each, same-seed replay, weakened-guard failure QA)","repro":"bun test test/unit/gc-web.test.ts test/unit/housekeeping-guards.test.ts test/unit/housekeeping-api.test.ts -> 75 pass 0 fail (this review, clean env); mutation not re-run (out of scope)","confidence":"medium-high"}
{"todo":16,"verdict":"FAIL","failure_class":"inaccurate release record (wrong commit ids, contradictory status)","evidence":"docs/patch-notes-next.md:180,250,1244 (12 unreachable hashes), :1245 (stale 'not started' status next to the new 'fixed' line)","repro":"for c in 6f401beb 35849701 47abb952 947a9eaf 2cec6fff f6160f0b d3018be7 2a6d62f9 8c428555 829f8f74 96edb021 605bed1e; do git merge-base --is-ancestor $c HEAD || echo $c; done -> prints all 12","confidence":"high"}
```

## Code-quality list

Blockers: B1 and B2 above.

Notes (not blockers):
1. **Clean result docs are wrong for the new API.** docs/operator.md and .ko.md say "An item that a rule now keeps comes back as failed with `kept:<why>`". That is true only for `/api/gc/clean` (src/housekeeping/api.ts:74-80). `/api/housekeeping/clean` returns a separate `kept` list (engine.ts:95-103), which the web shows as "규칙이 남긴 항목".
2. **One manual note is incomplete.** docs/manual.md says Work state rows "show the note 'Main will ask you to confirm'". Closed rows show "Closed from evidence" / "근거를 확인하고 정리했습니다" instead (web/gc.js candidateRow). The KO manual avoids this claim.
3. **Doc wording differs from the UI label for agent trash.** The docs say "agent trash / 에이전트 휴지통", but the web label is "Archived agent folder / 에이전트 보관 폴더". The label itself is older than this change. All quoted UI labels match i18n: Cleanup/정리, Work state/상태 정리, Reclaim/회수, Cannot be undone/되돌릴 수 없음, View log/기록 보기, Select all/전체 선택, Clean the selected items/선택한 항목 정리.
4. **The English actor label clashes with the group title.** In EN the actor is "Reconcile" while the group is "Work state". In KO both are "상태 정리". This is a small inconsistency.
5. **Some web tests pin the implementation.** test/unit/gc-web.test.ts asserts source substrings of app.js, for example `'mark.className = "gc-mark";'`, `box.disabled = !row.selectable;` and CSS selector names. That mirrors the implementation rather than testing behaviour. It follows an existing pattern in this file, so it is maintenance cost, not a defect. The behavioural logic (rowFlags, gcView, auditView) is covered by value tests and mutation regions.
6. **`rmSync` in tests.** The contract test uses `rmSync` on its temp root after all fixtures are gone (housekeeping.contract.test.ts:548), and new unit tests do the same for temp dirs. This matches the repo convention (27 of 70 contract files). The plan's no-`rmSync` guardrail is about housekeeping production code. There, the only `rmSync` is src/housekeeping/trash.ts:49, the documented db-backup checkout fallback.
7. **Guardrail greps are clean.**
   - src/housekeeping and web/gc.js have no `setInterval`/`setTimeout`, no `SIGKILL`, no shell, no `git worktree remove`, no `branch -d`, no `builder prune` and no `rm -f`.
   - The `setTimeout` calls in src/work.ts:489 and src/work-watch.ts:556 were already there; the diff adds no timer lines.
   - Trash paths are passed as one argv entry (`Bun.spawn` array; the osascript path uses `on run argv`).
   - The only `setInterval` in the new tests is a keep-alive inside a contract fixture child, not a scheduler.
8. **Guard share is above 20%.** gc-web adds 4 guard cases and 3 non-guard tests, and the contract test adds 2. Recounted with mutation.md's method: (49+4)/(169+3+2+49+4) ≈ 23%, so still ≥ 20%.
9. **Slop pass.** No deletion-only tests, tautologies or unnecessary production parsing were found in todos 13-16. Production web code adds only what the view needs (rowFlags, reasonLabel, auditView).

## Checks that passed

- **Bug numbers.** origin/dev's patch notes use 280-285, so 286 is the next unused number. The CHANGELOG Unreleased entries name 66, 282 and 286 and describe the shipped behaviour accurately.
- **EN/KO docs.** operator.md and .ko.md have the same sections, table rows and facts. The same holds for manual and README.
- **task-routing-design.md:238** matches bug 282 todo 8.
- **Privacy.** The `private-strings` test "every file git tracks" passed in this review (1 pass, SECURITY_BASELINE_SOURCE baseline). The earlier failure recorded in task-16.md is gone. The added diff lines contain no `/Users/` path and no user name.
- **Korean UI text** in web/i18n/gc.js reads naturally and politely, and the English text reads naturally. The only problem is the missing codes in B1.

## Checked artifact paths

- .omo/plans/housekeeping.md (todos 13-16, Must have / Must NOT)
- web/gc.js, web/gc.d.ts, web/app.js (gc section), web/index.html, web/style.css, web/i18n/gc.js, web/i18n/main.js
- test/unit/gc-web.test.ts, test/unit/gc-web.guards.ts
- test/contract/housekeeping.contract.test.ts
- test/unit/housekeeping-guards.test.ts, test/mutation/housekeeping-*.test.ts, test/mutation/reconcile-*.test.ts, test/fixtures/mutation.ts (enumerateMutants)
- src/housekeeping/api.ts, trash.ts, engine.ts, collectors/reconcile-work.ts, collectors/orphan-test-process.ts, collectors/worktree.ts, src/cli/doctor.ts
- CHANGELOG.md, README(.ko).md, docs/operator(.ko).md, docs/manual(.ko).md, docs/task-routing-design.md, docs/patch-notes-next.md
- .omo/evidence/housekeeping/task-14.md, task-16.md, mutation.md

## Exact evidence gaps

- I did not run the contract test, the mutation suites, test:all or gateways, as the brief excludes them. The verdicts for todos 14 and 15 rest on reading the code plus the executor evidence files.
- Two unit runs auto-detached and their output never came back to me:
  - test/unit/gc.test.ts, cli-doctor.test.ts, manual.test.ts and settings-i18n-web.test.ts
  - the full private-strings file, including the reachable-objects and npm-pack cases

  Only the 75-test web/guards/api run and the tracked-files privacy case were observed passing.
- I did not look at the task-13 screenshots.
- I did not confirm that the code review report shows a remove-ai-slops/programming criterion check. No code review report path was given in the input.
