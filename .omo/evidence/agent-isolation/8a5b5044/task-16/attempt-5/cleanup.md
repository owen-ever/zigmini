# Todo 16 attempt 5: cleanup

- Removed with rm after absolute-path checks (all made by this attempt): $TMPDIR/t16e-zwtxpx (engine builds revision 3 and 6, own
  ZGW_CONTRACT_ENGINE_CACHE, rederive/verify scripts, the attempts patch), /private/tmp/zt16d.* (T10 TypeScript 6.0.3 copy, ast-grep 0.45.0),
  ~/Developer/zigmini-gateway-wt/.t16e-post-af5e4c88 and .t16e-post-t16d (home scratch copies), ~/Developer/zigmini-gateway-wt/.t16e-a4-*
  (attempt-4 rebuild), the node_modules APFS clone in w3-t16d (git-ignored), 9 host-selector-*-ocr.json model logs in w3-t16 that my runs wrote.
- Processes of this attempt left: 0. ~/.Trash test-named entries: 0 before and after the runs.
- Not removed: 183 zgw-* entries in $TMPDIR newer than this attempt's start marker. Other works ran tests in the same period (heavy slots
  were busy), so ownership is not provable; same class as bugs 411/438. Left for the orchestrator.
- Shared engine folder read-only: 91/91 hashes, 0 files newer than the marker. .omo/evidence/agent-collaboration-292 unchanged.
- w3-t16 keeps its uncommitted attempts 1-5 as they were (source of the applied diff).
