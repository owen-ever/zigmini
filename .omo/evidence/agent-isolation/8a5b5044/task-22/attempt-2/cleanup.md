# Cleanup (todo 22 attempt 2)

- Removed with rm after a path check (inside ~/Developer/zigmini-gateway-wt/.t22-root, the todo-22 owned scratch root): pre-a2 (attempt-1 bytes copy), qa-a2 (fresh QA copy), rederive-a2 (re-derive engine copy), typescript6 (own copy of the verifier's local TypeScript 6.0.3 package for the code-tool contract; the verifier's folder was only read).
- Kept: .t22-root/logs2 (all gate logs of both attempts), scripts, own engine caches, takeover-copy, the earlier session's copies.
- Engines (path+size+mtime digest/file count; before = attempt-1 cleanup): e2r3 fbd61f8d69cd6d07/63346 unchanged; own rev-7 6397347c8ddf39ca/63347 unchanged; own attachment-engine cache f4469ea6f50390bc -> 97ad0e05a19a29e6/59819 (the attachment-engine contract rewrites its patch files and marker in that own cache on each run, as in attempt 1). The shared engine was only read.
- Processes of this session: none left. The runCode guard's stand-in launches are removed by the guard's own trash callback.
- TMPDIR: 14 zgw-agent-exec-* folders newer than this morning come in pairs at 03:18Z, 06:15Z, 06:43Z, 08:05Z, 09:07Z, 11:28Z and 12:22Z; only the 12:22Z pair falls in a gate window of this attempt (todo 17-19 contracts, 12:19-12:27Z), and the pattern repeats across the day, so they cannot be attributed to this session (verifier attempt 1 F4 saw the same). Left in place.
- Worktree: only the todo-22 files changed (git status).
- Production: nothing under ~/.zigmini written by this session (heavy slots only); ~/.zigmini/data and logs not read; the only production call is the scan's read-only baseline revision check.
- fseventsd: cycles to 80-120% right after each real-engine contract run and is back near 0% within about 10-30 s; from 12:19Z each command waited (bounded 5 min) for < 50% before its pre-check. Two pre-check refusals (12:00Z, 12:16Z) were reported and the lane resumed from the refused command.
