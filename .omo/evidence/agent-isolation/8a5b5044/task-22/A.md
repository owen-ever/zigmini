# QA-T22-A (todo 22, work 8a5b5044)

Bytes, engines and commands as in H.md.

| Attack | Result |
| --- | --- |
| attachmentId + path in one stage | invalid_payload before HTTP (bridge strict DTO) |
| attachmentId + grantId/revision, + sessionPath/hostPath | refused by the tool schema |
| Another conversation's attachment id | collaboration_http_410 attachment_revoked |
| A staged artifact id given as attachmentId | collaboration_http_410 |
| Another request's artifact as scopedArtifact; an existing artifact under a request the source holds no grant for | 404 artifact_not_found |
| Owner answer with an unknown choice, a string revision, no submissionId or no scopeDigest | 400 invalid_payload, stage stays awaiting |
| GET of a transfer | 405 (no answer) |
| Stage to an agent whose conversation is hidden | 404 agent_not_found, no stage, no export |
| Peer request scans of the recipient's public outputs (D10) | not reachable by content or name (H.md D10 table) |
| Exports / sealed files added by the attacks | 0 / 0 |
