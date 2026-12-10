# task-24 fail-first on d7b96066 (unchanged product bytes)

Probe: test/unit/t24-failfirst.scratch.test.ts (parked here as failfirst-probe.test.ts.txt). Run through the slot launcher:
`perl -e 'alarm shift; exec @ARGV' 900 env -u ZIGMINI_HOME -u ZGW_HOME bun <heavy-slot> run test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE bun test test/unit/t24-failfirst.scratch.test.ts`
Real extension (host/omo-bridge/agent-control.ts through the withAgent fixture), real Store, AgentContentFiles and AgentArtifacts on an
owned temp root. Disk before/after 87.4 GiB free; fseventsd 13 MB RSS, CPU under 2 %.

## Lock (QA-T24-A, files-data:D05)

| Case | Input | Observed on d7b96066 | Correct |
| --- | --- | --- | --- |
| L1 | `.lock.claim` folder left by a crash, no owner alive | new session warns knowledge_locked; write `{block, agent_knowledge_locked}`; no recovery path exists | the folder is no proof of a live owner; the session writes |
| L2 | session-a incarnation 2 starts while incarnation 1 is live; incarnation 1 ends; session-c starts | incarnation 2 writes while 1 is live ("allowed"); 1's end removes `.lock` (false); session-c writes ("allowed") | one writer at a time; an incarnation's end never frees another's lock |
| L3 | crashed owner's record `{sessionId, pid}` whose PID is now a live unrelated process | warned; write blocked; locked for as long as that PID lives | the crashed owner holds nothing; the next session writes |
| L4 | live owner session-a; its record names a dead PID | session-b writes ("allowed") while session-a is live; session-a is now refused | a PID in a file is not end evidence; session-a keeps the lock |

## Cleanup (QA-T24-H/F/A, files-data:D21, collaboration:G18)

| Case | Input | Observed on d7b96066 |
| --- | --- | --- |
| C1 | prepareResult seals a file, the DB commit refuses (stale revision, result_conflict) | 1 sealed file, 0 cleanup rows: the DB-less seal is never a candidate |
| C2 | publish(exact) of claim.json on an existing receipt (each snapshot replay does this) | file_exists, and `.pending-<uuid>` stays in the receipt folder (bug B-t24-1) |
| C3 | finished (interrupted) request with a request-private workspace | 0 rows, collector find() lists 0: workspaces and receipts are never candidates |
| C4 | unbound staged artifact whose stage is still `staged` (usable by a later request) | not listed; `trashAgentArtifact` succeeds ("trashed") although the stage can still be used |
| C5 | listed orphan artifact; its sealed file is replaced by another file after the scan | act "trashed"; `.collaboration/trash/<sealed>` holds "REPLACEMENT": the replacement was moved |
