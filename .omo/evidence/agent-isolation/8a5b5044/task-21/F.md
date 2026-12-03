# Todo 21 QA-T21-F: release barrier, revoke-all, epoch, digest, binding, selection and read failure

Root cause (confirmed by code flow and by the pre-fix runs below): `AttachmentService.current` (src/attachments/service.ts) never returned
`authority`, so `AttachmentStore.modelAccess` skipped the access-state check and every grant stored `recipient_authority_epoch = null`.
The 294 ledger (`access()`, agent_permission_epochs) was never read by admission or release (PV-25, files-data D18, tools-permissions B-A16).

Fix: `current()` returns the agent recipient's 294 view (authority epoch, access state, policy revision) read in the same Store transaction;
main keeps no authority. `modelAccess` accepts policy revision 0 (294's first revision) and still refuses a non-integer or negative one.
No engine patch; no change to Hub, main.ts, tool-permissions, agent-control.ts or agent-collaboration-files.ts.

## Real engine + real bridge (attachment-engine.contract.test.ts "T21-F"), one agent per case, injection at the release barrier

| Case | Pre-fix (fail-first-3.log) | Post-fix (postfix-t21.log) |
| --- | --- | --- |
| control | 200, released | 200, released |
| revoke_all at barrier | 200, bytes released (attack succeeds) | 403 agent_access_blocked, 0 bytes |
| epoch (revoke-all + owner reopen at barrier) | 200, bytes released (attack succeeds) | 409 authority_epoch_mismatch, 0 bytes |
| digest (original replaced at barrier) | 410 attachment_original_unavailable, 0 bytes | same (retained) |
| binding replaced at barrier | 409 stale_activation, 0 bytes | same (retained) |
| selection cancelled (grant revoked) at barrier | 410 attachment_revoked, 0 bytes | same (retained) |
| read failure (tampered representation) | 409 representation_mismatch, 0 bytes | same (retained) |

## Real Hub (attachment-flow.contract.test.ts "T21-authority", isolation candidate engine)

| Step | Pre-fix (fail-first-hub.log) | Post-fix |
| --- | --- | --- |
| owner revoke-all, then a new Send with an attachment | `admitted stored=1` (attack succeeds) | `refused stored=0 agent_access_blocked` |
| owner reopens (new grant, epoch 1 -> 2), agent reads the old grant | sentinel read (staleLeaked true) | authority_epoch_mismatch, no bytes |
| conversation rotation, agent reads the old grant again | sentinel read (rotatedLeaked true) | no bytes |
| new Send at epoch 2 | read | read |

## In-process guards (test/unit/agent-isolation-t21.test.ts)

Pre-fix (fail-first-units.log): H pass; revoke-all at barrier 200 with bytes, reopen 200 with old bytes, blocked Send admitted, blocked export
returned bytes: 4 fail. Post-fix: 6/6 pass (the malformed-authority guard was added after mutation run 1; by code, pre-fix it would refuse
policy revision 0 with attachment_provider_invalid, not run pre-fix).
Export (292 selected-attachment provider, files-data D12): blocked source agent export refused with agent_access_blocked post-fix.

Started-effect contract (B-F06) is unchanged: revoke-all of a lease already released is not cut; release is decided once in `releaseRead`.
Lifecycle: the attachment recipient epoch already advances on agent delete (retireRecipient revokes every grant); not changed.
