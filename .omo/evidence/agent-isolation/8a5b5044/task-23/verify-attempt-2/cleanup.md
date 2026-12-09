# Todo 23 verify attempt 2 - cleanup

- Root: ~/Developer/zigmini-gateway-wt/t23-verify2-root (OWNER file). Removed with rm after an absolute-path check inside that root: trees a1, a1p, final,
  finp, head, headg, headp, mutA, mutB, qa, qag, scancopy-1, scancopy-1b, tscneg (about 380-560 MB each, APFS clones), engines/attachment (1.1 GB),
  engines/e2r3 (1.3 GB), engines/zgw-contract-engine (1.3 GB), engines/patches-r3, node_modules (APFS clone), rederive (650 MB), the two temporary scan
  index files. trees/finalg and trees/scancopy-2 are removed right after scan 2 (the last step; nothing in this folder is written after it except
  logs/scan-2.log).
- $TMPDIR: 13 empty probe temp folders (v23e*-engine-*, 20:23 KST) left by the void first chain try, where the engine cache folders did not exist and
  the probe failed before its own cleanup; removed after a name and time check. Other zgw-test-* and t22-engine-* folders there are not mine (other dates)
  and were left.
- Kept in the root: OWNER, logs/ (unedited originals), probes/, notes/, a1bytes/ (the recovered attempt-1 files), mutation-runs/.
- Worktree: no product or test file touched; only this evidence folder and ../verify-attempt-2.json written. Real index of the worktree unchanged across
  the scans (sha256 prefix before = after in logs/scan-*.log). No commit, no push.
- Processes: no process of mine running after the last gate (ps check). Heavy slots released (~/.zigmini/heavy-slots empty at the end).
- Shared engine read-only: digest before = after (logs/shared-engine-digest.txt).
- Evidence copies: home paths replaced by ~; one email-shaped fixture literal in two unit logs replaced; one fixture prompt line of g-att-engine.log
  (line 40) elided because it matched the scanner's credential-assignment rule (scan-1b found it; the unedited line stays in the scratch log).
