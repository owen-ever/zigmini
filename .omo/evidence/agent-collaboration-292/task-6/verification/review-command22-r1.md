# T6 R1 independent review

Reviewer: existing `st_01a1bca1`, `chatgpt-subscription/gpt-6-astra`.
Command: 22. Read-only review; no new tests, probes, edits or delegation.

## Initial verdict preserved

The initial review was REJECT / NeedsFix. R1 identified native binding installation
before Store claim: an intervening owner binding could retire a never-dispatched
peer input ID and block its next FIFO admission. This was a source finding, not a
claimed runtime reproduction. V1 separately identified missing original PRE rows
from the successful work-routing run. The functional 13/0 result was not rejected.
The original records remain in the parent execution tree's
`.omo/evidence/agent-collaboration-292/task-6/review-command22.md`.

## Final verdict: R1 CLOSED - APPROVE

The reviewed local T6 component and current mandatory evidence PASS.
There is no remaining R1 blocker. Full feature and joint acceptance are not approved.

- `src/agent/collaboration-session.ts:78-106` releases only a proven undispatched
  queued/null-binding/exact-input reservation. Claim precedes arm and prompt;
  callback failure after Store commit is not treated as no dispatch.
- `host/omo-bridge/agent-collaboration.ts:170-230,265-286` checks ticket, identity
  and session, releases only reserved state, and preserves armed/consumed rejection
  and a different current owner binding. Re-reservation needs the same identity
  and a new ticket. Tool capability is refused before arm.
- Actual native RED/GREEN shows queued and zero peer prompts during the owner,
  followed by exactly one prompt for the same activation/input ID. Native entry
  `118fe3a0` and consumed/quiesced receipts are linked in
  `../producer/r1/green.raw.log`, `results.json` and `frames.jsonl:225-239`.
- The two product and six test/fixture changes were compared. New guards distinguish
  real state and authorization boundaries. No tautological or prose-pinning tests,
  unnecessary framework, or weakened API assertion was found. The API fixture
  only added the actual reserve/arm protocol.

## Current evidence: PASS

The reviewer reused actual matching execution evidence:

- Direct unit/native: 32 pass, 0 fail; typecheck: exit 0.
- Mutation seed 1502641645: 15 controls exit 0, 15 assertion kills, zero survivors.
- API initial 31/1 preserved; unchanged 31 passes and repaired 1/0 distinguished.
- Unchanged pending-main-users: 8/0.
- Changed-input work-routing: 13/0, with original PRE/POST, exit and cleanup.

`command22-r1-work-routing.raw.log:7-89` satisfies the current resource/result gate.
It does not recover historical V1 PRE. Old V1, initial mutation PRE loss, initial
API failure and earlier type-error raw limitations remain historical records.

## Fixed input and remaining scope

`../producer/r1/final-manifest.json` SHA-256:
`6e0f7238f61642e07f68990800c7e402c0b4f9e78e3c57920da79061ce7bdc93`.
All 22 actual input hashes matched. The verifier report is
`command22-r1-verification.json`.

Actual 293/294, B3 owner release, T7/T8, full T3/T5 and J03-J07 joint acceptance,
and final Git/security gates remain OPEN. No whole-feature completion is claimed.
