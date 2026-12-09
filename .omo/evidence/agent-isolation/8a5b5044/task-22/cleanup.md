# Cleanup (todo 22, work 8a5b5044, takeover session)

- Removed with rm after a path check (inside ~/Developer/zigmini-gateway-wt/.t22-root, the todo-22 owned scratch root with its OWNER marker): pre-d10 (pre-fix copy), qa2 (fresh QA copy), rederive2 (re-derive engine copy).
- Kept for the orchestrator's verification: .t22-root/logs2 (every gate log of this session), .t22-root/logs (earlier session), .t22-root/takeover-copy (the earlier executor's 12 files and evidence as found), .t22-root/scripts, own engine caches (e2r3, zgw-contract-engine, zgw-attachment-engine) and the earlier session's pre/qa copies. Size of .t22-root after cleanup: 4.4 GB.
- Engines (path+size+mtime digest, file count): e2r3 fbd61f8d69cd6d07/63346 and own rev-7 contract cache 6397347c8ddf39ca/63347 unchanged before and after; own attachment-engine cache 6b16733d5ee6bcbe -> f4469ea6f50390bc/59819 (the attachment-engine contract rewrote its patch files and ZIGMINI-MODIFIED.md in that own cache). The shared engine was not used for writing.
- Processes: none left from this session (ps check). Temp entries (zgw-agent-scan-*, t22-d10-*, api-world-*) created since this session's start: 0.
- Worktree side effects of the test runs: none (git status shows only the todo-22 files).
- Production home: no writes by this session outside ~/.zigmini/heavy-slots as far as observed; ~/.zigmini/cache/node-compile-cache has entries newer than this session's start, which production processes on this Mac share (not attributable). ~/.zigmini/data and logs were not read.
