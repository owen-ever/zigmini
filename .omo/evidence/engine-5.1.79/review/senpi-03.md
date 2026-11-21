# Engine 5.1.79 review: senpi-03

Slice: senpi-03 | sections: ## [2026.11.5-1] - 2026-11-05 (first) to ## [2026.11.3-1] - 2026-11-03 (last) | table entries: A=30, B=2, C=24, D=14 | E lines=44 (some E lines group several related bullets)

Checked against the 5.1.79 tree where marked "confirmed in code": Responses v2 compaction, expectedTurnId, upstream cursor-exec-bridge.js and dispatch.js, long_context_unavailable and the 200k retry text, and the .original handling in failover.js. Gateway use was checked with grep over src and host. No test names are quoted because none were confirmed under test/; checks are concrete manual checks.

## A, B, C, D entries

| Version | Entry | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 2026.11.5-1 | SIWC and legacy ChatGPT accounts can share one credential pool | A | zgw provider-port (credential-accounts.js) | Medium; from changelog only | Manual: with both account kinds in ~/.omo/agent/auth.json, open a gpt-6.2 session and confirm account pick and failover still work; re-port credential-accounts.js hunk. |
| 2026.11.5-1 | ChatGPT account routes and plan shown in account listings (terminal and RPC) | A | zgw provider-port (credential-accounts.js) | Low; from changelog only | Manual: list accounts over RPC and check the extra fields do not break the gateway parser. |
| 2026.11.5-1 | get_state reports currentTurnId; prompt/steer/follow_up accept expectedTurnId (turn_conflict) | C | get_state; zgw rpc-port, compaction-original (rpc-session-state.js) | Low, additive and optional; confirmed in code (admit-external-message-wire.js reads it) | Manual: get_state still returns the gateway fields (originalInputProtectionVersion, session state); gateway never sends expectedTurnId, so no turn_conflict. |
| 2026.11.5-1 | Sessions run tool calls on the prepared execution pipeline by default | A | zgw agent-tool-authority (permission-system/dispatch.js, agent-session.js); gateway permission cards | High; from changelog only | Manual: with a registered-agent tool policy, run an ungranted tool and a granted tool and confirm dispatch still denies/allows; confirm ask-user and permission cards still appear once. |
| 2026.11.5-1 | SENPI_EXECUTION_PIPELINE=legacy no longer accepted | A | zgw agent-tool-authority; test/QA env use | Low; from changelog only | Manual: grep gateway tests and host scripts for SENPI_EXECUTION_PIPELINE; remove any use. |
| 2026.11.5-1 | Cursor exec call with bad arguments now emits tool_execution_start/end | A | zgw agent-tool-authority (cursor-exec-bridge.js) | Medium; confirmed in code (file exists upstream in 5.1.79, patch 10 adds it in 5.1.51) | Manual: check whether upstream bridge now makes patch 10 bridge hunk redundant; run a cursor exec call with a denied tool. |
| 2026.11.5-1 | tool_result hook no longer runs for a Cursor exec call blocked in preflight | A | zgw agent-tool-authority (cursor-exec-bridge.js) | Medium; from changelog only | Manual: denied Cursor exec call produces no tool_result hook and one denial result. |
| 2026.11.5-1 | extension_ui_progress gets one reply keyed by id | C | extension_request / question cards; zgw rpc-port | Low; from changelog only | Manual: answer a question card through the gateway and confirm no unknown reply frame is mishandled by src/omo/client.ts. |
| 2026.11.5-1 | web_search, webfetch and ask-user tools declare runs: "brain" | A | zgw rpc-port (ask-user/tool.js) | Low, fused sessions unchanged; from changelog only | Manual: ask_user_question still raises a card with required/nativePermission fields after the patch is re-applied. |
| 2026.11.5-1 | Fallback to a smaller-window model reduces context when reported usage does not fit | D | zgw compaction-port (agent-session.js); compaction policy | Medium; from changelog only | Manual: switch a long session to a smaller-window model and confirm compaction_end is emitted and protected original stays once. |
| 2026.11.5-1 | Claude account signed out of CLI shows "needs /login" instead of 15-minute rechecks | A | zgw provider-port (anthropic-subscription/auth-lane.js) | Medium; from changelog only | Manual: simulate a signed-out Claude account in a temp agent dir and check the error text and that other accounts serve. |
| 2026.11.5-1 | RPC host never binds through a symlink at its socket path | C | --mode rpc --listen unix://; socket path ownership | Low; from changelog only | Manual: start isolated bridge with a normal socket path; confirm listen and socket_auth work (macOS symlink case is not used). |
| 2026.11.5-1 | Cursor exec channel calls run on the prepared pipeline and write witness receipts | A | zgw agent-tool-authority (cursor-exec-bridge.js) | Medium; from changelog only | Same check as the Cursor exec rows above. |
| 2026.11.5-1 | Repeated tool call ID in one assistant message runs each call under prepared pipeline | A | zgw agent-tool-authority (agent-session.js) | Low; from changelog only | Covered by the default-pipeline manual check. |
| 2026.11.5-1 | Permission "Allow once" now covers the call under the prepared pipeline | A | zgw rpc-port (permission-system), agent-tool-authority (dispatch.js) | High, touches permission cards; from changelog only | Manual: approve a permission card with Allow once and confirm the tool asks only once. |
| 2026.11.5-1 | ChatGPT sign-in compaction uses Responses v2, else local summary, never the compact endpoint | A | zgw compaction-port (openai-remote.js, openai-remote-responses-v2.js), compaction-original-payload (openai-remote-convert.js) | High; confirmed in code (openai-remote-responses-v2.js present, openai-remote.js uses it) | Manual: compact a gpt-6.2 session; check the protected-original region appears exactly once in the final payload. |
| 2026.11.5-1 | RPC host with a short idle window no longer exits before ensure connects | C | retain_on_disconnect / RPC host lifetime | Low; from changelog only | Manual: start isolated host and connect after startup; confirm it stays up. |
| 2026.11.4-2 | RPC declare_delegation, classify_record, get_protocol_info.method_classes | C | get_protocol_info (src/omo/client.ts, recovery-receipt.ts) | Low, additive; from changelog only | Manual: get_protocol_info reply still parsed by src/omo/client.ts and recovery receipts. |
| 2026.11.4-2 | Opt-in prepared execution pipeline (SENPI_EXECUTION_PIPELINE=prepared) | A | zgw agent-tool-authority | Low here, becomes default in 2026.11.5-1; from changelog only | See the 2026.11.5-1 default-pipeline check. |
| 2026.11.4-2 | Warm open_session no longer runs !command key helpers | C | open_session | Low, faster open; from changelog only | Manual: open_session latency and image generation availability unchanged. |
| 2026.11.4-2 | Goal whose fallback ladder ran out on limits resumes at the soonest reset | D | goal/fallback ladder behaviour | Low; from changelog only | Manual: only relevant if gateway uses engine goals; otherwise none. |
| 2026.11.4-1 | Per-provider accountStrategy (cache-affine default, fill-first, round-robin) | A | zgw provider-port (credential-accounts.js) | Medium; default unchanged; from changelog only | Manual: default pick order across two accounts unchanged after port. |
| 2026.11.4-1 | Hosts advertise endpoint_owner_fence in get_protocol_info | C | get_protocol_info | Low, additive; from changelog only | Manual: reply parse as above. |
| 2026.11.4-1 | Built-in read/write/edit/ls/find/bash run on shared machine-ops layer | D | built-in tool implementation; permission presets | Medium, behaviour should match; from changelog only | Manual: edit and bash under a permission preset still ask and run once. |
| 2026.11.4-1 | Gate B consent in prepared executor (off unless classifier is given) | A | zgw agent-tool-authority (permission-system/dispatch.js) | Low, off by default; from changelog only | Covered by Allow-once check. |
| 2026.11.4-1 | Prefer subscription accounts with more than 5% allowance | D | zgw provider-port (credential-accounts.js) | Medium; from changelog only | Manual: with two accounts, one near limit, confirm session pick and pins. |
| 2026.11.4-1 | Model fallback stays on session provider (no Claude subscription to API key hop) | D | zgw provider-failover; retry.fallbackChains | High, changes fallback ladder; from changelog only | Manual: force subscription failure on isolated session; it must not use an API key. Gateway sets no fallbackChains (grep found none). |
| 2026.11.4-1 | session_lifecycle event arrives right before the causing agent event | A | zgw compaction-original (lifecycle-delivery.js) | Medium; from changelog only | Manual: event order around compaction_end and message events as seen by src/hub.ts. |
| 2026.11.4-1 | Predecessor cleanup cannot remove successor socket (endpoint fence) | C | socket path; update handoff (src/update/handoff-system.ts) | Low, positive; from changelog only | Manual: gateway handoff test with isolated home. |
| 2026.11.4-1 | open_session/attach/subscribe accept retry:true (flag-gated) | C | open_session; src/hub.ts | Low, off without SENPI_ENGINE_SOCKET_COMPACT_UPDATES; from changelog only | Manual: confirm flag stays unset in bridge env. |
| 2026.11.4-1 | RPC get_protocol_info advertises account_reset | C | get_protocol_info | Low, additive; from changelog only | Reply parse check. |
| 2026.11.4-1 | Pending ask_user_question re-asked when restarted CLI opens the session file (interactive only) | A | zgw rpc-port (ask-user/pending.js, resume.js) | Medium; from changelog only | Manual: restart bridge with a pending question; card is re-raised once, not duplicated. |
| 2026.11.4-1 | RPC replies of any depth written; unwritable reply gets response_unwritable | C | RPC reply writer (get_tree) | Low, positive; from changelog only | Manual: get_tree on a long session answers. |
| 2026.11.3-3 | account_reset RPC and RpcClient.resetProviderAccount | C | RPC commands (gateway does not call it) | Low, additive; from changelog only | None needed beyond reply parse. |
| 2026.11.3-3 | Claude Opus 5.5 and Fable 5.1 prompts drop generic rules incl. git-commit hard limit | D | prompt preset | Medium; superseded in same slice by the restore row; from changelog only | See restore row below. |
| 2026.11.3-3 | Claude [1m] no-code extra-usage exhaustion retries once at 200k, with notice | B | zgw provider-failover (errors.js long_context_unavailable) | Medium, patch 6 candidate for partial removal; confirmed in code (long_context_unavailable kind and 200k retry text in 5.1.79) | Test: reproduce "Usage credits required for 1M context" error text against unpatched 5.1.79 errors.js classifier; patch can only drop if exact string is classified. |
| 2026.11.3-3 | 200k safety net lowers output cap from 32000 to 8192 to fit | A | zgw provider-port (anthropic-subscription/auth-lane.js); compaction-long-context | Medium; from changelog only | Manual: 150k-token prompt on Claude subscription sends instead of refusing. |
| 2026.11.3-3 | Account usage limit with no fallback rung ends turn without willRetry:true | C | agent_end event (src/hub.ts, host/omo-bridge/agent-control.ts) | Low, positive; from changelog only | Manual: usage-limited session emits final agent_end the gateway treats as terminal. |
| 2026.11.3-3 | File-backed OAuth refresh exchanges serialized across processes | A | zgw provider-port (auth-storage.js) | Medium; from changelog only | Manual: two processes sharing ~/.omo/agent refresh one token without clobbering auth.json. |
| 2026.11.3-3 | Goal waits when every account of a provider is limited, resumes when due | D | goal/retry behaviour | Low; from changelog only | None unless engine goals are used. |
| 2026.11.3-3 | Billing/organization blocked pools no longer reported as rate limits | A | zgw provider-failover (errors.js, failover.js) | Medium; from changelog only | Manual: blocked pool error kind reaches gateway unchanged. |
| 2026.11.3-3 | Anthropic Messages requests carry hashed per-session key (metadata.user_id, affinity header) | A | zgw provider-port, compaction-original-payload (anthropic-subscription/stream.js) | Medium; from changelog only | Manual: request payload still holds protected region exactly once. |
| 2026.11.3-3 | Auto-generated session title applied before agent_settled | C | session_info_changed ordering; event stream | Low; from changelog only | Manual: title update does not race clear_queue in src/hub.ts. |
| 2026.11.3-3 | Session files persist runtimeItemKey on toolCall parts and toolResult entries | C | session file format (thread schema; 5.1.79 store supports schema 14) | High; from changelog only; related measured schema 14 fact | Manual: open a 5.1.51 session with 5.1.79 and a 5.1.79 session back; check thread schema migration notes. |
| 2026.11.3-3 | Speculative compaction keeps warm summary, regenerates at most once | A | zgw compaction-port, compaction-recovery, compaction-long-context, compaction-original (speculative.js, speculative-summary.js) | High; from changelog only | Manual: grow a session over threshold; a failed summary keeps previous context; checkpoint carries protectedOriginal. |
| 2026.11.3-3 | Deterministic compaction recovery no longer prices opaque signatures as tokens | A | zgw compaction-port, compaction-original (deterministic-fallback.js) | High; from changelog only | Manual: compact a session with long thinking signatures; fallback summary produced with protected region. |
| 2026.11.3-3 | After usage limit with no stated reset a prompt is sent again, refusal states reset time | D | retry policy; zgw provider-failover | Medium; from changelog only | Manual: limited account then new prompt; message text. |
| 2026.11.3-3 | ISO "Resets at" usage-limit time now blocks the account until then | A | zgw provider-failover (errors.js) | Low; from changelog only | Manual: error classification with ISO reset string. |
| 2026.11.3-3 | Duplicate rebind of same session no longer fails with ENOENT on move-lock | C | open_session/close_session routing (session-router-open.js) | Low, positive; from changelog only | Manual: two quick open_session on one id. |
| 2026.11.3-3 | Anthropic Subscription not refused when an old OmO process shares the agent dir | C | shared auth folder ~/.omo/agent | Medium; from changelog only | Manual: old and new engine share ~/.omo/agent during the update window; login not refused. |
| 2026.11.3-3 | Locked keychain does not block a Claude account for every session | A | zgw provider-port (auth-lane.js) | Low; from changelog only | Manual: error message only. |
| 2026.11.3-3 | get_commands/commands_changed drop repeated skill allowlist per row | C | get_commands (src/hub.ts) | Low; from changelog only | Manual: src/hub.ts command list parse does not need the removed field. |
| 2026.11.3-3 | Opus and Fable prompt presets restored to full guidance | D | prompt preset | Low; net effect is the 5.1.51 behaviour; from changelog only | Manual: compare rendered first-turn prompt for Opus against 5.1.51. |
| 2026.11.3-2 | Compaction, /btw, look-at, keepalive authenticate as the session account (pooled ChatGPT 401 fix) | A | zgw compaction-port, provider-port (credential-accounts.js) | High; from changelog only | Manual: compact a pooled ChatGPT subscription session; no 401. |
| 2026.11.3-2 | After sign-in a fallback-pinned session retries the original model | D | fallback behaviour | Low; from changelog only | Manual only if gateway sign-in flow is used. |
| 2026.11.3-2 | Unreadable auth.json no longer treated as empty; get_auth_providers reports storeError | C | shared auth folder ~/.omo/agent/auth.json | Medium; login cannot overwrite a broken file; from changelog only | Manual: broken auth.json in temp agent dir; engine does not overwrite. |
| 2026.11.3-2 | When one account fails and others are blocked, report that account failure | B | zgw provider-failover (failover.js keeps .original) | Medium, patch 6 candidate; confirmed in code (failover.js has this.original and AllAccountsBlockedError handling) | Test: provoke AllAccountsBlockedError on unpatched 5.1.79 and check .original is kept. |
| 2026.11.3-2 | Local/classified Claude Code failure reports category and soonest retry | A | zgw provider-failover, provider-port (errors.js) | Medium; from changelog only | Manual: error kind and retry time shown. |
| 2026.11.3-2 | Session retry fallback policy replaces default chains | D | open_session.retryFallback / set_retry_fallback; fallback ladder | Medium; gateway does not set it (grep none); from changelog only | None for gateway. |
| 2026.11.3-2 | Claude Code process survives config hot-reload | A | zgw compaction-original-payload, provider-port (anthropic-subscription session-stream.js, stream.js) | Medium; from changelog only | Manual: hot reload then a turn; payload check. |
| 2026.11.3-2 | User bash over RPC published as entry_appended to every observer | C | entry_appended / mirror (src/hub.ts, src/work.ts, src/reply-notifications.ts) | Medium, possible duplicate rows; from changelog only | Manual: run a user bash command and count entry_appended rows seen by gateway. |
| 2026.11.3-2 | Thinking block bound to another conversation reported as invalid request | A | zgw provider-port (errors.js) | Low; from changelog only | Error class only. |
| 2026.11.3-1 | TLS verification failure reports agent_end.failure.trust under fallback trust | C | agent_end failure payload | Low, additive; from changelog only | Parse of agent_end.failure tolerant of extra fields. |
| 2026.11.3-1 | get_protocol_info answers carry method_classes {version,digest} | C | get_protocol_info | Low, additive; from changelog only | Reply parse. |
| 2026.11.3-1 | First-turn system prompt drops text schemas already carry | D | prompt preset; zgw prompt rules | Medium; from changelog only | Manual: render first-turn prompt; gateway rules extension text still present. |
| 2026.11.3-1 | Shared prompt sections, guidelines, terminal section reworded tersely | D | prompt preset | Low; from changelog only | Same render check. |
| 2026.11.3-1 | Reopening a closed session waits for in-flight path-claim removal | C | open_session/close_session | Low, positive; from changelog only | Manual: close then open same session quickly. |
| 2026.11.3-1 | Turn started while previous Claude turn finishing now waits | A | zgw provider-port (anthropic-subscription/stream.js) | Low; from changelog only | Manual: back-to-back prompts. |
| 2026.11.3-1 | Subscription account limit without stated reset rechecked at least every 30 min | D | retry/account policy | Low; from changelog only | Manual only. |
| 2026.11.3-1 | Exhausted fallback chain error leads with primary failure; retry_fallback_exhausted carries primaryError/failures | C | retry_fallback_exhausted event | Low, additive; from changelog only | Event parse in src/hub.ts tolerant. |

## E entries (do not affect the gateway)

### 2026.11.5-1
- hold_host on observing reads: gateway does not use it (grep none).
- Offline pause/resume groundwork: nothing selects it.
- Two-sided extensions on split sessions: split sessions not used.
- Hand extension UI presentation on split sessions: not used.
- twoSidedHome for hands: not used.
- Account enroll/reattest for MCP presenters: gateway has no MCP presenter.
- executionPipelineWitness SDK option and env: SDK-only, not used.
- PresenterAccountAuthority registration: embedding only.
- threads.chainCountLimit setting: default unlimited, thread chains not used.
- Account-enrolled MCP presenter assign/acquire checks: no MCP presenter.
- /resume row filtering, TUI startup prompt, /resume takeover: terminal UI only.
- Relocation app_disconnected (two entries): app relocation not used.
- JS eval kernel closing waits for WebView Chrome: WebView service, not the governed eval path.
- Windows RPC control endpoint registration: Windows only.
- Retryable gateway failure display in chat rows: terminal rendering.

### 2026.11.4-2
- Experimental subscription-egress SDK: off by default.
- SENPI_OPEN_TIMING stderr lines: diagnostic only.
- PresenterAccountAuthority injection and multi-presenter MCP forms: no MCP presenter.
- generate_image credential_unavailable and provider skip: image generation not used.
- Linux/Windows Claude usage polling: gateway runs macOS.
- apply_patch symlink alias hang: not a gateway path.
- Release no longer publishes machine-ops to npm: build process only.

### 2026.11.4-1
- localOnly provider flag: inert.
- Terminal wake outbox and createLifecycleBridge: nothing uses them.
- host ensure lock waits, startup phases, stale launcher recovery, handoff successor phases: the gateway starts its own bridge host and no ensureHost use found (grep none); idle/update handoff remains covered by the socket-fence row.
- ID-token hints in sign-in URLs: login UI.
- Korean IME in question option list: terminal UI.
- Gate B re-sent approval answers prepared: Gate B off.
- generate_image provider skip: image generation not used.

### 2026.11.3-3
- setProgramStatus OSC 7501: terminal only.
- Headless engine, hand, LooplessWorkerPool, runs declarations, createLooplessHandScopes, todo runs brain: groundwork, nothing selects it.
- Generated RPC fixture file: docs/test asset.
- HOST_CHILD_LISTEN_MS export: unchanged 30 s value.
- Recovery snapshot callUnknown: behind compact-updates flag.
- Session worker permit wait: behind compact-updates flag.
- /claude-account add duplicate auth_accounts_changed: TUI command; event not used by gateway.
- Windows .bun-chrome profile removal: Windows only.

### 2026.11.3-2
- Internal prepared tool executor and loopless runtime factory: nothing calls them yet.
- Sign-in result pages and MCP sign-in pages use product brand: UI.

### 2026.11.3-1
- Degraded certificate trust hint on failed shell commands: only under fallback trust generation.
- set_client_info remoteOrigin on dialogs: relay forwarders only; local dialogs carry none.
- OAuth registration product display name: branded distributions only.
- todo tool accepts near-canonical init: todo tool behaviour, not a gateway contract.
- Compact-updates manifest requiredKinds: behind flag.

## Notes

- Patch 10 (agent-tool-authority) adds cursor-exec-bridge.js and dispatch.js in 5.1.51, and both files already exist upstream in 5.1.79. Port that patch by diffing against the upstream copies, not by adding files.
- Parts of patch 6 (long_context_unavailable classification, .original on AllAccountsBlockedError) look absorbed (class B). Remove only after a test proves the exact error strings.
