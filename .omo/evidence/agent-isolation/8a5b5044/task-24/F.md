# QA-T24-F (failure points and crash): leftovers observed, active references and unknown preserved

Commands as in H.md (unit guards in test/unit/agent-collaboration-cleanup.test.ts; contract scenario G).

| Failure point | Input | Observed (final bytes) | Base d7b96066 |
| --- | --- | --- | --- |
| DB commit refused after seal | prepareResult with a stale revision (result_conflict) | sealed file listed as kind "seal", keep null (deletable) | 1 sealed file, 0 rows, never listed (C1) |
| Publish replay (B-t24-1) | publish(exact) of claim.json on an existing receipt | file_exists before any pending file; receipt folder = [claim.json] | file_exists and a `.pending-<uuid>` left per replay (C2) |
| Crash after the DB tombstone | trashAgentArtifact committed, file not moved | listed as "seal" (tombstoned, bytes equal the row) keep null; trashCleanup moves it; bytes in trash = TOMBSTONED | tombstone row hidden from listing; file stays forever |
| Publish in flight | scan from inside publish's write (spy on writeFileSync) | pending keep "publish_active" (publish holds the kernel lock from create to rename) | no lock; indistinguishable from a crashed write |
| Publish crash | pending locked by a descriptor that then closes (process end) | keep "publish_active" while held, null after; trashCleanup moves it | never listed |
| Open request | workspace, claim-only receipt, completed receipt naming a seal | workspace and receipts not listed; completed receipt's seal not listed; an unnamed seal kept "snapshot_open"; after the request ends all become deletable | - |
| Unknown owners | receipt with no request ID (older bridge); workspace of a missing request | kept receipt_unknown / request_unknown; trashCleanup refused with that code; files stay | - |
| Execution running / unknown | request interrupted by the owner's next input while its attempted delivery runs; then markUncertainAgentDeliveries | workspace kept activation_running, then activation_unknown | - |
| Live writer during the move | scan says deletable; a writer takes the pending file's lock before the clean | clean keeps it (publish_active); a direct move with `unlocked` is refused file_busy; file stays | - |
| Legacy receipt does not block | older-bridge claim-only receipt present, open request ended | unnamed seal becomes deletable (premise P4) | - |
