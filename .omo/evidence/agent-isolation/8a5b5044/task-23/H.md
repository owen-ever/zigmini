# Todo 23 QA-T23-H (happy paths)

Worktree ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w4-t23, branch feat/agent-isolation-8a5b5044-w4-t23, base HEAD 39973947f385863fd8a14071fa8eebcb396e0b1f, uncommitted.
Engines: own rev-3 E2 source (built from the fixture baseline manifest, ~/Developer/zigmini-gateway-wt/.t23-root/e2r3/5.1.79-ec3638df7001773e/omo/5.1.79-zgw.3),
own rev-7 contract engine (.t23-root/zgw-contract-engine/5.1.79-a08207ad32a97e5e). Logs: ~/Developer/zigmini-gateway-wt/.t23-root/logs/<name>.log.

## H1. Owner-allowed artifact read resumes once with the same representation (J04-a, existing F3 case, unchanged)
`test/contract/agent-collaboration-read-engine.contract.test.ts` "F3 ... resumed read is delivered once": real registered read -> held (no text
released) -> exact settle of that activation -> owner allow (owner route) -> one resumed input (origin collaboration_artifact_read) under a new
binding -> the same PDF sentinel delivered once (sha256 of the original, the guarded marker) -> hold `released`, one release event.
Passed in g-planqa-23 (fresh copy, 9/0) and g-collab-1.

## H2. Q2: an owner-allowed stage resumes its source once (new, T23-H stage, same file)
Real engine/bridge/Hub (t22World): agent A, in its owner turn, stages an owner-sent attachment for B -> 202 awaiting -> the owner allows
(identical answer replayed) -> the sealed artifact -> the 292 dispatcher queues one stage continuation for A (owner-turn path, no request) ->
A's resumed turn sends `zgw_agent_request` to B with the sealed artifact -> B answers -> A's reply settles.
Observed (impl-contract-2 and g-planqa-23): allowed [200, staged]; replay [200, same artifact]; resumed true; stage inputs 1; stage turn starts 1;
request completed with files [the sealed artifact]; artifact committed and bound; stage stays staged; no blocked event; rig errors [].
Before the fix (ff-q1q2-contract-2, 39973947 + D1/D3 bytes): resumed false, 0 prompts to A after the allow, artifact staged and unbound, and A's
next input invalidated the stage.

## H3. Q1 (operator decision "park, then resume on allow"): T23-P (new, tool-permission contract file)
B's peer request R waits on its 294 card; the owner writes to B; the owner's turn runs once; then the owner allows the card (replayed).
Observed: after the owner turn R = waiting_owner and the card pending; allow 200, replay 200; R resumed once (permission turn starts 1),
completed, main got the reply; continuations [consumed]; blocked []; nothing left queued on B.
Before (ff-q1q2-contract-2): the owner message interrupted R; the allow got request_blocked; R never resumed.

## H4. 294 continuation after an independent request (D1) and final publish authority (D3)
Unit guards on the real Store/Hub/DecisionService (test/unit/agent-isolation-t23.guards.ts, GUARDS): one continuation after an independent
request ran on the same agent, admitted under a new binding of the same session; an unchanged authority epoch publishes once.

## Changed files (sha256)
| file | sha256 |
| --- | --- |
| host/omo-bridge/agent-collaboration.ts | f98ebb3ae7384375d3298e5a41837ee97c530a734c58b2b1888d5492621d8dac |
| src/agent/collaboration-admission.ts | 40c3c6f52badc156216ddfcaaec23ebe90735eb308ed90d47ea63267c832ec30 |
| src/agent/collaboration-session.ts | ced5472a8e5f31e673a26b8db31543943b7d1286b55d507b2fd8495be6c44be4 |
| src/agent/collaboration-types.ts | e9f3fb0836106b05392736ef5d63f1d9d4d367789f189358a3a089eaf0a3a0d5 |
| src/agent/collaboration.ts | e205e3420a426e15a2e0923332ad498d9afb2b230a6ebbb3b28db9c1629ab4d4 |
| src/hub.ts | dc14929ae5a06aafcc33457931c1ddc7ba48eaa8e48ac31a53d5ace00a22cfa1 |
| src/store.ts | ec6b47e04adc75ff1d5e8402f09dc61fb5a7b696b536404094cdda2d1c6bcbba |
| test/contract/agent-collaboration-read-engine.contract.test.ts | bf0b65827ab19c4ffa65a5c719ce8ec81b72e316e095ecb097c629380ce7dfe6 |
| test/contract/agent-collaboration-tool-permission.contract.test.ts | 1e47192ed665386b10b041a6ce04395b5cac6fa3314a7bad9ccb012eebbe86cf |
| test/fixtures/agent-collaboration-gaps-model.ts | 1fbe884c9c13fca38a71546621f7cec1167e3ce337b24357b711b5881759c970 |
| test/unit/agent-collaboration-tool-permission.guards.ts | 37d6bcf68897384be774420cb1d354be240247b62aa527b19a81d5150eac7040 |
| test/unit/security-check.test.ts | fa9b203998e8cb211fe7bf4b8878e682d29ec0749546a21109e52ad2b37ea93c |
| test/mutation/agent-isolation-t23.test.ts | c424c165d40c1ae7b9b7ab4825876b851201749352df83a5f89bb723a6bc3dcf |
| test/unit/agent-isolation-t23.guards.ts | 1718af618d9458477a7c21d6f5da3152efb613c6458b634e23233b27b6fe88f9 |
| test/unit/agent-isolation-t23.test.ts | 63f21f55d17e2ed03de9b4a52cf32c8ee5cf15a2bb4b11be5d8a4f963aa96407 |
