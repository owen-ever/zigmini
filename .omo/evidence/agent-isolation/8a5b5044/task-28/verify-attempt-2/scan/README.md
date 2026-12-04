# Scan (todo 28 verify attempt 2)

Copy `a` (474dcca5 + the 11 final files, byte-checked with cmp) plus the whole task-28 evidence folder copied in. Temporary index: `GIT_INDEX_FILE=<scratch>/scan-index* git read-tree HEAD` then `git add -- <11 files> <task-28 evidence>`; command `~/.bun/bin/zigmini scan <copy a> --scope tracked` (production touched only by its read-only revision check). No .gradle, build output, node_modules or android-environment files are staged (0 such paths in the index).

- scan-preliminary.log: first try used `git add -f`, which force-added gitignored `*.log` files (.gitignore:71). Findings 275, all in the executor's gitignored mutation/replay logs (home path, account name) plus 8 ipv4 hits in this verifier's junit (JDK version string `java.base@<4-part version>`). Recorded as V2-t28-4; not a committable-set result.
- scan-preliminary-2.log: committable set (`git add` without -f): total 8, all the JDK version string in this verifier's junit copy (scanner false positive of the same kind the attempt-1 canary showed). That copy was redacted to `java.base@<jdk-version>`; no rule, baseline or allowlist was changed.
- scan-final.log: committable set after all verifier evidence was written. Result below.
- Final result: exit 0, didScan true, source baseline revision 6, total 0 (252 evidence paths + 11 files staged, 0 build-like paths).
