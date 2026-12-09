# task-29 cleanup

- node_modules (APFS clone of the int worktree's) removed with rm after checking its real path is this worktree's node_modules and untracked.
- Owned headless Chrome: 9 screenshot runs, each exited on its own (perl alarm 60 s); no process with the profile left (pgrep). Profile folder under scratch removed.
- QA web server: Bun.serve on 127.0.0.1 ephemeral port inside the eval kernel, stopped after each capture set.
- Heavy commands: tsc (test slot), unit x2 (test slot), ./android/build.sh test (android slot); all finished, exit files in step0/ and gates/. Disk before/after: see H.md measurements (about 67 GiB free throughout, fseventsd idle).
- $TMPDIR: one folder from this work, zgw-t11-engine-9HDa2m (20:16:58 KST, the first unit run whose engine build failed), removed with rm after a path check; noted under bug 537.
- ~/.zigmini: no file written by this work except heavy-slot records. One new compile-cache entry appeared at 20:31:57 KST (~/.zigmini/cache/node-compile-cache/.../2d51dd272337a4c7), about one minute after the Android slot ended; attribution not proven, not deleted (bug 536). gateway.log and bridge.log changes are the production services'.
- Production: no call except the scan's read-only baseline revision probe (answered 200).
- Scratch kept: scratch/{labels.txt, cap-labels.txt, cites.txt, labels-check.txt}; ledger extracts with home paths deleted; probes kept as ~-redacted .txt.
- Background shell sessions: none left running.

## Scan
`GIT_INDEX_FILE=<temp: read-tree HEAD + git add (no -f) of the 9 changed files + task-29 evidence> ~/.bun/bin/zigmini scan <worktree> --scope tracked`: see scan-*.txt; SECURITY_SCAN_SUMMARY didScan true, baseline revision 6, total 0. The real index was not touched.
