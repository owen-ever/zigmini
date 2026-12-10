# Todo 23 attempt 2 - QA-T23-A
- F5: a stage continuation id binds only that stage's own collaboration_stage input; any other input carrying one is refused (guard T23-A2 F5).
- Revoke (F1/F7) and Stop (F4) end only the affected collaboration request, never the collaboration around it, and tell its requester once.
- The bridge keeps the existing rule that a late client binding for an input that already ran is revoked at settle (guard in
  test/unit/agent-collaboration-api.guards.ts passes); only a binding whose input has not reached the session yet survives a settle.
- No engine patch, no manifest change: re-derive 16 patches, 83 files, 0 unlisted, manifest 06dbcc48789d80367a73ae18aa36ea7bb770fb3422456c649e44207a9ddb0880.
