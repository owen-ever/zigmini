# task-29 verify attempt 1: doc claims sampled against code and tests

Tree: worktree agent-isolation-8a5b5044-w5-t29, HEAD 1d5eadac + uncommitted docs (sha256 of all 9 changed files equal doneclaim.json). Doc lines are the working copy. EN = docs/manual.md or docs/operator.md, KO = the `.ko.md` twin (same line number unless given).

| # | Claim (short) | EN | KO | Code / test checked | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | Agent can ask for 7 tools, named list | manual:440, operator:231 | manual.ko:440, operator.ko:252 | src/agent/tool-catalog.ts:134-142 AGENT_TOOLS (7 entries, same labels) | match |
| 2 | Owner can add those 7 + Close/Archive session (9) | manual:448, operator:231 | manual.ko:448, operator.ko:252 | tool-catalog.ts:150-154 OWNER_GRANT_TOOLS; tool-permissions.ts:1081 ownerGrant uses OWNER_GRANT_TOOLS | match |
| 3 | Any other tool name -> tool_not_found | operator:231 | operator.ko:252 | tool-permissions.ts:1081-1082 | match |
| 4 | Permission covers the whole tool | manual:440,446 | same | tool-permissions.ts ownerGrant (operations of the whole tool); agent-tool-request.guards.ts:76-83 | match |
| 5 | thread_close/archive only on threads the agent created; own session refused (agent_thread_self_refused) | manual:449, operator:231 | manual.ko:449, operator.ko:252 | host/omo-bridge/agent-tool-adapters.ts:447-458 ownedSession/ownedThread (self -> self_refused, other -> not_owned); t16 patch :61 agent_thread_self_refused | match |
| 6 | 4 thread link tools not in 5.1.79, never grantable | manual:449, operator:231 | same | tool-catalog.ts:59 NOT_PROVIDED_TOOLS | match |
| 7 | computer, omo_browser_bridge, omo_desktop_toolkit in neither list | operator:231 | operator.ko:252 | tool-catalog.ts:134-154 (absent); bug 549 records grantable flag | match |
| 8 | Web search/fetch grant with no site = every public site | manual:450, operator:232 | same | agent-tool-adapters.ts:251 WHOLE_WEB_TOOLS, :320-328 unnamedCovers | match |
| 9 | localhost/.local/.internal, gateway, loopback/private/shared/link-local/reserved, IPv4-mapped refused as protected_origin | manual:450, operator:232 | same | agent-tool-adapters.ts:236-247 protectedHost, :282-290 url() isProtectedUrl(gatewayOrigins) -> protected_origin | match |
| 10 | Allowed only after every open session applied; Applying / Saved / Not confirmed | manual:447 | manual.ko:447 | web/agents.js:1592 APPLICATION_STATES, :1627-1641 grantState; web/i18n/agents.js:110,247 state labels | match |
| 11 | Line under title example text | manual:447 | manual.ko:447 | web/i18n/agents.js agents.tool.applied.pending EN/KO verbatim | match |
| 12 | Install ACK then activate ACK; only activate counts | operator:235 | operator.ko:256 | tool-permissions.ts:872-899 installPolicy/activatePolicy | match |
| 13 | `application` = applied/pending/no_session/unknown | operator:235 | operator.ko:256 | src/agent/tool-permission-types.ts:26; tool-delivery.ts:530 | match |
| 14 | One-step /internal/agent-tools/policy-ack removed | operator:235 | operator.ko:256 | test/unit/agent-tool-application.test.ts:13-20 (404 not_found); route list | match |
| 15 | Earlier gateway's ledger row read as unknown | operator:235 | operator.ko:256 | tool-permissions.ts:481-484 (no ack_kind -> unknown), :912 | match |
| 16 | / menu = applied report skills ready or missing_resource; runtime skills.menu same rule | manual:425, operator:236 | same | src/hub.ts:411-418 menuSkillNames; web/agents.js:704,1716 | match |
| 17 | Editor labels "In the / menu now ({count}): {names}" / "Saved, not in the open session yet" | manual:425 | manual.ko:425 | web/i18n/agents.js:30-31,167-168 verbatim | match |
| 18 | Cursor CLI and Cursor API lanes refused at save, choice, start; code agent_model_lane_unsupported; saved value kept | manual:426, operator:244 | manual.ko:426, operator.ko:265 | src/agent/model-lanes.ts:10-15,25-30; test/unit/agent-model-lanes.guards.ts:37-70 | match |
| 19 | Model list label "(unavailable for agents)" | manual:426 | manual.ko:426 | web/i18n/agents.js:49,186 | match |
| 20 | devin-agent not blocked, its tool calls come back to the gateway | operator:244 | operator.ko:265 | model-lanes.ts:13 (no devin match); guards.ts:40; engine pi-ai api/devin-agent.js:92-93 (toolUse to host), devin-agent/request.js:46,72-77,91-92 (host tool definitions, host tool results); ledger 805 (command 67 "if same structure"), 813, 814 (verifier agreed) | match (see verify-attempt-1.json F5) |
| 21 | Background memory (facts, reflection, dream) off for registered agents; kibitzer unchanged; MEMORY.md and memory tool kept | manual:427, operator:245, design 4.2/4.3 | manual.ko:427, operator.ko:266 | t11 patch :28-38 (zgwBg false when the agent memory identity env is set); test/contract/agent-memory-background.contract.test.ts:120-128 (agent reflection/dream 0, kibitzer on own model) | match (wording note F4) |
| 22 | /reflect and /dream run nothing and answer with a short error | manual:427, operator:245 | same | agent-memory-background.contract.test.ts:25-26,123 (NO_DREAM, NO_REFLECTION for both agents) | match |
| 23 | Stop ends turn + session background work even when idle | manual:485, operator:246 | manual.ko:485, operator.ko:267 | src/hub.ts:3148-3166 interrupt (idle agent -> stopSession "owner") | match |
| 24 | Held requests and requests on its cards end; one final reply each | manual:485, operator:246 | same | hub.ts:3157-3160 endHeldOnOwnerStop + wakeCollaborationReplies; :3170-3175 cancelStoppedAgentExecution | match |
| 25 | Stop stands until owner's next message; new requests stay Queued; lifted by resume_session release before that message | manual:485, operator:246 | same | hub.ts:911-914 (queued while ownerStopStands), :3217-3232 liftOwnerStop, :3055 | match |
| 26 | Revoke all ends collaboration requests waiting on its tool cards | manual:447 | manual.ko:447 | tool-permissions.ts:1126-1146 revokeAll closePendingRequests + onCardsClosed; store.ts:2525-2530 | match |
| 27 | After Revoke all: "add a tool with the search OR allow the agent's next request in the inbox" | manual:447 | manual.ko:447 | tool-permissions.ts:591 proposal() throws agent_access_blocked while blocked; agent-isolation-t01.guards.ts:514-516 (zgw_tool_request denied while blocked); probe probes/blocked-probe.log (request refused, 0 cards; owner add re-opens) | MISMATCH (F1): the inbox path cannot occur |
| 28 | Shell/code execution not requestable, shown prohibited | manual:454 | manual.ko:454 | web/agents.js:674 item shell; web/i18n/agents.js agents.cap.shell(.tip) | match |
| 29 | Trash, deleted files, drafts are housekeeping candidates after 30 days, operator picks, Trash, npm only | operator:225,496-497,506 | operator.ko:246,518-519,528 | src/housekeeping/collectors/agent-trash.ts:10-28, agent-file-trash.ts:15-36, agent-drafts.ts:30-43, shared.ts:116-126 | match |
| 30 | Engine requirement: compat.json requires agent_tool_authority; OMO 5.1.79 | manual:456, operator:247 | manual.ko:456, operator.ko:268 | src/engine/compat.json (omo 5.1.79, capabilities agent_tool_authority); install.ts:199 | match |

Sampled 30 claims; 29 match, 1 mismatch (row 27).
