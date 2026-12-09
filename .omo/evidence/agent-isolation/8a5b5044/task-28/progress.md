# Todo 28 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t28, branch feat/agent-isolation-8a5b5044-w5-t28, base 474dcca5.
Model: Claude Opus 5.5 (claude-opus-5-5).

## Resume point

- [x] Step 1: plan references checked against 474dcca5 bytes (below).
- [x] Step 2: fail-first on 474dcca5 Android bytes with the live fixture (fail-first/): attempt 1 compile error in the new test (missing imports, live-base.log); attempt 2 had two test bugs (cursor audit counted the test's own GET; device denied before the decision fetch), live-base-2.log; attempt 3 (live-base-3.log, junit-live-base-3.xml) 7/8 fail for the product reasons; the 8th (another agent's cursor refused by the gateway) is a gateway control and passes before and after.
- [x] Step 3: fix (core Decisions.kt, Protocol.kt; app AppModel.kt, MainActivity.kt, ui/Screens.kt).
- [x] Step 4: real-surface QA: test/fixtures/agent-tool-grant-pages-live.ts + app ToolGrantPagesLiveTest (dev/dev-test-1.log: live 8/8 pass).
- [x] Step 5: tests + mutation sentinels. dev-test-1: one non-live double-tap failure (2 POSTs: the shown grant stayed tappable after its revoke finished; fixed by dropping the shown grant when a revoke ends and guarding on the shown lookup); dev-app-test-2 6/6. mutation-dev: seed 1906292145429688 (ZGW_MUTANTS=all) 5 survivors (status constants of the self-raised exceptions not asserted; one takeIf boolean constant) -> guards assert status, takeIf replaced by ifBlank; seed 1906496853130948 (all) 0 survivors.
- [x] Step 6: gates on the final bytes (gates/): android test + live 843/0 (attempts 1-2 kept: screenshots added, fixture type fix); android mutation: todo-28 0 survivors, one outside survivor (B-t28-3); tsc exit 0 (attempts kept); scan below.
- [x] Step 7: H/F/A/mutation/cleanup, doneclaim.json.

Resume point: done. Scan clean (gates/scan.log), node_modules removed, nothing running. Not committed. Report sent to the orchestrator.

## Step 1: plan references vs current bytes (474dcca5)

| Reference (plan) | Current bytes | Status |
| --- | --- | --- |
| Gateway.kt:289-292 | android/core/.../Gateway.kt:288-293 `toolPermissions(agentId, cursor: String? = null)` adds `?cursor=` | Done (client takes a cursor). |
| AppModel.kt:1258-1259 | Moved to AppModel.kt:1305-1307 `toolPermissions(agentId)` calls `remote { toolPermissions(agentId) }`; AppModelTestHooks.toolPermissions is `(String)` (AppModel.kt:343); AppActions.toolPermissions is `(String)` (Screens.kt:294) | Broken: the real load path never passes a cursor. |
| Screens.kt:2288-2303 | Moved to Screens.kt:2287-2350 `ToolGrantManage`: one `load(agentId)` call, `grantFor` on that one page | Broken: a grant after the first 50 is shown as "No active access". |
| Screens.kt ToolGrantManage failure path | On a load failure `grant` keeps the earlier value (revoke button stays live for a grant the app could not re-read); a failure with no earlier value reaches the `current == null` branch and also shows "No active access" under the error | Broken (QA-T28-F). |
| Screens.kt revoke click | `busy = true` is set inside the click; the button's `enabled` is the composed value, so a second click before recomposition starts a second POST | Gap (QA-T28-A duplicate revoke); reproduced or not in step 2. |
| Protocol.kt:58-63 `grantFor` | Exact match by `originDecisionId`, else the first active grant whose `toolKey.originalName == proposal.tool` and that lists the operation | Broken identity: a grant of another registration (same name, other sourceKind/ownerId/registrationDigest) or another scope or another agent is taken for the card's grant (QA-T28-A). |
| Decisions.kt:170-183 `toolGrantProposal` | Reads only `toolKey.originalName` from the payload; edit cards (`payload.edit.grantId`, gateway tool-permissions.ts:1201-1203) lose the grant id | Gap: the card cannot name its exact grant for an edit card or its exact ToolKey for the reuse case. |
| AgentToolPermissionTest.kt | `theGrantListFindsTheGrantOfADecision` uses one page with `nextCursor: null`; no cursor, stale, failure or other-registration case | Missing tests. |
| Gateway list contract | src/agent/tool-permissions.ts:1381-1409: 50 per page ordered by created_at,id; cursor bound to agentId (else 400 cursor_invalid) and policyRevision (else 409 cursor_stale); revoked rows omitted; excluded tools listed as suspended | Contract the app must follow (no gateway change needed). |
| Gateway grant reuse | tool-permissions.ts:653-668: an allow reuses the first active grant with the same agent, incarnation, authority epoch, tool_key_json and scope_json (originDecisionId stays the older decision) | The card's fallback is legitimate only for that exact identity (agent + full ToolKey + scope). |
| todo 25 contract | task-25/progress.md: list adds `mode`, `baseline`, `application`, `policy.appliedRevision`; page fields unchanged | The app keeps ignoring unknown fields (GatewayJson ignoreUnknownKeys); nothing to render for the card sheet. |
| 7-tool list (todo 26 note) | Decisions.kt:30 `AGENT_TOOL_NAMES` is only the display-name dictionary list (test pin AgentToolPermissionTest:360); `toolDisplayName` shows the identifier for any other tool | Not a gate. The sheet renders whatever grant the API returns. No 7-tool list is added. |
| main-only chat scope, old gateway display | Screens.kt:1377 chat cards; `tool-web-only` for an unreadable proposal; a missing route shows the load error | Kept unchanged. |

Fail-first result table (attempt 3, base Android code, same fixture inputs as the final run):

| Test | Base result | Cause shown |
| --- | --- | --- |
| theFiftyFirstGrantIsShownAndRevokedOnce | FAIL: revoke POST went to the other registration's grant | one page + name-only fallback |
| theLookupFollowsOnlyTheCursorOfItsOwnPreviousPage | FAIL: cursors [null] | cursor never passed |
| aStaleCursorDropsTheMixedPagesAndReadsTheNewState | FAIL: revoked the wrong grant | no paging, fallback |
| aNetworkFailureShowsTheFailureAndNoActiveGrant | FAIL: revoke button kept after a failed re-read | old grant kept on failure |
| anEndedDevicePermissionIsAFailureNotNoAccess | FAIL: "No active access" shown under the error | failure read as none |
| anAlreadyRevokedGrantShowsNoActiveAccess | FAIL: other registration's grant offered | name-only fallback |
| aDoubleTapSendsOneRevoke | FAIL in attempt 3 (2 POSTs), PASS in attempt 2 | race: second tap before recomposition |
| aCursorOfAnotherAgentIsRefused | PASS (gateway control) | server binds cursor to agent |

Scope: no broken premise changes the scope. All fixes are Android (core Protocol/Decisions, app AppModel/Screens/MainActivity) plus tests and a test-only fixture gateway for the real-surface QA. No gateway product code change.

## Bugs found (for todo 29 notes; not written to docs/patch-notes-next.md here)

- B-t28-2 (confirmed by screen): a closed tool card's state line shows the raw close reason ("tool_grant_allowed. You can no longer answer.") in the Android chat card (gates/screens/agent-tool-grant-live-51st-grant.png). Existing card-state text, not changed here.
- B-t28-3 (confirmed by deterministic replay): ManualMutationTest leaves `manualResultOf$default@ARETURN#0:returnNull` alive with seed 1907890818400124; Manual.kt and its test are unchanged since 474dcca5. Existing guard gap; it makes `./android/build.sh mutation` fail whenever that mutant is sampled.
- Observation (finding, not a product bug): the heavy-slot launcher inherits the session NODE_COMPILE_CACHE, so launches add entries under ~/.zigmini/cache/node-compile-cache (cleanup.md).

- B-t28-1 (confirmed by code): Screens.kt ToolGrantBody shows "added scope" only when the payload has `oldGrant`; the gateway's edit card payload names it `edit` (tool-permissions.ts:1201-1203) and `oldGrant` appears only in the 202 HTTP body (tool-permissions.ts:1210). The Android warning line never shows. Not fixed here (display copy, outside todo 28).
