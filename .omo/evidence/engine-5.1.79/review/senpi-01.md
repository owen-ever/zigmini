# Review of changelog slice senpi-01

Slice: senpi-01. Sections covered: ## [2026.11.18-3] (first) to ## [2026.11.10-3] (last), 13 sections. Counts by class (table rows and E lines; some grouped E lines stand for several upstream entries): A=23, B=0, C=15, D=10, E=68.

Class B (absorbed) is 0 here: no entry in this slice fixes a problem a zgw patch fixes beyond doubt. The closest case is the 2026.11.15-4 transient-compaction retry (partial overlap with patch 5), kept as A until a test proves it. Patch 8 (Terra) is absorbed by the 5.1.79 model list per the context file, but that is not a changelog entry of this slice.

Test paths are under test/unit/ and are the nearest existing tests; none is proven to cover the new behavior, so run them after the port and add a check if a row has none.

## Table of A, B, C and D entries

| Version | Entry | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 2026.11.18-3 | show_html_page works on a hand (brain/hand split); ctx.issuedByModel is set for brain-issued calls | C | src/agent/tool-catalog.ts, host/omo-bridge/agent-tool-adapters.ts (gateway tool catalog uses show_html_page); patch 10 touches the tool dispatch path | Low. from changelog only. Gateway runs a single engine, not a brain/hand split, so the fix is probably inert. | Manual: after the port, call show_html_page from a gateway agent and check the page arrives. Nearest test: test/unit/agent-tool-permissions.test.ts |
| 2026.11.18-2 | show_html_page leaves the SDK engine catalog (createAgentSession no longer registers it); the senpi CLI still does | C | src/agent/tool-catalog.ts, host/omo-bridge/agent-tool-adapters.ts; engine runs as CLI --mode rpc | Medium. from changelog only. The gateway starts the CLI, so the tool should stay, but the catalog source changed. | Manual: list tools of an RPC session on 5.1.79 and confirm show_html_page is present. Test: test/unit/agent-tool-permissions.test.ts |
| 2026.11.18-2 | GPT-6.2 Astra/Sol get a new standalone system prompt (about half size, no stop-condition line, no four-slot handoff block) | D | Prompt preset; gateway rules in assets/agent/gateway-rules.md and gateway-request-rules.md are added on top | Medium. from changelog only. Agent output style changes for 6.2 models; the gateway handoff wording may no longer be echoed. | Manual: open a 6.2 session, send a request, read the first reply. Test: test/unit/engine-request-rules.test.ts |
| 2026.11.18-2 | Goal continuation prompt drops completion audits for every GPT-6 Astra tier | D | Goal feature, no gateway file found | Low. from changelog only. | Manual: none needed unless the gateway starts goals. |
| 2026.11.18-2 | Project config walk no longer adopts the real account's agent dir when $HOME is redirected | C | Shared auth folder ~/.omo/agent; gateway tests and isolated homes redirect HOME | Medium. from changelog only. Good for test isolation, but an isolated gateway that expects the shared auth folder through a redirected HOME could lose it. | Manual: start an isolated-HOME engine and check which agent dir it reads. Test: test/unit/engine-boundary.test.ts |
| 2026.11.18-2 | Todo handoff cue names the block the active preset defines (no cue under the gpt-6.2 core) | D | Prompt/todo extension; this task's own handoff rules are gateway-side | Low. from changelog only. | Manual: compare the todo tool text under a 6.2 model. |
| 2026.11.18-2 | A retained session still mid-turn during a host generation handoff is reopened by the successor with the same id instead of becoming unknown_session | C | retain_on_disconnect, close_session: src/update/handoff-system.ts, src/hub.ts, src/work.ts; patch 1 (multi-session-host.js, session-router-open/close.js), patch 4 (multi-session-host.js) | High. from changelog only. Same files as patches 1 and 4; gateway generation handoff depends on this exact path. | Manual: run a generation handoff with one session mid-turn and confirm the session reattaches. Test: test/unit/engine-rpc-socket.test.ts, then the handoff tests that import src/update/handoff-system.ts |
| 2026.11.18 | RPC prompt accepts expectedLeafId; a stale leaf is refused with stale_leaf | A | Patch 1 and 12 (modes/rpc/client-input-handler.js, rpc-input-validation.js) validate the same prompt command | Medium. confirmed in code: 5.1.79 has a new modes/rpc/prompt-expected-leaf.js. Optional field, so the gateway is not affected unless it sets it. | Test: test/unit/engine-compaction-original.test.ts (prompt validation with clientInputId/originalInput). Check merged validation order. |
| 2026.11.18 | GPT-6.2 Astra and Sol get a gpt-6.2 prompt preset, selected automatically for every 6.2 id | D | Prompt preset (prompt-preset/gpt-6.2.js) | Medium. confirmed in code: gpt-6.2.js exists in 5.1.79. Same effect as the 11.18-2 prompt rewrite. | Manual: see the 11.18-2 prompt row. |
| 2026.11.18 | GPT-6.2 Astra (xhigh) and Sol (medium) become recommended default models | D | Recommended models; gateway model list and model-control.ts; patch 8 edits chatgpt-subscription.json | Medium. confirmed in code: recommended-models/index.js mentions gpt-6.2. Gateway picks models itself, so only unconfigured defaults change. | Test: test/unit/model-control.test.ts, test/unit/engine-5151-terra.guards.ts |
| 2026.11.18 | openai and chatgpt-subscription provider default model becomes gpt-6.2-sol (was gpt-6.1-sol) | D | chatgpt-subscription.json (patch 8 chatgpt-terra); gateway model list | Medium. from changelog only. Any session opened without a model gets a different default. Patch 8 touches the same JSON file. | Manual: open a session with no model on the ChatGPT lane and read get_state. Test: test/unit/engine-5151-terra.guards.ts |
| 2026.11.18 | On the Claude subscription lane, a long session past 95% of the context window no longer re-sends its history twice per compaction; the hard-limit prune keeps already-sent messages | A | Patch 2 (compaction/emergency-prune.js, context-pipeline.js), patches 3/5/13 (anthropic-subscription/stream.js) | High. Partly confirmed in code: emergency-prune.js has hardLimitEmergencyPrune and context-pipeline/lifecycle use an append-only transcript; the exact diff was not read. Patch 13 needs the protected region exactly once, so the prune must not drop it. | Tests: test/unit/engine-compaction-original-package.test.ts, test/unit/engine-compaction-preservation.test.ts, test/unit/engine-compaction-original-gaps.test.ts |
| 2026.11.17-2 | A model picked during an automatic retry or fallback (set_model, cycle) is used at once; a pending backoff continues on it with a fresh budget | C | set_model; src/agent/ model-control.ts; patches 2/5/7/10/11/12 all edit core/agent-session.js where retry lives | High. from changelog only. Overlaps agent-session.js in six patches. | Tests: test/unit/model-control.test.ts, test/unit/rotation-retry.test.ts, test/unit/engine-5151-thinking-scope.test.ts |
| 2026.11.17-2 | A hold added while a session is already paused announces its pauseSeq with session_paused; resume_session accepts the newest announced seq | A | Patch 5 compaction-recovery (mentions session_paused in omo-5.1.51-compaction-recovery.patch) | Medium. from changelog only. Compaction holds use the pause machinery. | Tests: test/unit/compaction-deadlock.test.ts, test/unit/agent-compaction.test.ts |
| 2026.11.17-2 | A virtual model picked during a retry is charged for its own failures; a model picked after a retry wait gets its own budget | D | Retry policy in agent-session.js | Low. from changelog only. | Test: test/unit/rotation-retry.test.ts |
| 2026.11.17 | set_session_archived command; list_sessions rows gain archived, activity, model; session_status gains archived and a new archive cause | C | list_sessions, session_status: src/hub.ts, src/work.ts, src/omo/generations.ts | Low. from changelog only. Additive fields; a strict parser or a closed enum of causes would break. | Manual: run list_sessions on 5.1.79 and check the gateway parser ignores new fields. Test: test/unit/engine-rpc-socket.test.ts |
| 2026.11.17 | set_session_settled command; list_sessions rows gain settled/settledBy; session_status gains a settle cause | C | list_sessions, session_status: src/hub.ts, src/work.ts | Low. from changelog only. Same risk as the archive row. | Manual: same as above. |
| 2026.11.17 | A session whose header lies past the first megabyte opens in the folder the header names | C | Session file format / open_session: src/omo/generations.ts, src/omo/recovery-receipt.ts | Low. from changelog only. | Manual: reopen an existing gateway session after the port. Test: test/unit/engine-revision.test.ts |
| 2026.11.17 | A session starting a turn for a delivery reports running instead of waiting_background (two entries: #6814, #6822) | C | session_status: src/work-watch.ts, src/hub.ts (status mapping) | Medium. from changelog only. Gateway status mapping may treat waiting_background as busy. | Manual: send a prompt and watch session_status values in the work watcher. Test: test/unit/work-watch-compaction-log.test.ts |
| 2026.11.17 | Required-compaction failures no longer trigger provider fallback to another model | A | Patch 5 (compaction-recovery), patch 12 (deterministic fallback on eligible summary failures), patch 2/7 (compaction/index.js, agent-session.js) | High. Partly confirmed in code: 5.1.79 compaction/index.js still imports the required-compaction fallback helpers; the exact fallback change was not diffed. Policy also changes (D). | Tests: test/unit/engine-compaction-original.test.ts, test/unit/engine-compaction-preservation.test.ts, test/unit/compaction-failure-log.test.ts |
| 2026.11.15-4 | A compaction whose summary failed on a transient provider error no longer leaves the session refusing sends; the next send retries compaction | A | Patch 5 (a failed summary keeps the previous context), patch 12 (deterministic fallback), compaction/index.js, speculative.js | High. confirmed in code: 5.1.79 adds compaction/transient-failure.js, idle-retry.js and summarization-retry.d.ts that do not exist in the pin. Likely a partial B for patch 5, but it must be proven by test. | Tests: test/unit/compaction-deadlock.test.ts, test/unit/engine-compaction-preservation-idle.guards.ts, test/unit/engine-compaction-original-summary.test.ts |
| 2026.11.15-4 | A manual compaction rejected by a transient provider error says 'Retry compaction.' | A | agent-session.js (patches 2/5/7/10/11/12); gateway compaction notices | Medium. confirmed in code: agent-session.js line 261 in 5.1.79 has the new text; the pin does not. Gateway may match the message text. | Manual: grep src/ for the old wording. Test: test/unit/compaction-notices.guards.ts |
| 2026.11.15-3 | When every signed-in Claude account was blocked, the session waits for the soonest account when near and stops at once when far, instead of five local retries | A | Patch 6 (anthropic-subscription/failover.js, AllAccountsBlockedError .original), patch 3 (credential-accounts.js) | High. from changelog only. Direct overlap with the failover patch; also retry policy (D). | Tests: test/unit/engine-5151-failover.test.ts, test/unit/rotation-retry.test.ts |
| 2026.11.15-3 | A person-started turn re-checks Claude accounts with a stale rate-limit block at most once | A | Patch 3 (credential-accounts.js, auth-lane.js), patch 6 | Medium. from changelog only. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.15-2 | An Opus 5.5 turn that falls back steps to Fable 5.2 at medium, then Kimi K3.1 Pro at max; Opus 5 is no longer a rung; a fallback keeps its own chain | D | Fallback ladder; patch 6 failover.js | Medium. from changelog only. Changes which model serves after a Claude limit. | Test: test/unit/engine-5151-failover.test.ts. Manual: read the fallback log on a forced limit. |
| 2026.11.15-2 | release_session now drops the session from the retained-session record, as close_session does | C | retain_on_disconnect / close_session: src/update/handoff-system.ts, src/hub.ts; patch 1 (session-router-close.js) | Low. from changelog only. Gateway does not call release_session. | Manual: close a retained session and confirm it is not reopened by the next host. |
| 2026.11.15-2 | A renamed session publishes session_status with lastChange.cause 'rename' and the new name | C | session_status: src/hub.ts, src/work.ts | Low. from changelog only. New cause value; gateway must ignore unknown causes. | Manual: rename a session and watch the status event. |
| 2026.11.15-2 | Cancelling a tool call also ends that call's unanswered permission prompt | A | Patch 1 permission-system (prompt.js, service.js, events.js); gateway permission cards | High. from changelog only. Gateway cards depend on prompt ids and the cancel event. | Tests: test/unit/engine-question-capability.test.ts, test/unit/agent-tool-permissions.test.ts |
| 2026.11.15-2 | Aborting the turn also ends a nested call's permission prompt with its own abort signal | A | Patch 1 permission-system | High. from changelog only. Same files as the previous row. | Same tests as the previous row. |
| 2026.11.15-2 | open_session with a cwd that is a file is refused session_cwd_not_directory | C | open_session: src/main.ts, src/omo/generations.ts | Low. from changelog only. Gateway passes real folders. | Manual: open a session with a normal folder. |
| 2026.11.15 | A Claude account out for billing or org access no longer lets its usage reading release the usage-limit hold | A | Patch 3/6 (credential-accounts.js, failover.js) | Medium. from changelog only. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.15 | ChatGPT subscription: an account without Responses API access is no longer parked as auth_error; clearer failure message (two entries incl. the missing-scope refusal) | A | Patch 3 (credential-accounts.js, auth-storage.js, model-runtime.js) | Medium. from changelog only. Gateway may read account state from the shared auth files. | Manual: check account states in shared state.json after the port. |
| 2026.11.15 | Models taking mid-session effort updates (GPT-6.1 Sol, GPT-6 Astra) run a retry-fallback rung at the rung's own thinking level | A | Patch 11 thinking-scope (agent-session.js, sdk.js, settings-manager.js) | Medium. from changelog only. Patch 11 controls when thinking memory is read or written. | Test: test/unit/engine-5151-thinking-scope.test.ts |
| 2026.11.15 | Claude subscription: tool output is always sent to Claude Code marked as tool output | A | Patches 3/5/13 (anthropic-subscription/stream.js, session-stream.js) | High. from changelog only. Patch 13 checks the exact provider input shape for Claude SDK blocks. | Tests: test/unit/engine-compaction-original-claude.guards.ts, test/unit/engine-compaction-original-package.test.ts |
| 2026.11.15 | A permission prompt that nobody answers no longer holds a turn or sub-agent forever; aborting the turn ends the prompt | A | Patch 1 permission-system; patch 10 dispatch.js | High. from changelog only. | Tests: test/unit/engine-question-capability.test.ts, test/unit/agent-tool-permissions.test.ts |
| 2026.11.13 | credential-pool-blocks.jsonl is written next to the pool state with the block reason | A | Patch 3 (credential-accounts.js); shared auth folder ~/.omo/agent | Low. from changelog only. New file in the shared folder, no gateway reader. | Manual: after a run, list the shared agent dir for the new file. |
| 2026.11.13 | Switching between Claude subscription models answers at once; the next prompt waits for Claude Code to confirm | C | set_model: model-control.ts; patch 3 (auth-lane.js, stream.js) | High. from changelog only. Changes timing of set_model answers. | Test: test/unit/model-control.test.ts. Manual: switch Claude models then send a prompt. |
| 2026.11.13 | With several engine copies in one process, approval decisions, delegated-turn rule, strict mode, session writers etc. are shared | A | Patch 1 permission-system (service.js); omo-ai plugin loads a second engine copy | Medium. from changelog only. Shared state may collide with gateway-patched approval state. | Tests: test/unit/agent-tool-permissions.test.ts, test/unit/engine-5151-memory-receipts.test.ts |
| 2026.11.13 | A process that lost a file lock no longer deletes the new holder's lock (credential pool, goal and MCP stores) | A | Patch 3 (credential-accounts.js) | Low. from changelog only. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.13 | open_session with sessionPath and no cwd opens in the folder the file header names; a missing header folder refuses the open | C | open_session sessionPath: src/main.ts, src/omo/generations.ts, src/omo/recovery-receipt.ts | Medium. from changelog only. Gateway recovery reopens by sessionPath and may rely on the host folder. | Manual: recover a session after moving its folder. Test: test/unit/engine-revision.test.ts |
| 2026.11.13 | A Claude account whose usage limit reset early is used again on the next turn | A | Patch 3/6 (credential-accounts.js, failover.js) | Medium. from changelog only. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.12 | A credential-pool block keeps the account's model-scoped limits and last success; fields from other versions survive; a 401 lands on the right token | A | Patch 3 (credential-accounts.js) | Medium. from changelog only. Matters during the rollback window with two engine versions on one pool state file. | Manual: write pool state with the new engine, read it with 5.1.51. Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.11 | All built-in system prompts say the codebase is the model's own; the 'smallest correct change wins' rule is removed from every core | D | Prompt cores; gateway rules files in assets/agent | High. from changelog only. Agent editing behavior shifts for all models. | Manual: give an agent a small fix task and check the diff size. Test: test/unit/engine-request-rules.test.ts |
| 2026.11.11 | A rate-limited Opus 5.5 turn falls back to Fable 5.2 first, then Opus 5 (superseded by 2026.11.15-2) | D | Fallback ladder; patch 6 | Low. from changelog only. Final ladder is in the 11.15-2 row. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.11 | An account blocked for a usage limit serves again once the named reset passed, without re-login; a fallback pinned by the limit returns to the original | A | Patch 3/6 (credential-accounts.js, failover.js) | Medium. from changelog only. | Test: test/unit/engine-5151-failover.test.ts |
| 2026.11.10-3 | Session follows the permission setting of its machine; same-account relay work no longer asks; one remote command no longer makes later automatic turns ask | A | Patch 1 permission-system (service.js, prompt.js); gateway permission presets | Medium. from changelog only. Gateway does not use the relay, so likely inert. | Tests: test/unit/engine-question-capability.test.ts, test/unit/agent-tool-permissions.test.ts |
| 2026.11.10-3 | Config-reference registry shared for redaction; provider error text value-redacted in model_config_error, assistant message and transcript; old fallback logs removed | A | Patch 3 (model-runtime.js, provider errors) | Low. from changelog only. Redacted error text could change what gateway log matchers see. | Test: test/unit/compaction-failure-log.test.ts |
| 2026.11.10-3 | After a mid-session model switch, context usage falls back to the content estimate until the new model reports usage | C | get_state context usage after set_model: src/hub.ts, src/work.ts | Low. from changelog only. Only matters if the gateway shows or acts on context usage. | Manual: switch model and read get_state. |

## E entries (unrelated), grouped per version

### 2026.11.18-3
- unload_session deliveries:'refuse' - the gateway uses close_session, not unload_session.

### 2026.11.18-2
- ProjectTrustStore.set/setMany return promises - the gateway does not use the project trust store.
- find_session RPC - read-only lookup the gateway does not call.
- set_project_trust no_inherit - project trust RPC not used by the gateway.
- session-of-pid and spawn records - new CLI feature, no gateway use.
- Cancelled host-tool calls - brain/hand split only.
- show_html_page image parsing fixes and ctx.issuedByModel - page parsing detail, no gateway contract.
- unload_session interrupt:true no longer refuses - unload_session not used.
- macOS ps UTC start time and failed ps spawn - process-identity reads for the spawn record, not a gateway contract.
- monitor tool without a session manager - guards an error case only.

### 2026.11.18
- set_project_trust no_inherit (added, then reverted in the same section) - project trust not used.
- read_project_file/write_project_file for .omo/omo.jsonc - per-agent routing editing for remote clients, not used.
- read_user_skill_file/write_user_skill_file - remote skill editing, not used.
- Tips naming current models - terminal tips only.
- Goal paused by Stop stays paused - TUI goal feature.
- move_session workspace_missing - session move between devices, not used.
- show_html_page RPC line limit, image inlining, bookkeeping leak, per-call budget (four entries) - page rendering details, no gateway contract.
- Opening a session the OmO desktop runs from a terminal; terminal start flags - terminal-only.
- Session list showing app session-stores - terminal list only.
- Shallow ulw-loop tip - tip text only.

### 2026.11.17-2
- pi.getAllTools includes renderCall/renderResult - extension API the gateway does not use.
- show_html_page inlines local images for remote viewers - page content only.
- pi.executeTool keeps isError after tool_result rewrite - extension API, not used.

### 2026.11.17
- move_session status writable/sealed_by and sealed_by.target (two entries) - session move not used.
- A hosted loop's Stop hooks, SessionStart hooks, --hand extensions and wake outbox, hand stop-state fixes (six entries) - hosted-loop/hand split not used.
- describe_tools, ToolDefinition.sessionBound, pi.isLoopRemote - hand/loop features, not used.
- Credential injection proxy - off unless credentialProxy.credentials is set in global settings; the gateway does not set it.
- Process start-time probes in UTC - host child detection, not a gateway contract.
- Move import fixes: lock loss, bundle depth, repeated import, move_fenced, case-folding, sidecar case, staged names, sidecar bytes (eight entries) - session move not used.
- Monitor prompt names <device>/<session> - prompt text for remote devices.
- unload_session turn waiting on a permission prompt, and without interrupt (two entries) - the gateway uses close_session.
- Worker-safe edit/write tools show fs error code - tools-core worker path, not used.
- UserPromptSubmit hooks get hook_event_name - gateway does not use engine command hooks for this.
- tool_search lists eval-only tools - listing only; the gateway tool authority (patch 10) still denies at dispatch.
- HookModelRequestReply.droppedLate removed - hand API, not used.

### 2026.11.15-4
- get/set_project_mcp_servers and project skill file RPCs - remote project editing, not used (note: agent-isolation work 8a5b5044 touches mcp files in 5.1.51; recheck there).
- machine_op device operations - relay feature, not used.
- senpi host ensure keeps launch-table descriptors - the gateway does not start the engine through host ensure.

### 2026.11.15-3
- RPC interrupt background:'stop' - optional new field, the gateway does not send it.
- @code-yeongyu/senpi/tools-core - worker-safe tool cores, not used.
- registerDeviceMachine conflict error - device extension API, not used.

### 2026.11.15-2
- OMO_TOOLS_VIA_DAEMON=bash - off by default, not set by the gateway.
- registerDeviceMachine extension API - not used.

### 2026.11.15
- RPC project writes accept expectedCwd - optional field for project writes, not used.
- Standalone binary update announcement - the gateway installs from npm.

### 2026.11.13
- Mouse drag copying and Mermaid line endings - terminal UI.
- pi.engine for extensions - extension API, not used.
- move_session inline bundle, landed path, landing status, prepare/identity, clock step, stalled import (about eight entries) - session move not used.
- /gpt-account reauthorize hint - terminal command.
- grep tool description - prompt text for direct-grep agents only.
- Windows socket-secret error type - Windows only.
- Credential-pool test teardown ENOTEMPTY; experimental client cold start; experimental runtime temp dirs (three entries) - upstream test/experimental fixes.

### 2026.11.12
- Dependency security updates (undici, re2js, qs, fast-uri, ip-address, express-rate-limit, body-parser), minimatch 11.0.5, zod 4.6.7 - dependency bumps inside the engine; no gateway contract (recheck bundle sizes only).
- move_session import overlap answer - session move not used.
- Extensions-dir write failures now reported as warnings - concerns default extension shims, not the gateway -e extension.

### 2026.11.11
- senpi host gc keeps Windows endpoints - Windows only.
- Handoff hint no longer prints a stale context error - terminal UI.
- bun:sqlite Database declaration moved - type-only change inside the engine.
- Compiled binary EBADF in task hosts - binary installs only.
- Engine starts with a read-only extensions/ dir - sandboxed child case.
- Relay peer lane vs attachment check - relay only.
- RPC worker routing fixture test timing - upstream test change.
- Claude connection tests keep redacted error; legacy/default account cleanup, its revert and re-land (four entries, net effect tests only) - subscription connection tests.
- Goal with all accounts limited keeps waiting; goal resumes after restart (two entries) - goal feature, not used.

### 2026.11.10-3
- contextFiles.globalPath setting - unset keeps current behavior.
- Provider hooks 'providers' declaration for hands - not wired to any command.
- Footer names the account serving the session - terminal footer.
- Pinned Ultrafast variant no longer warns - terminal warning only.
