# Todo 26 H (happy path) evidence

Tree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26, base 474dcca5, uncommitted. Source hashes: gates/gate-bytes.json (final bytes) and doneclaim.json.

## Real surface (QA-T26-H)

Command: `heavy.sh <worktree> test 3600 qa-run-final.log bun ~/Developer/zigmini-gateway-wt/.t26-root/qa/run.ts <worktree> <evidence>/qa ~/Developer/zigmini-gateway-wt/.t26-root` (slot `test`, clean env). Exit 0. Record: qa/qa.json, qa-run-final.log, screenshots in qa/.

Setup: a real `bun src/main.ts` gateway from this worktree in an own temp home under .t26-root, own free port (58516), PATH `<bun dir>:/usr/bin:/bin:/usr/sbin:/sbin`, ZGW_TAILSCALE_ROOT an owned empty folder (no tailscale CLI reachable), the contract harness's fake engine RPC (no model). Two agents made through POST /api/agents. 52 held-call cards written into the isolated store while the gateway was stopped (the engine makes these in production); the owner allowed 51 through the real decision API with the owner client (cookie, page nonce, Origin, feature header). Browser: Aside CLI, one persistent `aside repl` session (guide read first; `aside help` never run), one tab this run opened.

| Case | What was done | Observed | Result |
| --- | --- | --- | --- |
| 51 grants listed | Agent editor opened through the agent list's Edit button | 51 rows; the last row is the 51st grant (bdddf014...), the same id the API's second page holds | PASS |
| Saved vs applied | Same view, no open session | Every chip "Saved"; line "Saved as policy revision 51. No session is open, so it applies when the next one opens." (API `application.state` no_session). Before the fix the same input showed "Allowed" (fail-first-unit-2.log) | PASS |
| Revoke the 51st | Its switch | API: 50 grants, the 51st gone; DOM 50 rows, note "Access revoked..." , revision 52 | PASS |
| thread_close / thread_archive offered | Search "session" | Two results: "Close session" / "Archive session" with the short descriptions; internal names only as small text (h-search-thread-desktop.png) | PASS |
| Owner add (allow) | "Add" on Close session | API grant state active; row "Close session" with chip "Saved"; revision 53 | PASS |
| js_kernel_guard not grantable | Search "js_kernel" | 0 results (empty line) | PASS |
| Revoke-all | Revoke all, confirm | API access blocked, 0 grants, revision 54; recovery line shown; revoke-all disabled; empty-list hint hidden while blocked | PASS |
| Recovery | "Find a tool to add" | Focus moves to #pe-tool-search; nothing sent | PASS |
| Regrant | Search "Web search", Add | API access open, grants [web_search], revision 55 | PASS |

Screenshots (desktop 1280x900, mobile 390x844): h-51-desktop-light/dark, h-51-mobile-light/dark, h-search-thread-desktop, h-blocked-desktop, h-blocked-mobile, h-regrant-desktop. The web has one theme (style.css has no prefers-color-scheme rule), so light and dark emulation render the same; both were captured. The app's first-run tour popover (another feature) overlaps the lower right of some captures. Emulation cleared after the run: viewport back to 1440x900, prefers-color-scheme dark false, 0 tabs of the QA gateway left.

## Owned-thread rule after an owner pre-grant (decision 3755c9bf, todo 16)

`bun test test/contract/agent-thread-owner-grant.contract.test.ts` (real engine E2 revision 3 + candidate patches, the managed agent bound by the Hub): thread_close and thread_archive granted through `ownerGrant` (origin "owner-grant"); another session's thread: `agent_thread_not_owned` for both; the agent's own session: `agent_thread_self_refused` for both; a thread the agent created: archived and closed. gates/g3-planqa-t26.log (72/0 with the plan QA), dev-contract-1.log. Fail-first: fail-first-contract.log (`tool_not_found`: the owner could not add thread_close on 474dcca5).

## Unit / DOM (plan QA command `bun test test/unit/agent-tool-web.test.ts`)

T26 H tests in agent-tool-web.test.ts: 51 grants page by page with the cursor (2 GETs) and the 51st revoked by its own request; empty and pending-only lists can block; double click sends one POST; chips applied/applying/saved/unknown with the ACK line; blocked recovery; thread tools in the search with plain names and the whole tool added. Server guards (agent-isolation-t26.guards.ts): the 9-tool owner list, keys, contract flag, catalog states, owner add and policy delivery, js_kernel_guard/computer/omo_desktop_toolkit refused `tool_not_found`.

## Audit rows (plan-crosswalk T26)

| Row | Case |
| --- | --- |
| operator-contracts:H-G01 (capability vs grant) | can/cannot box tool lines from the permission list (web guard "the can/cannot box takes the tool lines..."), app editorToolAccess |
| H-G02 (menu vs applied) | unchanged by this todo: the saved/applied skills API is todo 25's; the box keeps the definition's skill line (noted in progress.md) |
| H-G03 (recovery after revoke-all) | recovery line + focus + regrant (real surface) |
| H-G04 (saved vs ACK) | chips + ACK line (real surface, unit) |
| H-G05 (every grant, page 2) | 51 grants (real surface, unit, server guard) |
| H-G06 (block with 0 grants) | empty and pending-only lists (unit, server guard) |
| H-R04 (allow/deny/cancel/revoke meanings) | revoke keeps past runs, regrant only by the owner's add or an inbox allow; no POST replay |
| H-R05 (migration only by choice) | not touched: no migration path changed; the legacy baseline is shown, never granted |
