# Todo 26 progress (gateway work 8a5b5044)

Worktree: ~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t26, branch feat/agent-isolation-8a5b5044-w5-t26, base 474dcca5 (waves 1-4 + todo 25).
Model: Claude Opus 5.5 (claude-opus-5-5). node_modules: APFS clone of the int worktree's node_modules (remove at the end).

## Resume point

- [x] Step 1: plan references checked against 474dcca5 bytes (below).
- [x] Step 2: fail-first on 474dcca5 bytes (src/ and web/ unchanged; only the new tests): fail-first-unit-2.log 17 fail / 54 pass (exit 1), fail-first-contract.log 1 fail (`tool_not_found` in beforeAll: the owner cannot add thread_close; fixture cleanup processesLeft 0). fail-first-unit.log is the first attempt: 6 DOM tests stopped at harness setup (missing focusToolSearch), so the harness now includes that function only when app.js has it and the run was repeated. One A test (a late answer of an earlier load; a revoke-all refused by a concurrent change) already passes on 474dcca5: kept as a regression guard, not counted as a fixed defect.
- [x] Step 3: fix. Server: src/agent/tool-catalog.ts (OWNER_GRANT_TOOLS = 7 AGENT_TOOLS + thread_close + thread_archive; toolContract().ownerGrantable; agentToolKey(name, tools)), src/agent/tool-permissions.ts (catalog() tools and ownerGrant() use OWNER_GRANT_TOOLS; catalogState reads ownerGrantable), src/store.ts (outcome-unknown card label from OWNER_GRANT_TOOLS). Web: web/agents.js (grantState reads application.state; applicationLine; collectToolPage; revokeAllAvailable; toolAccess; capabilities(merged, access)), web/app.js (paged load with restart on a stale page and list drop on any failure; ACK line; blocked recovery line + focusToolSearch; revoke-all rule; editorToolAccess for the box), web/agents.d.ts, web/i18n/agents.js, web/i18n/decisions.js (thread tool names/descriptions, control_owned label), web/style.css (chip-saved, chip-unknown). Agent request list (zgw_tool_catalog/zgw_tool_request) unchanged.
- [x] Step 4: tests + mutation sentinels. New: test/unit/agent-isolation-t26.guards.ts (6 server guards), agent-isolation-t26-web.guards.ts (6 web guards), agent-isolation-t26.test.ts (runner), 8 DOM tests in agent-tool-web.test.ts, test/contract/agent-thread-owner-grant.contract.test.ts (1), test/mutation/agent-isolation-t26.test.ts. Updated for the decided behaviour: agent-tool-web guards/test (fixture carries `application`; no ACK = unknown; empty list can block; recovery texts), agent-web test/guards (capabilities take the tool access), agent-tool-request guards/test (owner list is 9). Dev: dev-tsc-2.log exit 0; dev-check-2.log 299/0; dev-contract-1.log 1/0; dev-mutation-1.log seed 1800113038 18/20 (2 guard gaps found and closed: collectToolPage with a valid policy and non-array items; the managed agent's web tip).
- [x] Step 5: real-surface QA. qa-run-final.log exit 0, qa/qa.json, qa/*.png (script kept as qa-run.ts.txt). Earlier attempts kept: qa-run-1 (alarm during the slot wait), -2 (one-shot aside closes its tab), -3 (editor opener), -4 (script splice error), -5 (English UI and reload after revoke), -6 (no page.route in Aside), -7 = qa-attempt-7/ (passed on bytes before the blocked-view text fix).
- [x] Step 6: gate list on the final bytes (gates/, hashes gates/gate-bytes.json). gates/attempt-1 holds the first unit run that found the dictionary-coverage failure (fixed: aliases for the two thread tools; test tied to OWNER_GRANT_TOOLS).
- [x] Step 7: H.md, F.md, A.md, mutation.md, cleanup.md, doneclaim.json.

Resume point: done, not committed. Nothing running. Remaining: report to the orchestrator.

## Gate results (final bytes)

| Step | Command | Result |
| --- | --- | --- |
| g1 | tsc --noEmit | exit 0 |
| g2 | bun scripts/test-split.ts unit | 6409 pass / 2 fail: T12 generate_image (passes alone 8/0, g2b-t12-alone.log; known shared-run case) and bug-418 lab (same failure on pristine, g2b-418-pristine.log); timing files 8/35/9/28/21 pass |
| g3 | plan QA agent-tool-web + agent-isolation-t26 + agent-thread-owner-grant contract | 72/0 |
| g4 | todo 25 unit + contract | 22/0 |
| g5 | todo 16: unit t16 + policy-gate + registry | t16 unit passed; the two contracts failed `engine_hash_mismatch` with the revision-3 engine (input mismatch); g5b with the zgw.10 contract engine (as todo 25): 2/0 |
| g6 | contracts importing the changed modules (aside-hold, provider-process, skill-registry, code-tools, attachment-engine) | 71/5; the 5 are all agent-code-tools.contract (T10_AST_GREP_SG input not set, t10 registry timeout); the same 5 names fail on pristine with the same inputs (g6b-code-tools-pristine.log) |
| g7 | ownership x3 (`--rerun-each 3` agent-thread-ownership) | 48/0 |
| g8 | known group (agent-api, collaboration-gaps-restart, control-native, maintenance, session-resume, attachment-flow) | 12/19 on final and on pristine; the 19 failing names are identical (g8-known-names.txt) |
| g9 | mutation agent-isolation-t26 x2 | 20/20 (798062613), 20/20 (2049604844) |
| g9b-d | existing specs over the changed code | see mutation.md |
| g10 | zigmini scan --scope tracked (scan copy, temporary index with every changed and untracked file) | scan.log |

## Bugs found (for todo 29's notes; docs/patch-notes-next.md not edited here)

- B-t26-1 (cause confirmed by runs on 474dcca5 and final): the mutation specs agent-tool-web, agent-tool-web-names and agent-web (with its model-select bundle) cannot run: their control dies with `Cannot find module './agent-model-lanes.js'`. Their temp tree list copies web/agents.js but not web/agent-model-lanes.js, which web/agents.js imports. Fix: add the file to those trees (test/mutation/agent-tool-web.test.ts, agent-tool-web-names.test.ts, agent-web.test.ts). Not fixed here (outside the todo-26 files; the todo-26 web regions are covered by the agent-isolation-t26 spec). Owner: integration / todo 30.
- B-t26-2 (confirmed with the same seed on pristine): agent-isolation-t01 spec, seed 76068730: the guards do not kill an equality flip at host/omo-bridge/agent-tool-adapters.ts:441 (relocation target `str(a.target) === null`). Guard gap in earlier code; owner todo 16 / integration.
- Known, unchanged: agent-code-tools.contract needs T10_AST_GREP_SG and the t10 registry (5 tests, same on pristine); B-t25-3 (bug-418 lab) and the T12 shared-run case (see g2).
- Observations, not fixed: the disabled revoke-all button keeps its danger fill (style predates this todo); an agent whose policy never changed reads "Saved as policy revision 0." (true API value, wording candidate for todo 29); the small internal name "edit" wraps letter by letter in a desktop grant row (layout predates this todo).

## Not done in this todo

- H-G02 (saved vs applied skills): the editor does not render todo 25's GET /api/agents/:id/runtime skills view; the can/cannot box keeps the editor text's skill line. The command menu itself was fixed by todo 5.
- ACK states other than no_session were not shown on the real surface (no real engine session in the QA); unit tests cover them.
- Agent request side: zgw_tool_catalog / zgw_tool_request still list the 7 AGENT_TOOLS; the decision covered the owner pre-grant list only.


## Step 1: plan references vs current bytes (474dcca5)

| Reference | Current bytes | Status |
| --- | --- | --- |
| PV-29 web/agents.js:646-680 `capabilities(merged)` | web/agents.js:662-686. Tool lines (read, write, history, web) come only from the definition text: read/write/history are always "can", web is "can" with `tools.web: true`. A managed agent starts with zero grants and `tools.web` grants nothing (src/agent/api.ts:414). | Broken (definition-only capability). |
| PV-29 web/agents.js:1520-1528 grantState | web/agents.js:1603-1610. "applying" only when a numeric `policy.appliedRevision` is lower than `policyRevision`. Todo 25 sends `appliedRevision: null` for no session, pending or unknown ACK, so a saved grant shows "allowed" (applied) before any ACK. `application.state` is not read. | Broken (saved shown as applied). |
| PV-29 web/app.js:6891-6905 / 7176-7188 (now 7406-7430) loadToolPermissions | Reads one page (`toolPermissionsRequest(agentId)` without cursor). `nextCursor` is ignored, so grant 51+ is never shown and cannot be revoked. | Broken (first page only). |
| web/app.js:7137 revoke-all `disabled` | `rows.every((row) => row.state === "revoked")` is true for an empty list, so an agent with 0 grants (or only pending requests) cannot be blocked. Server revokeAll (tool-permissions.ts:1131-1152) works with 0 grants. | Broken (empty every()). |
| web/app.js:7406-7430 failure paths | On a failed reload (network, 5xx, expired client after one read retry, stale) `view.page` keeps the old list, so old grants and their switches stay usable. | Broken (old list kept). |
| Recovery after revoke-all | Rows say "allow again in the inbox" (`agents.tool.reallow`) and the confirmation says the same. The owner add (POST .../grant, ownerGrant re-opens access, tool-permissions.ts:1083) is not mentioned. | Missing guidance. |
| src/agent/tool-permissions.ts:1080 ownerGrant / src/agent/tool-catalog.ts:406-407 agentToolKey | Owner add accepts only AGENT_TOOLS (7). thread_close/thread_archive: catalog rows exist (tool-catalog.ts:44, owned_thread, adapterReady since todo 16), policyExclusion returns null (delivered), but the owner cannot add them; catalogState says "not_offered". | Missing (operator decision 2026-12-04: add these two). |
| js_kernel_guard (command 64) | Catalog row role_only; catalogState "blocked"; not in AGENT_TOOLS. | Holds; keep it out (guard). |
| computer, omo_browser_bridge, omo_desktop_toolkit | Not in AGENT_TOOLS. | Keep out of the owner list (todo 30). |
| Web dictionaries | `decisions.tool.name.*` / `about.*` exist for the 7 tools only. | Missing names for thread_close/thread_archive. |
| UI naming contract | No separate draft file with that name; the binding rule is in tool-catalog.ts:129-133 (web/Android dictionaries name each tool `decisions.tool.name.<name>`) and the operator rule: plain-language labels and short descriptions, internal name only as small secondary text (agent-tool-web.test.ts Q02). The engine's own labels for the two tools are "Close session" / "Archive session" (task-1/e2/H.md:91). | Use those. |
| Todo 25 API | `mode`, `baseline`, `application{policyRevision,state,appliedRevision,sessions[]}`, `policy.appliedRevision`, catalog `all[]` states. Route: src/agent/tool-permissions.ts:1605-1611. | Present; the web reads none of the new fields yet. |

Agent request side (not changed): zgw_tool_catalog / zgw_tool_request (host/omo-bridge/agent-tool-request.ts) keep AGENT_TOOLS (7). The decision covers the owner pre-grant list only; the agent can still reach the two tools through a held call card as before.
