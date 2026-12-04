# Todo 28 attempt 2: H

Attempt 2 of todo 28. Base 474dcca5, branch feat/agent-isolation-8a5b5044-w5-t28, not committed. Final bytes: attempt-2/gates/final-bytes.json.
Real surface: test/fixtures/agent-tool-grant-pages-live.ts (real Store, DecisionService, owner routes behind the real app-port device gate; isolated home and 127.0.0.1 free port) driven by the shipped GatewayApi and the Compose sheet (ToolGrantPagesLiveTest). The verifier's probe is now part of it: /fixture/reuse makes a card the gateway answered by reusing a grant, optionally after a restore (Store.advanceAgentLifecycle, the call src/agent/api.ts:471-472 makes); the reused grant is read from the gateway's own invocation row.

| Step | Command | Exit | Observation | Evidence |
| --- | --- | --- | --- | --- |
| Gate 1 | heavy-slot run android -- env -i ... bun test/fixtures/agent-tool-grant-pages-live.ts <ev>/gates -- bash android/build.sh test | 0 | :core:test and :app:testDebugUnitTest both ran; app 644 tests, core 203 (1 existing skip), 0 failures; ToolGrantPagesLiveTest 10/10 (0 skipped), AgentToolPermissionGuardTest 13/13, core AgentToolPermissionTest 31/31 | gates/g1-android-test.log, gates/junit/, gates/fixture-*.json |
| Same-incarnation reuse (kept) | ToolGrantPagesLiveTest.aReusedGrantOfTheSameIncarnationIsTheCardsGrant | pass (also on the attempt-1 bytes) | the card answered by reusing grant A shows A; one revoke POST to A | gates/screens/agent-tool-grant-live-reuse-same.png |
| 51st grant and the attempt-1 cases | the 8 attempt-1 live tests | pass | unchanged | gates/junit/TEST-dev.zigmini.app.ToolGrantPagesLiveTest.xml, gates/screens/ |
