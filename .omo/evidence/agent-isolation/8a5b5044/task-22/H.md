# QA-T22-H (todo 22, work 8a5b5044)

Final bytes: worktree feat/agent-isolation-8a5b5044-w4-t22, HEAD 4810fd63 (wave-4 base + todo 19 + todo 21 + todo 20 merge) plus the uncommitted todo-22 change (sha256 per file in doneclaim.json).
Engines: E2 revision 3 (AGENT_TOOL_ENGINE_SOURCE, own copy) and the own revision-7 contract engine cache; no engine patch is part of todo 22.
Commands: plan QA `bun test test/contract/agent-collaboration-api.contract.test.ts test/contract/agent-collaboration-results.contract.test.ts` on a fresh copy of the final bytes (5/0, log ~/Developer/zigmini-gateway-wt/.t22-root/logs2/g-planqa.log); unit guards `bun test test/unit/agent-isolation-t22.test.ts` (17/0, ~/Developer/zigmini-gateway-wt/.t22-root/logs2/g-t22-units.log).

| Step (real engine, bridge and Hub; T22-H contract row) | Result |
| --- | --- |
| A stages its Send-bound attachment for B | 202 {state: awaiting_transfer_authority, transferId, decisionId}; exports 0, sealed 0 before the owner's answer |
| Owner allow (POST /api/agent-collaboration/transfers/:id) | 200 staged, storageClass scoped_document, sha256/bytes of the original (32 bytes), sealed bytes equal, producer is A, 1 export of the fixed grant |
| Scoped artifact (B's result output) | awaiting -> allow -> staged scoped_document, provenance.sourceArtifactId = the result |
| Path stage | staged source_copy at once (unchanged path flow) |
| Wire retry of the same call / repeated owner submission (unit guard) | same artifactId, no second export |
| Scoped artifact with the source's own grant (unit guard, real request -> result in the Store) | 202 awaiting_transfer_authority |

Fail-first (earlier session, logs in ~/Developer/zigmini-gateway-wt/.t22-root/logs): before todo 22 the stage answered 503 capability_unavailable (units 0/7 -> 8/0; contract T22 cases fail -> 3/0).

## D10 (peer scan tools read the recipient's public outputs)

Cause (code flow): host/omo-bridge/agent-control.ts startScan copied the named paths from the knowledge folder with no peer branch, so a peer request's grep/find/ls (top level and eval tool.*) read the recipient's public outputs/, while its read tool and shell (copyIn, todo 19) read only the request's own outputs.
Fix: one exported rule, peerScanCopy (PEER_READABLE from the knowledge folder, outputs/ from the request's own folder, anything else left out); copyIn's peer branch and startScan both use it; startScan takes fileBoundary.peerOutputs() once per call (a closed request refuses the scan with that reason).

| Same input (contract "T22-A peer scan (D10)", unit guards T22-D10 x3) | Pre-fix (merged tree, agent-control.ts at HEAD) | Final |
| --- | --- | --- |
| eval tool.grep "T22_D10_" on outputs and "." | returns T22_D10_PUBLIC_CONTENT from outputs/t22-public-secret.md | returns only T22_D10_OWN_CONTENT (the request's own output) and T22_D10_NOTE_CONTENT (notes) |
| tool.find / tool.ls / top-level find and ls of outputs | list t22-public-secret.md | list only t22-peer-own.md |
| unit guards (peerScanCopy) | 3 fail (function missing) | 3 pass |
| contract exit | 1 | 0 |
Evidence: task-22/d10-failfirst.json (sanitized rows of both runs).
