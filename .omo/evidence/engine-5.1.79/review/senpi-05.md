# senpi-05 review (engine 5.1.51 -> 5.1.79)

Slice: senpi-05. Sections: ## [2026.10.30-2] - 2026-10-30 (first) through ## [2026.10.27-2] - 2026-10-27 (last). Table rows per class: A=22, B=0, C=22, D=13. E lines: 29 (some lines group several changelog bullets).

Note: no entry was a clear B (absorbed). The nearest candidates are the Claude compaction summary fix and the last-served-account retry; both are marked A because the problems are not provably the same as patches 5/6.

| Version | Entry | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 2026.10.30-2 | Optional runId on lifecycle snapshots and agent_start | A | patch 12 (lifecycle-delivery.js); src/omo/lifecycle.ts | Low, additive field; confirmed in code (lifecycle-delivery.js, lifecycle-record.js) | Manual: read a lifecycle snapshot from a 5.1.79 host and check lifecycle.ts still parses it; patch 12 must re-port lifecycle-delivery.js |
| 2026.10.30-2 | Compaction code uses existing types instead of 4 assertions, same behavior | A | patches 2, 5, 7, 12 (compaction files) | Low, port conflicts only; from changelog only | test/unit/engine-compaction-original.test.ts and engine-compaction-model.test.ts after the port |
| 2026.10.30-2 | models.json whitelist/blacklist/hideFreeModels now apply to extension models, refreshed catalogs, OAuth projections | C | model list contract; patch 8 (ChatGPT list) | Low, only matters if the gateway home sets these; from changelog only | Manual: open_session with default model, check get_state model list still has gpt-6.2-* and gpt-6.1-terra |
| 2026.10.30-2 | RPC supervisors and hosts detect owner death when Bun leaves the lifetime pipe silent | C | src/omo/generations.ts (host launch, retained sessions) | Medium, could change when a host stops; from changelog only | test/contract/generation-handoff.contract.test.ts (retained peers survive) |
| 2026.10.30-2 | New retry.provider.keepAliveTimeoutMs (default 15 min); SSE keep-alives no longer cut stream-start/idle bound | D | retry policy; no zgw patch | Medium, long silent-but-alive requests now wait up to 15 min; confirmed in code (settings-manager.js, retry-fallback/settings.js) | Manual: check gateway timeouts around a turn do not assume a shorter bound; test/unit/engine-compaction-package.test.ts unaffected |
| 2026.10.30-1 | list_sessions rows report retain_on_disconnect; new --attach TUI mode | C | src/hub.ts, src/work.ts (retain_on_disconnect true) | Low, additive field; confirmed in code (gateway sends retain_on_disconnect in open_session) | Manual: open_session retain_on_disconnect:true, drop the socket, confirm the session stays (generation-handoff contract test) |
| 2026.10.30-1 | Host permission decision entry for eval-cell operations (no kernel interposition) | A | patch 10 (governed eval, permission-system/dispatch.js) | Medium, same area as patch 10; from changelog only | test/unit/agent-tool-permissions.test.ts; test/contract/agent-tool-engine.contract.test.ts |
| 2026.10.30-1 | Kernel-tool invocation identity bound to dispatcher session | A | patch 10 (dispatch.js, cursor-exec-bridge) | Medium; from changelog only | test/contract/agent-tool-engine.contract.test.ts |
| 2026.10.30-1 | Permission path rules match by realpath of deepest existing ancestor; unresolvable path with a deny is refused | A | patch 1 (permission-system), patch 10 (dispatch.js); gateway permission presets | Medium, may change allow/deny outcomes for symlinked paths; from changelog only | test/unit/agent-tool-permissions.test.ts; Manual: preset with a deny rule, access a /tmp-style alias |
| 2026.10.30-1 | RPC prompt refusals carry errorCode and errorData.provider | A | patches 1, 12 (client-input-handler.js); no gateway reader found by grep | Low, additive; confirmed in code (client-input-handler.js, rpc-error-types.js) | Manual: prompt with no credentials, check the gateway still shows its own failure notice |
| 2026.10.30-1 | provider_login_start awaited extension event | C | patch 3 (Claude auth lane login) | Low, additive; from changelog only | Manual: Claude subscription login through the gateway still completes |
| 2026.10.30-1 | RPC logins emit auth_login_progress {provider,text} | C | src/omo/client.ts event handling (no handler found by grep) | Low, unknown event must be ignored; from changelog only | Manual: run a login, check client.ts ignores the new event without error |
| 2026.10.30-1 | Extension input events carry attribution user/agent; RPC input counts as user only from an interactive_user connection | C | promptSurface "app" input path; extensions (model-control.ts) | Medium, gateway input may now count as agent input unless the connection declares interactive_user; from changelog only | Manual: send an app prompt, log the input event attribution in an extension |
| 2026.10.30-1 | engine-trust launch contract and adopted trust generation for host daemons | C | src/omo/generations.ts (host launch env) | Low, opt-in; from changelog only | Manual: start a host without trust env, confirm it starts as before |
| 2026.10.30-1 | Job widgets: live chart for long background commands, on by default, extra model via jobWidgets.model, job_widget_state extension event | D | no zgw patch; extension_events clients | Medium, may add model calls and a new event; from changelog only | Manual: run a long bash job, check cost/log for widget model calls; set jobWidgets.enabled:false in gateway home if unwanted |
| 2026.10.30-1 | bash_input, bash_resize, get_goal, show_html_page are deferred tools | D | tool list / system prompt | Medium, agents lose these from the first tool list; from changelog only | Manual: new session tool list, check gateway agent rules do not depend on those tools being listed |
| 2026.10.30-1 | Large skill catalogs are shortened in the prompt (160-char lines) | D | system prompt skill catalog | Low; from changelog only | Manual: compare system prompt size on the gateway home |
| 2026.10.30-1 | RPC socket secret no longer read or rewritten through a symlink; non-regular file refused | C | socket_auth; src/omo (secret path) | Medium, a symlinked secret path would be refused; from changelog only | test/contract/engine-rpc-auth.contract.test.ts |
| 2026.10.30-1 | Error texts name cause and next step; agent_end.failure unknown reason loses code/status text | C | src/hub.ts failure notices, src/omo/client.ts failure categories | Medium, gateway may match on failure text; from changelog only | Manual: provoke a provider error, check hub.ts notice mapping; test/contract/compaction-policy.contract.test.ts |
| 2026.10.30-1 | Permission path identity uses visible Linux mounts; resolver cleanup; Python canonical identity | A | patch 1 / 10 permission-system | Low, Linux-only; from changelog only | test/unit/agent-tool-permissions.test.ts |
| 2026.10.30-1 | Anthropic subscription: second account no longer replaces the first on Enter at the name prompt | A | patch 3 (credential-accounts, auth-lane) | Medium, shared auth.json; from changelog only | Manual: add a second Claude account in a copy of ~/.omo/agent, check both accounts remain |
| 2026.10.30-1 | Resuming a session whose provider is signed out keeps the model, no silent provider change | C | open_session / set_model, get_state model; patch 3 | Medium; from changelog only | test/contract/agent-session-resume.contract.test.ts |
| 2026.10.30-1 | open_session.env: per-session caller env (invalid_session_env for others) | C | open_session payload (hub.ts, work.ts) | Low, additive and optional; confirmed in code (rpc-host-command-types.d.ts) | Manual: existing open_session calls without env still succeed |
| 2026.10.30-1 | agent_end.failure for local no-credentials refusal is auth category; compaction and overflow failure texts name cause and step; credential-pool due-back time | A | patches 2, 5, 12 (compaction failures), patch 3; src/hub.ts failure map | Medium; from changelog only | test/unit/compaction-failure-log.test.ts; test/contract/compaction-recovery.contract.test.ts |
| 2026.10.30-1 | Claude subscription preset-append prompt points skill roots at ~/.claude/skills again | D | patch 3 lane prompt | Low; from changelog only | Manual: read the lane system prompt in a Claude session |
| 2026.10.30-1 | One-line skill description keeps the explicit when-to-use sentence | D | system prompt skill catalog | Low; from changelog only | Manual: see skill catalog row above |
| 2026.10.30-1 | Live model catalog reaches renamed providers; ChatGPT and Claude models update between releases | A | patch 8 (ChatGPT list); model list contract | Medium, model list may differ from static list; from changelog only | Manual: get model list on 5.1.79, confirm gpt-6.2-* and gpt-6.1-terra are present |
| 2026.10.30-1 | 404 for the model reads "not available for this account"; category model_unavailable | C | src/omo/client.ts and src/hub.ts (model_unavailable already mapped) | Low, category already known to the gateway; confirmed by grep of gateway source | Manual: select a missing model, check the hub notice |
| 2026.10.30-1 | Shared RPC host ensured from inside another host no longer exits internal_key_unavailable | C | host launch, socket_auth | Low; from changelog only | test/contract/engine-rpc-auth.contract.test.ts |
| 2026.10.30-1 | After an interrupted run, queued task/monitor/goal updates are kept and delivered on resume; session pauses | D | automatic turn / goal continuation policy | Medium, changes when automatic turns start; from changelog only | Manual: interrupt a run with a queued task completion, resume |
| 2026.10.30-1 | Interrupted sessions reopen without an automatic turn when a Resume directive is queued | D | session reopen; open_session | Medium, a gateway reopen no longer auto-continues; from changelog only | test/contract/agent-session-resume.contract.test.ts |
| 2026.10.30-1 | After a host handoff, an unattached session parks instead of starting turns on the old generation | C | src/update/handoff-system.ts, generation handoff | Medium; from changelog only | test/contract/generation-handoff.contract.test.ts |
| 2026.10.30-1 | Duplicate terminal monitor recipes removed from system prompt | D | system prompt | Low; from changelog only | Manual: check prompt in a gateway session |
| 2026.10.30-1 | Permission checks on ext4/xfs etc. skip alias resolution | A | patch 1 / 10 permission-system | Low, performance only; from changelog only | test/unit/agent-tool-permissions.test.ts |
| 2026.10.30-1 | Direct RPC supervisors create generation state first; failed startup removes created generation directories | C | src/omo/generations.ts | Low; from changelog only | test/contract/generation-handoff.contract.test.ts |
| 2026.10.30-1 | models.json baseUrl wins over extension provider baseUrl | C | model list / models.json | Low, only if the home sets baseUrl; from changelog only | Manual: grep gateway home models.json for baseUrl |
| 2026.10.30-1 | anthropic-subscription sends Claude Code requests to a models.json baseUrl (ANTHROPIC_BASE_URL) | A | patch 3 (anthropic-subscription lane) | Low, only if baseUrl is set; from changelog only | Manual: Claude session with no baseUrl behaves as before |
| 2026.10.30-1 | Question recovered on resume or reload is published only after startup handlers finish | A | patch 1 (ask-user pending.js / resume.js); question cards | Medium, timing of the question card changes; from changelog only | test/contract/blocked-main-question.contract.test.ts and blocked-work-question.contract.test.ts |
| 2026.10.30-1 | Supervised hosts refuse startup before closing key stdin when the deadline Worker is not ready | C | socket_auth, host launch | Low; from changelog only | test/contract/engine-rpc-auth.contract.test.ts |
| 2026.10.30-1 | Account listings refresh on every credential health change; auth_error accounts listed as blocked; generic pool follows credential-health state | A | patch 3 (credential-accounts.js); get_provider_accounts | Medium, shared auth.json state; from changelog only | Manual: get_provider_accounts with a rejected key; test/unit/engine-5151-failover.test.ts |
| 2026.10.27-2 | Lifecycle exposes tool/model activity with start times and outstanding tool counts | C | src/omo/lifecycle.ts | Low, additive; from changelog only | Manual: lifecycle snapshot read in lifecycle.ts |
| 2026.10.27-2 | Lifecycle RPC deliveries carry wire-only observedAt | C | src/omo/lifecycle.ts; patch 12 (lifecycle-delivery.js) | Low, additive; from changelog only | Manual: same snapshot check; patch 12 re-port |
| 2026.10.27-2 | agent_end.failure names model and selectedProvider/selectedModel | C | src/omo/client.ts, src/hub.ts | Low, additive; from changelog only | Manual: provoke a failure, check hub notice |
| 2026.10.27-2 | get_auth_providers rows carry origin | C | gateway auth provider list | Low, additive; from changelog only | Manual: call get_auth_providers |
| 2026.10.27-2 | get_provider_accounts reports blockedReason and blockedUntil | A | patch 3 (credential-accounts), patch 6 (failover); usage.ts | Low, additive; from changelog only | test/unit/engine-5151-failover.test.ts |
| 2026.10.27-2 | Provider error bodies redacted where they enter the provider stream; thrown errors classified the same way | A | patches 3, 6 (anthropic-subscription errors.js, stream.js) | Medium, gateway classification of "Usage credits required for 1M context" must still work; from changelog only | test/unit/engine-5151-failover.test.ts |
| 2026.10.27-2 | model_not_found / "does not exist" no longer retries or walks the fallback chain; model_config error event | D | fallback ladder; patch 6 | Medium, a bad model id fails the turn instead of failing over; from changelog only | Manual: run a turn with a bogus model id, check hub shows model_config failure |
| 2026.10.27-2 | Torn session save keeps bytes in <file>.torn-<time>-<id>; session_recovered event | C | session file format (thread store) | Medium, new files may appear next to session files; from changelog only | test/contract/agent-session-resume.contract.test.ts |
| 2026.10.27-2 | Outside-workspace permission prompt resolves @/path, file://, Unicode spaces; external_directory relative allow rules now ask | A | patch 1 / 10 permission-system; permission presets | Medium, prompts change for presets; from changelog only | test/unit/agent-tool-permissions.test.ts |
| 2026.10.27-2 | After all-accounts failure, retry returns to the account that last served the session | A | patch 6 (failover.js; "failover keeps .original"); patch 3 | Medium, same file; partly confirmed in code (failover.js "An account that just served a turn is not spent") | test/unit/engine-5151-failover.test.ts |
| 2026.10.27-2 | Refused tool call is final: model told not to reach the same result another way; goals do not retry | A | patch 10 (dispatch.js denials), patch 1 (permission prompt) | Medium, changes tool-denial text; from changelog only | test/unit/agent-tool-permissions.test.ts |
| 2026.10.27-2 | 401 right after a served key becomes request_refused and skips other models on that provider | D | fallback ladder; patch 6 | Medium; from changelog only | Manual: simulate a 401 after a good response |
| 2026.10.27-2 | Served-credential history bounded; goals keep recovering after request-level refusal | A | patch 3 (credential-accounts) | Low; from changelog only | test/unit/engine-5151-failover.test.ts |
| 2026.10.27-2 | External-directory permission checks and approvals use the symlink-resolved target | A | patch 1 / 10 permission-system | Medium, saved approvals may no longer match; from changelog only | test/unit/agent-tool-permissions.test.ts |
| 2026.10.27-2 | Claude subscription compaction summarizes again: summary request now carries the session directory | A | patches 5, 6 (speculative-summary.js), patch 13 (session-stream.js) | Medium, possible partial overlap with patches 5/6; no sessionDir found in 5.1.79 speculative-summary.js by grep, so from changelog only | test/unit/engine-compaction-original-claude.test.ts; test/contract/compaction-recovery.contract.test.ts |
| 2026.10.27-2 | Subscription sign-in plus metered API key: new sessions start on the subscription | D | default model / lane | Medium, session default lane; from changelog only | Manual: new session with ChatGPT sign-in and OPENAI_API_KEY set |
| 2026.10.27-2 | AGENTS.md rules outrank the default asking style; "User Instructions" section | D | system prompt; question tool (patch 1 ask-user) | Medium, changes question-card use; from changelog only | Manual: session in a repo with an AGENTS.md rule against choice questions |

## E entries (do not affect the gateway)

### 2026.10.30-2
- Two compact-recovery entries (S03b-3a, 3b): experimental, OFF by default.
- Test child compile cache: test-only.
- CLI runtime/thinking validation without assertions: type cleanup, same accepted values.
- TUI status rows keep content: terminal UI.
- Skill symlink loading past .gitignore: gateway does not rely on ignore files for skills.

### 2026.10.30-1
- Theme tokens, footer watching pulse, TUI job widgets: terminal UI.
- Eval-cell known limitation, hard-link note: documentation of limits.
- Internal seeded block reduction, authoritative message terminals, segment files, settled-index compaction (2 entries): staged compact recovery, OFF.
- bun/bunx under adopted trust: shell-tool internals, no gateway use.
- pi.getMcpServers, unregisterMcpServer, mcp_servers_change: MCP extension API the gateway does not use.
- SENPI_PRIVATE_FDS and private-fds exports: unrelated hosts receive neither table nor descriptors.
- Extension RPC trusted context, session-worker-data, ctx.afterSessionStart: extension author APIs, none used by gateway extensions.
- Account-name, Windows Claude sign-in helper, Windows PowerShell supervisor polling: Windows or desktop-only.
- Test quarantine, readiness fixtures, Claude CLI sign-in cleanup, supervisor test env: test-only.
- Stale terminal monitor context, import.meta.filename/dirname, MCP clash doc, MCP OAuth binding: terminal, extension or MCP features not used.
- vertex-garden, gitlab-duo example, cursor-cli-oauth baseUrl: providers the gateway does not use.
- Resumed-session draft input, TUI single error line: terminal UI.
- loaded_surfaces_changed for eager MCP: gateway does not use MCP loaded-surface events (no match in gateway src).
- Removed gpt-5.6-sol tips: TUI tips.

### 2026.10.27-2
- MCP task-backed tool calls, MCP legacy handshake: MCP features not used.
- TUI footer lifecycle status: terminal UI.
- tools.bash.redactSecretsInOutput: opt-in, default off.
- config agent-dir --json: new read-only command.
- Fragment-record fixtures, 5 compact recovery entries (staged, retired epochs, seed frontiers): OFF-by-default, test or docs.
- Kimi K3.1 Pro implicit picks: gateway does not use Kimi.
- Presenter enrollment signature: desktop form authority, older launchers unchanged.
- RPC supervisor startup/shutdown serialization and child-exit tests: test and cleanup race, no contract change.
- TUI memory/stack overflow on wide objects: terminal UI.
- Fewer synchronous fs calls when opening many skills: performance only.
