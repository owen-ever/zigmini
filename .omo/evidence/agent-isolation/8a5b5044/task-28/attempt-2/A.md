# Todo 28 attempt 2: A (V-t28-1)

Attempt 2 of todo 28. Base 474dcca5, branch feat/agent-isolation-8a5b5044-w5-t28, not committed. Final bytes: attempt-2/gates/final-bytes.json.
Real surface: test/fixtures/agent-tool-grant-pages-live.ts (real Store, DecisionService, owner routes behind the real app-port device gate; isolated home and 127.0.0.1 free port) driven by the shipped GatewayApi and the Compose sheet (ToolGrantPagesLiveTest). The verifier's probe is now part of it: /fixture/reuse makes a card the gateway answered by reusing a grant, optionally after a restore (Store.advanceAgentLifecycle, the call src/agent/api.ts:471-472 makes); the reused grant is read from the gateway's own invocation row.

Cause (confirmed by code and by the live run): the gateway reuses a grant on allow only when `incarnation` is the agent's current lifecycle and `authority_epoch` the current one (src/agent/tool-permissions.ts:653-658; an allow of another lifecycle is refused at :646). After a restore the older-incarnation grants stay `active` and come first in the list. The app's reused-grant match compared agent, ToolKey and scope only, so it took the dead grant A and revoked it while the reused grant B stayed active.
Fix (android/core/.../Protocol.kt readToolGrant): the reused-grant match also requires `grant.incarnation == page.policy.lifecycleEpoch` and `grant.authorityEpoch == page.policy.authorityEpoch`; a page without `policy` gives no reused match. The card's own grant (edit grant id, else decision id) is unchanged.

| Case | Attempt-1 bytes (fail-first) | Final |
| --- | --- | --- |
| live afterARestoreTheCardTakesOnlyTheGrantOfTheCurrentIncarnation | FAIL: revoke POST to the older-incarnation grant (fail-first/junit-app-ToolGrantPagesLiveTest.xml) | PASS: one POST to the reused grant; the older grant untouched (gates/screens/agent-tool-grant-live-reuse-restore.png) |
| live aReusedGrantOfTheSameIncarnationIsTheCardsGrant | PASS | PASS |
| core theReusedGrantIsOnlyOneOfTheCurrentIncarnationAndAuthorityEpoch (pairs differing only in incarnation, only in authority epoch; split across pages; no policy; own grant of an older incarnation) | FAIL (fail-first/junit-core-AgentToolPermissionTest.xml) | PASS |
| guard theReusedGrantIsOnlyOfTheCurrentIncarnationAndEpoch (Watch 13, sentinel) | FAIL (fail-first/junit-app-AgentToolPermissionGuardTest.xml) | PASS |

Fail-first commands: fail-first/ff-core.log (`build.sh test`, stops at :core:test with the one new core failure) and fail-first/ff-app.log (`build.sh app-test`, all app tests: exactly the restore live test and the new guard fail), both wrapped by the live fixture. The exact source run is kept in fail-first/source/ (.txt copies, sha256.json): product files at the attempt-1 bytes, the new tests and fixture as run.
Not changed (recorded for todo 29): the gateway list still shows older-incarnation grants as active; B-t28-1, B-t28-2, B-t28-3.
