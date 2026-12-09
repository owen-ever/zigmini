# Todo 28 attempt 2: cleanup

| Resource | State |
| --- | --- |
| Fixture gateway (each of 3 fixture runs: ff-core, ff-app, gate 1) | stopped; fixture-*.json last entry serverStopped/tempRemoved true; 0 processes left |
| Fixture temp roots, isolated homes ($TMPDIR/zgw-t28-*, t28home*), temp scan index (t28idx*) | 0 left (removeOwnedTemp / rm after an absolute-path check) |
| Android build containers | 0 running |
| node_modules (bun install --frozen-lockfile for tsc) | removed with rm -rf after an absolute-path check |
| Heavy slots | released by each launcher exit |
| Production gateway | not touched; only the scan's read-only revision check |

New entries under ~/.zigmini since attempt 2 started (names only; data, logs, heavy-slots not walked): 4 in cache/node-compile-cache/v1.4.2-... at heavy-slot launch times (the launcher keeps the session NODE_COMPILE_CACHE, as reported in attempt 1). Nothing else.
