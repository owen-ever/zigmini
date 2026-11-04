# Housekeeping final gate re-review (fixes for earlier blockers)

Worktree ~/Developer/zigmini-gateway-wt/plan-housekeeping, branch feat/housekeeping, HEAD b87b1407. Date 2026-11-04.
Scope: only the fixes for F2 B1, F2 B2 + F4 B1, F3 F-1, plus a spot check of the F2 doc notes. Read-only apart from this file.

## recommendation

REJECT. One blocker remains, and it is small: F2 B1 is fixed for every list row and kept row, but the 기록 보기 (audit)
rows still show raw codes for new codes that `src/housekeeping/trash.ts` and the worktree collector emit, and the
new test does not read those files. B2/F4 B1 and F3 F-1 are resolved.

## originalIntent / desiredOutcome

- originalIntent: the earlier gate found (1) raw reason codes on the web 정리 screen, (2) patch-note hashes not on the
  branch and a stale improvement 66 status, and (3) idle works without sub-tasks that never got reconcile
  confirms or closures after a gateway-only restart. The user wants each one actually fixed.
- desiredOutcome: every code that can appear on the 정리 screen reads as natural Korean and English, with a test that
  fails when someone adds an unlabeled code. Patch notes cite only commits on this branch and give a consistent
  status. After a restart, an idle work learns its child count from OMO. When OMO cannot answer, the work stays
  kept, and no timers are added.

## blockers

1. **F2 B1 (residual)**
   - violatedCriterion: `.omo/plans/housekeeping.md:132`, Must have: "Natural polite Korean and natural English
     strings in web i18n and server-text dictionaries for every new label". This is also the re-review brief's check:
     "every code emitted by src/housekeeping/** has ko+en labels and the test reads codes from source so a new
     unlabeled code fails".
   - observation: `web/gc.js:160` renders an audit row's `line.error` through `reasonLabel`. These codes emitted
     under `src/housekeeping/**` have no `gc.reason.*` entry in `web/i18n/gc.js`, so the row shows the raw code:
     - `src/housekeeping/trash.ts:45` `path_rejected`
     - `src/housekeeping/trash.ts:48` `no_macos_trash`
     - `src/housekeeping/collectors/worktree.ts:139` `trash_failed`
     - `src/housekeeping/collectors/worktree.ts:137` `kept:<why>` (a template)

     `trash.ts` (1aafe54d) and `worktree.ts` (53bcd277) are both new on this branch (`git merge-base --is-ancestor`
     against base e70d33de: branch-only). The test extractor `emittedReasonCodes()` (`test/unit/gc-web.guards.ts:48-58`)
     scans only `collectors/*.ts`, `engine.ts`, `api.ts` and `reconcile/work.ts`. It does not read `trash.ts`, and its
     regex `(?:keep\(|why: |reason: |error(?::| =) )"..."` misses the `?? "code"` fallbacks. So the claim that "a new
     unlabeled code fails" is not true for these codes.
   - evidencePointer: a probe that called `auditView` from `web/gc.js` with the default language printed:
     `Operator · Temporary folder · zgw-a · Failed: no_macos_trash`, `... Failed: path_rejected`,
     `... Failed: trash_failed`, `... Failed: kept:in_use`. A labeled control code printed `... Failed: Old tag, not dev or previous`.
     The extractor output lists 49 codes and none of the four.
   - reachability (for whoever decides; it is not part of the criterion): on a macOS npm install, `osascript`
     always exists, so `no_macos_trash` needs a host with neither trash command. `path_rejected` needs a relative
     path. `trash_failed` is a fallback the trash code never returns today. `kept:<why>` needs the worktree to change
     between the clean-time judge and act. All four are rare, but all four are new codes shown raw on the 정리 screen.
   - minimal fix: add ko+en `gc.reason.path_rejected`, `no_macos_trash`, `trash_failed` (and `act_failed` if it is
     ever rendered). Map `kept:<why>` to `reasonLabel(why)` in `auditRow`, or label it. Extend `emittedReasonCodes()`
     to `trash.ts` and to `?? "code"` fallbacks.

## Per-blocker verdicts

| Earlier blocker | Verdict | Evidence |
| --- | --- | --- |
| F2 B1 raw reason codes (1baf1053) | Unresolved (partly fixed) | Fixed: all 49 extracted codes have ko+en entries (`web/i18n/gc.js:34-57` en, `124-147` ko). `REASON_CODES` is now derived from the dictionary (`web/gc.js:21`). The test reads source (`test/unit/gc-web.test.ts:69-82`, guard `gc-web.guards.ts:113-118`). Candidate `reason`s and kept `why`s on list rows are covered, and the reconcile classifier `keep(...)` whys never reach the web: `collectors/reconcile-work.ts:41-44` forwards only close/confirm reasons. Residual: see blocker 1 (audit rows). |
| F2 B2 + F4 B1 patch-note hashes, section 66 status (3e4f49da, bf40a4e0) | Resolved | Every 8-hex token in the 282 (`docs/patch-notes-next.md:172-183`), 286 (`245-252`) and 66 (`1200-1268`) entries that resolves to a commit is an ancestor of HEAD: 08daf483, a12e18cf, 6544f215, 6d8bc125, d0ca68a1, 75ae0c23, c1433846, 1aafe54d, 23ccc2f1, efe004ce, c73da90a, 53bcd277, d2106371, ae73e468, f879c958. The other tokens are work/command ids, not commits. Section 66 has no "미착수". Its status lines `1265-1266` both say 수정 완료·배포 대기, consistent with 282 and 286 and CHANGELOG lines 6-9. |
| F3 F-1 child count after a gateway-only restart (c1433846) | Resolved | `src/work.ts:534` calls `learnChildren` after every bind. `src/work.ts:550-561` sends one `omo.task.list` by the durable session id. It forwards only a current answer that has a `tasks` array, then calls `schedule`. A refusal (`OmoCommandError`), a not_found answer, a stale binding or no answer leaves the count unknown. Other errors go to `fail()`, which logs and does not swallow. `src/work-watch.ts:461-473` shares `setChildren` and ignores calls while not observing. `src/main.ts:350` wires it. The diff adds no `setTimeout`/`setInterval`. The classifier rule "unknown -> keep" is unchanged (`src/housekeeping/reconcile/work.ts:76`). Tests: I ran `work.test.ts`, `gc-web.test.ts` and `work-watch.test.ts` at HEAD: 148 pass, 0 fail. In a temp `git archive` export with the `learnChildren` call removed, `work.test.ts -t F-1` gave 0 pass, 5 fail, so the tests catch the regression. Contract scenario E (`test/contract/housekeeping.contract.test.ts:371-471`) asserts the A2 confirm and the D2 close after the restart, and asserts OMO >= 5.1.38. I did not run it (forbidden); its recorded run is in `fix-children.md` (before the fix 1 fail, after 3 pass). |

## F2 doc notes spot check (bf40a4e0): match

| Doc text (EN / KO) | Dictionary |
| --- | --- |
| "Main will ask you to confirm" / "main이 확인을 요청합니다" | `gc.reconcileNote` (`web/i18n/gc.js:16`, `106`) |
| "Closed from evidence" / "근거를 확인하고 정리했습니다" | `gc.reconcileClosed` (`17`, `107`) |
| "archived agent folders" / "에이전트 보관 폴더" | `gc.agentTrash` (`8`, `98`) |
| "kept by a rule" / "규칙이 남긴 항목" (kept list shape `{id, why}`, matches `engine.ts:21`) | `gc.keptCount` (`76`, `166`) |
| "Work state" / "상태 정리", "Reclaim" / "회수" | `gc.role.*` (`14-15`, `104-105`) |
| "View log" / "기록 보기", "Select all" / "전체 선택" | `web/i18n/main.js:445,448` |

NOTE (not a blocker): `docs/operator.ko.md:444` has the typo "셱니다"; it should be "셉니다".

## userOutcomeReview

After a restart, the user now gets the confirm and the closure they asked for (bug 282), and the patch notes are
trustworthy. On the 정리 screen, every candidate and kept row reads as Korean or English. Only rare failure lines in
기록 보기 can still show `no_macos_trash`, `path_rejected`, `trash_failed` or `kept:<why>`, and the guard test the
fix added would not catch them.

## Overfit/slop pass (remove-ai-slops / programming criteria, applied directly)

- The new tests check behavior, not implementation. The F-1 unit tests use the real `WorkWatcher` and assert store
  status and audit lines. The label test asserts labels for codes read from source. Neither is tautological or
  deletion-only.
- The `test/unit/gc-web.test.ts:71-73` spot list duplicates part of the extractor output. It is a sanity anchor and
  cheap: NOTE.
- `web/gc.js:21` derives `REASON_CODES` from the dictionary keys, which removes a duplicate list. This is not
  unnecessary extraction.
- `web/i18n/gc.d.ts` is a 4-line type shim the test import needs. Fine.
- I did not re-check the code review report's own skill-coverage section; this re-review covers fixes only.

## Checked artifact paths

- src/housekeeping/{trash.ts, engine.ts, api.ts, reconcile/work.ts, collectors/reconcile-work.ts, collectors/worktree.ts, collectors/shared.ts}
- src/work.ts, src/work-watch.ts, src/main.ts, src/gc.ts
- web/gc.js, web/i18n/gc.js, web/i18n/gc.d.ts, web/i18n/main.js
- test/unit/gc-web.guards.ts, test/unit/gc-web.test.ts, test/unit/work.test.ts, test/contract/housekeeping.contract.test.ts (read only)
- docs/patch-notes-next.md, CHANGELOG.md, docs/manual{,.ko}.md, docs/operator{,.ko}.md
- .omo/evidence/housekeeping/fix-children.md, .omo/plans/housekeeping.md:132

## Evidence gaps

- I did not rerun contract scenario E, test:all or test:mutation (forbidden by the brief). Their recorded results
  (fix-children.md; test:all 3703/1 pre-existing; mutation 149/153 in files this branch does not change) are
  accepted unverified.
- I did not prove whether the four unlabeled codes are reachable on a real install; the reachability notes come
  from reading the code.
