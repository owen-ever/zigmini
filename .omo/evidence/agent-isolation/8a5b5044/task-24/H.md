# QA-T24-H (happy path): files-data:D05, files-data:D21, collaboration:G18

Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t24 (base d7b96066, uncommitted; file hashes in doneclaim.json).
Commands (slot launcher, clean env, own engine cache ~/Developer/zigmini-gateway-wt/.t24-root/engines):
- `bun test test/unit/agent-collaboration-cleanup.test.ts` (plan QA file; registers the 16 t24 guards of test/unit/agent-isolation-t24.guards.ts)
- `bun test test/contract/housekeeping.contract.test.ts` (scenario G = real gateway `src/main.ts`, no OMO)
Gate results: gates/g-planqa.log (see doneclaim.json "gates").

| Case | Input | Observed (final bytes) | Base d7b96066 |
| --- | --- | --- | --- |
| H1 lock after a crash | `.lock.claim` folder left by a crash; new session | no knowledge_locked warning; write allowed; `.lock` names session-n | warned, write `agent_knowledge_locked` forever (fail-first L1) |
| H2 lock hand-over | incarnation 1 of session-a ends while incarnation 2 waits | incarnation 2 writes under its own incarnation ID; session-c refused | incarnation 2 wrote while 1 lived; 1's end removed 2's lock (L2) |
| H3 legacy record | record of an older bridge (no incarnation) with a dead PID | taken over; the new record carries an incarnation | (same rule existed for the PID; no incarnation) |
| H4 cleanup selection (unit, real Store + AgentArtifacts + housekeeping engine) | ended request with sealed snapshot file, complete receipt, request-private workspace; a crashed `.pending-*` | scan: 4 candidates, verdict act, nothing moved; operator selects the workspace only; only it moves, whole, to `.collaboration/trash/work/agent/1/<request>`; receipt, seal and pending stay; 1 audit act line (trash, ok) | 0 candidates for these kinds (fail-first C1/C3) |
| H5 cleanup on the real gateway (contract G) | agents folder with a DB-less seal, crashed pending, live pending (separate process holds its kernel lock), older-bridge receipt, workspace of a missing request | GET /api/housekeeping: candidates = [crashed pending, seal]; kept = [live pending publish_active, receipt receipt_unknown, workspace request_unknown]; POST clean of seal + 2 kept: cleaned = [seal] into `.collaboration/trash/<seal>`, kept 2; fake macOS Trash folder not created; after the writer exits its pending becomes a candidate | no such candidates (code had only the request-joined DB rows) |

Nothing is deleted for good: every move is a rename into `.collaboration/trash/` (src/agent/file-core.ts move, trash). Time is not an input
anywhere (no ageMs; the collector is confirmation "operator").
