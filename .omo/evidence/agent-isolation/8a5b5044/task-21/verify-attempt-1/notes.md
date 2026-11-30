# Todo 21 verify attempt 1: code-path notes (final summary in ../verify-attempt-1.json)

## Change (git diff 39bcd9d2 -- src)
- `src/attachments/service.ts` `current(tx, scope)`: for an agent conversation it now returns `authority` from `access(tx, agentId)`
  (src/agent/tool-permissions.ts:277, read only: `agent_permission_epochs`, defaults open / epoch 1 / revision 0). Main returns no authority.
- `src/attachments/store.ts` `modelAccess`: policy revision 0 accepted (294's first revision); negative and non-integer still 503.
- `src/attachments/types.ts`: comment only. main.ts, hub.ts, host/, src/engine/, manifests: unchanged (diff lines 0).
- Only revoke-all moves `authority_epoch` (tool-permissions.ts:1118 `authority_epoch + 1` with `blocked`); owner grant / inbox allow reopen at that
  epoch. So an ordinary grant while open does not invalidate Send-bound grants (V21-U7 200).

## One decision point, same transaction
`AttachmentStore.modelAccess(current, grantEpoch)` is the only 294 check for attachments. Its callers, all inside `db.transaction(...).immediate()`:
- `admit` (new Send; also blocks a Send to a blocked agent) and `references` (re-reference of an earlier message) -> modelAccess.
- direct re-selection of a bound attachment -> `exportEvidence` -> `assertSelectedExportEligible` -> modelAccess with the grant's epoch.
- `activeGrant`, `grantReceipt`, `acquireRead`, `releaseRead` -> `assertSelectedExportEligible` (requires `tx.inTransaction`) -> modelAccess.
`current()` reads the 294 row with the same `tx` handle (AttachmentStore passes `this.db`), so the access state and epoch are read in the
transaction that decides. Admission stores `recipient_authority_epoch = current.authority?.epoch ?? null` in the same transaction (V21-U1: agent 1,
main null).

## Every path that reaches attachment bytes (git grep readOriginal / managedRead / managedDocument / dispatchDocuments / exportSelectedAttachment)
| Path | Check before bytes | Gap between check and release |
| --- | --- | --- |
| `managedRead` (zgw_attachment_read, /internal/attachment-read) | activeGrant + acquireRead, then `releaseRead` after `beforeRelease` and `bindings.isCurrent` | none: `return result` right after `releaseRead`, no await |
| `managedDocument` (engine document resolver, /internal/attachment-document) | grantReceipt + acquireRead, `releaseRead` at the end | none, same shape |
| `dispatchDocuments` (Hub inline native PDF, hub.ts:2919) | grantReceipt (transaction) | bytes read synchronously right after; Hub catches AttachmentStoreError and sends no document (V21-U8) |
| `exportSelectedAttachment` (292 provider) | activeGrant (transaction) | synchronous read after; not called by production code today |
| 292 public attachment stage | `collaboration.ts:286` returns 503 `attachment_export_metadata`; main.ts supplies no `assertSelectedExportEligible`, so `store.ts:1387` returns 503 | not wired (todo 22) |
| owner `download` (/api/attachments/:id/download) | owner scope only, by design not 294 | V21-U5: 200 for a blocked agent's file |
| retry of a submission | `retryReceipt`/`admit` return the stored receipt; no new grant, no bytes | V21-U4: fresh false, grants unchanged, reads 403 |
| agent filesystem tools | knowledge scope (agent-control) | T21-A, J01-isolation/traversal: refused |
Engine and bridge: host/omo-bridge/attachment-read.ts (100 lines) has no cache; the 5.1.51 documents patch says "Resolve on every request,
including replay and provider changes. There is no host-path reader or cache." Compaction keeps document references, not bytes.

## Engine-side behaviour seen on the real Hub
Once the blocked policy reached the engine, `zgw_attachment_read` itself was denied by the engine (`agent_tool_denied: no_grant`, pre and post,
V21-HUB `blockedRead`, `rotatedBlockedRead`). The gateway check is what closes the release-barrier window (F1 pre released bytes), the stale epoch
after reopen (pre leaked), the blocked Send admission (pre admitted) and the old-grant re-reference / re-selection (pre admitted).

## User-visible text (by code; not rendered in a browser)
The Hub's refusal frame is `{"type":"error","data":{"message":"agent_access_blocked"|"authority_epoch_mismatch","submissionId":...}}` (V21-HUB).
web/app.js `finishDocumentSubmission` sets `draft.notice = event.data.message`; web/attachments.js shows `draft.notice` as the composer note;
web/i18n/attachments.js has no `documents.agent_access_blocked` / `documents.authority_epoch_mismatch`. So the composer would show the raw code.
This is the existing handling of every document Send refusal (e.g. `attachment_scope_mismatch`), now reachable with two more codes. Android maps
both codes for revoke (HostDocuments.kt:264).

## Mutation coverage note
Runner operators (default set + relational flip) produce candidates only on service.ts line 122 (`if (!row.agent_id) return ...`) and store.ts
150/152/154. service.ts lines 123-125 (the 294 view read and the returned authority) have no candidates; they are covered by the fail-first runs
(without them the T21 guards and contracts fail: pre 1/5, 30/7). The executor's mutation.md says run 2 "killed mutants of service.ts lines 122-125";
the JSON shows service.ts line 122 only.

## Other observations
- test/unit/agent-tool-adapters.guards.ts:52 leaves 3 `zgw-adapters-*` folders per run in $TMPDIR (195 present, oldest 2026-11-26). Three were created
  at the time of my unit sweep (attribution not certain: todo 19 shares the machine), so I did not delete them. Pre-existing, file unchanged vs base.
- test/contract/agent-code-tools.contract.test.ts fails identically on base (0/3, `Unknown extension RPC request: t10.registry`); it needs the todo-10
  run inputs and was not in the wave-3 landing batches.
- agent-collaboration-fixture.contract and no-real-trash need a git checkout; they fail in the archive copy and pass in the worktree (3/0, 5/0).
