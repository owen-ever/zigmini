# 294 agent-tool-permissions - F1-F4 gate re-review

- Reviewer: independent gate reviewer. Read-only: no code edits, no commits, no heavy commands. The production gateway was not called and ~/.zigmini/data was not opened.
- Plan: ~/Developer/zigmini-gateway-wt/plan-agent-tools-22ac5b0f/.omo/plans/agent-tool-permissions-294.md (F1-F4 at :968-981, C1-C10, items 1-16, Q01-Q20, IS1-IS8)
- Unit tree: ~/Developer/zigmini-gateway-wt/exec-agent-tools-83f99d33, branch feat/agent-tool-permissions-294-83f99d33, range 653df59f..06b0eda2 (30 commits)
- Integration tree: ~/Developer/zigmini-gateway-wt/integ-agent-tools-83f99d33, HEAD 0afd56dc (c83ac5fb + unit 06b0eda2)
- Previous review: .omo/evidence/agent-tool-permissions-294-f1-f2-gate-review.md (REJECT, B1-B4)
- No ulw-loop attempt directory was given, so the report is at the path the task named.

## recommendation

**REJECT**, on one remaining blocker (item 16 is not finished). F1: FAIL. F2: PASS. F3: PASS. F4: PASS.

The product fixes are correct: B1, B2 and B3 are resolved and the fixes introduced no blocking regression. The rejection is only about the item 16 evidence, and it clears once three things happen: the run7 result is recorded, the four pre-existing mutation failures are recorded, and the Android and packaging results are recorded in integration.md and mutation.json.

## originalIntent

A registered agent asks once in the inbox. The approved scope persists until the owner revokes it, and the owner can edit or revoke it from the agent editor. After approval the gateway runs the real tool once and the original work continues once, including across restarts. External effects (Aside click/fill, posting) need a separate one-time confirmation. The first shipping case is reading a Threads-like tab in Aside.

## desiredOutcome

- Default deny. One inbox approval creates a scoped, persistent grant. Edit, narrow, widen-by-consent, revoke and revoke-all all work.
- A call runs exactly once and resumes exactly once, including after a restart (Q05/Q07). An unknown outcome is never retried (Q08).
- Click/fill gets a one-shot ledger ticket (C8, Q15).
- The work ships with docs, Android support, packaging, real Aside and UI QA (item 15) and full gate evidence (item 16).

## userOutcomeReview

A user now gets the whole chain. The item15-final QA on 06b0eda2 shows it running end to end with a scripted model and the official Aside CLI:

1. An ungranted zgw_aside call produces one card and zero runs.
2. The owner allows it on the real inbox screen, the call runs once, and the agent's final answer contains the nonce from the real browser tab.
3. A different operation produces a new card.
4. A click or fill produces a grant card and then a separate one-time action card. Each action runs exactly once on the page: one like-click, and one composer fill with no submit.
5. Six deliveries resumed and six continuations ran, with no card left pending.

A restart after the result is stored but before the resume now resumes through the real session-open trigger. A start with no result becomes a single needs_review card and is never re-run.

The remaining gap is process, not product. The item 16 integration and mutation artifacts are still drafts that point at an old tree, and the final test:all on the integration HEAD (run7) was still running when this review was written.

## Previous blockers

| # | Status | Evidence |
|---|---|---|
| B1 resume after restart | **RESOLVED** | `readyInvocations` now also returns `succeeded`/`failed` rows whose continuation is still `queued` (src/agent/tool-permissions.ts readyInvocations, 57f363bf). `deliverGrantedOperation` re-sends only the stored continuation for those rows and never re-runs the tool (src/agent/tool-delivery.ts:149-152). `continued()` persists queued -> continued after the resume is accepted or found to be a duplicate. `staleStarted` plus `Store.reviewAgentToolOutcome` turn a dead-generation start into one `outcome_unknown` needs_review card (src/store.ts reviewAgentToolOutcome; src/main.ts:477-485). The race test now recovers through `deliverReady` (the session-open trigger) with no hand-made `deliver()` (test/contract/agent-tool-races.contract.inproc.ts:201-208). That test passed on the integration tree: gate-test-all-run6.log:5878 "crash at after_result: after the restart the session open trigger alone recovers it". The old needs_review gap for outcome_unknown (a major in the previous F2) is also closed. |
| B2 Aside action tickets | **RESOLVED** | The owner's allow of an `agent_tool_action` card writes one `agent_tool_action_tickets` row plus one ready invocation inside the answer transaction (`issueActionTicket`). It requires an active grant that names the operation. The `start` IMMEDIATE transaction consumes the ticket by CAS (`consumeActionTicket`: unused, same agent/incarnation/epoch). A used, foreign or revoked ticket cancels the run with `action_ticket_required`. The proposal digest binds the purpose, so a grant answer cannot confirm an action and an action answer cannot create a grant. The ticket reaches the session only after start (`beforeExecute`). Real QA: done-claim.json R3 shows one like-click and one fill with no submit. |
| B3 item 15 evidence | **RESOLVED (uncommitted, as the plan allows)** | test/fixtures/agent-tool-aside-qa.ts and agent-tool-permissions-web-qa.ts exist but are untracked. item15-final/aside-runtime.json has 27 checks, all passing (28 `pass:true` nodes including the top-level flag). item15-final/ui-checks.json has 127 checks with 0 failures. Screen captures are present. The plan's commit strategy (:762-763, :983-990) says to keep changes uncommitted until commits are authorized, so not committing them is not a criterion failure. They must be committed together with the evidence when commits are authorized. |
| B4 item 16 evidence | **OPEN, see blocker G1** | item16/integration.md and item16/mutation.json are labelled "draft" and still point at 90c796dd and run4. Android and packaging are listed as "pending". |

## blockers

| # | violatedCriterion | observation | evidencePointer |
|---|---|---|---|
| G1 | Item 16 acceptance (plan :955-958: "test:all·Android·포장 검사는 종료 코드 0 ... 기존 실패는 따로 명시한다", evidence `mutation.json`, `integration.md`) and F1 (all items must have real evidence, plan :1005) | The item 16 artifacts are unfinished drafts. integration.md:3 says "Status: draft", :8 names 90c796dd, :17 "final pending", and :26 lists Android and packaging as "Pending". mutation.json:2 says "draft". The final integration HEAD 0afd56dc has no finished test:all: run7 was still running with no `(fail)` lines so far. run6 EXIT 0 is on c83ac5fb, which does not contain 06b0eda2 (web/app.js, web/decisions.js, src/hub.ts, host changes). test:mutation run1 exited 1 with 4 failed files. My check supports the triage that none of them is caused by 294: the 294 range touches none of src/security, scripts/mutation-run.ts, the formal-verification targets or ChatState; agent-android ended with 143 after the 240 s budget; private-strings has one survivor in src/security/repo-scan.ts:128. But the plan requires pre-existing failures to be recorded separately, and that is not yet done in the item 16 artifact. Mutation run2 was still waiting for a heavy slot. | .omo/evidence/agent-tool-permissions-294/item16/integration.md:3,8,17,26; item16/mutation.json:2; integration tree .omo/evidence/agent-tool-permissions-294/implementation/gate-test-all-run6.log (tail "EXIT 0"), gate-test-all-run7.log (incomplete), gate-test-mutation-run1.log:59,2773,3647,4056,5653; gate-test-mutation-run2.log (slot wait only); `git merge-base --is-ancestor 06b0eda2 c83ac5fb` -> not an ancestor |

To clear G1: record the run7 result on 0afd56dc (exit 0, or each failure named with its cause), the Android result (gate-android-test-run2.log "BUILD SUCCESSFUL" exists but is not referenced), the packaging checks on the final tree, and the mutation result with the four pre-existing failures named. The user or main session then decides whether those four block the dev merge. That decision is outside this gate.

## F1 - requirements and user decisions

| Item | Status | Note |
|---|---|---|
| 1-4, 6, 8-13 | MET | Unchanged since the previous review, and the fixes did not regress them (run6 contract and unit runs green). |
| 5 resume | MET | B1 resolved, and outcome_unknown now has a needs_review card. |
| 7 Aside | MET | Read, borrowed-tab, owned-tab, picker and control all work through tickets (B2). An operation outside the grant is held as a new card (36c76c1a, `asideCallDecision`). |
| 14 races | MET | The restart cases go through the production trigger (run6:5878). |
| 15 real Aside and UI | MET | B3. |
| 16 mutation and integration | **NOT MET** | G1. |

C1-C10: C2, C4, C5, C7 and C8 were PARTIAL before and are now MET (ticket table used, continuation state advanced, needs_review added, control path live). C1, C3, C6, C9 and C10 are still MET. IS1-IS7 have evidence. IS8 depends on item 16 (G1).

## F2 - code and boundary review of the fixes (regression pass)

| Fix | Verdict | Detail |
|---|---|---|
| 57f363bf managed sessions open full-access (`agentSessionPreset`) | Fine; NOTE | Only `mode === "managed"` agents get full-access. Main, work and legacy agents keep the gateway preset (src/hub.ts agentSessionPreset). This is safe because every tool call in a managed session still passes through the engine authority patch and the agent-control `tool_call` gate (`activeTools`). eval and bash stay inside the sandbox. The regression this caused (293 J01 lost its native external_directory prompt) was bisected and fixed by f6499369. |
| f6499369 outside-knowledge prompt | Fine; NOTE | The prompt only offers "Deny", and the call is refused whatever the answer (host/omo-bridge/agent-control.ts tool_call). It is gated on `zgw_tool_authority: "managed"`, which only the Hub sets in the session context. NOTE: as with the native prompt it replaces, the tool call waits until the owner answers. That is the same behaviour as before, so it is not a regression. |
| 36c76c1a hold outside-grant operations | Fine | `asideCallDecision` holds only when the policy says `missing: "hold"`, refuses an unknown operation, and runs only operations the grant names. A held call is recorded once per operation id. If the gateway call fails, the id is released so it can be retried, and the response is `permission_denied` (fails closed). An owned tab carries `kind: owned_target`, so delivery does not look it up in the gateway registry. |
| 06b0eda2 owned-tab actions and owner headers | Fine | `agentToolActionScope` now requires `target.kind` to be `owned` or `borrowed` and refuses anything else (`tool_request_invalid`). The web client sends owner headers for grant, action and migration cards (`ownerAnswerRequired`), which match TOOL_PURPOSES on the server (src/agent/tool-permissions.ts:18) and on Android (Decisions.kt:22). The QA defects A and B were confirmed before this commit and verified as fixed after it (done-claim.json defects). |
| Ticket design | Fine; NOTE | A ticket has no expiry, but it is bound to the grant revision and the authority epoch, so a revoke, narrowing or revoke-all cancels the start. The host trusts the ticket string the gateway carries over the bridge RPC (`zgw.aside_action`). The agent cannot reach that channel, so this is acceptable. |
| Exactly-once | Fine | Re-delivery only re-sends the stored continuation, and the engine deduplicates by continuation id. If the gateway crashes after the engine accepted the resume but before `continued()` is persisted, the next delivery is answered as `duplicate` and is still persisted. |

### remove-ai-slops / programming pass (direct)

- Splitting tests into `*.contract.inproc.ts` and `*.contract.test.ts` runs each engine contract in its own process. This is justified isolation, not duplication.
- test/unit/agent-tool-action-copy.test.ts covers the Android and web one-shot wording. That wording is a dictionary value the client displays, so this is close to pinning copy text. It is small (29 lines); NOTE only.
- The `restart` race test no longer encodes a manual `deliver()`, so the overfit finding from the previous review is gone.
- No tautological tests, deletion-only tests, or unnecessary production parsing were found in the fix diffs. `agentToolActionScope` validates input at a system boundary (the internal route), which is the right place.
- No separate code-review report or manual QA matrix was handed to this gate. done-claim.json acts as the QA matrix and I checked its counts against the raw JSON. Evidence gap: no code-review report that shows skill coverage.

## F3 - real user flow and evidence

| Scenario | Evidence | Verdict |
|---|---|---|
| Q02 grant reuse and real result | done-claim R1/R2: one card, one grant, the nonce appears in the final answer; ui-checks.json has 127 checks, 0 failing | PASS |
| Q06 revoke before and after start | aside-runtime.json (aside-qa 27/27 includes Q06); web-qa editor revoke and revoke-all rows; "liveAfterRevokeAll" in ui-checks.json | PASS |
| Q13 selected-tab nonce | aside-qa Q13, R1 nonceInAnswer | PASS |
| Q15 action ticket once | R3: one click and one fill, no submit, no card left pending | PASS |
| Q17 narrow and widen | web-qa editor-actions-ko: narrow, widen card, revoke; screenshots ui-editor-scope-edit/widen | PASS |
| Cleanup and user tabs untouched | aside-runtime cleanup: 16 user tabs before and after, active tab restored, 0 fixture tabs left; no processes left; temp roots moved to the trash | PASS |

Notes:
- aside-qa ran on the 36c76c1a working tree, not on 06b0eda2. The stated reason holds: 06b0eda2 only adds `kind` to `prepareAction`'s return value in agent-aside.ts, and web-qa on 06b0eda2 exercised the action path end to end.
- The source line of an agent-conversation card shows the raw conversation id (visible in the capture). This is a design observation, not a criterion.

Privacy, checked directly:
- **Committed**: `git diff 653df59f..06b0eda2` adds no `/Users/` path and no LAN address. The only tracked hit is a sentence in docs-check.md that describes the rule.
- **Staged**: nothing is staged.
- **Untracked text evidence in item15-final**: 0 home-path or LAN hits. The threads.net and instagram.com strings are grant origins of the fixture tab labelled "Threads 시험 탭", not URLs of the user's own tabs.
- **Captures**: I viewed item15-final/ui-inbox-grant-outcomes-desktop-ko.png. User tabs show as `<user tab>` / `<user tab url>` and the fixture host as `<lan-host>`.
- **Unredacted leftovers (none committable)**:
  - item15-rerun/ui-inbox-grant-outcomes-desktop-ko.png shows the user's open tabs and the LAN host. Its owner reported this; I did not reopen it.
  - The *.raw.log files under implementation/ and the gate-*.log files in the integration tree contain `/Users/<name>` paths and the user name (env -i HOME/PATH/USER lines).
  - All of these are ignored by .gitignore (`.omo/**/*.png` :48, `*.log` :71; confirmed with `git check-ignore`), so a normal `git add` cannot commit them.
  - Recommendation (NOTE): move the item15-rerun capture and the raw logs to the trash before any forced add or archive.

## F4 - anomaly and compatibility audit

| Area | Verdict | Evidence |
|---|---|---|
| Legacy agents | Fine | `agentSessionPreset` changes only managed agents. A legacy agent keeps the gateway preset and gets no `zgw_tool_authority`. The migration contract passed (run6:5862). |
| Main and work sessions | Fine | Their context is `{zgw_conv, zgw_role: "main"}`, unchanged (src/hub.ts open context). |
| Web compatibility | Fine | Owner headers are now sent for all three tool purposes. Ordinary decisions are unchanged (`ownerAnswerRequired` returns false for them). |
| Android compatibility | Fine; NOTE | Android TOOL_PURPOSES includes agent_tool_action and shows one-shot wording (36c76c1a). Android is green: gate-android-test-run2.log "BUILD SUCCESSFUL". The server refuses old-app WS answers to tool purposes, which fails closed. NOTE: the `outcome_unknown` review card has no dedicated client rendering. It appears as a generic confirm card with a title and message, which is readable on both clients. |
| Engine manifest revision 6 | Fine | host/omo-check/patches/omo-5.1.51-gateway-port.manifest.json:3 `"revision": 6`. item15-final ran on the built 5.1.51-zgw.6 (manifestRevision 6, 9 patches). compat.json omo 5.1.51. |
| Packaging | Fine at item 13; re-check is part of G1 | implementation/package.json (item 13). It needs a re-run on the final tree; see G1. |
| Migration | Fine | migration.json, migration-contract.json; contract passed in run6. |
| Restart and recovery | Fine | Q05/Q07/Q08 through the production trigger (run6:5878). A started execution with no result goes to review and is never re-run. |
| Aside target registry in memory | Accepted limit (minor) | src/agent/aside-targets.ts:127-165: an unbounded `Map` plus a `receipts` array that is never trimmed, held in gateway memory (src/main.ts:447) and again in the host. After a restart, a borrowed-tab binding is gone, delivery returns `target_*` and the owner picks the tab again. That fails closed and matches C7's re-select rule. Owned-tab cleanup receipts are memory-only. The registry has no size cap. Growth is limited by owner selections and owned tabs per process lifetime, so this is minor and not a criterion failure. A follow-up could cap it or evict closed targets. |

## Checked artifact paths

- Plan sections: verification strategy :660-733, items 12-16 :900-966, F1-F4 :968-981, success criteria :992-1006
- Fix diffs: 57f363bf (src/agent/tool-delivery.ts, tool-permissions.ts, hub.ts, main.ts, store.ts, host/omo-bridge/agent-aside.ts, agent-control.ts, agent-tool-permissions.ts), 36c76c1a (host/omo-bridge/agent-aside-tool.ts, agent-control.ts, src/agent/aside-target-routes.ts), f6499369 (host/omo-bridge/agent-control.ts, src/hub.ts, implementation/j01-regression-fix.md), 06b0eda2 (host, src/hub.ts, web/app.js, web/decisions.js)
- src/agent/tool-delivery.ts:135-200; src/agent/aside-targets.ts:127-167; src/agent/tool-permissions.ts:18,446
- test/contract/agent-tool-races.contract.inproc.ts:140-221 (grep)
- Unit evidence: implementation/item15-final/{done-claim.json, ui-checks.json, aside-runtime.json, ui-inbox-grant-outcomes-desktop-ko.png, run1-3/}, implementation/ui-inbox-grant-outcomes-desktop-ko.png, item16/{integration.md, mutation.json}
- Integration evidence: implementation/gate-test-all-run6.log, gate-test-all-run7.log, gate-test-mutation-run1.log, gate-test-mutation-run2.log, gate-android-test-run2.log
- Privacy: grep of the evidence tree, `git diff 653df59f..06b0eda2`, `git check-ignore`, `git diff --cached`

## Exact evidence gaps

1. There is no finished test:all on the integration HEAD 0afd56dc (run7 incomplete). run6 EXIT 0 is on c83ac5fb, which does not contain 06b0eda2.
2. item16/integration.md and mutation.json are drafts: stale tree, Android and packaging "pending", and the four pre-existing mutation failures not recorded.
3. The mutation re-run (run2, with ZGW_HEAVY_SLOT kept) has not started.
4. aside-qa did not re-run on 06b0eda2. The stated reason is accepted.
5. No code-review report with skill coverage was handed to this gate.
6. The item 15 fixtures and evidence are uncommitted. The plan permits this until commits are authorized.

## Verdict

- **F1: FAIL.** Blocking: G1. Item 16 is not finished. Evidence: .omo/evidence/agent-tool-permissions-294/item16/integration.md:3,17,26 and item16/mutation.json:2. Severity: blocker (process/evidence, not product).
- **F2: PASS.** No blocking findings. Notes: managed full-access depends on the agent authority (src/hub.ts agentSessionPreset); the outside-knowledge prompt waits for the owner; tickets have no expiry but are bound to the grant revision and epoch.
- **F3: PASS.** No blocking findings. Note: the gitignored item15-rerun/ui-inbox-grant-outcomes-desktop-ko.png and the *.raw.log and gate-*.log files contain user tabs, the LAN host or home paths. Trash them before any forced add. Severity: minor.
- **F4: PASS.** No blocking findings. Minor: the Aside target registry and receipts are held in memory with no cap (src/agent/aside-targets.ts:128-129), and packaging needs a re-check on the final tree (folded into G1).
