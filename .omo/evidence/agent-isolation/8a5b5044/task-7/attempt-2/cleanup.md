# Task 7, attempt 2: cleanup (at the disk pause)

| Item | Count | How checked |
|---|---|---|
| Processes I started left | 0 | `ps -axo pid=,command=` filtered for the execution host, my temp root, the probe sleeps and the escaped loops; every probe process was SIGKILLed by its probe or test (one test timed out on the first fail-first run; bun killed its 2 dangling processes, and none were left afterwards) |
| Test launchd labels left | 0 | `launchctl list` filtered for zgw-test, zgw-contract and agent-exec |
| My temp folders left | 0 | Non-recursive listing of $TMPDIR top-level names `zgw-t07*`, `zgw-agent-exec-*`, `zgw-contract-agent-tool*` and `zgw-t07a2*`. Fixture roots went to the Trash by their teardown (all receipts temp 0), and unit guard roots by the unit file's afterAll |
| Moved to the macOS Trash by me (`/usr/bin/trash`, absolute path and prefix checked first) | 2 | `$TMPDIR/zgw-t07a2-probe-PS77K9` (my probes, marker, repro copies, the scratch fake home) and the scratch `task-7/attempt-2/repro-home-marker` folder in the worktree evidence (a scratch file the D probe tried to read). Both exit 0, and both paths are gone |
| Home isolation: entries under ~/.senpi and ~/.zigmini newer than my marker (`find ~/.senpi ~/.zigmini -newer <marker> -not -path '*heavy-slots*'`, names only) | 0 | marker made before the first test run; nothing under ~/.zigmini/data was opened |
| Production gateway, bridge, engine, launchd | not touched | no API call, no restart; installed engine read only |

The fail-first contract run killed its escaped descendant in the test's finally block. No recreated `zgw-agent-exec-*` root was left in $TMPDIR (non-recursive listing: 0).
