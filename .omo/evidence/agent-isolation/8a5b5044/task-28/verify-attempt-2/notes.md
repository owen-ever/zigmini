# Todo 28 independent verification, attempt 2: notes

Verifier: independent adversarial verifier (Claude Opus 5.5), gateway work 8a5b5044. No product or test file in the worktree was edited; nothing committed or pushed.
Target: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t28, branch feat/agent-isolation-8a5b5044-w5-t28, HEAD 474dcca5, todo-28 change uncommitted.
Inputs read: verify-attempt-1.json, verify-attempt-1/notes.md, attempt-2/{progress,H,F,A,mutation,cleanup}.md, attempt-2/doneclaim.json, attempt-2/fail-first/ (source/, sha256.json, junit), attempt-2/gates/.

Scratch root ~/Developer/zigmini-gateway-wt/t28-verify2-root (removed at the end, see manual-qa.md cleanup):
- `a`: `git clone --shared` of the worktree, detached at 474dcca5, plus the 11 claimed files copied in (final bytes). Gates ran here.
- `b`: `a` plus the verifier probes: fixture probe routes (probes/fixture-probe-routes.diff.txt) and probe classes (probes/ToolGrantPagesProbeV2Test.kt.txt).
- `f`: `b` with Protocol.kt replaced by attempt-2/fail-first/source/.../Protocol.kt.txt (the attempt-1 bytes, sha256 5a5b9b1f..., equal to attempt-1 gates/final-bytes.json). Fail-first runs here.
- `p`: pristine 474dcca5 (0 changed files). B-t28-3 replay ran here.
- node_modules in every copy: APFS clone of the main checkout's install (bun.lock byte-identical), no network.

## 1. Bytes

- Worktree vs attempt-2/doneclaim.json: 11/11 sha256 equal. `git status`: the 9 modified + 2 untracked claimed files plus the task-28 evidence folder, nothing else.
- Attempt-2 vs attempt-1 product bytes: every product file except Protocol.kt has the attempt-1 hash (task-28/gates/final-bytes.json); attempt-2/fail-first/source/sha256.json shows the fail-first run used the attempt-1 Protocol.kt (5a5b9b1f...) with the final tests and fixture (all other 10 .txt copies are byte-equal to the worktree; checked with cmp).
- Protocol.kt diff attempt 1 -> attempt 2 (whole diff): the doc comment and, in readToolGrant, `val policy = page.policy` plus `&& policy != null` on the reuse branch and `&& it.incarnation == policy.lifecycleEpoch && it.authorityEpoch == policy.authorityEpoch` in the reuse match. Own-grant branch, paging, stale restart and repeated-cursor stop are byte-identical.

## 2. Does the match mirror the gateway rule? (src/agent/tool-permissions.ts:630-670)

Gateway reuse on allow: `agent_id = ? AND incarnation = row.incarnation AND authority_epoch = view.authority_epoch AND tool_key_json = ? AND scope_json = ? AND state = 'active' ORDER BY created_at LIMIT 1`, where `row.incarnation` must equal the current lifecycle (`lifecycle_epoch_mismatch` otherwise, :646) and `view.authority_epoch` is the current authority epoch. So at answer time the reused grant is the oldest active grant of (agent, current lifecycle, current authority epoch, ToolKey, scope).
App (final): after the last page, the first active grant in list order (`ORDER BY created_at, id`) of (agent, ToolKey, scope, `incarnation == page.policy.lifecycleEpoch`, `authorityEpoch == page.policy.authorityEpoch`), only for a new `agent_tool_grant` card, only when its own grant is not on any page.
- Same fields, same comparison, same "first by created_at" choice: mirrors the rule. The page's `policy` is the gateway's `access()` view (lifecycleEpoch from agent_lifecycle, authorityEpoch from agent_permission_epochs, same as `view`).
- Authority epoch changes without a restore: only revokeAll raises authority_epoch (tool-permissions.ts:1137), and it revokes every non-revoked grant in the same transaction, so on a real gateway an older-epoch grant is never listed active; the epoch comparison matters only for the new epoch's grants (probe A5 checks the live reopen path) and is otherwise a faithful mirror (core/guard pairs check it synthetically).
- Restore (src/agent/api.ts:471-472) advances the lifecycle only: no policy revision bump, no grant change. Older-incarnation grants stay `active` and listed (V-t28-3, gateway list contract, unchanged follow-up).
- Older gateways: every gateway version that has the list route (first commit d029d252 through v1.x, v2.x tags, origin/main, dev) returns `{ items, pending, policy, nextCursor }` and every grant row carries `incarnation` and `authorityEpoch` (grantRecord). A gateway without the route answers 404 -> failure display (attempt 1 verified, code unchanged). A policy-less page therefore never comes from a real gateway; see finding V2-t28-2.

## 3. Card payload limit (why "current" epochs and not the card's own)

The decision payload of a tool card (tool-permissions.ts:600-604) carries agentId, toolKey, operation, scope, proposalDigest, originKind, not the request incarnation nor the grant the allow reused (the reused grant id is only in agent_tool_invocations, not exposed). So the app cannot know which grant the gateway reused for a card answered in an older incarnation; the final rule shows the grant the gateway would reuse for this proposal now. Consequence recorded by probe A3/A4 (section 5).

## 4. Tests: added, not weakened, sentinels

- JUnit names of the 5 touched classes (attempt-1 verifier junit vs this gate's junit): every attempt-1 case still exists; exactly 4 new: core theReusedGrantIsOnlyOneOfTheCurrentIncarnationAndAuthorityEpoch, guard theReusedGrantIsOnlyOfTheCurrentIncarnationAndEpoch (Watch 13), live aReusedGrantOfTheSameIncarnationIsTheCardsGrant and afterARestoreTheCardTakesOnlyTheGrantOfTheCurrentIncarnation. Totals 843 -> 847 (core 202 -> 203, app 641 -> 644).
- Count vs base 474dcca5 (@Test in the diff): core +13 (-1 replaced), guards +7, screen +3 (-1 restructured) = 2 new, live 10: 32 new cases; the 7 guard tests are the sentinels run against every mutant: 7/32 = 21.9% >= ceil(32 x 0.2) = 7. Holds.
- Watch 13 / core pairs differ in exactly one of incarnation and authority epoch, in both directions, plus the policy-less page and the own grant of an older incarnation. Guards still default incarnation/epoch 0 with lifecycle/authority 0, so the older guards keep passing unchanged (no assertion was removed or loosened; Protocol.kt is the only product change).
- Mutation (m1, all mutants, fresh seed 1914402137120130): 188 killed, 0 survived; ToolLookupMutator 44/44 non-excluded killed, among them readToolGrant@IF_ICMPNE#0 and #1 (negating each new comparison) and IFNULL#4 (negating the policy-null check: the reuse match then needs policy == null, killed with expected Found(reused-1) but NoGrant).
- Manual drop-mutants (m2a, m2b): removing the incarnation comparison, or the authority-epoch comparison, each fails exactly one of 13 guards, Watch 13. Removing the `policy != null` check is not a compilable mutant on its own (policy is nullable); its safe-call variant behaves identically (Int == Int? is false for null), so it is equivalent.

## 5. Probes (real gateway fixture + shipped GatewayApi + Compose), attempt-1 bytes vs final

| Probe | Attempt-1 bytes (copy f) | Final (copy b) | Judgement |
| --- | --- | --- | --- |
| committed afterARestoreTheCardTakesOnlyTheGrantOfTheCurrentIncarnation | FAIL: revoke POST to the older-incarnation grant | PASS | V-t28-1 fixed |
| committed aReusedGrantOfTheSameIncarnationIsTheCardsGrant | PASS | PASS | positive control |
| A1 split: dead incarnation-1 grant on page 1, reused grant B on page 2, double tap | FAIL: posts [OLD] | PASS: GETs [null, c], posts [B], old untouched | matches gateway |
| A2 own grant of an older incarnation, another card's B of the same tool/scope at incarnation 2 | posts [OWN] | posts [OWN], B active | own-grant rule unchanged as specified; see V2-t28-1 |
| A3 restore + new grant between page 1 and page 2 | posts [OLD] (after the stale restart) | GETs [null:200, c:409, null:200, c:200], posts [B] | stale pages dropped, fresh read, current grant; see V2-t28-3 |
| A4 restore only between page 1 and page 2 | posts [OLD] | GETs [null:200, c:200], posts [OLD] | no stale (restore does not bump the policy revision); result equals the pre-restore snapshot; no live grant exists, see V2-t28-1 |
| A5 revoke-all (authority epoch 1 -> 2), owner grant G reused by card C | posts [G] | posts [G], page authorityEpoch 2 | no false "no grant" after an epoch change |
| A6 another agent's grants with matching epochs (synthetic) | NoGrant | NoGrant | never the card's grant |
| A7 page without policy (synthetic) | reused would match | reused -> NoGrant(0); own -> Found; policy-less page + page with policy -> throws cursor_stale | no wrong match; see V2-t28-2 |
| A9 real pages carry policy and grant epochs | PASS | PASS | lifecycle/authority >= 1 on both pages, every grant >= 1 |

Duplicate revoke: every live probe taps Revoke access twice (`click(); click()`); every run shows exactly one POST. The tap guard code (Screens.kt) is byte-identical to attempt 1.

## 6. Attempt-1 confirmations still hold

All product files except Protocol.kt are byte-identical to the attempt-1 bytes the previous verifier confirmed, and the Protocol.kt diff touches only the reuse branch. Re-run on the final bytes: paging from page 1 with only the previous page's cursor (theLookupFollowsOnlyTheCursorOfItsOwnPreviousPage), own-grant priority, stale restart (core aListThatStaysStaleFailsAfterTheRetries, live stale test), failure display (network failure, ended device permission screenshots), already revoked, double tap, 51st grant (screenshots in g1-android-test/screens/), main-only chat scope and old-gateway unavailable display (AgentToolMigrationScreenTest 6/6, code unchanged). Fixture: no importer outside its own usage comment and the Kotlin doc comment (grep over the worktree excluding .omo); each fixture run wrote `serverStopped/tempRemoved true` except the alarm-killed run (section 8).

## 7. Findings

- V-t28-1 (was major, blocking): RESOLVED. Fail-first on the attempt-1 bytes and pass on the final bytes, on the real surface, including pages split across the match and a stale cursor during a restore.
- V2-t28-1 (info, not blocking): after a restore the card can still offer a dead older-incarnation grant: its own grant (A2, by the unchanged own-grant rule) or, when the restore lands between two pages of one read, the grant matched on page 1 (A4). No live access is left behind in either case (a restore makes those grants unusable, tool-catalog.ts:449), and revoking them is harmless. Root cause is V-t28-3 (gateway lists older-incarnation grants as active), a gateway list-contract follow-up for todo 29/30, not todo 28.
- V2-t28-2 (low, not blocking): a page without `policy` concludes NoGrant ("No active access") when only a reused grant would match. Unreachable today: every gateway version that has the list route returns `policy` (checked from d029d252 through the v2.x tags, origin/main and dev), and a gateway without the route answers 404, shown as a failure. Optional hardening: treat a policy-less page as a failed read instead of NoGrant.
- V2-t28-3 (info, not blocking): a card answered in an older incarnation, after a restore, shows the current-incarnation grant of the same tool and scope that another card created (A3). The card payload has no request incarnation and no reused grant id, so this is the closest identity the app can know; the grant offered is the one covering this tool and scope for the agent now. A gateway-side outcome field naming the reused grant would make it exact (follow-up).
- V2-t28-4 (process, low, not blocking): executor evidence `.log` files (attempt-1 and attempt-2 mutation and replay logs) contain home paths and the account name. They are gitignored (`*.log`, .gitignore:71), so they are never committed and the committable-set scan is clean; a force-added scan reports them (scan/scan-preliminary.log). Redact if those logs are ever force-added.
- B-t28-3 (pre-existing, not blocking): reproduced on pristine 474dcca5 with seed 1912883953386024: `manualResultOf$default@IFEQ#0:negate SURVIVED`, same seed line as the executor; Manual.kt and ManualMutationTest.kt 0 diff lines vs 474dcca5.
- B-t28-1, B-t28-2, V-t28-3, V-t28-4: unchanged by attempt 2, still follow-ups as recorded in verify-attempt-1.json.

## 8. Cleanup and incidents

- Incident: the first final-bytes probe run (p1-probes-final-try1-alarm-killed/) used a 1750 s perl alarm that counted the slot wait; it fired while Gradle was compiling (exit 142). The slot launcher and its fixture died; no build container was left (docker label filter empty); the next android run removed the stale Android build lock (owner PID gone); the fixture's temp root `$TMPDIR/zgw-t28-grant-pages-tulJs6` was left and removed after an absolute-path check. Later heavy runs used alarm 7000.
- Isolated homes `$TMPDIR/t28v2-home-*`: removed after each run (all were empty). Fixture temp roots: 0 left. Fixture/launcher processes of this verifier: 0 left. ~/.zigmini: only heavy-slots touched (top-level listing newer than the session start shows only heavy-slots).
- Production: only the scan's read-only revision check. No phone, no adb, no networking tools.
- Scratch root ~/Developer/zigmini-gateway-wt/t28-verify2-root and the temporary scan indexes: removed at the end after an absolute-path check (recorded in verify-attempt-2.json cleanup).
- Disk 56.4-57.7 GiB free throughout; fseventsd RSS 9-15 MB (resources.log).
