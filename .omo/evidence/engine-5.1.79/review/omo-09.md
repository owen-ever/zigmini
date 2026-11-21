# omo-09 changelog classification

Slice: `omo-09.md` (source: omo-ai plugin CHANGELOG.md, shipped in omo-ai 5.1.79 npm package). Sections covered: first `## [5.1.53] - 2026-10-31`, last `## [5.1.52] - 2026-10-29`. Two version sections total.

Entry counts by class: A (overlap) = 7, B (absorbed) = 0, C (contract) = 3, D (default/operational) = 1, E (unrelated) = 60+ (grouped below). No entry fit class B cleanly: every overlap found is upstream touching the same file/area a zgw patch touches, but none of them removes the need for the patch (confirmed by grep against the 5.1.79 tree below), so none is marked a patch-removal candidate.

## A, B, C, D entries

| Version | Entry (short) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.53 | omo.js shrunk by moving memory name-listing renderer (`<external_projection>`) out of the bundle into the recall-store sidecar | A | patch 9 memory-receipts (`omo-ai/plugin/extensions/omo.js`) | confirmed in code: 5.1.79 `omo.js` still contains `external_projection` and the file is the same one patch 9 edits for the memory-estimate-receipts bug; this is a different function in the same file, so the patch likely still applies but needs a textual re-diff. | Manual check: re-apply `host/omo-check/patches/omo-5.1.51-memory-receipts.patch` against 5.1.79 `omo-ai/plugin/extensions/omo.js` and look for hunk offset/conflict. |
| 5.1.52 | Memory file list in prompt (`<external_projection>`) changes grouping, drops `(+N more)`, new defaults `max_entries_per_directory=0`, `max_bytes=40960` | A | patch 9 memory-receipts (`omo-ai/plugin/extensions/omo.js`) | confirmed in code: same file and same rendering area as the row above; this is the detailed version of that bundle-size change. | Same as above; also diff the two default values against any gateway config that assumes the old projection defaults. |
| 5.1.52 | Task child credential-walk gains more "signed out" message patterns (`which has no credentials`, `no credentials resolved for provider`, Claude "is not configured, and account fallback is off`, HTTP 407) | A | patch 6 provider-failover (`anthropic-subscription/errors.js`, `failover.js`) | confirmed in code: 5.1.79 `anthropic-subscription/failover.js` still defines `AllAccountsBlockedError` and an `.original` field (grep hit), and `errors.js` still classifies `long_context_unavailable`; this PR explicitly says it is a follow-up to the same upstream issue (#11438) the gateway's bug 234/237 patch also targets. | Run the gateway's existing failover/provider test (search `test/` for `provider-failover` or `anthropic-subscription`) with a mock provider returning the new message strings; confirm it still gets routed to failover, not treated as a hard error. |
| 5.1.53 | Task child credential-walk gains more "signed out" wordings (follow-up to #11438, batch 20) | A | patch 6 provider-failover | confirmed in code: same mechanism as the 5.1.52 row above, continuation of the same upstream issue. | Same test as above. |
| 5.1.53 | A resumed session that loses a child ownership race is now always deferred, wherever the race was lost | A | patch 2 compaction-port / patch 4 runtime-compat (`multi-session-host.js`) | from changelog only: entry does not name the touched file; `multi-session-host.js` is the only patched file plausibly involved in child/session ownership races. | Manual check: run the gateway's multi-session resume test (if present under `test/`) and confirm a session resumed twice in quick succession does not duplicate or drop a child task. |
| 5.1.53 | Uncertain legacy auth-refresh attempts now fail closed instead of replaying an unprovable attempt (Protocol-2 recovery) | A | patch 3 provider-port (`senpi/core/auth-storage.js`, shared `~/.omo/agent` auth files) | from changelog only: the entry does not name a file, but it is about account token/credential refresh, which is the area `auth-storage.js` and `credential-accounts.js` own. | Manual check: inspect `~/.omo/agent/auth.json` handling after an engine restart mid-refresh; confirm the gateway's shared-auth integration test (if any) still passes with 5.1.79. |
| 5.1.53 | `omo account forget` can remove unreadable stored sign-in data without parsing it | A | patch 3 provider-port (`senpi/core/credential-accounts.js`) | from changelog only: `omo account forget` is a CLI surface over credential storage, the same storage `credential-accounts.js` manages. | Manual check: not exercised by the gateway directly (gateway does not call `omo account forget`); confirm the gateway's own credential-accounts patch still applies cleanly to 5.1.79's `credential-accounts.js`. |
| 5.1.53 | Desktop clients can drive memory sync setup and device approval over the engine's RPC connection, tied to the connection that started it | C | contract: RPC connection/session routing | from changelog only: this adds new RPC traffic over the same connection abstraction `connection-handler.js` (patch 1 rpc-port) manages, but it is a new feature area (memory sync), not a change to `open_session`/`close_session`/etc. | Manual check: open an RPC session with the gateway against 5.1.79 and confirm no unsolicited memory-sync RPC frames appear on a connection that never requested sync (gateway should not need to filter new frame types it never asked for). |
| 5.1.52 | Delegated child sessions now pass `spawnedBy` (parent session, root session, task identity) through `open_session`, gated on senpi >= 2026.10.24-4 | C | contract: `open_session` RPC command | confirmed in code: 5.1.79 `modes/rpc/rpc-host-command-types.d.ts` and related RPC type files define `spawnedBy`; the gateway source has no reference to `spawnedBy` today (grep found no match under `src/`), so the gateway neither sends nor reads it and is unaffected either way. | Manual check: open a child session through the gateway (if the gateway ever delegates sessions) and confirm `open_session` still succeeds without a `spawnedBy` field; this is an additive, optional field. |
| 5.1.52 | Ordinary thread mutations now raise typed `unknown_session` / `session_identity_mismatch` errors instead of silently proceeding, without sending the mutation or releasing an attachment | C | contract: `append_session_entry` / session mutation RPC | confirmed in code: 5.1.79 `modes/rpc/session-attachment-commands.js` and `modes/rpc/rpc-error-types.js` define `session_identity_mismatch`; the gateway source has no handler for either error code today (grep found no match under `src/`), so a gateway call that hits this new error path would currently surface as an unrecognized RPC error rather than a handled one. | Manual check: send `append_session_entry` for a session id the gateway has already closed, and confirm the gateway's RPC client either passes the new error code through cleanly or needs a new case; look for an existing test under `test/` named around `session-mutation` or `append_session_entry`. |
| 5.1.53 | Ask_user_question tool description gains one sentence: don't ask when the user said not to | A | patch 1 rpc-port (`senpi/core/extensions/builtin/ask-user/schema.js`, `tool.js`) | confirmed in code: this is a prose-only addition to the tool description string inside the same `ask-user` files patch 1 touches for card/RPC wiring; no field or RPC shape changes. | Manual check: re-apply `host/omo-check/patches/omo-5.1.51-rpc-port.patch` against 5.1.79's `ask-user/schema.js` and `ask-user/tool.js`; expect only a line-offset shift, no logical conflict (prose change only; do not pin the new sentence in a test per house rule). |
| 5.1.52 | Claude subscription compaction summarizes again (regression fix) | D | patch 2 compaction-port, patch 5 compaction-recovery, patch 3 provider-port | from changelog only: the changelog gives no file or root cause, only that a prior regression in Claude-subscription compaction is fixed; this is exactly the area the gateway's compaction-port and compaction-recovery patches rewrite. | Manual check: run a real or mocked Claude-subscription session through the gateway that forces a compaction (long input), and confirm a summary is produced instead of a silent/empty compaction; check for an existing gateway test under `test/` matching `compaction` + `anthropic-subscription`. |
| 5.1.52 | With both a Claude subscription sign-in and an API key for the same vendor, new sessions without a saved default now start on the subscription | D | patch 3 provider-port (Claude subscription auth lane, credential accounts) | from changelog only: default-account-selection behavior change, same area as patch 3's "Claude subscription auth lane". | Manual check: configure both a subscription credential and an API key for the same provider in the gateway's test fixtures and confirm a brand-new session picks the account the gateway expects (subscription), not a stale default. |
| 5.1.52 | Kimi K3.1 Pro becomes the default Kimi model in built-in chains and the Daily/Normal profile | D | contract: model list / default model | from changelog only: this is an upstream model-catalog default change; gateway source has no `kimi-k3` reference (grep found no match), so the gateway does not pin or override this default today. | Manual check: if the gateway exposes a Kimi-backed model profile, confirm the fallback ladder still resolves to a model the gateway's allow-list (if any) recognizes after the upgrade. |

## E entries (grouped per version, reason gateway is unaffected)

### 5.1.53

- Intro bundle note (senpi 2026.10.30-1): live job-widget chart, clearer error messages, MCP OAuth grant scoping, Linux ext4/xfs path-alias handling — TUI/MCP-OAuth/path-alias heuristics the gateway's RPC-only integration does not exercise.
- Live job widgets use the `quick` category model and settle when a background task ends — a TUI rendering feature; the gateway does not render job widgets.
- Desktop memory sync setup/device approval over RPC (per-connection scoping) — desktop account/memory-sync feature the gateway does not implement (see C row above for the RPC-connection angle only).
- Memory change during an in-flight sync now re-syncs immediately; echoed own-device pushes no longer re-trigger — memory sync feature, unused by the gateway.
- Memory sync failure notice keeps its original "since" time through a brief offline period — memory sync UI notice, unused.
- Memory sync failure begun during a background session is now announced on return to a session — memory sync UI notice, unused.
- OpenCode agents now share OmO Native's model-specific prompt bodies — OpenCode plugin feature; the gateway runs the omo-ai engine, not OpenCode.
- Git-marketplace LazyCodex no longer reinstalls every session start — Codex/LazyCodex marketplace feature, unused.
- Internal telemetry maintenance — internal telemetry only.
- Memory tool `update_description` repairs a frontmatter-less note — CLI/TUI memory-tool feature; the gateway does not call the memory tool.
- "/home" automounter hang fix in the telemetry path check — general startup robustness fix in a telemetry helper, not a patched file or contract field; no gateway action needed.
- Six LSP tools, `workpool`, `task_cancel` move to lazy tool-search catalog — affects prompt/tool-schema size only, not an RPC contract field.
- Feedback telemetry identifiers suppressed when telemetry is disabled — feedback/telemetry feature, unused.
- Model-capabilities cache rewritten only when changed — internal perf optimization, no behavior the gateway depends on changes.
- `antigravity-gemini-3.1-pro` id-rewrite fix for `google`/`github-copilot`/`vercel` — provider-specific model-id rewrite the gateway's model set does not use.
- First-device memory sync account/root creation — memory sync feature, unused.
- Stale reflection-lock regression fixture made deterministic — release test fixture only.
- Packaged reload test cleanup for RPC supervisor child shutdown — packaging/release test only, not the gateway's own RPC usage.
- Feedback secret refusal preserves report section id via runtime RPC — feedback-tool RPC, not part of the gateway's session RPC contract.
- `task_cancel` reports `cancel_pending` until a background child's session end is confirmed — background subagent task bookkeeping inside the engine, not an RPC command the gateway issues.
- Team-core lock reclamation no longer treats a live sibling worker as dead — team-mode feature, unused by the gateway.
- Memory sync CLI account source reads credentials under a per-origin lock — memory sync feature, unused.
- Memory sync can use a desktop app's main-owned account over a private channel — desktop app feature, unused.
- "/home" telemetry no longer mistreats a real home living under `/home` — same telemetry helper as above, no contract impact.
- Memory block cache-persist test no longer races a relaunch's in-flight write — test-only fix.
- Trust retention sweep for planned engine CA importer reports a newer-schema lease instead of discarding it — explicitly "nothing uses it yet" (CA importer unused).
- `models.json` parse is deep-frozen against caller mutation — internal correctness hardening, no external behavior change.
- Git side-panel diff view fix for `GIT_GLOB_PATHSPECS`/`GIT_ICASE_PATHSPECS` — Senpi TUI side-panel feature, unused by the gateway.
- Native recovery clocks load FFI through the approved Bun shim — internal OpenCode-adapter audit detail, no behavior change.
- `frontend` detect SDK no longer forces quirks mode — `frontend` skill feature, unused by the gateway's own operation.
- Claim receipts count `bun check` as type-check evidence — internal claim-receipts tooling, unused by the gateway.
- `omo` preserves private descriptors (`SENPI_PRIVATE_FDS`) across `execve` handoff — engine self-launch descriptor plumbing; the gateway launches the engine via `--mode rpc --listen unix://`, not through this private-FD handoff path.
- Planned engine CA importer retention sweep keeps newer-schema leases — explicitly unused feature.
- Skill/MCP server declared `type: "sse"` connects over legacy HTTP+SSE — MCP server transport detail, not part of the gateway's RPC contract.
- Computer-use macOS `InputFailed` vs `BackgroundUnavailable` reporting — computer-use feature, unused by the gateway.
- macOS keychain helper signed/notarized and shipped — explicitly "nothing uses it yet".
- OpenCode reasoning adapter type refactor — OpenCode plugin internals, unused.
- Schema generator/platform-launcher test type refactor — internal typing cleanup, no behavior change.
- Repository type-check gates use pinned Bun checker — internal CI only.
- Engine trust helper shipped in compiled payload — explicitly unused.
- Computer-use macOS session stops when the user steps into the driven app — computer-use feature, unused.
- `el.type(text, { delivery })` accessibility text entry — computer-use feature, unused.
- Trust diagnostics record (`diagnostics.jsonl`) for planned CA importer — explicitly unused.
- macOS certificate fact helper for planned CA importer — explicitly unused.

### 5.1.52

- LSP session uses two processes instead of four, less memory, runs on host Bun — LSP perf optimization; no contract or patched-file change.
- Two macOS capture tests no longer flake on a loaded machine — test-only fix.
- Next.js route-segment exports no longer trip `knip` — internal lint-config fix for a web app the gateway does not ship.
- Intro bundle (senpi 2026.10.27-2): TUI no longer OOMs on very wide tool results — TUI rendering feature, unused.
- `ask_user_question` tool description gains "don't ask when told not to" sentence — prose-only addition inside patch 1's `ask-user` files; see the A row above for the full treatment (grouped here only to confirm this intro mention and the Fixed-section detail are the same change).
- Memory kibitzer redacts API keys/GitHub tokens/JWTs the same way the engine does — memory feature, unused.
- Installers and OmO Native's first-run notice describe telemetry — installer/first-run UX text, unused (gateway does not run the installer flow at runtime).
- Echo argv no longer earns a test claim receipt — internal claim-receipts tooling, unused.
- Failed facts-file park move can recover in the same process — internal queue/park feature, unused by the gateway.
- Time-boxed memory (`expires:` frontmatter) stops being injected after expiry — memory feature, unused.
- Windows reflection deadlines terminate the full process tree — Windows-only; the gateway runs on macOS.
- Desktop thread tools (`desktop_*`) become available to agents — desktop app integration, unused by the gateway's RPC mode.
- Skill MCP OAuth validates issuer metadata and preserves logins — skill MCP OAuth hardening, not part of the gateway's RPC contract.
- `frontend` skill ships a typed lint SDK (62 rules) — `frontend` skill feature, unused by the gateway itself.
- `frontend` skill craft floor (themed surfaces, spacing floor) — `frontend` skill feature, unused.
- Memory component can receive a desktop private sync channel — desktop sync feature, unused.
- First-device memory-sync genesis builder (construction primitive only) — explicitly not yet enabling first-device activation.
- Computer-use error codes `UserIntervened`/`AxUnconfirmed`/`SpaceUnsupported`/`SpaceMoveDenied` — computer-use feature, unused.
- `omo.json` `model_pad.labels` — explicitly "the engine does not read it".
- Retention sweep for planned CA importer (16 most-recent generations) — explicitly unused.
- macOS computer-use intervention watch (own key/click tracking) — computer-use feature, unused.
- Windows certificate fact helper for planned CA importer — Windows-only and explicitly unused.
- UTF-16 text-range locator for desktop element text selection — explicitly "nothing uses it yet", computer-use feature.
- Removed `omo-opencode` re-export modules (claude-code-agent-loader, config-skills-reader, migration/git-worktree helpers, team-mode registry helpers) — OpenCode package internals, unused by the gateway (omo-ai engine, not OpenCode).
- Documentation updates (two entries) — docs only.
- `checkExtensionCurrent` accepts a precomputed reproduction root for tests — test-infra refactor of the extension-freshness checker; the changelog itself states the `--check` command's real behavior and verdicts are unchanged, so no gateway-facing contract change.
- Internal telemetry cleanup — telemetry only.
- Computer-use `AxUnconfirmed` vs `AxFailed` reporting — computer-use feature, unused.
- Memory file list projection grouping/defaults — see the A row above (same `omo.js` area as patch 9); grouped here to confirm this entry is covered, not missed.
- Daily activity event reports terminal app from a fixed name list — telemetry event detail, unused.
- LSP TS server picks host Bun over `node` — perf/internal, no contract change.
- LSP TS session skips syntax-only `tsserver`/`typingsInstaller` — perf/internal, no contract change.
- Windows process-tree cleanup reaches surviving children — Windows-only.
- Browser attaches reuse one Chrome connection (omowright bump) — browser-automation skill feature, not the engine RPC contract the gateway integrates with.
- `lsp-daemon` tests no longer use a fixed 10s clock — test-only fix.
- `SessionEnd` cleanup launcher TMPDIR handling hardened — release hook script, internal.
- First-party source scans use POSIX ERE instead of `git grep -P` — internal CI tooling.
- Shared test preload teardown stops only its own task hosts — test-infra fix.
- `tmux-core` runner tests no longer depend on host shell — test-only fix.
- `OMO_BUNDLED_SKILLS_DIR` is now read consistently for skill pointers/onboarding/telemetry — skill-loading env var; distinct from the "extension loading" contract item (extensions vs. skills are different subsystems), and the gateway does not set this variable.
