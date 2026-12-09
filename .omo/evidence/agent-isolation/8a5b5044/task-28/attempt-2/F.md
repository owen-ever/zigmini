# Todo 28 attempt 2: F

Attempt 2 of todo 28. Base 474dcca5, branch feat/agent-isolation-8a5b5044-w5-t28, not committed. Final bytes: attempt-2/gates/final-bytes.json.
Real surface: test/fixtures/agent-tool-grant-pages-live.ts (real Store, DecisionService, owner routes behind the real app-port device gate; isolated home and 127.0.0.1 free port) driven by the shipped GatewayApi and the Compose sheet (ToolGrantPagesLiveTest). The verifier's probe is now part of it: /fixture/reuse makes a card the gateway answered by reusing a grant, optionally after a restore (Store.advanceAgentLifecycle, the call src/agent/api.ts:471-472 makes); the reused grant is read from the gateway's own invocation row.

No failure-path behavior changed in attempt 2. The attempt-1 F cases (stale cursor, network failure, ended device permission, already revoked) pass again in gate 1 (gates/junit/TEST-dev.zigmini.app.ToolGrantPagesLiveTest.xml). New: a page without `policy` (an older gateway) gives no reused-grant match (there are no epochs to compare); the card's own grant is still found (core theReusedGrantIsOnlyOneOfTheCurrentIncarnationAndAuthorityEpoch, guard Watch 13).
