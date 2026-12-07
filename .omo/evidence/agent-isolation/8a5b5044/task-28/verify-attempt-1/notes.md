# Todo 28 independent verification, attempt 1: notes

Verifier: independent adversarial verifier (Claude Opus 5.5), gateway work 8a5b5044. No product or test file in the worktree was edited.
Target: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t28, branch feat/agent-isolation-8a5b5044-w5-t28, HEAD 474dcca5, todo-28 change uncommitted.
Scratch root: ~/Developer/zigmini-gateway-wt/t28-verify1-root (removed at the end, see cleanup in manual-qa.md):
- `a`: `git clone --shared` of the worktree at 474dcca5 plus the 11 final files copied in; sha256 of all 11 equals gates/final-bytes.json (11/11). Gates ran here.
- `b`: same as `a` plus the verify probe (probes/probe-reuse.diff.txt). Probes ran here.
- `p`: pristine 474dcca5 (0 changes). B-t28-3 replay ran here.

## 1. Bytes

Worktree vs doneclaim.json / gates/final-bytes.json: 11/11 sha256 equal; `git status` lists exactly the 9 modified + 2 untracked files of the claim plus the task-28 evidence folder.

## 2. Code review against the claims (Protocol.kt, Decisions.kt, AppModel.kt, Screens.kt, MainActivity.kt)

| Claim | Verdict | Basis |
| --- | --- | --- |
| reads from page 1, sends only the cursor its own previous page returned | holds | `readToolGrant`: `cursor` is a local starting at null, set only from `page.nextCursor`; no cache across calls; a repeated cursor stops (`cursor_repeated`). |
| card's own grant wins (edit.grantId for edit cards, else decision id) | holds | `mine.firstOrNull { if (editGrantId != null) it.id == editGrantId else it.originDecisionId == decisionId }`, filtered to `agentId == proposal.agentId`, returns on any page. A non-active own grant gives NoGrant. |
| only other match = reused grant on allow (same agent, full ToolKey, scope), only after the last page | holds as written, but the rule is NOT the gateway's reuse rule | Gateway reuse (src/agent/tool-permissions.ts:655-658) also requires `incarnation = current lifecycle epoch` and `authority_epoch = current`. The app ignores both, although every page carries `policy.lifecycleEpoch` and `policy.authorityEpoch` and every grant carries `incarnation`/`authorityEpoch`. See finding V-t28-1. |
| cursor_stale or a page of another policy revision restarts from page 1 up to 3 times | holds | `findToolGrant`: `stale++ >= 3` -> 1 read + 3 fresh reads, then the 409 is thrown. Revision mismatch between pages is raised as 409 cursor_stale. |
| a failure throws and never becomes "no grant" | holds | only `GatewayException(cursor_stale)` is caught; everything else propagates; NoGrant only after the page without nextCursor. |
| Decisions.kt reads full ToolKey and edit.grantId | holds | `toolGrantProposal` builds `ToolKeyInfo(sourceKind, ownerId, originalName, registrationDigest)` and `edit.grantId` (`ifBlank { null }`). |
| AppModel.toolGrant pages on the same session API | holds | `remote {}` captures `val a = api` once and runs the whole `findToolGrant` on it. |
| Screens.kt shows only the failure line on a failed read | holds | `lookup = null; failure = ...`; `null -> if (!loaded) Loading` renders nothing else; "No active access" only for `ToolGrantLookup.NoGrant`. |
| a tap counts only for the grant shown now and while no revoke is in flight | holds (see section 3) | `if (busy \|\| lookup !== current) return@PillButton`; the revoke completion sets `lookup = null` before `busy = false`. |
| revoke POSTs never repeat automatically | holds | one `revoke(...)` call per accepted tap; the completion only reloads the list (GET). |
| no hard-coded tool list | holds | the sheet renders the returned grant; `AGENT_TOOL_NAMES` remains the display dictionary only (not used by the lookup). |
| main-only chat scope and old-gateway unavailable display remain | holds | Screens.kt chat-card scope lines are unchanged by the diff; `tool-web-only` unchanged; ToolGrantManage is still only composed for `recorded?.allow == true`; a refused list (e.g. 404 on an old gateway) now shows only "Could not load the access state (...)". |

## 3. Duplicate revoke: impossible, not just less likely (argument)

Every tap handler and the revoke completion (`message = ...; lookup = null; busy = false; reload++`) run on the main thread, so they are totally ordered; snapshot-state writes made outside composition are visible to the next main-thread read. Enumerating where a tap can fall:
1. Before any revoke on the shown `Found` instance F: `busy == false`, `lookup === F` -> accepted, sets `busy = true` synchronously before returning. Exactly one tap is accepted per F.
2. Any further tap while that revoke is in flight (with or without a recomposition, stale or new handler): `busy == true` -> ignored.
3. After the completion: `lookup` is null (or, after the reload, a new `Found` object F'), so the handler of F sees `lookup !== F` -> ignored even before recomposition.
4. Only a handler composed for F' (a new read the user sees) can send again: that is a new user tap on a newly shown grant, not an automatic repeat; it carries the re-read grant's revision, so a grant already revoked is not listed and a changed one is refused by the gateway (409 grant_conflict).
So two POSTs for one shown grant cannot happen, whatever the timing. The base race (fail-first attempt 3: 2 POSTs; attempt 2: 1 POST) is consistent with the old guard (`enabled = !busy` read at composition time only).

## 4. Fixture (test/fixtures/agent-tool-grant-pages-live.ts)

- Importers: `grep -rn agent-tool-grant-pages-live` over *.ts/*.js/*.json/*.kt/*.sh/*.yml (excluding .omo): only the file's own usage comment and the doc comment of ToolGrantPagesLiveTest.kt. No product (src/) or test-runner import. Not in package.json scripts.
- Home: run with `env -i HOME=<scratch fake home>` and no ZIGMINI_HOME/ZGW_HOME (probe-fixture-home/): exit 0, self check passed; the fake home received only Bun's own transpiler cache (Library/Caches/bun); no `.zigmini`/`.zigmini-gateway`; the Store lives in `$TMPDIR/zgw-t28-grant-pages-*` (mkdtemp) and the template in `$TMPDIR/zgw-store-template-*`; both 0 left after exit. `~/.zigmini` top-level listing identical before and after.
- Listener: `Bun.serve({ hostname: "127.0.0.1", port: 0 })`; `server.stop(true)` and `removeOwnedTemp(root)` in `finally`; no process left (`pgrep` empty).

## 5. Gates on the final bytes (all through the slot launcher, foreground, perl alarm 7000; clean env; isolated homes)

| Gate | Where | Result | Evidence |
| --- | --- | --- | --- |
| `./android/build.sh test` + live fixture (QA command) | copy `a` (fresh build, 53/53 tasks executed) | exit 0; JUnit core 202 tests (1 existing skip), app 641 tests, 0 failures; ToolGrantPagesLiveTest 8/8, 0 skipped | g1-android-test/ |
| tsc (`bun run typecheck`) | copy `a`, test slot | exit 0 | g3-tsc.log |
| Android mutation, fresh seed, every mutant (`ZGW_MUTANTS=all build.sh mutation '' dev.zigmini.app.AgentToolPermissionMutationTest`) | copy `a`, mutation slot | exit 0; seed 1910833649796795; 0 survivors; ToolLookupMutator (findToolGrant/readToolGrant) 60 mutants, 19 excluded by the tool's own rules (18 inline-marker dead stores, 1 same-branch constant), 41/41 killed; ToolAnswerMutator (toolGrantProposal) 50/50 killed; file total 185 killed | m1-mutation/ |
| B-t28-3 replay on pristine 474dcca5 (`build.sh mutation 1907890818400124 dev.zigmini.app.ManualMutationTest`) | copy `p` (0 changes) | exit 1; `manualResultOf$default@ARETURN#0:returnNull SURVIVED` (same as the executor's run on the final bytes) | m2-manual-replay-pristine/ |
| live probe P1 (8 executor live tests + 2 reuse probes) | copy `b`, android slot, `build.sh app-test dev.zigmini.app.ToolGrantPagesLiveTest` | 10 tests, 1 failure: probeReuseAfterAgentRestore (V-t28-1); the 8 executor tests and probeReuseSameIncarnation pass | p1-probe-reuse/ |
| zigmini scan `--scope tracked`, temporary GIT_INDEX_FILE (read-tree HEAD + the 11 files + task-28 evidence; no .gradle/build/node_modules) | copy `a` | see scan/ (preliminary: exit 0, didScan true, total 0; canary check: a staged four-number version string was reported as ipv4 1, proving the temporary index is scanned) | scan/ |

Sentinel ratio (recounted from the diff): new test cases 28 = core 12 + live 8 + screen 2 (aFailedReload..., aDoubleTapOnRevoke...; aRecordedGrant... is the existing test restructured) + guards 6; sentinels 6 = 21.4% >= ceil(28 x 0.2) = 6. Holds.

## 6. Fail-first

The executor's base run (fail-first/junit-live-base-3.xml, read here): 8 tests, 7 failures, 0 skipped; failure messages match the claimed product causes (revoke to the other registration's grant, cursors [null], revoke button kept after a failed re-read, 2 POSTs on double tap, "No active access" after the 401 path). The 8th (aCursorOfAnotherAgentIsRefused) is a gateway control. On the final bytes all 8 pass (g1). Gap: the base-adapted live test source (base has no findToolGrant/toolGrant, so the attempt-3 test must have differed) was not archived; the failure messages are consistent with the base code, so this is an evidence gap only.

## 7. Findings

### V-t28-1 (new, major, blocking): the reused-grant fallback ignores lifecycle incarnation and authority epoch

- Code: Protocol.kt readToolGrant `reused = mine.firstOrNull { it.state == "active" && it.toolKey == proposal.toolKey && it.scope == proposal.scope }`. The gateway reuses only `incarnation = <current lifecycle epoch> AND authority_epoch = <current>` (src/agent/tool-permissions.ts:655-658). Older-incarnation grants stay `active` in agent_tool_grants after an agent restore (src/agent/api.ts:471-472 `advanceAgentLifecycle`; no grant update) and the list returns them (`state != 'revoked'`, ordered by created_at, id), before the newer grant.
- Reproduced on the real surface (p1-probe-reuse, probe-reuse-host/curl.log): grant A at incarnation 1; agent restored (Store.advanceAgentLifecycle, the restore route's call); grant B at incarnation 2 with the same ToolKey and scope; card C allowed -> the gateway reused B (agent_tool_invocations.grant_id = B). The app showed A for card C, and its one revoke POST went to A (dead since the restore). B, the grant actually covering C, stayed active; after the reload the sheet offered B. The positive same-incarnation reuse probe passes.
- Why blocking: todo 28 / H-P01 require the card's grant identity to be preserved and QA-T28-A requires that a wrong grant is never changed. The claim "same agent, full ToolKey and scope" is not the gateway's reuse identity. Every page already carries `policy.lifecycleEpoch` and `policy.authorityEpoch`, and every grant carries `incarnation` and `authorityEpoch`.
- Fix direction (for the executor): require `it.incarnation == page.policy.lifecycleEpoch && it.authorityEpoch == page.policy.authorityEpoch` in the reuse match (no reuse match when the page has no policy), plus a core test and a guard case with two grants that differ only in incarnation (and only in authority epoch), plus the live case (the probe diff in probes/ is a template). The six guards use incarnation/epoch 0 everywhere, which is why mutation could not see this missing condition.

### B-t28-1 (pre-existing, minor, not blocking todo 28): added-scope warning keyed on `oldGrant`

Confirmed: Screens.kt:2172 checks the decision payload for `oldGrant`; the gateway's edit card payload has `edit` (tool-permissions.ts:1201-1203), `oldGrant` exists only in the 202 HTTP body (:1210). The line is unchanged by this diff. It is the edit card's warning copy, not card identity, paging or grant lookup, so it is outside todo 28's acceptance (51st grant display/revoke, kept chat scope and old-gateway display). Separate follow-up (one-line key change plus a screen test); it can ride in the same Android lane if the orchestrator wants, but it must not hold todo 28.

### B-t28-2 (pre-existing, minor, not blocking): raw close reason on closed cards

Confirmed on my own screenshots (g1-android-test/screens/agent-tool-grant-live-51st-grant.png): "tool_grant_allowed. You can no longer answer." Card-state copy unchanged by this diff. Follow-up.

### B-t28-3 (pre-existing, not blocking todo 28)

Reproduced on pristine 474dcca5 with seed 1907890818400124 (m2-manual-replay-pristine/). Manual.kt and its tests have 0 diff vs 474dcca5. Gate impact: `bun run test:mutation` runs only test/mutation/*.test.ts (scripts/mutation-run.ts), so it is not affected; `./android/build.sh test` (the dev-merge Android gate, CI android job) excludes the -PzgwMutation tests, so it is not affected. It makes the local `./android/build.sh mutation` (all app mutation tests, default sampling 20 of 63 Manual candidates) exit 1 whenever that mutant is sampled. Separate guard fix (the guard should call manualResultOf through its default argument, or the mutator should treat the `$default` bridge like other synthetic code).

### V-t28-2 (low, not blocking): fail-first test source not archived (section 6).

### V-t28-3 (info, follow-up outside todo 28): gateway lists grants of an older lifecycle incarnation as `active`

They can never be used (tool-catalog.ts:449 denies lifecycle_epoch_mismatch), yet the list shows them active and a card whose own grant is such a grant shows "Revoke access" for it. This is the gateway list contract (todo 25 area), not todo 28. Record for todo 29/30 or a gateway follow-up.

### V-t28-4 (info): the 8 live tests run only when ZGW_TEST_CONTROL is set

A plain `./android/build.sh test` (dev-merge gate, CI) reports them as skipped (assumeTrue). The core/screen/guard tests carry the logic there. Whoever runs the dev merge should run the fixture-wrapped command once for this change.

## 8. Cleanup

Isolated homes `$TMPDIR/t28v-home-*`: removed after each run (0 left). Fixture temp roots `$TMPDIR/zgw-t28-grant-pages-*`, `zgw-store-template-*`: 0 left. Containers with label zigmini.android.build: 0. Fixture processes: none. Two queued launchers from the first try (600 s tool deadline) were stopped with SIGTERM while still waiting for a slot (0 children; their wait markers disappeared). Heavy slots: every launcher exited. Scratch root ~/Developer/zigmini-gateway-wt/t28-verify1-root removed at the end after an absolute-path check (manual-qa.md). Production: only the scan's read-only revision check. Nothing committed or pushed.
