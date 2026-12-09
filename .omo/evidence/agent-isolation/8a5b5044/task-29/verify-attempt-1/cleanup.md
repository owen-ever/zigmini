# task-29 verify attempt 1: cleanup

- Worktree: no product, test or doc file edited; only this evidence folder and task-29/verify-attempt-1.json were added. No commit, no push, real index untouched (all git staging used a temporary GIT_INDEX_FILE in the scratch copy).
- Scratch root ~/Developer/zigmini-gateway-wt/t29-verify1-root (APFS clone of the worktree, cloned node_modules, scratch scripts, temporary index, scan outputs) removed with rm after checking its real path.
- The probe test file lived only in the scratch copy and was removed before the Android run; its source is kept here as probes/blocked-probe.test.ts.txt.
- Heavy commands (all finished, exit files in gates/ and probes/): tsc, t05/t11/t08 units, doc/i18n units, blocked probe (test slot); ./android/build.sh test twice (android slot; run 1 all UP-TO-DATE, not counted). Disk and fseventsd before/after in gates/measure.log (66-67 GiB free throughout).
- Engine input: the gfix verifier's E2 revision-3 engine under ~/Developer/zigmini-gateway-wt/gfix2-verify1-root was read only (buildEngineClone copies it); nothing written there.
- $TMPDIR: no zgw-* or zigmini-* folder newer than this run's start remains.
- ~/.zigmini: nothing written by this run except heavy-slot records. 8 new entries appeared under ~/.zigmini/cache/node-compile-cache during the run window while other sessions also ran heavy commands; attribution not proven, not deleted (same as bug 536).
- Production: only the scan's read-only baseline revision probe (answered 200). ~/.zigmini/data never opened.
- No background shell session or process of this run is left (pgrep on the scratch root: none).
