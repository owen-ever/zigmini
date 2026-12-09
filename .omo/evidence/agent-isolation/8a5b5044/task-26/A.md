# Todo 26 A (adversarial) evidence (QA-T26-A)

Rule checked: another agent's cursor, a late answer of an old card, or a concurrent policy change cannot undo a block or make the web send a POST twice. Owner pre-grant boundaries of the operator decision (2026-12-04) hold.

## Real surface (qa/qa.json, qa-run-final.log)

| Case | How | Observed | Result |
| --- | --- | --- | --- |
| Another agent's cursor | Agent A's page-1 cursor sent with agent B's list | 400 `cursor_invalid` | PASS |
| Double POST | In this tab, a counter on `window.fetch` for `/revoke-all`; Revoke all, then the confirm button clicked twice in one task | 1 POST; revision 53 -> 54 once; access blocked | PASS |
| Late old-card allow | The 52nd card (pending when revoke-all ran) answered "allow" afterwards through the real decision API | 409 `decision_conflict`; access stays blocked; 0 grants | PASS |
| js_kernel_guard | Search "js_kernel" | 0 results | PASS |

## Real engine (owner pre-grant cannot widen thread control)

agent-thread-owner-grant.contract.test.ts (gates/g3-planqa-t26.log): after the owner's thread_close/thread_archive grants, another session's thread -> `agent_thread_not_owned` (archive and close), the agent's own session -> `agent_thread_self_refused` (archive and close). todo-16 contracts on the final bytes: agent-thread-ownership x3 48/0 (gates/g7-ownership-x3.log); policy-gate and registry 2/0 with the zgw.10 engine (gates/g5b-t16-zgw10.log).

## Unit / guards

- "T26 A: a late answer of an earlier load and a revoke-all refused by a concurrent change never restore an old list or post again": the earlier load's late answer (revision 4) is dropped after the newer load (revision 6, blocked); a revoke-all answered 409 `policy_conflict` reloads and is not sent again (1 POST). This case already held on 474dcca5 (fail-first-unit-2.log: it passed); kept as a regression guard.
- Server guard "revoke-all blocks an agent with no grant and with only a pending card; a card answered after it grants nothing": late allow refused, access blocked, 0 active grants; revoke-all with the revision from before a concurrent change -> `policy_conflict`.
- Server guard "51 grants ...": another agent's cursor -> `cursor_invalid`; the cursor of an older revision -> `cursor_stale`.
- Server guard "the owner adds thread_close and thread_archive ...": js_kernel_guard, computer, omo_desktop_toolkit -> `tool_not_found`; thread_close with an operation outside its catalog -> `tool_request_invalid`; no grant row is made.
- collectToolPage: a page of another agent -> "foreign", a page of another revision or authority epoch -> "stale"; the app drops the list on either.
- The agent's own request list is unchanged: `agentToolKey("thread_close")` is null without the owner list, so zgw_tool_request cannot name the two tools (server guard "the owner key of a thread tool ...").

## Kept out (todo 30)

computer, omo_browser_bridge, omo_desktop_toolkit are not in OWNER_GRANT_TOOLS (no enforcing adapter); the server guard pins the list.
