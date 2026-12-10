# Todo 28 mutation

Tool: the repo's in-house bytecode mutator (android/app/src/test/.../CodeMutator in WorkStatusLayoutGuardTest.kt), the existing 294 pattern in AgentToolPermissionMutationTest.kt. Local only; not added to CI.

Sentinels (new guard tests, each also run against every mutant): theLookupReadsEveryPageWithItsOwnCursor (guardLookupPages), theLookupTakesOnlyTheCardsExactGrant (guardLookupIdentity), theReusedGrantCountsOnlyAfterTheWholeList (guardLookupReuse), aStaleListIsReadAgainAndNeverMixed (guardLookupStale), aFailedReadThrowsAndIsNeverNoGrant (guardLookupFailure), theCardNamesItsExactToolKeyAndEditedGrant (guardProposalIdentity).
New target: ToolLookupMutator on dev.zigmini.core.ProtocolKt { findToolGrant, readToolGrant }. Existing ToolAnswerMutator already covers DecisionsKt.toolGrantProposal (the new toolKey/editGrantId reading).

Ratio: new test cases 28 (core 12, live 8, screen 2, guards 6); sentinels 6 = 21.4% >= 20% (ceil(28 x 0.2) = 6).

| Run | Command | Seed | Result |
| --- | --- | --- | --- |
| dev 1 | `build.sh mutation "" dev.zigmini.app.AgentToolPermissionMutationTest` with ZGW_MUTANTS=all | 1906292145429688 | 5 survivors: readToolGrant SIPUSH 409->410/408 and 200->201/199 (status of the self-raised GatewayException not asserted), toolGrantProposal ICONST_1#0 1->2 (the boolean of `takeIf { it.isNotBlank() }`). Fix: guards assert status 409 cursor_stale / 200 cursor_repeated; `takeIf` replaced by `ifBlank { null }` (no boolean constant). mutation-dev/dev-mutation-1.log |
| dev 2 | same, ZGW_MUTANTS=all | 1906496853130948 | 0 survivors; ToolLookupMutator 60 mutants, 19 excluded by the tool's own rules (inline-marker dead stores, zero-tested constant), 41 killed; ToolAnswerMutator 50 chosen, all killed. mutation-dev/dev-mutation-2.log, mutation-dev/android-agent-tool-permissions-*-seed1906496853130948.txt |
| gate (final bytes) | `./android/build.sh mutation` (all app *MutationTest, fresh seeds, default sampling) | agent-tool-permissions 1907881468234286 | todo-28 regions: 0 survivors (ToolLookupMutator 12/12, ToolAnswerMutator 12/12, total 54 killed in the 294 file). Command exit 1 because of one survivor outside todo 28: ManualMutationTest seed 1907890818400124 `manualResultOf$default@ARETURN#0:returnNull`. gates/g2-android-mutation.log, gates/mutation/ |
| replay of the outside survivor | `./android/build.sh mutation 1907890818400124 dev.zigmini.app.ManualMutationTest` | 1907890818400124 | same survivor again (deterministic). Manual.kt and ManualMutationTest.kt: 0 diff lines against 474dcca5. Existing guard gap, recorded as B-t28-3; not changed here. gates/g2-manual-replay.log, gates/manual-replay/ |

No EQUIVALENT entry was added. Gate file head:

```
seed=1907881468234286
target=ToolAnswerMutator mutants=68 excluded=18 chosen=12
target=ToolRevokeMutator mutants=55 excluded=19 chosen=12
target=ToolMigrationMutator mutants=81 excluded=29 chosen=12
target=ToolDisplayMutator mutants=34 excluded=28 chosen=6
target=ToolLookupMutator mutants=60 excluded=19 chosen=12
toolGrantProposal@IFNONNULL#10:negate killed: NullPointerException: Parameter specified as non-null is null: method dev.zigmini.core.ToolGrantProposal.<init>, parameter scope
toolGrantProposal@IFEQ#4:negate killed: AssertionError: expected:<true> but was:<false>
toolGrantProposal@IFNONNULL#9:negate killed: NullPointerException: Parameter specified as non-null is null: method dev.zigmini.core.ToolKeyInfo.<init>, parameter registrationDigest
toolGrantProposal@IFNULL#1:negate killed: AssertionError: expected:<g-edit> but was:<null>
toolGrantProposal@IFNONNULL#2:negate killed: AssertionError: expected:<true> but was:<false>
readToolGrant@IFNONNULL#0:negate killed: AssertionError: expected:<Found(grant=AgentToolGrant(id=reused-1, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"threads"}, originDecisionId=older, state=active, revision=1), policyRevision=7)> but was:<NoGrant(policyRevision=7)>
readToolGrant@IFEQ#9:negate killed: AssertionError: expected:<NoGrant(policyRevision=7)> but was:<Found(grant=AgentToolGrant(id=f0, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"f0"}, originDecisionId=d-f0, state=active, revision=1), policyRevision=7)>
findToolGrant@IFEQ#0:negate killed: GatewayException: gateway 409: cursor_stale
readToolGrant@ICONST_0#0:0to1 killed: AssertionError: expected:<NoGrant(policyRevision=0)> but was:<NoGrant(policyRevision=1)>
readToolGrant@IFEQ#1:negate killed: AssertionError: expected:<Found(grant=AgentToolGrant(id=own, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"threads"}, originDecisionId=t1, state=active, revision=3), policyRevision=7)> but was:<NoGrant(policyRevision=7)>
findToolGrant@ICONST_3#0:3to4 killed: AssertionError: expected:<8> but was:<10>
readToolGrant@IFNONNULL#1:negate killed: AssertionError: expected:<NoGrant(policyRevision=7)> but was:<Found(grant=AgentToolGrant(id=same-key, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"threads"}, originDecisionId=d-same-key, state=active, revision=1), policyRevision=7)>
readToolGrant@IFEQ#6:negate killed: NoSuchElementException: null
readToolGrant@IFEQ#7:negate killed: AssertionError: expected:<Found(grant=AgentToolGrant(id=reused-1, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"threads"}, originDecisionId=older, state=active, revision=1), policyRevision=7)> but was:<NoGrant(policyRevision=7)>
readToolGrant@SIPUSH#1:200to201 killed: AssertionError: expected:<(200, cursor_repeated)> but was:<(201, cursor_repeated)>
findToolGrant@ICONST_3#0:3to2 killed: AssertionError: expected:<8> but was:<6>
readToolGrant@IFNONNULL#2:negate killed: AssertionError: expected:<Found(grant=AgentToolGrant(id=own, agentId=agent-1, incarnation=0, authorityEpoch=0, toolKey=ToolKeyInfo(sourceKind=extension, ownerId=aside, originalName=aside_tab_read, registrationDigest=r1), operations=[read], scope={"tab":"threads"}, originDecisionId=t1, state=active, revision=3), policyRevision=7)> but was:<NoGrant(policyRevision=7)>
```
