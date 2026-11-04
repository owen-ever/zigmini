# Task 16 - Docs, CHANGELOG, patch notes

Plan: .omo/plans/housekeeping.md todo 16 (+ .omo/plans/submitted-work-gc.md todo 8). Branch feat/housekeeping-t16, worktree ~/Developer/zigmini-gateway-wt/housekeeping-t16.

## Files
- docs/operator.md / docs/operator.ko.md: new section "Housekeeping" / "정리" (roles, events, collector table, auto SIGTERM only for rpc-daemon and orphan-test-process, Trash and the three permanent cases, audit file, web screen, API, /api/gc alias, doctor).
- docs/manual.md / docs/manual.ko.md: "Cleanup" paragraph now describes the two groups, Trash, irreversible badge, disabled info rows, view log.
- README.md / README.ko.md: the cleanup bullet (no /api/gc mention existed) now lists worktrees and Docker images and links the operator section.
- docs/task-routing-design.md section 9: unexpected session_closed is judged by reconcile (bug 282 todo 8).
- CHANGELOG.md Unreleased: improvement 66, bug 282, bug 286.
- docs/patch-notes-next.md: improvement 66 decisions N-1..N-4 and answers to 1-7, status; bug 282 status and commits; new bug 286.

## Bug number
`git fetch -q origin; git show origin/dev:docs/patch-notes-next.md | grep '^### 28'` -> 280..285 used. Used 286 (CONFIRMED).

## Labels assumed (web screen from todo 13 not yet in this tree)
Existing (CONFIRMED web/i18n/main.js:444-449): Cleanup/정리, Select all/전체 선택, Clean the selected items/선택한 항목 정리.
Assumed (GUESS, must match todo 13): Reconcile/상태 정리, Reclaim/회수, Cannot be undone/되돌릴 수 없음, View log/기록 보기, reconcile row note "main asks you to confirm"/"main이 확인을 요청합니다". Doctor ko labels "정리 후보 (회수)", "정리 후보 (상태 정리)" from task-5.md; English doc names no doctor label.

## Tests
Command: env -i HOME PATH USER LOGNAME SHELL=/bin/zsh TMPDIR LANG=en_US.UTF-8 bun test test/unit/manual.test.ts test/unit/doc-links.test.ts test/unit/private-strings.test.ts test/unit/package-shape.guards.ts test/unit/manual.guards.ts
- Result: 41 pass, 3 fail.
- doc-links, manual: all pass.
- private-strings "every file git tracks" and "every commit, tag and file reachable": fail with 3 private-term findings, all in files this todo did not change: .omo/plans/housekeeping.md:5, .omo/plans/submitted-work-gc.md:5, :51 (CONFIRMED, test output). Orchestrator-owned plan files; not edited here.
- private-strings "files npm would pack": timed out (5000 ms) under parallel load; alone it passes (1 pass, 3.8 s) and npm pack --dry-run exits 0 (CONFIRMED).
