# Todo 26 manual QA matrix (independent verifier, attempt 1)

Tree: the worktree bytes (21 files, sha256 equal to doneclaim.json) on 474dcca5, copied into a scratch tree with an APFS clone of the int worktree's node_modules.
Gateway: an isolated `bun src/main.ts` from that tree. It used its own home under the scratch root, a free port on the loopback, a PATH without tailscale and an empty ZGW_TAILSCALE_ROOT.
Engine: a wire-level engine double that answers install, then activate. It is copied from todo 25's agent-tool-application contract, and the activate can be held or refused. No model runs and no real network is used.
Browser: the Aside CLI (Aside is rank 1, so no fallback was needed), one persistent `aside repl` on one tab this run opened. Desktop was 1280x900 and mobile 390x844, each in light and dark (the web has one theme). The page's original 1440x900 size was restored, emulation cleared and the tab closed (`OPEN 0`).
In-page fetch wrappers only count requests, or hold one request until released; no answer is invented.
Run: `probes/heavy.sh <final tree> test 3000 qa-real-surface "bun probes/qa.ts <final tree> <out> <scratch>"`, exit 0 (logs/qa-real-surface.log).
Two earlier runs stopped in the QA script itself and are kept in qa-failed-attempts/: a wait condition was too strict, and page 2 did not exist after one revoke.

## surfaceEvidence

| Scenario | Criterion | Surface | Exact invocation | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| H1 51 grants listed | Acceptance 1, H-G05 | Owner API + DOM | 52 held-call cards stored, 51 allowed via `POST /api/decisions/:id/answer`; editor opened from the agent list | PASS: 51 rows, the last row is the 51st grant, GET page 1 + GET `?cursor=` both 200 | qa-json, png-51 |
| H2 51st revoked | Acceptance 1, H-G05 | DOM switch | click `li[data-grant=<51st>] [role=switch]` | PASS: 1 POST revoke 200, API 51 active and the 51st gone, DOM reloaded | qa-json |
| H3 empty list blocks | Acceptance 2, H-G06 | DOM | agent with 0 grants: Revoke all, then the confirm button clicked twice in one task | PASS: button enabled before; 1 POST revoke-all; API blocked; recovery line shown | qa-json, png-empty |
| H4 pending-only blocks | Acceptance 2, H-G06 | DOM + API | agent with 1 pending card, 0 grants: Revoke all + confirm | PASS: 1 POST; blocked, pending 0 | qa-json, png-pendingonly |
| H5 recovery | H-G03 | DOM | "Find a tool to add" | PASS: focus `pe-tool-search`, 0 requests | qa-json |
| H6 pending ACK (activate held) | Acceptance 3, H-G04 | API + DOM | owner adds `read` while the engine holds activate | PASS for the row: chip "Applying", line "Waiting for the open sessions". FAIL elsewhere: see A-F2 and A-F4 | qa-json, png-s-pending |
| H7 applied ACK | Acceptance 3, H-G04 | API + DOM | engine activates; editor reopened | PASS after reload: "Allowed", "Every open session applied policy revision 1". The open page keeps "Applying" until reopened (no event for an ACK). | qa-json, png-s-applied |
| H8 thread tools in the search | Operator decision (나), H-R04 | DOM | search "session" | PASS: "Close session" / "Archive session", short descriptions, internal name small | qa-json, png-search |
| H9 owner list = 9 | Judge 1 | Owner API | `GET .../tool-permissions/catalog` | PASS: 7 agent tools + thread_close + thread_archive; `all[]`: thread tools addable, js_kernel_guard blocked, computer / omo_browser_bridge / omo_desktop_toolkit not_offered | qa-json |
| H10 regression: thread ownership on the real engine after an owner grant | Judge 1 | Contract (E2r3 engine) | `bun test test/contract/agent-thread-owner-grant.contract.test.ts` (in g3) | Behaviour PASS (foreign: agent_thread_not_owned x2; own session: agent_thread_self_refused x2; created thread: archived and closed). The test itself FAILED once on its grant-order assertion; see finding N5 | log-g3 |
| H-G02 saved vs applied skills | crosswalk QA-T26/H-G02 | API + DOM | agent with saved skills alpha, beta; the engine reports alpha applied | FAIL: `/runtime` items [alpha]; editor CAN line "2 allowed skills: alpha, beta", tip "Only the checked skills appear in this agent's / menu"; the page never requests `/runtime` | qa-json, png-s-ackfail-caps |

## adversarialCases

| Scenario | Criterion | Adversarial class | Expected | Verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| A-F1 stale cursor in the DOM | QA-T26-F | stale state / concurrent change | page-2 request held in the page; the owner adds thread_archive by API; released: no mixed list | PASS: GET p1 200, GET cursor 409, GET p1 200, GET cursor 200; 52 rows at revision 52 (= API) | qa-json |
| A-F2 saved grant shown as Allowed in the search | Acceptance 3, H-G04 | stale/optimistic state display | a grant not applied is never shown as Allowed | FAIL: search row chip "Allowed" (class chip-allowed) while its grant row says "Applying" and the API says pending; with no session the add note says "applies at once" | qa-json, png-s-pending, executor qa-run-final.log |
| A-F3 ACK refused | QA-T26-F | partial failure | the engine refuses activate: never Allowed | PASS for chips ("Applying", API pending) | qa-json, png-s-ackfail |
| A-F4 can/cannot box claims unapplied tools | H-G01, H-G04 | stale state display | the box does not say "can" for a grant the sessions did not apply | FAIL: with read pending, CAN lists "Read files in its knowledge folder". With history search refused by the engine, CAN lists "Search its own conversation history" and "Web research" | qa-json, png-s-ackfail-caps |
| A-F5 session expiry | QA-T26-F | expired credential | new gateway process: read renews once, shows the fresh list, no POST | PASS: GET 403 -> POST /api/agent-tool-client 200 -> GET 200 | qa-json |
| A-F6 list unavailable | QA-T26-F | dependency down mid-load | GET held, gateway stopped, released: no old list, no usable control | PASS: network error; 0 rows, no summary, no revoke-all, Retry; box drops tool lines; retry after restart renews and loads | qa-json, png-unavailable |
| A-A1 another agent's cursor | QA-T26-A | cross-tenant identifier | refused | PASS: 400 cursor_invalid | qa-json |
| A-A2 double click on revoke-all | QA-T26-A | duplicate submit | one POST | PASS: 1 POST (empty agent) | qa-json |
| A-A3 concurrent change vs revoke-all | QA-T26-A | race | POST held; the owner adds web_search by API; released: refused, reloaded, not resent | PASS: 1 POST 409, reload, "policy changed" note, revision 55 = API | qa-json |
| A-A4 old switch after a block | QA-T26-A | late action on stale view | revoke POST held; revoke-all by API; released: nothing reopens | PASS: POST 409, reload shows blocked, 0 grants | qa-json, png-race |
| A-A5 late old-card allow | QA-T26-A | replay of stale decision | 409, stays blocked | PASS: decision_conflict on both blocked agents | qa-json |
| A-A6 excluded tools | Operator decision | privilege widening | owner add of js_kernel_guard, computer, omo_browser_bridge, omo_desktop_toolkit refused; none offered in the search | PASS: 404 tool_not_found x4, 0 grants, revision unchanged; search "js_kernel", "kernel", "computer", "desktop", "bridge" give nothing; "browser" gives only zgw_aside | qa-json |
| A-A7 agent request side | Judge 1 | scope creep | the agent tools list stays 7; `agentToolKey("thread_close")` is null without the owner list | PASS | qa-json |
| A-R1 recovery never replays | Plan "POST 자동 replay 없음" | auto-replay | no POST after a block or a refused POST | PASS: 0 requests after recovery; refused POSTs not resent (A-A3, A-A4) | qa-json |
| Visual V1 disabled revoke-all | UI / accessibility | disabled state perceivable | dimmed when disabled | FAIL (low): disabled button keeps bg rgb(218,55,60), opacity 1, cursor pointer | qa-json, png-empty-blocked |
| Visual V2 internal name wrap | UI naming | layout | internal name on one line | FAIL (low): "edit" 23px wide, 2 lines ("edi"/"t") at 1280 px; 19px at 390 px | qa-json, png-51 |
| Visual V3 revision 0 | UI wording | misleading copy | nothing "saved" before any change | FAIL (low): fresh agent says "Saved as policy revision 0. No session is open..." | qa-json, png-empty |

## artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| qa-json | json | every QA step with DOM state, request log and API answers | verify-attempt-1/qa/qa.json |
| png-51 | png | 51 rows (desktop/mobile, light/dark) | verify-attempt-1/qa/h-51-*.png |
| png-search | png | thread tool search, saved grant | verify-attempt-1/qa/h-search-thread-saved-desktop.png |
| png-empty | png | empty agent before block | verify-attempt-1/qa/h-empty-before-desktop.png |
| png-empty-blocked | png | empty agent blocked (desktop, mobile) | verify-attempt-1/qa/h-empty-blocked-*.png |
| png-pendingonly | png | pending-only agent blocked | verify-attempt-1/qa/h-pendingonly-blocked-desktop.png |
| png-race | png | blocked after the held old switch | verify-attempt-1/qa/a-blocked-after-race-desktop.png |
| png-s-pending | png | Applying row next to the Allowed search chip | verify-attempt-1/qa/s-pending-desktop.png, s-pending-capabilities-desktop.png |
| png-s-applied | png | applied after reopen | verify-attempt-1/qa/s-applied-desktop.png |
| png-s-ackfail | png | refused activate | verify-attempt-1/qa/s-ack-failed-desktop.png |
| png-s-ackfail-caps | png | can/cannot box with refused activate and the saved skills line | verify-attempt-1/qa/s-ack-failed-capabilities-desktop.png |
| png-unavailable | png | list unavailable (desktop, mobile) | verify-attempt-1/qa/f-unavailable-*.png |
| log-qa | log | the QA run under the test slot | verify-attempt-1/logs/qa-real-surface.log |
| log-g3 | log | plan QA + todo-26 tests + owner-grant contract | verify-attempt-1/logs/g3-planqa-t26.log |
| script | ts | QA script | verify-attempt-1/probes/qa.ts.txt |
