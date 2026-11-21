# Engine changelog review: OMO 5.1.51 -> 5.1.79

Merged from the 14 slice reviews. Work 383c012a. Read-only review: nothing here was run against a gateway; "(c)" in the Risk column means the slice reviewer confirmed the point in the pristine 5.1.79 code, unmarked means from the changelog text only.

## 1. Scope

- Versions: omo-ai 5.1.52 to 5.1.79; @code-yeongyu/senpi 2026.10.27-2 to 2026.11.18-3. Pin before the upgrade: omo-ai 5.1.51 with senpi 2026.10.27-1, thread schema 10, patch manifest revision 8.
- Sources: the CHANGELOG.md files shipped in the npm packages (omo-ai plugin/CHANGELOG.md and the senpi package CHANGELOG.md). omo-ai has no 5.1.50 or 5.1.51 sections; 5.1.53 and 5.1.52 entries sit under their own headers, and the senpi entries inside omo-ai sections were merged with the senpi changelog entry for the same change.
- Method: 14 slices, one review each, classified A overlap, B absorbed, C contract, D default, E unrelated against the 13 zgw patches and the gateway contract checklist in the shared context file. This file merges them. Duplicates (same change in a senpi and an omo-ai section, or in several senpi sections) are one row; the Version cell lists every version. E entries are only counted, not repeated.
- Slice reviews: [senpi-01](review/senpi-01.md), [senpi-02](review/senpi-02.md), [senpi-03](review/senpi-03.md), [senpi-04](review/senpi-04.md), [senpi-05](review/senpi-05.md), [omo-01](review/omo-01.md), [omo-02](review/omo-02.md), [omo-03](review/omo-03.md), [omo-04](review/omo-04.md), [omo-05](review/omo-05.md), [omo-06](review/omo-06.md), [omo-07](review/omo-07.md), [omo-08](review/omo-08.md), [omo-09](review/omo-09.md).
- Patches: P1 rpc-port, P2 compaction-port, P3 provider-port, P4 runtime-compat, P5 compaction-recovery, P6 provider-failover, P7 compaction-long-context, P8 chatgpt-terra, P9 memory-receipts, P10 agent-tool-authority, P11 thinking-scope, P12 compaction-original, P13 compaction-original-payload.
- Row order: class, then senpi versions oldest first, then omo versions oldest first (by the first version in the cell). Test codes: T-hand=test/contract/generation-handoff.contract.test.ts; T-rpc=test/unit/engine-rpc-socket.test.ts; T-auth=test/contract/engine-rpc-auth.contract.test.ts; T-orig=test/unit/engine-compaction-original.test.ts; T-pres=test/unit/engine-compaction-preservation.test.ts; T-pkg=test/unit/engine-compaction-original-package.test.ts; T-gaps=test/unit/engine-compaction-original-gaps.test.ts; T-claude=test/unit/engine-compaction-original-claude.guards.ts; T-idle=test/unit/engine-compaction-preservation-idle.guards.ts; T-dead=test/unit/compaction-deadlock.test.ts; T-cfail=test/unit/compaction-failure-log.test.ts; T-refusal=test/unit/engine-compaction-refusal.guards.ts; T-notice=test/unit/compaction-notices.guards.ts; T-cmodel=test/unit/engine-compaction-model.test.ts; T-comppkg=test/unit/engine-compaction-package.test.ts; T-fail=test/unit/engine-5151-failover.test.ts; T-retry=test/unit/rotation-retry.test.ts; T-prov=test/contract/provider-accounts.contract.test.ts; T-perm=test/unit/agent-tool-permissions.test.ts; T-qcap=test/unit/engine-question-capability.test.ts; T-qre=test/unit/question-rebind.test.ts; T-coll=test/contract/agent-collaboration-tool-permission.contract.test.ts; T-think=test/unit/engine-5151-thinking-scope.test.ts; T-model=test/unit/model-control.test.ts; T-terra=test/unit/engine-5151-terra.guards.ts; T-rules=test/unit/engine-request-rules.test.ts; T-wwl=test/unit/work-watch-compaction-log.test.ts; T-rev=test/unit/engine-revision.test.ts; T-goal=test/unit/main-goal-setting.test.ts; T-cpol=test/contract/compaction-policy.contract.test.ts; T-img=test/unit/engine-image-replay.guards.ts. In check text, K name = test/contract/<name>.contract.test.ts (agent-tool-engine, agent-session-resume, blocked-main-question, required-question, startup-generations, agent-collaboration-*).

## 2. Counts per class

Merged table rows: A 88, B 2, C 50, D 44, total 184. Merging joined several input rows into one, so these are lower than the inputs.

Input rows per slice (from the slice tables; for omo-05, omo-08 and omo-09 the slice header differs from its own table and the table rows are used; E counts are as stated in each slice, "n/s" = not stated, some E lines group several upstream entries):

| Slice | Versions | A | B | C | D | E |
|---|---|---|---|---|---|---|
| [senpi-01](review/senpi-01.md) | 2026.11.18-3 to 2026.11.10-3 | 23 | 0 | 15 | 10 | 68 |
| [senpi-02](review/senpi-02.md) | 2026.11.10-2 to 2026.11.6-1 | 26 | 0 | 14 | 8 | 69 |
| [senpi-03](review/senpi-03.md) | 2026.11.5-1 to 2026.11.3-1 | 30 | 2 | 24 | 14 | 44 |
| [senpi-04](review/senpi-04.md) | 2026.11.2-3 to 2026.10.31-1 | 24 | 0 | 12 | 10 | 49 |
| [senpi-05](review/senpi-05.md) | 2026.10.30-2 to 2026.10.27-2 | 22 | 0 | 22 | 13 | 29 |
| [omo-01](review/omo-01.md) | 5.1.79 to 5.1.77 | 0 | 0 | 1 | 3 | 50 |
| [omo-02](review/omo-02.md) | 5.1.76 to 5.1.74 | 2 | 0 | 0 | 4 | 89 |
| [omo-03](review/omo-03.md) | 5.1.73 | 2 | 0 | 0 | 0 | 54 |
| [omo-04](review/omo-04.md) | 5.1.72 to 5.1.71 | 1 | 0 | 0 | 5 | 75 |
| [omo-05](review/omo-05.md) | 5.1.70 to 5.1.68 | 7 | 0 | 5 | 5 | 52 |
| [omo-06](review/omo-06.md) | 5.1.67 to 5.1.64 | 1 | 0 | 2 | 7 | 61 |
| [omo-07](review/omo-07.md) | 5.1.63 to 5.1.60 | 4 | 0 | 1 | 1 | 36 |
| [omo-08](review/omo-08.md) | 5.1.59 to 5.1.54 | 6 | 0 | 1 | 4 | n/s |
| [omo-09](review/omo-09.md) | 5.1.53 to 5.1.52 | 8 | 0 | 3 | 3 | 60+ |
| Total | | 156 | 2 | 100 | 87 | 676+ |

Both B rows come from senpi-03 and need an exact-string test before any patch hunk is dropped. P8 (chatgpt-terra) is also a removal candidate per the shared context (5.1.79 lists gpt-6.1-terra), but no changelog entry says so.

## 3. Merged table (A, B, C, D)

| Version | Entry | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| senpi 2026.10.27-2 (+omo 5.1.52) | [A01] Claude subscription compaction summary request carries the session dir (regression fix) | A | P5,P6,P13; speculative-summary.js | M: partial overlap with P5/P6; sessionDir not found by grep | Check 5 |
| senpi 2026.10.27-2 (+senpi 2026.11.10-3) | [A02] Provider error bodies redacted where they enter the stream and in transcript | A | P3,P6; errors.js | M: 'Usage credits required for 1M context' must still classify | Check 8 |
| senpi 2026.10.27-2 (+senpi 2026.10.30-1) | [A03] get_provider_accounts blockedReason/blockedUntil; account listings refresh on health change; auth_error accounts shown blocked | A | P3,P6; src/usage.ts | M: shared auth state | Check 8 |
| senpi 2026.10.27-2 | [A04] After all-accounts failure a retry returns to the last served account; served-credential history bounded | A | P3,P6; failover.js | M(c): failover.js has 'just served' text | Check 8 |
| senpi 2026.10.27-2 (+senpi 2026.10.30-1) | [A05] Refused tool call is final; permission paths use realpath/symlink-resolved targets; outside-workspace prompt resolves @/path and file://; external-directory relative allow rules ask | A | P1,P10; permission-system, dispatch.js | M: allow/deny outcomes and saved approvals may change | Check 12 |
| senpi 2026.10.30-1 | [A06] Host permission decision entry for eval-cell operations; kernel-tool identity bound to dispatcher session | A | P10; dispatch.js, eval-tool.ts | M: same area as P10 | Check 13 |
| senpi 2026.10.30-1 | [A07] RPC prompt refusals carry errorCode/errorData.provider; failure texts name cause and next step | A | P1,P2,P3,P5,P12; client-input-handler.js; src/hub.ts failure map | M: gateway may match failure text | Check 29 |
| senpi 2026.10.30-1 | [A08] Second Claude account no longer replaces the first; Anthropic requests go to models.json baseUrl | A | P3; shared auth.json | M | Check 9 |
| senpi 2026.10.30-1 | [A09] Live model catalog reaches renamed providers; ChatGPT/Claude lists update between releases | A | P8; model list | M: static list may differ | Check 15 |
| senpi 2026.10.30-1 | [A10] Question recovered on resume/reload is published after startup handlers finish | A | P1; ask-user pending.js, resume.js | M: card timing | Check 12 |
| senpi 2026.10.30-2 | [A11] Optional runId on lifecycle snapshots/agent_start; compaction code uses types instead of assertions | A | P2,P5,P7,P12; lifecycle-delivery.js; src/omo/lifecycle.ts | L(c): additive; port conflicts only | Check 27 |
| senpi 2026.10.31-1 (+omo 5.1.57, 5.1.58) | [A12] Claude turns run on a per-account Claude config dir with no inherited token; auth-block recovery via claude auth status; env-credential turns refused | A | P3,P6,P13; auth-lane.js, stream.js, errors.js | H(c): upstream replaced the auth path P3 edits; mechanical port not meaningful | Check 9 |
| senpi 2026.10.31-1 (+omo 5.1.57) | [A13] Finished turn no longer stays Working while a slow agent_settled handler runs; shutdown/idle exit/release wait for agent_idle | A | P2,P5,P7,P10,P11,P12; agent-session.js; close_session | H: six patches edit this file | Check 23 |
| senpi 2026.10.31-2 | [A14] Guarded private secret input for extensions | A | P1,P12; rpc-input-validation.js, connection-handler.js | L(c): unused by gateway, files patched | Check 24 |
| senpi 2026.10.31-2 | [A15] When all Anthropic accounts are out for one model, fallback moves only that model | A | P6; failover.js | H: same all-blocked path as P6 | Check 8 |
| senpi 2026.10.31-2 | [A16] Aborted/failed credential probe no longer holds its account 30 s | A | P3; credential-accounts.js | M | Check 8 |
| senpi 2026.10.31-2 (+omo 5.1.57) | [A17] Plain anthropic provider takes API keys only; Claude OAuth token refused (PI_CLAUDE_CODE_VERSION removed) | A | P3; auth-storage.js; auth.json | H: any anthropic OAuth entry in shared auth.json now errors | Check 9 |
| senpi 2026.11.02-1 | [A18] ExtensionRunner without a session manager; EXTENSION_EVENT_PLACEMENT; runtime/loop event split | A | P2,P5; runner.js, types.d.ts | H for merge: sessions dispatch as before | Check 3 |
| senpi 2026.11.02-1 | [A19] Tool child runtime without session; issuer on nested calls; steering signals | A | P10; dispatch.js, agent-session.js, cursor-exec-bridge.js | H for merge | Check 13 |
| senpi 2026.11.02-1 | [A20] Permission builtin attaches at first tool call of a session-less runtime; setUiBroker for extension UI | A | P1,P10; permission-system index.js; extension_request | M: sessions attach as before | Check 12 |
| senpi 2026.11.02-1 | [A21] Image generation and native web search look up credentials through a resolver port | A | P3; model-runtime.js, auth-storage.js | M | Check 10 |
| senpi 2026.11.02-1 (+senpi 2026.11.3-1, 11.3-2, 11.3-3, 11.15) | [A22] Anthropic Subscription stream changes: retries keep response id/usage; resume-off no cache rewrite after tool images; hashed per-session key; process survives hot reload; waits for finishing turn; tool output marked as tool output | A | P3,P5,P13; stream.js, session-stream.js | H: P13 needs the protected region exactly once in Claude SDK blocks | Check 5 |
| senpi 2026.11.02-1 | [A23] Run replaced without reaching idle settles its deliveries; reopened sessions no longer report interrupted; restore settles old deliveries | A | P12; lifecycle-delivery.js, session-manager.js | M: session_status values change | Check 17 |
| senpi 2026.11.02-1 | [A24] 401/invalid_grant/revoked token blocks the account and moves to a sibling; ChatGPT per-request rate limit no longer blocks; blocks survive token refresh; no invented reset times | A | P3; credential-accounts.js, auth-storage.js | H: P3 territory | Check 8 |
| senpi 2026.11.02-1 | [A25] Compaction cut points weight CJK text | A | P2; compaction.js | M: also a compaction policy change for Korean sessions | Check 7 |
| senpi 2026.11.2-2 | [A26] RPC question frames carry optional raisedBy | A | P1; connection-question-bridge.js, rpc-question-types.d.ts | L: additive | Check 12 |
| senpi 2026.11.2-3 (+senpi 2026.11.15-4, senpi 2026.11.17) | [A27] A new human message retries compaction after a failed automatic one (transient-failure.js, idle-retry.js); typed RequiredCompactionError; required-compaction failure no longer triggers provider fallback | A | P2,P5,P12; agent-session.js, compaction/index.js; hub.ts reason compaction_failed | H(c): overlaps P5 keep-previous-context and P12 fallback; partial B candidate | Check 3 |
| senpi 2026.11.2-3 (+senpi 2026.11.3-3, 11.10, 11.3-2, omo 5.1.61) | [A28] Error classification: 503 with billing lookup not billing; 403 for one model not blocking slot; billing/org pools not rate limits; ISO 'Resets at' blocks until then; Claude Code failure reports category and retry time | A | P3,P6; errors.js, failover.js | M | Check 8 |
| senpi 2026.11.2-3 | [A29] Cold seeds with more than 8 earlier images drop the oldest 4 | A | P3; cold-seed-images.js | M | Check 37 |
| senpi 2026.11.2-3 | [A30] An 'Always' permission answer applies only in the session that gave it | A | P1,P10; service.js, index.js, dispatch.js | H: gateway cards and tool authority sit here; grants stop carrying across sessions | Check 12 |
| senpi 2026.11.3-2 | [A31] Compaction, /btw, look-at and keepalive authenticate as the session account (pooled ChatGPT 401 fix) | A | P2,P3; credential-accounts.js | H | Check 11 |
| senpi 2026.11.3-2 | [A32] Thinking block bound to another conversation reported as invalid request | A | P3; errors.js | L: error class only | No check needed |
| senpi 2026.11.3-3 | [A33] 200k safety net lowers output cap from 32000 to 8192 | A | P3,P7; auth-lane.js | M | Check 6 |
| senpi 2026.11.3-3 (+omo 5.1.53) | [A34] File-backed OAuth refresh serialized across processes; uncertain legacy refresh fails closed; omo account forget removes unreadable data | A | P3; auth-storage.js, credential-accounts.js | M | Check 10 |
| senpi 2026.11.3-3 | [A35] Speculative compaction keeps warm summary and regenerates at most once; deterministic recovery no longer prices opaque signatures | A | P2,P5,P7,P12; speculative.js, speculative-summary.js, deterministic-fallback.js | H | Check 3 |
| senpi 2026.11.4-1 | [A36] Per-provider accountStrategy (cache-affine default) | A | P3; credential-accounts.js | M: default unchanged | Check 8 |
| senpi 2026.11.4-1 | [A37] session_lifecycle event arrives right before the causing agent event | A | P12; lifecycle-delivery.js; src/hub.ts | M | Check 17 |
| senpi 2026.11.4-1 | [A38] Pending ask_user_question re-asked when a restarted CLI opens the session file; Gate B consent (off by default) | A | P1,P10; ask-user pending.js, resume.js | M | Check 12 |
| senpi 2026.11.5-1 (+senpi 2026.11.4-2, omo 5.1.62) | [A39] Tool calls run on the prepared execution pipeline by default; SENPI_EXECUTION_PIPELINE=legacy removed; repeated call ids handled | A | P10; dispatch.js, agent-session.js | H: P10 denial runs on this path | Check 13 |
| senpi 2026.11.5-1 | [A40] Cursor exec: bad arguments emit tool_execution start/end; preflight-blocked call skips tool_result; channel runs on prepared pipeline with witness receipts | A | P10; cursor-exec-bridge.js (upstream copy exists in 5.1.79) | M(c): P10 bridge hunk may be redundant | Check 13 |
| senpi 2026.11.5-1 | [A41] 'Allow once' covers the call under the prepared pipeline | A | P1,P10; permission-system, dispatch.js | H: touches permission cards | Check 12 |
| senpi 2026.11.5-1 (+senpi 2026.11.6-1) | [A42] ChatGPT compaction uses Responses v2, else local summary, never the compact endpoint; 120 s summary floor fixed; budget counts system prompt, tools, reasoning | A | P2,P13; openai-remote.js, openai-remote-responses-v2.js, openai-remote-convert.js | H(c): possible partial B | Check 4 |
| senpi 2026.11.5-1 (+senpi 2026.11.15, senpi 2026.11.6-1) | [A43] SIWC and legacy ChatGPT accounts share one pool; account routes/plan listed; account without Responses API not parked auth_error; reauthorize/sign-out RPC | A | P3; credential-accounts.js, auth-storage.js | M | Check 11 |
| senpi 2026.11.5-1 | [A44] web_search, webfetch and ask-user declare runs brain | A | P1; ask-user tool.js | L: fused sessions unchanged | No check needed |
| senpi 2026.11.5-1 (+senpi 2026.11.3-3, omo 5.1.61, 5.1.62) | [A45] Claude CLI signed out shows 'needs /login' (no 15 min rechecks); locked keychain or old omo process no longer refuses a working login | A | P3; auth-lane.js, refusal.js | M(c): recheckedAccounts in 5.1.79 | Check 9 |
| senpi 2026.11.6-1 (+senpi 2026.11.15) | [A46] configuration_update models keep session baseline effort; model switch no longer keeps old baseline; effort-update models run retry rung at own level | A | P11; agent-session.js, sdk.js | M(c): agent-session.js line ~8785 | Check 14 |
| senpi 2026.11.6-1 (+senpi 2026.11.6-2, senpi 2026.11.18) | [A47] prompt/steer/follow_up validation: chainCount (chain_count_limit), message must be a string, expectedLeafId stale_leaf | A | P1,P12; client-input-handler.js, rpc-input-validation.js; prompt-expected-leaf.js (c) | M: same validation files; optional fields | Check 26 |
| senpi 2026.11.6-1 (+senpi 2026.11.6-2) | [A48] RPC extension UI request settles once (first answer claims it); late extension_ui_progress refused | A | P1; connection-question-bridge.js; extension_request | M-H: card answer flow | Check 12 |
| senpi 2026.11.6-1 | [A49] close_session no longer waits without limit for relocation tool calls | A | P1; session-router-close.js | M | Check 23 |
| senpi 2026.11.6-1 (+omo 5.1.69) | [A50] Compaction summary budget ignores usage measured before an earlier compaction, counts tools activated after last reply, counts prompt-cache writes | A | P2,P7; speculative.js, agent-session.js | M-H: feeds 200k summary-model choice | Check 6 |
| senpi 2026.11.6-1 | [A51] Subscription lane renders a skill's Claude-form path only when it resolves to the loaded file | A | P3; anthropic lane | L | No check needed |
| senpi 2026.11.6-1 | [A52] Claude account with missing/malformed dir id or no name treated as needing sign-in / skipped | A | P3; credential-accounts.js, auth-lane.js | M | Check 9 |
| senpi 2026.11.6-1 | [A53] SessionManager.bindDurableStore (opt-in); JSONL stays a byte-identical projection | A | P12; session-manager.js | L-M: unused but file re-ported | Check 19 |
| senpi 2026.11.6-1 | [A54] Tool descriptions rewritten (eval, read, grep, ...) | A | P10; senpi-codemode eval-tool.ts | L: text only | Check 13 |
| senpi 2026.11.6-2 | [A55] pi.executeTool runs on the session's prepared pipeline with a receipt | A | P10; dispatch.js, types.d.ts | M-H: governed dispatch must still gate extension calls | Check 13 |
| senpi 2026.11.6-2 | [A56] Deterministic compaction recovery keeps a valid reasoning-effort change in the retained suffix | A | P12; deterministic-fallback.js | H: possible partial overlap, not a B claim | Check 3 |
| senpi 2026.11.6-3 | [A57] ask_user_question refuses question text with undecoded u-escapes once | A | P1; ask-user tool.js, schema.js, pending.js | M: refused first call changes card sequence | Check 12 |
| senpi 2026.11.6-3 | [A58] Multi-session host answers the RPC auth handshake during boot extension load; open_session waits | A | P1,P4; multi-session-host.js; socket_auth | H: same file and auth path | Check 2 |
| senpi 2026.11.6-3 | [A59] Weekly usage limit naming no model family no longer marks every model spent | A | P3,P6; credential-accounts.js | M | Check 8 |
| senpi 2026.11.9 (+senpi 2026.11.10) | [A60] One pool account out of credits no longer refuses turns while another can serve; sibling on a different model or signed out no longer blocks | A | P3,P6; credential-accounts.js, failover.js | H: core of the failover patch | Check 8 |
| senpi 2026.11.10 | [A61] Aborted Anthropic Subscription turn releases the pump; interrupted session kept, not closed abort_uncertain | A | P3,P5,P13; stream.js | M | Check 23 |
| senpi 2026.11.10-1 | [A62] 200k-window sessions under 575k no longer loop between overflow compaction and 'Prompt is too long' | A | P3,P5,P7,P13; stream.js; window/summary selection | H: probably in the bundle (grep for 575 in core found nothing) | Check 5 |
| senpi 2026.11.10-2 (+omo 5.1.69) | [A63] park_session/claim_session (park_claim); session-router-park.js | A | P1,P4; multi-session-host.js | L(c): optional command | Check 24 |
| senpi 2026.11.10-2 | [A64] Refused non-delivery message recorded and dropped; listener throw after custom-message write no longer fails delivery | A | P12; lifecycle-delivery.js | M | Check 3 |
| senpi 2026.11.10-3 (+omo 5.1.70) | [A65] Session follows its machine's permission setting; relay work no longer asks; one remote command no longer makes later automatic turns ask | A | P1; service.js, prompt.js | M: likely inert (no relay) | Check 12 |
| senpi 2026.11.11 (+senpi 2026.11.12, 11.13, 11.15) | [A66] Usage-limit block lifts at the named reset; early reset used again; pool block keeps model-scoped limits and unknown fields; billing/org account no longer releases hold | A | P3,P6; credential-accounts.js, failover.js | M: rollback window with two engines on one pool file | Check 8 |
| senpi 2026.11.13 | [A67] credential-pool-blocks.jsonl written; lock loss no longer deletes the new holder's lock | A | P3; credential-accounts.js; shared agent dir | L | Check 10 |
| senpi 2026.11.13 | [A68] With several engine copies in one process, approval decisions, strict mode and session writers are shared | A | P1; service.js | M | Check 12 |
| senpi 2026.11.15 | [A69] Unanswered permission prompt no longer holds a turn forever; cancelling a tool call or aborting the turn ends its prompt (also nested) | A | P1,P10; prompt.js, service.js, events.js, dispatch.js | H: gateway cards depend on prompt ids and cancel events | Check 12 |
| senpi 2026.11.15-3 | [A70] When all Claude accounts are blocked: wait for the soonest if near, stop at once if far; stale-block recheck at most once | A | P3,P6; failover.js, credential-accounts.js | H: direct P6 overlap | Check 8 |
| senpi 2026.11.15-4 | [A71] Manual compaction rejected by a transient error says 'Retry compaction.' | A | P2,P5,P12; agent-session.js | M(c): text differs from 5.1.51; gateway may match text | Check 29 |
| senpi 2026.11.17-2 | [A72] Hold added to an already-paused session announces pauseSeq via session_paused; resume_session accepts newest | A | P5; pause machinery | M | Check 3 |
| senpi 2026.11.18 | [A73] Claude lane past 95% of window no longer re-sends history twice; hard-limit prune keeps sent messages | A | P2,P3,P5,P13; emergency-prune.js, context-pipeline.js, stream.js | H(c): prune must not drop the protected region | Check 5 |
| omo 5.1.52 | [A74] ask_user_question description gains one sentence | A | P1; ask-user schema.js, tool.js | L(c): prose only; do not pin in a test | Check 24 |
| omo 5.1.53 (+omo 5.1.52) | [A75] Memory file list <external_projection>: moved to sidecar, grouping changed, '(+N more)' dropped, max_bytes 40960 | A | P9; omo-ai/plugin/extensions/omo.js | M(c): same file as P9 | Check 28 |
| omo 5.1.53 (+omo 5.1.52) | [A76] Task child credential walk recognises more signed-out wordings (#11438 follow-up) | A | P6; errors.js, failover.js | M(c): same upstream issue as bugs 234/237 | Check 8 |
| omo 5.1.53 | [A77] Resumed session that loses a child ownership race is always deferred | A | P1,P4; multi-session-host.js | M | Check 24 |
| omo 5.1.55 | [A78] Launcher no longer rewrites the Claude Code version the engine advertises; engine preparation keeps css-tree data and RPC stream guard | A | P3; anthropic OAuth identity | L | Check 38 |
| omo 5.1.59 | [A79] Workflow (DAG) views sent on start/resume/reconnect; running workflow resumes in background | A | P1; tool-catalog.ts, session-router-open.js | M(c): gateway lists workflow | Check 33 |
| omo 5.1.65 | [A80] Task children ask permission through the parent session UI and follow parent approval mode | A | P1,P10; dispatch.js (transferDispatchApproval added upstream) | H(c): P10 target file changing upstream | Check 13 |
| omo 5.1.69 (+senpi 2026.11.10-1) | [A81] generate_image and thread_* tools become eval-only like bash | A | P10; src/agent/tool-catalog.ts, host/omo-bridge/agent-tool-adapters.ts | M(c) | Check 20 |
| omo 5.1.69 | [A82] contextFiles.globalPath setting | A | P11; settings-manager.js | L(c): file is a P11 file | Check 24 |
| omo 5.1.69 | [A83] Message to a session waiting on a question reports waiting_on approval | A | P1; rpc-session-state.js, ask-user pending.js | M | Check 12 |
| omo 5.1.70 | [A84] Claude connection tests keep redacted error and bind result to the credential | A | P3; credential-accounts.js | L | No check needed |
| omo 5.1.71 | [A85] Pins senpi 2026.11.15 with permission-prompt abort fix | A | P1; connection-handler.js, service.js | M: some P1 hunks may already be fixed | Check 24 |
| omo 5.1.73 | [A86] open_session for remote create/open/fork runs on a fresh dialer connection; question/permission prompt reaches every attached terminal | A | P1,P4; session-router-open.js, multi-session-host.js, ask-user pending.js | M(c): gateway single consumer unaffected; conflicts only | Check 24 |
| omo 5.1.76 | [A87] JS eval cell calling process.exit reports the error and keeps its globals | A | P10; eval-tool.ts, cursor-exec-bridge.js | M(c): file is a P10 file | Check 13 |
| omo 5.1.76 (+omo 5.1.77) | [A88] thread_bind/unbind/rebind/bindings tools removed; device gateway binds automatically | A | src/agent/tool-catalog.ts line 40 | M(c): catalog still names the four tools | Check 20 |
| senpi 2026.11.3-2 | [B01] When one account fails and the others are blocked, report that account's failure | B | P6; failover.js .original on AllAccountsBlockedError | M(c): failover.js already keeps .original | Check 8 |
| senpi 2026.11.3-3 | [B02] Claude [1m] no-code extra-usage exhaustion retries once at 200k (kind long_context_unavailable also already in 5.1.79 errors.js) | B | P6; errors.js | M(c): drop the patch hunk only if the exact error string is classified | Check 8 |
| senpi 2026.10.27-2 (+senpi 2026.10.30-2) | [C01] Lifecycle exposes tool/model activity, observedAt, runId; agent_end.failure names model; get_auth_providers rows carry origin | C | P12; src/omo/lifecycle.ts, src/hub.ts | L: additive | Check 27 |
| senpi 2026.10.27-2 | [C02] Torn session save kept as <file>.torn-*; session_recovered event | C | session file | M: new files next to session files | Check 19 |
| senpi 2026.10.30-1 | [C03] list_sessions reports retain_on_disconnect; open_session.env; provider_login_start awaited; auth_login_progress event | C | P3; src/hub.ts, work.ts, omo/client.ts | L(c) | Check 25 |
| senpi 2026.10.30-1 | [C04] Extension input events carry attribution; RPC input counts as user only from an interactive_user connection | C | promptSurface app; model-control.ts | M: gateway input may count as agent input | Check 15 |
| senpi 2026.10.30-1 | [C05] Error texts name cause; unknown failure loses code/status text; 404 becomes model_unavailable | C | src/hub.ts, omo/client.ts | M: gateway may match text | Check 29 |
| senpi 2026.10.30-1 | [C06] Resuming a session whose provider is signed out keeps its model | C | P3; open_session, get_state | M | Check 15 |
| senpi 2026.10.30-1 (+senpi 2026.10.30-2) | [C07] models.json whitelist/blacklist/hideFreeModels apply to extension models; models.json baseUrl wins | C | P8; model list | L: only if gateway home sets them | Check 15 |
| senpi 2026.10.30-1 (+senpi 2026.10.30-2) | [C08] After host handoff an unattached session parks; RPC supervisors detect owner death | C | P1,P4; src/update/handoff-system.ts, src/omo/generations.ts | M | Check 1 |
| senpi 2026.10.30-1 (+senpi 2026.11.2-2) | [C09] engine-trust launch contract; supervised host refuses startup; host ensured from inside another host; supervisors create generation state first | C | src/omo/generations.ts | L | Check 2 |
| senpi 2026.10.31-1 (+omo 5.1.57, 5.1.58) | [C10] Claude sign-in runs claude auth login with one config dir per account; senpi no longer refreshes Claude tokens; flat old token no longer counts as signed in | C | P3; shared ~/.omo/agent; auth-lane.js, auth-storage.js | H(c): 22 claude-cli-* files new in 5.1.79; needs Claude CLI | Check 9 |
| senpi 2026.10.31-1 | [C11] Old Claude accounts are signed out at startup and ask once per start; name, pin and order kept | C | P3; shared ~/.omo/agent/auth.json | H: first start on the real shared folder signs Claude accounts out; 5.1.51 may stop working for them | Check 9 |
| senpi 2026.10.31-2 | [C12] Two installed versions sharing the credential health file no longer wipe each other's blocks | C | P3; state.json, credential-pool health file | M: fix is in the newer engine; 5.1.51 still wipes | Check 10 |
| senpi 2026.10.31-2 (+senpi 2026.11.02-1) | [C13] Concurrent starts no longer overwrite or corrupt the RPC socket secret; repair serialized by a lock | C | socket_auth, secret file | M | Check 2 |
| senpi 2026.11.02-1 | [C14] Method-class table and bounded record validators (open_session.env, 64 answers x 64 labels); not enforced yet | C | P1; rpc-input-validation.js | L now, higher when enforced | Check 25 |
| senpi 2026.11.2-2 (+senpi 2026.10.30-1, senpi 2026.11.2-3, senpi 2026.11.5-1) | [C15] RPC host refuses a symlink at socket path or secret path and never removes a reachable socket; SIGTERM with a stalled peer exits in time; short idle window | C | --mode rpc --listen unix://; socket_auth | M: a symlinked path or leftover socket could be refused | Check 2 |
| senpi 2026.11.2-3 | [C16] account_failover RPC event announces automatic account switch | C | P1; connection-handler.js, rpc-client-events.js (c) | L-M: new event type | Check 25 |
| senpi 2026.11.3-1 (+senpi 2026.11.3-3, 11.4-1, 11.4-2) | [C17] get_protocol_info additions (method_classes, endpoint_owner_fence, account_reset), account_reset RPC, retry:true, any-depth replies, agent_end.failure.trust, retry_fallback_exhausted details | C | src/omo/client.ts, recovery-receipt.ts | L: additive | Check 25 |
| senpi 2026.11.3-1 (+senpi 2026.11.3-3, senpi 2026.11.4-1) | [C18] Reopening a closed session waits for path-claim removal; duplicate rebind no ENOENT; predecessor cleanup cannot remove successor socket | C | P1; session-router-open.js; src/update/handoff-system.ts | L: positive | Check 1 |
| senpi 2026.11.3-2 | [C19] Unreadable auth.json no longer treated as empty; get_auth_providers reports storeError | C | P3; ~/.omo/agent/auth.json | M: a broken file is not overwritten | Check 10 |
| senpi 2026.11.3-2 | [C20] User bash over RPC published as entry_appended to every observer | C | src/hub.ts, work.ts, reply-notifications.ts | M: possible duplicate rows | Check 17 |
| senpi 2026.11.3-3 | [C21] runtimeItemKey persisted on toolCall parts and toolResult entries | C | P12; session file / thread schema (5.1.79 store schema 14) | H: forward migration; 5.1.51 refuses schema 14 | Check 19 |
| senpi 2026.11.3-3 | [C22] Usage limit with no fallback rung ends turn without willRetry:true; session title before agent_settled; get_commands drops repeated skill allowlist | C | src/hub.ts, host/omo-bridge/agent-control.ts | L | Check 17 |
| senpi 2026.11.5-1 (+senpi 2026.11.6-1) | [C23] get_state currentTurnId; expectedTurnId turn_conflict; prompt reply turnId; session_model_scope capability; set_model scope session | C | P1,P12; rpc-session-state.js; model-control.ts | L(c): additive, gateway sends none | Check 25 |
| senpi 2026.11.5-1 | [C24] extension_ui_progress gets one reply keyed by id | C | P1; extension_request, question cards | L | Check 25 |
| senpi 2026.11.6-1 | [C25] prompt/steer/follow_up into a moved-away session refused session_moved_away | C | src/omo/client.ts | L: gateway does not move sessions | No check needed |
| senpi 2026.11.6-2 | [C26] --session/--continue/--resume/--rebind refuse a session another live process holds (exit 76) | C | session ownership; open_session sessionPath | M: dead bridge may leave a live-looking holder | Check 1 |
| senpi 2026.11.6-2 (+senpi 2026.11.10) | [C27] SENPI_PRIVATE_FDS host loads extensions once; extension import no longer fails 'generation disposed'; warm open_session no longer re-hashes extension sources | C | P1,P4; multi-session-host.js; model-control.ts | L: a hash cache could miss edits to model-control.ts | Check 15 |
| senpi 2026.11.6-3 | [C28] set_permission_preset record; permission-mode fields on get_state/open_session; permission_preset_changed event; pi.sessionDialog | C | P1; src/work.ts permissionPreset; rpc-session-state.js | M: session file gets a new record | Check 12 |
| senpi 2026.11.6-3 | [C29] RPC host restores its retain_on_disconnect sessions after restart; clean stop parks the session and a cut turn ends with abortCause host_shutdown | C | P1; src/work.ts, list_sessions, recovery-receipt.ts | H: gateway recovery assumed retained sessions are gone after restart | Check 1 |
| senpi 2026.11.6-3 | [C30] Socket host writes endpoint.json before serving | C | agent dir rpc folder | L | Check 2 |
| senpi 2026.11.9 | [C31] terminal_background_age event for background terminals (10 min, then every 30 min) | C | src/omo/client.ts | L-M: unknown event must be ignored | Check 25 |
| senpi 2026.11.13 (+senpi 2026.11.17) | [C32] open_session with sessionPath and no cwd opens in the folder the file header names (header past 1 MB too); missing folder refuses | C | src/omo/generations.ts, recovery-receipt.ts | M: recovery reopens by sessionPath | Check 19 |
| senpi 2026.11.13 | [C33] Switching between Claude subscription models answers at once; next prompt waits for Claude Code | C | P3; model-control.ts; auth-lane.js, stream.js | H: set_model answer timing changes | Check 15 |
| senpi 2026.11.15-2 | [C34] release_session drops the retained record; open_session with a file as cwd refused session_cwd_not_directory | C | P1; src/update/handoff-system.ts | L | Check 1 |
| senpi 2026.11.17 | [C35] set_session_archived/set_session_settled; list_sessions archived/activity/model/settled; session_status archive, settle and rename causes | C | src/hub.ts, work.ts | L: strict parser or closed cause enum would break | Check 17 |
| senpi 2026.11.17 | [C36] Session starting a turn for a delivery reports running, not waiting_background | C | src/work-watch.ts, hub.ts | M: status mapping | Check 17 |
| senpi 2026.11.17-2 | [C37] Model picked during an automatic retry/fallback is used at once; pending backoff continues with a fresh budget | C | P2,P5,P7,P10,P11,P12; agent-session.js; set_model | H: six patches edit retry code | Check 15 |
| senpi 2026.11.18-2 | [C38] Retained session still mid-turn at a generation handoff is reopened by the successor with the same id | C | P1,P4; src/update/handoff-system.ts, hub.ts, work.ts | H: gateway handoff depends on this path | Check 1 |
| senpi 2026.11.18-2 | [C39] Project config walk no longer adopts the real account's agent dir when HOME is redirected | C | ~/.omo/agent; isolated homes | M: an isolated gateway expecting the shared auth folder could lose it | Check 32 |
| senpi 2026.11.18-3 (+senpi 2026.11.18-2) | [C40] show_html_page works on a hand; leaves the SDK catalog but stays in the CLI; ctx.issuedByModel | C | P10; src/agent/tool-catalog.ts | M: gateway starts the CLI, so likely fine | Check 20 |
| omo 5.1.52 | [C41] open_session spawnedBy; typed unknown_session / session_identity_mismatch on thread mutations | C | open_session; append_session_entry | L-M(c): gateway has no handler for the new codes | Check 25 |
| omo 5.1.53 | [C42] Memory sync setup/approval can use the engine RPC connection | C | P1; connection-handler.js | L: new frames only on request | Check 25 |
| omo 5.1.56 | [C43] Completed-turn journal counters delivered before agent_settled/agent_idle | C | src/hub.ts line 1809, work.ts, host/omo-bridge/agent-control.ts | M(c): gateway depends on agent_settled order | Check 17 |
| omo 5.1.61 | [C44] Opt-in compact_message_updates_v1 with event_resync (SENPI_ENGINE_SOCKET_COMPACT_UPDATES=1) | C | P1; modes/rpc/host-capabilities.js (c) | L: off unless env set | Check 25 |
| omo 5.1.65 | [C45] Command on a closed session answers unknown_session on every route | C | src/engine error handling | L-M(c): gateway may match the literal | Check 25 |
| omo 5.1.66 | [C46] session_shutdown handler bounded by senpi (2s/10s/2s); omo drain pinned by test | C | host/omo-bridge/agent-control.ts shutdown | L(c) | Check 23 |
| omo 5.1.69 (+omo 5.1.70, 5.1.71, 5.1.76, 5.1.77) | [C47] omo releases bump the senpi dependency (2026.11.10-2 adds read/write_project_file, claim_session; zod 4.6.7; up to 2026.11.18) | C | src/engine/compat.json | L(c): compat pin is older than the target | Check 38 |
| omo 5.1.69 | [C48] Task child refuses to start (SenpiEngineRestartRequiredError) when redaction registry was refused | C | P1,P4; multi-session-host.js | L | Check 24 |
| omo 5.1.69 | [C49] Reply allowance also covers engine-started turns (goal continuation, monitor wake) | C | agent-collaboration contract | M: mechanism not located in dist | Check 35 |
| omo 5.1.78 | [C50] Newer gateway-store schema no longer misreported as the engine's own | C | src/store.ts | L(c) | Check 19 |
| senpi 2026.10.27-2 | [D01] model_not_found no longer retries or walks the fallback chain; 401 right after a served key becomes request_refused and skips other models | D | P6; fallback ladder | M: a bad model id fails the turn | Check 18 |
| senpi 2026.10.27-2 (+omo 5.1.52) | [D02] Subscription sign-in plus metered API key: new sessions start on the subscription | D | P3; default lane | M | Check 15 |
| senpi 2026.10.27-2 | [D03] AGENTS.md rules outrank the default asking style; User Instructions section | D | P1; ask-user | M: changes question-card use | Check 16 |
| senpi 2026.10.30-1 | [D04] Job widgets on by default; extra model jobWidgets.model; job_widget_state event | D | extension events | M: extra model calls | Check 31 |
| senpi 2026.10.30-1 | [D05] bash_input, bash_resize, get_goal, show_html_page become deferred tools | D | tool list | M: agents lose them from the first tool list | Check 20 |
| senpi 2026.10.30-1 | [D06] Skill catalog shortened; one-line skill description; duplicate monitor recipes removed; Claude preset-append points skill roots at ~/.claude/skills | D | P3; system prompt | L | Check 16 |
| senpi 2026.10.30-1 | [D07] After an interrupted run queued task/monitor/goal updates wait and the session pauses; reopen with a Resume directive starts no automatic turn | D | open_session; reopen | M: gateway reopen no longer auto-continues | Check 23 |
| senpi 2026.10.30-2 | [D08] retry.provider.keepAliveTimeoutMs default 15 min; SSE keep-alives no longer cut the stream bound | D | retry policy (c) | M: silent-but-alive requests wait up to 15 min | Check 30 |
| senpi 2026.10.31-1 | [D09] MCP server instructions are the last block of the system prompt | D | mcp builtin (also touched by work 8a5b5044) | L | Check 16 |
| senpi 2026.10.31-1 | [D10] After the 'Sign in again with Claude' error a turn no longer retries or tries another Claude model | D | P6; errors.js | M | Check 18 |
| senpi 2026.10.31-2 | [D11] Session that fell back after a usage limit stays on the fallback until the named reset | D | fallback ladder | M: cost and model identity in get_state differ longer | Check 18 |
| senpi 2026.10.31-2 (+omo 5.1.57) | [D12] maxSkillExpansionsPerPrompt removed; every invoked skill loads; skills past 128K characters load as a reference | D | ~/.omo/agent/settings.json | L-M: larger prompts | Check 16 |
| senpi 2026.11.02-1 | [D13] Bare retry.fallbackChains selectors expand only to the vendor's own providers | D | retry.fallbackChains | M: a chain relying on a reseller stops falling back | Check 18 |
| senpi 2026.11.2-3 (+omo 5.1.59) | [D14] Kill guard refuses broad kill/pkill/killall and signals to protected processes; shims first on PATH and BASH_ENV wrapper in agent shells | D | kill-guard builtin (new, c); agent shells; terminal.killGuard | M: gateway scripts using broad pkill get exit 126 | Check 22 |
| senpi 2026.11.2-3 | [D15] gpt-6-astra system prompt about 16% shorter (Verification and file-operations blocks dropped) | D | prompt preset | L-M | Check 16 |
| senpi 2026.11.2-3 | [D16] Fallback through shipped chains keeps the session thinking effort; a chain keyed by a -fast alias governs a session on that alias | D | P11; retry-fallback | M: same state as bug 369 | Check 14 |
| senpi 2026.11.3-1 | [D17] First-turn system prompt drops text schemas already carry; shared sections reworded tersely | D | prompt; assets/agent rules | M | Check 16 |
| senpi 2026.11.3-1 (+senpi 2026.11.3-3) | [D18] Subscription limit with no reset time rechecked at least every 30 min; after such a limit a prompt is sent again and the refusal states the reset time | D | P6; retry/account policy | M | Check 18 |
| senpi 2026.11.3-2 | [D19] Session retry fallback policy (open_session.retryFallback / set_retry_fallback) replaces default chains | D | fallback ladder; gateway sets none | L | Check 18 |
| senpi 2026.11.3-3 (+omo 5.1.61) | [D20] Opus and Fable prompts drop generic rules (incl. git-commit hard limit), then are restored to full guidance | D | prompt preset | L: net effect is 5.1.51 behavior | Check 16 |
| senpi 2026.11.3-3 (+senpi 2026.11.4-2, 11.11, omo 5.1.61, 5.1.70) | [D21] Goal waits when every account of a provider is limited and resumes at the reset; goal budget not spent | D | goal feature | L | Check 21 |
| senpi 2026.11.4-1 | [D22] Built-in read/write/edit/ls/find/bash run on a shared machine-ops layer | D | permission presets | M: should behave the same | Check 12 |
| senpi 2026.11.4-1 | [D23] Prefer subscription accounts with more than 5% allowance left | D | P3; credential-accounts.js | M | Check 8 |
| senpi 2026.11.4-1 | [D24] Model fallback stays on the session provider (no Claude subscription to API key hop) | D | P6; retry.fallbackChains | H: fallback ladder change | Check 18 |
| senpi 2026.11.5-1 | [D25] Fallback to a smaller-window model reduces context when reported usage does not fit | D | P2; agent-session.js | M: compaction policy | Check 3 |
| senpi 2026.11.6-1 | [D26] generate_image defaults to GPT Image 2.6 Sunburst; Flare added | D | src/agent/tool-catalog.ts | L | No check needed |
| senpi 2026.11.6-2 (+senpi 2026.11.10-1) | [D27] Reopened session after a crash asks 'Resume blocked goal?'; over RPC the goal stays blocked until the client resumes; lost goal stop re-appended once | D | goal handling | M | Check 21 |
| senpi 2026.11.6-3 | [D28] Work started by a remote device asks approval; child sessions follow the live parent's mode | D | src/work.ts | L-M: gateway always names a preset | Check 12 |
| senpi 2026.11.10 (+senpi 2026.11.10-2, omo 5.1.67, 5.1.71) | [D29] Fable 5.2 replaces 5.1 in the recommended list (xhigh) with its own prompt; default chain Opus 5.5 then Opus 5; Fable 5.2 default for architect/artistry/visual lanes; SDK 0.3.321 | D | model list; prompt preset | M(c) | Check 15 |
| senpi 2026.11.11 | [D30] All built-in prompts call the codebase the model's own; the 'smallest correct change wins' rule is removed | D | assets/agent rules | H: agent editing behavior shifts for all models | Check 16 |
| senpi 2026.11.15-2 (+senpi 2026.11.11, omo 5.1.52, 5.1.70, 5.1.71) | [D31] Fallback ladder: Opus 5.5 to Fable 5.2 (medium) to Kimi K3.1 Pro (max); Opus 5 no longer a rung; each fallback keeps its own chain; Daily Normal chain | D | P6; fallback ladder | M | Check 18 |
| senpi 2026.11.17-2 | [D32] A virtual model picked during a retry is charged for its own failures | D | P2; retry policy | L | No check needed |
| senpi 2026.11.18 (+senpi 2026.11.18-2) | [D33] openai and chatgpt-subscription default model becomes gpt-6.2-sol (was gpt-6.1-sol); GPT-6.2 Astra xhigh and Sol medium recommended; OmO lanes default to GPT-6.2 Astra/Sol (O 5.1.77) | D | P8; chatgpt-subscription.json; recommended models | M(c): sessions opened without a model get a different default | Check 15 |
| senpi 2026.11.18 (+senpi 2026.11.18-2, omo 5.1.78) | [D34] GPT-6.2 prompt preset: new standalone prompt about half size, no stop-condition line or handoff block; goal prompt drops completion audits; todo handoff cue follows the preset | D | prompt preset gpt-6.2.js (c) | M(c) | Check 16 |
| omo 5.1.55 | [D35] models_distribution round_robin option (default sequential) | D | omo.json categories | L | No check needed |
| omo 5.1.58 | [D36] Delegated task tries only designated models, never the parent's; ends with failure_kind model_chain_exhausted; provider_lock ignored | D | task/workflow nodes | M | Check 36 |
| omo 5.1.59 | [D37] First message of a new session no longer stalls for seconds | D | open_session | L | No check needed |
| omo 5.1.59 (+omo 5.1.60) | [D38] Reasoning defaults raised to high in 5.1.59, reverted in 5.1.60 (net: pre-5.1.59 values) | D | built-in defaults | L: net no change | No check needed |
| omo 5.1.65 | [D39] Task child refused before its first prompt if its engine cannot hold the designated chain or lacks retry_fallback_profile | D | host/omo-bridge/task-control.ts | M(c): gateway task host does not advertise the capability | Check 36 |
| omo 5.1.65 | [D40] Runtime fallback keeps compaction retries separate; compaction watchdogs defer in a bounded budget; background tasks leave recovery to runtime fallback | D | P2,P5; extensions runner.js, types.d.ts | M | Check 3 |
| omo 5.1.66 | [D41] First-prompt watchdog for subagents raised from 90 s to 300 s | D | runtime_fallback setting | L | Check 36 |
| omo 5.1.69 | [D42] Crashed one-shot memory runs reclaimed daily; memory cleanup once per engine process | D | startup bookkeeping | L | Check 34 |
| omo 5.1.71 | [D43] Task category config cached per plan window, last-known-good kept on error | D | task/task_send tools | L | Check 36 |
| omo 5.1.76 (+omo 5.1.72, 5.1.74) | [D44] thread_rename/thread_close default to this session; thread_report hint changed; thread_interrupt returns background status; thread_send wakes an idle session | D | src/agent/tool-catalog.ts lines 39-40 | L(c): additive result shape | Check 20 |

## 4. Per zgw patch

A and B entries that touch each patch, with a one-line port risk. A row can appear under several patches.

### P1 rpc-port (26 A/B entries)
- Entries: A05, A07, A10, A14, A20, A26, A30, A38, A41, A44, A47, A48, A49, A57, A58, A63, A65, A68, A69, A74, A77, A79, A80, A83, A85, A86
- Port risk: High. Most upstream RPC, permission and question changes land in its files (multi-session-host, connection-handler, permission-system); expect many conflicts and re-check card flow.

### P2 compaction-port (12 A/B entries)
- Entries: A07, A11, A13, A18, A25, A27, A31, A35, A42, A50, A71, A73
- Port risk: High. Compaction was reworked upstream (transient retry, Responses v2, session-less runner); agent-session.js and runner.js conflict.

### P3 provider-port (32 A/B entries)
- Entries: A02, A03, A04, A07, A08, A12, A16, A17, A21, A22, A24, A28, A29, A31, A32, A33, A34, A36, A43, A45, A51, A52, A59, A60, A61, A62, A66, A67, A70, A73, A78, A84
- Port risk: High. Claude auth moved to Claude CLI config dirs and the credential pool changed; the auth-lane.js, credential-accounts.js and auth-storage.js hunks may be dead or wrong.

### P4 runtime-compat (4 A/B entries)
- Entries: A58, A63, A77, A86
- Port risk: Medium. Only multi-session-host.js and speculative-summary.js; boot handshake and park/claim change the first.

### P5 compaction-recovery (13 A/B entries)
- Entries: A01, A07, A11, A13, A18, A22, A27, A35, A61, A62, A71, A72, A73
- Port risk: High. Upstream added its own transient-failure retry and admission rule; confirm the keep-previous-context rule is not duplicated or contradicted (possible partial B).

### P6 provider-failover (14 A/B entries)
- Entries: A01, A02, A03, A04, A12, A15, A28, A59, A60, A66, A70, A76, B01, B02
- Port risk: High. Direct overlap with failover and error classification; B rows may let hunks drop after the exact-string test.

### P7 compaction-long-context (6 A/B entries)
- Entries: A11, A13, A33, A35, A50, A62
- Port risk: High. Summary budget, 200k/575k handling and output cap changed; summary-model choice must be re-verified.

### P8 chatgpt-terra (1 A/B entries)
- Entries: A09
- Port risk: Low. 5.1.79 already lists gpt-6.1-terra and the old chunk file is gone; the patch is a removal candidate (verify with the list check).

### P9 memory-receipts (1 A/B entries)
- Entries: A75
- Port risk: Medium. Same omo.js file changed (projection moved to sidecar); re-diff the hunk.

### P10 agent-tool-authority (16 A/B entries)
- Entries: A05, A06, A13, A19, A20, A30, A38, A39, A40, A41, A54, A55, A69, A80, A81, A87
- Port risk: High. Prepared pipeline is default; dispatch.js and cursor-exec-bridge.js already exist upstream, so diff against them instead of adding files.

### P11 thinking-scope (3 A/B entries)
- Entries: A13, A46, A82
- Port risk: Medium. Effort baseline and settings-manager.js changed; check session-scope memory still stays untouched.

### P12 compaction-original (13 A/B entries)
- Entries: A07, A11, A13, A14, A23, A27, A35, A37, A47, A53, A56, A64, A71
- Port risk: High. Largest file set (lifecycle, validation, session-manager, deterministic fallback all changed); protected-original guarantees need the full test set.

### P13 compaction-original-payload (7 A/B entries)
- Entries: A01, A12, A22, A42, A61, A62, A73
- Port risk: High. stream.js and openai-remote paths changed; payload check must still hold exactly once.

## 5. Checks to run

One check per verification need, deduplicated; the table points here by number. Run everything in an isolated home or a copy of ~/.omo/agent; never open ~/.zigmini/data and never call the production gateway except GET /api/health.

1. Generation handoff and retained sessions: run T-hand and T-rpc; in an isolated home start a turn, hand off the host, and confirm the successor reopens the same session id, parks unattached sessions, and starts no double turn. Also restart the bridge mid-turn (abort cause host_shutdown) and compare list_sessions and the recovery receipt. Covers: C08, C18, C26, C29, C34, C38.
2. RPC socket and auth: run T-rpc and T-auth; in an isolated home start the bridge twice (stale socket file, symlinked path, gateway and bridge starting together), connect right after start, and send SIGTERM with a stalled client. Expect listen, socket_auth and a clean stop. Covers: A58, C09, C13, C15, C30.
3. Compaction patch stack (P2, P5, P12, P13): after the port run T-orig, T-pres, T-pkg, T-gaps, T-idle, T-dead, T-cfail and T-refusal. Force a failed summary and check that the previous context is kept, the next send retries once, no provider fallback happens, and the protected-original region is in the payload exactly once. Covers: A18, A27, A35, A56, A64, A72, D25, D40.
4. OpenAI compaction: compact a large gpt-6.2 session in an isolated home (Responses v2, 120 s floor, summary budget); run T-pres. Expect no compact-endpoint call and the protected region exactly once in the final input. Decide the possible B overlap here. Covers: A42.
5. Claude-lane compaction: grow a Claude subscription session past 95% of the window, and a 200k-window model near 200k and 575k; run T-pres, T-pkg and T-claude. Expect no re-send loop, no Prompt-is-too-long loop, and the protected region exactly once in the SDK blocks. Covers: A01, A22, A62, A73.
6. Summary-model choice above 200k (P7): run T-cmodel; compact a Claude session above 200k and read which model summarised (light Sonnet only below 200k, then the session model with native 1M). Send a 150k-token prompt to check the 8192 output cap case. Covers: A33, A50.
7. Compact a Korean-heavy session; run T-pres and T-comppkg; compare the kept size with 5.1.51. Covers: A25.
8. Account blocks and failover (P3, P6): run T-fail, T-retry and T-prov; with a mock or isolated pool simulate a usage limit with an ISO reset, a family-less weekly limit, 401 invalid_grant, a billing or org block, a 403 for one model, one exhausted account, and all accounts blocked. Expect the failover or wait described, .original kept on AllAccountsBlockedError, and Usage credits required for 1M context classified long_context_unavailable. Run the exact-string test on the unpatched 5.1.79 errors.js and failover.js to settle the B rows. Covers: A02, A03, A04, A15, A16, A24, A28, A36, A59, A60, A66, A70, A76, B01, B02, D23.
9. Claude subscription auth in an isolated copy of ~/.omo/agent (never the production folder): migrate one account and run one turn; check the needs /login text for a signed-out CLI, a locked keychain, a malformed account, and a Claude OAuth token under the plain anthropic provider. Read src/usage.ts and src/config.ts to see how the gateway gets the Claude token, and check which P3 auth-lane hunks still apply. Covers: A08, A12, A17, A45, A52, C10, C11.
10. Shared auth and state files in an isolated copy of ~/.omo/agent: write pool state with 5.1.79 and read it with 5.1.51 (rollback window); list new files such as credential-pool-blocks.jsonl; put a broken auth.json there and confirm it is not overwritten; run two processes that refresh one token. Covers: A21, A34, A67, C12, C19.
11. ChatGPT accounts: in an isolated home with SIWC and legacy accounts, run a compaction and a normal turn on a pooled account (no 401), list accounts over RPC (the gateway parser must ignore new fields), and try an account without Responses API access. Covers: A31, A43.
12. Question and permission cards: run T-perm, T-qcap, T-qre, K blocked-main-question and K required-question. Raise a card and answer it twice quickly, use Allow once, grant Always in session A and call the same tool in session B, cancel a tool call and abort a turn with a card open, leave a prompt unanswered, restart the bridge with a pending question, and send question text with u-escapes. Each card must appear once. Covers: A05, A10, A20, A26, A30, A38, A41, A48, A57, A65, A68, A69, A83, C28, D22, D28.
13. Registered-agent tool authority (P10): run K agent-tool-engine, T-coll and T-perm; push zgw.agent_tool_policy and call a granted and an ungranted tool (direct, nested ctx.executeTool, extension pi.executeTool, governed eval, Cursor exec bridge). Expect denial at dispatch and one result. Run an eval cell that calls process.exit. Diff the upstream cursor-exec-bridge.js and dispatch.js against the P10 hunks. Covers: A06, A19, A39, A40, A54, A55, A80, A87.
14. Thinking scope (P11): run T-think; with ZGW_THINKING_SCOPE=session switch models, take a fallback rung and an effort update, and read get_state. The session level must stay and state.json must not change. Covers: A46, D16.
15. Model control: run T-model, T-retry and T-terra; call set_model during an automatic retry, switch between Claude models and send a prompt at once, edit model-control.ts and restart the bridge, list models (gpt-6.2-* and gpt-6.1-terra present), open a session with no model and read the default, and open with permissionPreset. Covers: A09, C04, C06, C07, C27, C33, C37, D02, D29, D33.
16. Prompt render: open sessions on gpt-6.2-sol, gpt-6.2-astra, gpt-6-astra, an Opus model and a Fable model in an isolated home; read the first system prompt and first reply; run T-rules; check the assets/agent gateway rules still show; give a small fix task and compare the diff size with 5.1.51; compare skill-catalog size. Covers: D03, D06, D09, D12, D15, D17, D20, D30, D34.
17. Status and event parsing: run T-rpc and T-wwl; call list_sessions and session_status on 5.1.79 and confirm src/hub.ts and src/work.ts ignore new fields, causes and events. Send a prompt and watch running vs waiting_background, agent_settled order, session_lifecycle order, the title update, and the number of entry_appended rows for one user bash command. Covers: A23, A37, C20, C22, C35, C36, C43.
18. Fallback ladder and retry: in an isolated home force a usage limit, a 401 after a good response, a missing model id, the Sign in again with Claude error, and a -fast alias. Check the serving model (Opus 5.5, Fable 5.2, Kimi K3.1 Pro), that no API-key hop happens, that the session stays on the fallback until the reset, and (grep) that the gateway sets no retry.fallbackChains. Run T-fail. Covers: D01, D10, D11, D13, D18, D19, D24, D31.
19. Session file and schema: run T-rev and K agent-session-resume; open a 5.1.51 session with 5.1.79 and a 5.1.79 session with 5.1.51 (in a copy); check a header past 1 MB, sessionPath without cwd, runtimeItemKey, .torn-* files, and that the omo-check smoke reports thread schema 14. Covers: A53, C02, C21, C32, C50.
20. Tool catalog: list the tools of an RPC session on 5.1.79 and compare with src/agent/tool-catalog.ts and host/omo-bridge/agent-tool-adapters.ts (show_html_page, generate_image eval-only, thread_* eval-only, thread_bind removed, deferred bash_input/get_goal); grant each and call it; run T-perm. Covers: A81, A88, C40, D05, D44.
21. Goals: run T-goal; reopen a session that died mid-goal and confirm the goal stays blocked until the client resumes it; exhaust accounts during a goal and confirm it waits and resumes. Covers: D21, D27.
22. Kill guard: in an isolated bridge session run pkill -f x//y and expect a [senpi:kill-guard] refusal; run one existing heavy test through an agent and confirm no new exit 126; grep host/ and scripts/ for broad pkill or kill patterns. Covers: D14.
23. Interrupt, close and settle: interrupt a running Claude turn and confirm get_state still works; close_session during an active tool call and right after a turn; interrupt with a queued task result and resume; reopen an interrupted session and check no automatic turn starts; run T-hand. Covers: A13, A49, A61, C46, D07.
24. Port conflicts only: re-apply the named patch to 5.1.79, resolve conflicts by hand and run that patch tests. No gateway behavior change is expected. Covers: A14, A63, A74, A77, A82, A85, A86, C48.
25. Protocol additions: run T-rpc and T-cpol; check that src/omo/client.ts tolerates new optional fields, commands, capabilities and events (get_protocol_info, turnId, account_failover, terminal_background_age, auth_login_progress, session_recovered, unknown_session codes); confirm the gateway never sends more than 64 answers or labels and leaves SENPI_ENGINE_SOCKET_COMPACT_UPDATES unset. Covers: C03, C14, C16, C17, C23, C24, C31, C41, C42, C44, C45.
26. Prompt input path: run T-orig and T-rpc; send prompt, steer and follow_up with clientInputId and originalInput, with a missing message, and with a stale expectedLeafId. Validation must still run in the patched order. Covers: A47.
27. Lifecycle snapshots: read a snapshot from a 5.1.79 host through src/omo/lifecycle.ts and check runId, observedAt and tool/model activity parse; re-port P12 lifecycle-delivery.js. Covers: A11, C01.
28. Memory receipts (P9): re-apply the patch to 5.1.79 omo-ai/plugin/extensions/omo.js; run test/unit/engine-5151-memory-receipts.test.ts; compare the external_projection defaults (max_bytes 40960). Covers: A75.
29. Failure notices: provoke a provider error, a missing model and a rejected compaction; check src/hub.ts and src/omo/client.ts notice mapping against the new texts; run T-notice and T-cfail. Covers: A07, A71, C05.
30. Timeouts: run a turn with a long silent but alive request and confirm no gateway timeout assumes less than 15 minutes. Covers: D08.
31. Job widgets: run a long bash job in an isolated home and look for extra model calls; set jobWidgets.enabled false in the gateway home if unwanted. Covers: D04.
32. Isolated homes: run test/unit/engine-boundary.test.ts; start an engine with HOME redirected and read which agent dir it loads. Covers: C39.
33. Workflow: start a workflow-spawning task, drop and reconnect the RPC client mid-run, and compare the DAG state with /tasks. Covers: A79.
34. Memory maintenance: run K startup-generations; keep an engine running over 24 h with a crashed one-shot memory run and confirm cleanup. Covers: D42.
35. Agent collaboration: run K agent-collaboration-chain, agent-collaboration-final-reply and agent-collaboration-gaps tests; also reply after a goal-continuation turn. Covers: C49.
36. Task child model chain: spawn a task whose chain cannot be held, one with a slow first prompt, and several quick spawns of one category. Expect a named failure (model_chain_exhausted or refusal before the first prompt) and no silent run on the parent model. Covers: D36, D39, D41, D43.
37. Images: run T-img; replay a session with more than 8 image uploads on the Claude lane. Covers: A29.
38. Engine build: run the omo-check smoke on 5.1.79 (host/omo-check/check.ts); confirm engine preparation, patch manifest and schema 14 report cleanly; read src/engine/compat.json. Covers: A78, C47.

## 6. Operator notice

Behavior changes the operator should know about before the production update. Rows marked class A or C are not D entries but belong here (schema, Claude sign-in, compaction retry).

- [A25] (senpi 2026.11.02-1) Compaction keeps about the configured recent-token budget for Korean text (class A, related).
- [A27] (senpi 2026.11.2-3 (+senpi 2026.11.15-4, senpi 2026.11.17)) A failed summary is retried on the next send and never falls back to another model (class A, related to compaction policy).
- [A42] (senpi 2026.11.5-1 (+senpi 2026.11.6-1)) ChatGPT sign-in compaction path changed (Responses v2, local summary fallback).
- [A50] (senpi 2026.11.6-1 (+omo 5.1.69)) Compaction triggers and used/remaining context now count prompt-cache writes and recent tools (class A, related).
- [C10] (senpi 2026.10.31-1 (+omo 5.1.57, 5.1.58)) Claude subscription sign-in now uses the Claude Code CLI with one config dir per account; senpi no longer refreshes Claude tokens.
- [C11] (senpi 2026.10.31-1) First 5.1.79 start signs out Claude subscription accounts created with the old sign-in; the operator signs in again once per account (schema/auth item, class C).
- [C21] (senpi 2026.11.3-3) Session files gain runtimeItemKey; with the 5.1.79 store the shared thread schema moves from 10 to 14 and an engine that supports only 10 then refuses it.
- [C29] (senpi 2026.11.6-3) After a bridge restart, retained sessions come back with their transcript; a clean stop is a host_shutdown abort, not a user abort.
- [D01] (senpi 2026.10.27-2) A missing model id fails the turn instead of failing over; a 401 after a served key skips other models on that provider.
- [D02] (senpi 2026.10.27-2 (+omo 5.1.52)) With both a subscription sign-in and an API key, new sessions without a saved default start on the subscription.
- [D04] (senpi 2026.10.30-1) Live job widgets are on by default and may call an extra model; set jobWidgets.enabled false to stop.
- [D07] (senpi 2026.10.30-1) An interrupted session reopened with a queued Resume directive no longer continues by itself.
- [D08] (senpi 2026.10.30-2) Provider requests that are silent but alive now wait up to 15 minutes before the retry policy acts.
- [D11] (senpi 2026.10.31-2) After a usage limit a session stays on its fallback model until the reset time the limit named.
- [D14] (senpi 2026.11.2-3 (+omo 5.1.59)) Agent shells now refuse broad kill/pkill commands with exit 126 and put shims first on PATH; terminal.killGuard off disables it.
- [D15] (senpi 2026.11.2-3) gpt-6-astra sessions get a shorter prompt without the Verification section.
- [D23] (senpi 2026.11.4-1) Account choice now prefers subscription accounts with more than 5% allowance left.
- [D24] (senpi 2026.11.4-1) A fallback never hops from a Claude subscription to an API key.
- [D25] (senpi 2026.11.5-1) Switching or falling back to a smaller-window model now compacts the session first.
- [D27] (senpi 2026.11.6-2 (+senpi 2026.11.10-1)) A reopened session that died mid-goal keeps its goal blocked until the client resumes it.
- [D30] (senpi 2026.11.11) Built-in prompts no longer tell agents to make the smallest correct change; expect broader edits.
- [D31] (senpi 2026.11.15-2 (+senpi 2026.11.11, omo 5.1.52, 5.1.70, 5.1.71)) The Claude fallback ladder is now Opus 5.5, Fable 5.2 at medium, then Kimi K3.1 Pro at max.
- [D33] (senpi 2026.11.18 (+senpi 2026.11.18-2)) A session opened without a model on the ChatGPT lane now gets gpt-6.2-sol; the 5.1.79 list also has gpt-6.1-terra, so P8 is likely removable.
- [D34] (senpi 2026.11.18 (+senpi 2026.11.18-2, omo 5.1.78)) GPT-6.2 sessions get a new, shorter prompt; the stop-condition and handoff wording may no longer be echoed.
- [D36] (omo 5.1.58) A delegated task never falls back to the parent session's model; it fails with model_chain_exhausted.
