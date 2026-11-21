# senpi-02 classification (engine 5.1.51 -> 5.1.79)

Slice: senpi-02. Sections covered: [2026.11.10-2] (first) to [2026.11.6-1] (last), 8 sections. Entries per class: A=26, B=0, C=14, D=8, E=69.

No entry was proven to be class B (an upstream fix that makes a zgw patch removable). Two A entries may partly overlap patches (OpenAI 120s summary floor, deterministic compaction recovery); each needs a test before any patch hunk is dropped. "Confirmed in code" means found in the pristine 5.1.79 tree; "from changelog only" means not checked in code.

## A, B, C and D entries

| Version | Entry | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 2026.11.10-2 | In-process multi-session hosts add park_session/claim_session (park_claim); parks expire, unsupported options fall back to normal open | A | zgw rpc-port + runtime-compat (multi-session-host.js); new file session-router-park.js | Low. New optional command, existing open_session path unchanged; but multi-session-host.js must be re-ported anyway (confirmed in code in 5.1.79 session-router-park.js) | Manual: open_session after port still works; test/unit/engine-rpc-socket.test.ts |
| 2026.11.10-2 | Fable 5.2 preset opens Scope paragraph with a different sentence | D | prompt preset only (no zgw patch) | Low. Prompt wording for Fable 5.2 sessions only (from changelog only) | Manual: none needed; check only if gateway pins Fable 5.2 |
| 2026.11.10-2 | Refused non-delivery message on engine-turn pause path is recorded and dropped; listener throw after successful custom-message write no longer fails delivery | A | zgw compaction-original (lifecycle-delivery.js) | Medium. Same file as patch 12 (from changelog only) | test/unit/engine-compaction-original.test.ts; look for lifecycle-delivery.js conflict in the port |
| 2026.11.10-1 | generate_image becomes eval-only (leaves direct tool list when eval exists, called as tool.generate_image in a cell) | D | src/agent/tool-catalog.ts (references generate_image); zgw agent-tool-authority (governed eval) | Medium. Tool grants that name generate_image may no longer match a direct tool call; governed eval must still allow it (from changelog only) | Manual: grant generate_image to a registered agent and call it inside governed eval |
| 2026.11.10-1 | Goal-continuation stop lost to a crash is re-appended once when the session reopens | D | no zgw patch (goal behavior); gateway has goal settings (test/unit/main-goal-setting.test.ts) | Low. Only after a crash between claim and append (from changelog only) | test/unit/main-goal-setting.test.ts |
| 2026.11.10-1 | anthropic-subscription 200k-window sessions under 575k no longer loop between overflow compaction and "Prompt is too long" (Claude Code gets window plus output reserve) | A | zgw compaction-long-context (agent-session.js, speculative.js), provider-port/compaction-recovery/compaction-original-payload (anthropic-subscription stream.js) | High. Touches the window/summary-model selection and stream.js that four patches edit (from changelog only; grep for 575 in 5.1.79 core found nothing, so the change is probably in the bundle) | test/unit/engine-compaction-preservation.test.ts; manual: compact a Haiku 4.5 session near 200k and confirm no loop |
| 2026.11.10 | Claude Fable 5.2 replaces 5.1 in recommended list (xhigh); default fallback chain to Opus 5.5 and Opus 5; bundled Claude Agent SDK 0.3.321 | D | no zgw patch; provider-port touches anthropic-subscription lane | Medium. Default fallback ladder and SDK change operational behavior (confirmed in code: retry-fallback/settings.js mentions fable-5-2) | Manual: read the effective fallback chain; run one Claude turn on the pinned model |
| 2026.11.10 | Fable 5.2 and Mythos 5.2 get their own system prompt preset | D | no zgw patch (prompt-preset) | Low. Only affects sessions on those models (confirmed in code: prompt-preset/claude-fable-5-2.js exists) | Manual: none unless the gateway selects those models |
| 2026.11.10 | Pooled provider no longer stays blocked because a sibling account is limited on a different model with a similar id; signed-out sibling no longer releases the hold | A | zgw provider-port (credential-accounts.js), provider-failover (failover.js) | Medium. Account-pool logic the failover patch also edits (from changelog only) | Manual: two-account pool test; check AllAccountsBlockedError still carries .original |
| 2026.11.10 | Warm open_session no longer re-reads and re-hashes compiled extension sources on each open (about 24 ms faster) | C | open_session; extension loading (--extension model-control.ts) | Low. Speedup, but a hash cache could miss edits to model-control.ts (from changelog only) | Manual: edit the extension, restart bridge, open_session loads the new code |
| 2026.11.10 | A 403 that refuses one model the plan does not include no longer blocks the credential slot | A | zgw provider-failover (errors.js, failover.js) | Medium. errors.js classification is patched by patches 3 and 6 (from changelog only) | Manual: check Usage-credits-required still classifies as long_context_unavailable (confirmed in code in errors.js lines 106 and 120) |
| 2026.11.10 | Aborted Anthropic Subscription turn releases the pump at once; interrupted session is kept instead of closed as abort_uncertain | A | zgw provider-port, compaction-recovery, compaction-original-payload (anthropic-subscription stream.js) | Medium. Same stream.js; gateway interrupt flow relies on the session staying open (from changelog only) | Manual: interrupt a running Claude turn, confirm session stays open and get_state works |
| 2026.11.9 | Background terminal sessions reported at 10 min then every 30 min as a typed terminal_background_age event; opt-in auto-reap | C | RPC event stream (src/omo/client.ts consumes events) | Low-medium. New event type and an extra agent notice; gateway must ignore unknown events (from changelog only) | Manual: run a background bash for over 10 min under a gateway work and confirm the event does not break the bridge |
| 2026.11.9 | When one account in a credential pool runs out of credits, later turns no longer refuse while another account can serve; refusal names each account when all are out | A | zgw provider-port (credential-accounts.js), provider-failover (failover.js) | High. Core of the failover patch (AllAccountsBlockedError keeps .original) (from changelog only) | Manual: pool with one exhausted account; confirm failover and the all-blocked error shape |
| 2026.11.6-3 | set_permission_preset RPC record plus permission-mode fields on get_state and open_session reply; client-named preset recorded in session file | C | src/work.ts passes permissionPreset in open_session; zgw rpc-port (rpc-session-state.js, session-router-open.js) | Medium. Same state/reply files as patch 1, session file gets a new record (from changelog only) | Manual: open_session with permissionPreset and compare get_state fields; reopen the session file |
| 2026.11.6-3 | pi.sessionDialog, audience:"session" dialog option and permission_preset_changed event | C | permission cards (zgw rpc-port permission-system events) | Low-medium. Events.js is patched; new event must not change card flow (from changelog only) | Manual: raise a permission card and answer it |
| 2026.11.6-3 | Work started by a remote device asks approval when no client-named mode; child sessions follow their live parent's mode | D | src/work.ts (permissionPreset, promptSurface "app") | Low-medium. Gateway always names a preset, so likely unaffected; child agents now inherit parent mode (from changelog only) | Manual: spawn a child agent from a work with a non-default preset and check its mode |
| 2026.11.6-3 | Weekly usage limit that names no model family no longer marks every model spent | A | zgw provider-failover, provider-port (credential-accounts.js) | Medium (from changelog only) | Manual: simulate a family-less weekly limit |
| 2026.11.6-3 | RPC socket host restores its retain_on_disconnect sessions after restart (killed or clean); next host lists them with durable id and transcript | C | retain_on_disconnect (src/work.ts), list_sessions, src/omo/recovery-receipt.ts | High. Gateway recovery assumes retained sessions are gone after a host restart; they now return (from changelog only) | test/unit/engine-rpc-socket.test.ts and test/unit/recovery-receipt.test.ts; manual: restart bridge and diff list_sessions |
| 2026.11.6-3 | Clean host stop parks a retained session (session_parked host_shutdown); a cut turn ends with abortSource system and abortCause host_shutdown | C | RPC events and abort reasons used by src/omo/client.ts and recovery receipt | High. Gateway may read a stop as user abort or lost turn (from changelog only) | Manual: zigmini restart bridge during a turn; check the work state and recovery receipt |
| 2026.11.6-3 | Socket host started with --mode rpc --listen or --headless writes endpoint.json before serving | C | --mode rpc --listen unix:// | Low. Extra registry file in the agent dir (from changelog only) | Manual: start a test host in an isolated home and list the rpc folder |
| 2026.11.6-3 | ask_user_question / request_user_input refuse question text with undecoded \uXXXX once and ask for a re-call | A | zgw rpc-port (ask-user tool.js, schema.js, pending.js) | Medium. A refused first call changes the card sequence (from changelog only) | test/unit/question-rebind.test.ts; manual: question with \u escapes |
| 2026.11.6-3 | Multi-session host answers the RPC auth handshake during boot extension load; open_session during load waits for it | A | zgw rpc-port, runtime-compat (multi-session-host.js); socket_auth | High. Same file and the auth path gateway uses; applies only with a private-fd table (from changelog only) | test/unit/engine-rpc-socket.test.ts; manual: connect right after bridge start |
| 2026.11.6-3 | Extension import no longer fails with "Extension generation N has been disposed" when importer is garbage-collected | C | extension loading (model-control.ts via -e) | Low. Bug fix (from changelog only) | Manual: bridge start loads model-control.ts; test/unit/model-control.test.ts |
| 2026.11.6-2 | pi.executeTool() runs on the session's prepared pipeline and yields an execution-pipeline receipt | A | zgw agent-tool-authority (permission-system/dispatch.js, extensions/types.d.ts) | Medium-high. Governed dispatch must still be the gate for extension-issued calls (from changelog only) | test/unit/agent-collaboration-tool-permission.test.ts; manual: extension calls executeTool for an ungranted tool and is denied |
| 2026.11.6-2 | Opened or resumed goal after crash asks "Resume blocked goal?"; over RPC the goal stays blocked until the client resumes it | D | gateway goal handling (test/unit/main-goal-setting.test.ts) | Medium. A reopened gateway session with a blocked goal may stop continuing (from changelog only) | test/unit/main-goal-setting.test.ts; manual: reopen a session that died mid-goal |
| 2026.11.6-2 | --session, --continue, --resume, --rebind, --session-id refuse a session another live process holds; non-TTY startup exits 76 | C | session file ownership; gateway reopens sessions via open_session sessionPath | Medium. A dead bridge may leave a holder the new host sees as live (from changelog only; the changelog names CLI flags, not open_session) | Manual: kill bridge, restart, reopen a retained work session |
| 2026.11.6-2 | A late extension_ui_progress draft is refused with question_already_resolved | A | zgw rpc-port (connection-question-bridge.js, ask-user) | Low. Edge case on question cards (from changelog only) | test/unit/question-rebind.test.ts |
| 2026.11.6-2 | Multi-session RPC host with SENPI_PRIVATE_FDS loads extensions once at boot | C | extension loading; multi-session-host.js (patches 1, 4) | Low. Gateway does not set private fds (from changelog only) | Manual: none beyond bridge start |
| 2026.11.6-2 | Deterministic compaction recovery keeps a valid reasoning-effort change (configurationUpdate) in the retained suffix | A | zgw compaction-original (deterministic-fallback.js) | High. Same file as the deterministic-fallback patch; possible partial overlap, not a B claim (from changelog only) | test/unit/engine-compaction-original.test.ts, test/unit/engine-compaction-preservation.test.ts |
| 2026.11.6-2 | RPC prompt, steer, follow_up with a missing or non-string message are refused with "message must be a string." | A | zgw rpc-port, compaction-original (client-input-handler.js, rpc-input-validation.js) | Medium. Same validation files; gateway sends strings (from changelog only) | test/unit/engine-rpc-socket.test.ts; manual: prompt with clientInputId and originalInput |
| 2026.11.6-1 | set_model gets scope:"session"; unscoped set_model stays device_admin and behaves as before | C | host/omo-bridge/model-control.ts, src/hub.ts (set_model) | Low. Gateway sends no scope, so default behavior holds (confirmed in code: rpc-session-command-types.js) | test/unit/model-control.test.ts |
| 2026.11.6-1 | get_protocol_info adds session_model_scope capability | C | RPC capability list | Low. Extra capability string (confirmed in code in rpc-session-command-types) | Manual: none needed |
| 2026.11.6-1 | SessionManager.bindDurableStore (opt-in): writes commit to a durable store first, JSONL becomes a projection byte-identical to today | A | zgw compaction-original (session-manager.js); session file format | Low-medium. Opt-in; unused by gateway, but session-manager.js must be re-ported (from changelog only) | test/unit/engine-compaction-original.test.ts; manual: create session, compare file with a 5.1.51 one |
| 2026.11.6-1 | prompt, steer, follow_up accept chainCount; refused with chain_count_limit past threads.chainCountLimit | A | zgw rpc-port, compaction-original (client-input-handler.js, rpc-input-validation.js) | Low. Unset limit admits all (from changelog only) | test/unit/engine-rpc-socket.test.ts |
| 2026.11.6-1 | Reauthorize or sign out a selected ChatGPT account from /gpt-account and RPC; show active accounts and SIWC pauses | A | zgw provider-port (credential-accounts.js, auth-storage.js); shared ~/.omo/agent auth | Medium. Touches auth.json writes in the shared folder (from changelog only) | Manual: ChatGPT sign-in in an isolated home; compare auth.json shape |
| 2026.11.6-1 | prompt reply carries data.turnId equal to get_state.currentTurnId; kept for identified admissions | C | clientInputId replies (client-input-handler.js) | Low. New field, gateway ignores unknown fields (from changelog only) | test/unit/engine-rpc-socket.test.ts |
| 2026.11.6-1 | generate_image defaults to GPT Image 2.6 Sunburst, adds Flare and a complexity option, retries once on 2.5 | D | src/agent/tool-catalog.ts | Low. Default image model change (from changelog only) | Manual: one generate_image call if the gateway exposes it |
| 2026.11.6-1 | Tool descriptions rewritten (update_goal, read, eval, grep, bash_output, webfetch, ask_user_question, create_goal, web_search, tool_search); text only | A | zgw agent-tool-authority (eval tool description in senpi-codemode eval-tool.ts) | Low. Text only, but eval-tool.ts is patched (from changelog only) | Manual: governed eval still runs after the port |
| 2026.11.6-1 | RPC extension UI request (dialog or question) settles once: the first answer claims it, a cancel during admission wins | A | zgw rpc-port (question/permission cards, connection-question-bridge.js, extension_request) | Medium-high. Card answer flow (from changelog only) | test/unit/question-rebind.test.ts; manual: answer a card twice quickly |
| 2026.11.6-1 | configuration_update models keep the session baseline effort across a run; a model switch no longer keeps the old model level as baseline | A | zgw thinking-scope (agent-session.js, sdk.js) | Medium. Same thinking-level code as bug 369 (confirmed in code: agent-session.js line 8785 reads the last configuration_update) | Manual: set ZGW_THINKING_SCOPE=session, switch models, check the level stays |
| 2026.11.6-1 | prompt, steer, follow_up into a moved-away or revoked session refused with errorCode session_moved_away | C | input errors seen by src/omo/client.ts | Low. Only for moved sessions, gateway does not move sessions (from changelog only) | Manual: none |
| 2026.11.6-1 | Compaction on large OpenAI sessions no longer fails at the 120s summary floor; summary budget counts system prompt, tools and reasoning | A | zgw compaction-port (openai-remote-timeout.js, openai-remote.js) | High. Same timeout file; possible B overlap, needs a test before dropping any hunk (from changelog only) | test/unit/engine-compaction-preservation.test.ts; manual: compact a large GPT session |
| 2026.11.6-1 | close_session no longer waits without limit for relocation tool calls; past the close grace window it aborts the run and answers | A | zgw rpc-port (session-router-close.js) | Medium. Gateway close flow expects an answer (from changelog only) | Manual: close_session during an active tool call |
| 2026.11.6-1 | Compaction summary budget ignores usage measured before an earlier compaction or trimming and counts tools activated after the last reply | A | zgw compaction-port, compaction-long-context (speculative.js, agent-session.js) | Medium-high. Feeds the 200k summary-model choice of patch 7 (from changelog only) | test/unit/engine-compaction-preservation.test.ts |
| 2026.11.6-1 | Subscription lane renders a skill's Claude-form path only when it resolves to the file the running version loaded | A | zgw provider-port (anthropic-subscription lane) | Low (from changelog only) | Manual: Claude turn that lists skills |
| 2026.11.6-1 | Claude account with missing or malformed account dir id is treated as needing sign-in instead of failing the turn | A | zgw provider-port (credential-accounts.js, auth-lane.js) | Medium. Same account files (from changelog only) | Manual: pool with a broken account entry |
| 2026.11.6-1 | Claude account stored with no name is skipped; pool of only unusable accounts fails with a named sign-in error | A | zgw provider-port (credential-accounts.js, auth-lane.js) | Medium (from changelog only) | Manual: same as above with a nameless account |

## E entries (do not affect the gateway)

### 2026.11.10-2
- MCP tools stay callable across OAuth refreshes: gateway does not use MCP OAuth.
- Command-hook timeout test stabilization: upstream tests only.

### 2026.11.10-1
- read_project_file / write_project_file RPC: new commands the gateway never calls.
- Isolated CLI re-launch with node -e: affects only eval callers of the CLI entry.
- Cross-device agent message runs under receiving preset: no cross-device messaging in the gateway.
- MCP OAuth redirect URI registration: gateway does not use MCP OAuth.
- show_html_page result text: wording only, no contract.
- Prompt-cache pin settings: one-shot query detail inside Claude Code.

### 2026.11.10
- Vertex Model Garden reasoning toggle: Vertex is not a gateway provider.
- /claude-account list layout: terminal UI.
- Host-token re-mint timing: hosted custody, not used.
- Haiku 5.5 preset search sentence: prompt wording for one preset.
- Hide console window on win32: Windows only.
- close_session authority receipt on role-bound delegated connections: gateway does not declare delegation.
- admit_external_message on terminal-held sessions: cross-device delivery, unused.
- RPC host started by a supervisor adopting an engine trust generation: only for the host-ensure path; gateway bridge starts a plain host.

### 2026.11.9-2
- Section has no entries (all headings empty).

### 2026.11.9
- Sealed credential source, device-proxy egress and ledger: hosted custody, internal, no caller.
- CreateAgentSessionOptions.commitStep: SDK option the gateway does not set.
- admit_external_message RPC: relayed peer-agent messages, unused.
- Cross-device message reads like a same-machine one: unused.

### 2026.11.6-3
- Sealed custody formats: hosted custody, internal.
- Stalled tool call warnings: log lines only, nothing aborted.
- Goal paused display: terminal UI.
- Terminal pipe fallback settles when process exits: PTY fallback detail.

### 2026.11.6-2
- Custody field classification and sidecar: nothing wired into a runtime path.
- monitor rpc targets on another device: cross-device feature.
- agent_start/agent_settled turnId and its later removal from the RPC wire: wire is unchanged for gateway (net zero).
- get_project_trust, set_project_trust, get_project_settings, set_project_setting: gateway does not call them.
- Quitting the TUI mid-turn ends the turn: terminal UI.
- JSONL import appends instead of rewriting: gateway does not import sessions.
- Alt+Q/Alt+V/Alt+Z on WSL: terminal input.
- Shutdown recovery error logging: log only.
- herdr pane stays working: herdr is not used.
- TUI control endpoint get_protocol_info method_classes: terminal endpoint only.
- MCP wire status per session id: no gateway caller.
- Project trust commands no sync filesystem probes: unused commands.

### 2026.11.6-1
- attach_session takeover groundwork: nothing binds it yet.
- Delegated-connection MCP presenter records: delegation not used.
- ctx.deviceFiles: extension API the gateway extension does not use.
- --hand and --headless engine modes: gateway uses --mode rpc --listen.
- Device-side key check and verifier-signed key facts: hosted custody, no verifier pinned.
- move_session copy: gateway does not move sessions.
- hand_selection / list_hands: hands are not used.
- webfetch app-shell rendering and signedInBrowser hosts: needs a BrowserSkill browser, not in gateway agents.
- delegation_roles_v1 and authority receipts: delegation not used.
- Durable-store JSONL reprojection through DurableStoreBinding.files: depends on opt-in bindDurableStore.
- Presenter control file split: refactor, no behavior change.
- Delegated dialogs name principal as remoteOrigin: delegation not used.
- Prompt-cache keep-alive for compat gateways: gateway uses native providers.
- RPC host ownership handoff watch fix: host-ensure path.
- Secret input/MCP grant select routing and raiser notices: delegation and MCP only.
- reset_stream, cancel_attempt, get_recovery_page, release_recovery feature_disabled: compact_updates feature, gateway does not call them.
- Delegated-connection sessions always retained: gateway connections are not delegated.
- herdr app token: herdr is not used.
- Scheduled move to another computer dropped on stop: move feature unused.
- Cursor CLI OAuth typed diagnostic: Cursor pool not part of gateway lanes (assumption, from changelog only).
- Standalone binary canvas module: build detail.
- Shared RPC host stopping reported correctly: host-ensure path.
- Fused-equivalence reference prompts: upstream tests.
- Unhandled rejection on compact recovery storage reclaim: stderr report only.
- Sealed secret requests: hosted custody.
- UTF-8 BOM in verifier-signed statements: hosted custody.
- Hand carrier socket error reporting: hands unused.
- Session that persists nothing reads read-only: no-persist sessions only.
- Footer shows model switch waiting for compaction: terminal UI.
- Secret prompt notice for raiser: delegation only.
- Terminal OSC 52 copy: terminal UI.
- Carrier connection error handling: hands unused.
- Windows EcoQoS opt-out: Windows only.
