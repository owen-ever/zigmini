# Bug 448 reproduction logs (work 05933237)

Contract test `test/contract/run-resume-deferred-turn.contract.test.ts` on branch `fix/bug448-paused-child-resume-05933237`
(commit 50b6be3e, not in dev). Engine before the fix: dev manifest revision 3 build (5.1.79-zgw.3). Home paths are written as `~`,
temp paths as `$TMPDIR`; slot-wait lines are removed.

| File | Run |
| --- | --- |
| e2e-protocol.txt | Harness host capabilities (get_protocol_info). |
| e2e-output.txt | Child execution mode with a category child (process). |
| e2e-before.txt | Four cases with a host-session child: compaction, reopen, second Stop (early, waiter defect), plain. |
| e2e-before-repause.txt, e2e-before-repause-diag.txt | Second Resume before the first resume turn ended: no hold release (bug 459). |
| e2e-after-repause.txt | Same case on the revision 4 engine: same result. |
| e2e-before-late.txt | Second Resume after the first resume turn ended: completed. |
