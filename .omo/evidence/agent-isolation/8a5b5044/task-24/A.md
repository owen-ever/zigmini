# QA-T24-A (adversarial): replaced path, other-incarnation lock, reused PID, new reference after the scan

Commands as in H.md.

| Attack | Input | Observed (final bytes) | Base d7b96066 |
| --- | --- | --- | --- |
| Reused PID | a separate process holds the lock through KnowledgeLock and is SIGKILLed; its record's PID is set to a live process (this test process) | the waiting session writes; record names it | locked while that PID lives (L3) |
| PID or age as evidence | live holder (separate process) whose record names a dead PID and is a year old | other session refused | PID alone handed the lock over (L4) |
| Same, in process | session-a live, record names a dead PID | session-b refused; session-a writes; notes/b.md absent | session-b wrote, session-a refused (L4) |
| Other incarnation | incarnation 2 of the same session while 1 lives; a later end event of 1 | 2 refused until 1 ends; 1's late end leaves 2's lock (incarnation unchanged); session-c refused | 1's end removed 2's lock (L2) |
| Lock file replaced | `.lock` replaced by a copy with the same record (new inode) | owner takes the new file; session-b refused | - |
| Record forged | record overwritten with another incarnation while session-a holds the kernel lock | session-a takes it back (same incarnation ID); session-b refused | - |
| Held lock churn | writes by the holder | record not rewritten (mtime kept): never released and re-taken | rewritten on every first claim |
| Releasing-holder race | lockFile: the file is unlinked and re-created between flock and the identity check (spy on lstatSync) | descriptor returned names the current file (same inode as the path) | n/a |
| Replaced artifact file | artifact listed; its sealed file replaced by other bytes | clean failed artifact_digest_conflict; row not trashed; replacement stays; trash folder absent | the replacement moved to trash (C5) |
| Replaced by identical copy | sealed file replaced by a same-bytes copy | trashCleanup file_changed before the tombstone; row not trashed | - |
| Replaced seal / workspace | DB-less seal and workspace folder replaced after the scan | clean reports both ids missing (the ID names the scanned identity); direct trashCleanup with the scanned identity -> file_changed | - |
| Stale identity at the move | core.move with another identity | file_changed; file stays; the scanned identity moves it | - |
| New reference after the scan | DB-less seal deletable at scan; a new request's result then names it | trashCleanup -> no_longer_a_candidate; file stays | - |
| Usable unbound stage | stage sealed, not taken by a request | not listed; trashAgentArtifact and trashCleanup -> artifact_busy; after the owner's next input invalidates the stage it is deletable and moves | trash succeeded while usable (C4) |
| Real gateway: replaced crashed pending | contract G: replaced after the scan, selection by the scanned id | missing; replacement stays | - |
