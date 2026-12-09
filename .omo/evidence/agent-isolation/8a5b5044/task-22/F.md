# QA-T22-F (todo 22, work 8a5b5044)

Bytes, engines and commands as in H.md. Contract T22-F row (real engine) and unit guards on the final bytes.

| Barrier | Result |
| --- | --- |
| Awaiting authority | 0 exports, 0 sealed before the owner's answer |
| Deny | 200 denied (transfer_denied); a later allow 409 |
| Source grant revoked at the export release barrier | 410 attachment_revoked, 0 sealed |
| Export IO failure after the read | stage unknown; a repeated allow 409; a wire retry of the same stage call 409 with state unknown and the same transferId (no new stage, no second export) |
| Replaced recipient (new lifecycle) | 409 lifecycle_conflict before any export |
| Original gone before the allow | 410 attachment_original_unavailable, stage stays awaiting, 0 exports |
| Original bytes changed inside the export and restored before the release check | 410 attachment_original_unavailable from the exporter's own check of the bytes it read; stage unknown; 0 sealed |
| Gateway without the attachment exporter | stage refused 503; an owner allow of a waiting transfer refused 503 attachment_eligibility_unavailable by the admission gate, stage stays awaiting, 0 exports |
| Export preflight input | empty or non-string operationKey / targetAgentId refused invalid_attachment_input |
| Retry after a newer Send | the same operation keeps its first grant; a new operation takes the newest |
| Contract totals | 2 export attempts (revoke barrier, IO failure), 0 sealed files |
