# Engine changelog review: omo-01

Slice: `omo-ai 5.1.79` npm package `plugin/CHANGELOG.md`, sections `## [5.1.79] - 2026-11-19` through `## [5.1.77] - 2026-11-18` (first: `## [5.1.79] - 2026-11-19`, last: `## [5.1.77] - 2026-11-18`).

Entry counts per class:

| Class | Count |
|---|---|
| A overlap | 0 |
| B absorbed | 0 |
| C contract | 1 |
| D default | 3 |
| E unrelated | 50 |

Note on method: the gateway drives the engine only through its own RPC wire protocol in `--mode rpc` (`open_session`, `close_session`, `get_state`, `list_sessions`, `set_model`, `set_thinking_level`, `compact`, `append_session_entry`, `session_status`, `compaction_end`, `extension_request`, `zgw.agent_tool_policy`, `retain_on_disconnect`, `promptSurface`, `clientInputId`/`originalInput`, `socket_auth`). I grepped `~/Developer/zigmini-gateway-wt/engine-5179-383c012a/src` and `host` for every RPC name, field and tool name this slice mentions (`thread_list`, `thread_send`, `thread_create`, `thread_close`, `thread_archive`, `thread_bind`/`unbind`/`rebind`, `omo.modelRouting.resolve`, `setThinkingLevel` (device-relay form), `omo remote *`, `omo sync *`, `omo account store`, category model names such as `ultrabrain`). None of the `thread_*` multi-device tool names, `omo remote`, `omo sync`, or category/model-override strings appear anywhere in gateway `src/` or `host/`; the gateway's own contract terms (`clientInputId`, `retain_on_disconnect`, `promptSurface`, `compaction_end`, `zgw.agent_tool_policy`) do appear, but no entry in this slice touches those names or the files any of the 13 zgw patches list. That is why this slice has 0 A/B entries: almost the entire slice is the omo multi-device thread-tool layer, memory sync, remote wake/cold-wake, and TUI/CLI display, none of which the gateway calls.

## A / B / C / D entries

| Version | Entry (short) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.78 | Hephaestus role folded into the model-core prompt for GPT-6.2 models only (system prompt 9,211 -> 4,300 tokens); other models unchanged | D | none (prompt assembly is internal to the engine; gateway does not build or override prompts) | from changelog only - no gateway file builds this prompt, so nothing to confirm in gateway code; the token/behavior shift is real for any session the gateway opens with a gpt-6.2 model | Manual: open a session with a `gpt-6.2-*` model through the gateway and read the first system message / token count in the transcript; compare against a `gpt-6` session. No existing test under `test/` targets engine prompt content. |
| 5.1.78 | A newer "gateway store" schema belonging to an extension is no longer misreported as the engine's own schema with that extension's migration counts | C | contract: thread/session store schema (context.md FACT: 5.1.79 gateway-store-worker schema 14 vs 5.1.51 schema 10; gateway's `src/store.ts` and `host/omo-check/patches/README.md` discuss the shared store) | confirmed in code - context.md already measured the schema-14-vs-10 fact for this exact upgrade, and `src/store.ts` / `host/omo-check/patches/README.md` show the gateway cares about this store's schema number; this entry is a bugfix in how a schema number is attributed, not a new field the gateway must adopt | Manual: `omo-check` smoke run against 5.1.79 (`host/omo-check/`) already exercises store open/migration; no behavior change required in gateway code, just confirm the smoke still reports schema 14 cleanly. |
| 5.1.77 | GPT lanes (`ultrabrain`, `deep-high`, `deep-low`, `unspecified-low`), the plan reviewer and both Obsessive profiles now default to GPT-6.2 Astra/Sol ahead of GPT-6/6.1 | D | none found - grepped gateway `src/` for `ultrabrain` and category-override config; no match, so the gateway does not pin its own category models and inherits this senpi default | from changelog only | Manual: after pinning to 5.1.79, spawn a `task` with `category: "ultrabrain"` (or any of the named lanes) through the gateway and confirm which model id actually ran (e.g. via the session's model field in `get_state` or the transcript), expecting a `gpt-6.2-*` id where the provider/engine supports it. |
| 5.1.77 | OmO now runs on senpi `2026.11.18` (up from `2026.11.15-4`), carrying the GPT-6.2 catalog rows and `gpt-6.2` prompt preset | D | same senpi dependency the `chatgpt-terra` patch (#8) and `provider-port` patch (#3) touch, though this bump itself changes no file the 13 patches list | from changelog only - this is the dependency-version line behind the GPT-6.2 rollout that is the whole purpose of this 5.1.51 -> 5.1.79 upgrade (per context.md) | Manual: confirm the 5.1.79 `node_modules/@code-yeongyu/senpi/package.json` version string, already readable at `$TMPDIR/zgw-engine-383c012a/omo/5.1.79/node_modules`; no gateway test needed since the gateway does not pin senpi itself. |

## E entries (unrelated), grouped per version

### 5.1.79 - 2026-11-19 (6 entries, all E)

- `/remote close` TUI now follows `thread_close`'s close contract with `--force` and listed unread messages - the gateway never calls `omo remote` or `thread_close`.
- Thread tools answer typed refusals (`route_unlisted`, `not_live`, `not_resumable`, `host_unavailable`) for a session parked on another device - multi-device thread-tool layer the gateway does not use.
- Cold-wake session host unit/plist now written 0644 regardless of umask - cold-wake remote-wake install path; the gateway does not install or rely on cold-wake units.
- An existing 0600 cold-wake unit/plist is repaired to 0644 on the next install/refresh - same cold-wake install path, unused by the gateway.
- `thread_close` now refuses a busy thread with unread messages unless `force: true`, and reports `dropped_deliveries` - thread-tool/device-sync close semantics, not the gateway's own `close_session` RPC.
- Added `omo.modelRouting.resolve` extension request so the desktop can ask which model a category/agent would run - a new read-only desktop extension request; grepped, the gateway never calls `extension_request` with this method name.

### 5.1.78 - 2026-11-18 (31 entries, all E except the 2 listed above)

- Tests now pin which ended sessions a fuzzy handoff compares; explicitly "no behaviour change" - internal test hardening of a feature the gateway does not call.
- Thread endpoint enumeration is shared/cached per agent dir instead of per session - thread-tool infra performance change, unused subsystem.
- Thread-tool recovery hints now also give the eval-cell form - CLI/tool description text, cosmetic.
- A thread-tool call on a multi-device account now reads the account's session list once instead of up to three times - thread-tool/device-sync performance change.
- `thread_list` rows carry `state` (`running`/`idle`/`inactive`/`archived`) instead of a live/alive flag; archived threads hidden by default - thread-tool listing shape, not the gateway's own `session_status`.
- `omo remote` now accepts a device by its printed name, not just id - CLI convenience for a feature the gateway does not drive.
- Thread control port's `setThinkingLevel` drops an unused `scope` argument, explicitly "no behavior change" - this is the device-relay control port, a different code path from the engine's own `set_thinking_level` RPC and the `thinking-scope` patch's state.json memory; gateway grep for this exact relay call found nothing in gateway source.
- Creating a thread on another device now takes 2 round trips instead of 4 - thread-tool/device-sync performance, unused subsystem.
- An omo session now reaches this device's device service over one connection instead of two - device-sync transport detail, unused subsystem.
- `omo remote send --timeout` now answers a typed timeout/session_ended result instead of hanging - `omo remote` CLI, not used by the gateway.
- `thread_create` reopening a closed thread on another device no longer fails `EISDIR` - thread-tool/device-sync bugfix, unused subsystem.
- `thread_send` to a non-running thread on another device answers immediately instead of waiting ~60s - same, unused subsystem.
- `thread_send`/`thread_read`/`thread_create` toward another device now share one 50s budget; adds `delivered_unconfirmed` - same, unused subsystem.
- `thread_create` now opens a thread only on the target device's own primary engine endpoint - same, unused subsystem.
- `thread_send` answers retryable `host_unavailable` instead of `not_found` when a peer device missed a listing round (#14174) - same, unused subsystem.
- A thread created on another device, when it cannot be named because this device is signed out, now names this device's own sign-in in the warning - same, unused subsystem.
- `thread_create` with an alias held on another device no longer opens a wrong copy on a third device - same, unused subsystem.
- The remote wake's engine-version minimum now also holds back compiled/dev builds and ignores prerelease tags - cold-wake/remote-wake feature, unused.
- A reply's route is now decided from one read of this device's id; a late endpoint listing no longer overwrites a newer terminal kind - device-sync routing detail, unused subsystem.
- Windows: a memory sync and memory write race on first creation no longer fails on a held lock - Windows-only, and a memory-sync feature the gateway does not run.
- Memory sync: a corrupt/unreadable newest retired trust pin is reported as a skipped check (`PIN_UNREADABLE`) instead of silently comparing an older pin - memory-sync feature, unused.
- Memory sync: recovery-phrase creation now checks the service's own support for phrase keys before creating one - memory-sync feature, unused.
- Memory sync requests now declare the client contract version and recovery-phrase capability, fixing "client update required" refusals - memory-sync feature, unused.
- Memory sync retries a failed first start on the existing backoff instead of stopping for good - memory-sync feature, unused.
- Memory sync: a joined device with sync on now receives the account's memory without writing anything first - memory-sync feature, unused.
- `thread_archive { thread, archived? }` added - thread-tool feature, unused.
- Thread SDK (`createThreadSdk` in `runtime/thread-sdk/sdk.js`) added for scripts to create/interrupt/close/rename/re-model threads - thread-tool scripting surface, unused.
- `thread_list` rows now carry `activity` (`idle`/`running`/`awaiting_approval`/`queued`/`errored`) and `error_code`/`turn_id` - thread-tool listing shape, unused.
- Memory sync can now be turned off per device via `omo sync disable`/`enable` - memory-sync feature, unused.
- Memory sync status reports `appliedWhileOffline` count - memory-sync feature, unused.
- `omo sync enable`/`recover` can take a recovery phrase on the controlling terminal - memory-sync CLI feature, unused.

### 5.1.77 - 2026-11-18 (16 entries, all E)

- Windows: a busy sign-in lock now names the holding process (`tasklist` pid/image) and gives a `taskkill` fix - Windows-only CLI sign-in UX, unrelated to the gateway's RPC session.
- Thread tool rows in the TUI now render as a status line instead of a JSON dump; "what the model receives is unchanged" - TUI display only.
- `thread_send` to a busy thread queued elsewhere now answers `queued` with `delivery_id`/`effective_mode` instead of `idempotency_uncertain` - thread-tool/device-sync bugfix, unused subsystem.
- A reply to a peer on another device with no device attestation is now looked up account-wide instead of answering `not_found` - same, unused subsystem.
- `thread_create` with a `prompt` now gives the new thread that prompt as its own first user message instead of a relayed peer message - thread-tool creation semantics, unused subsystem.
- `omo -p` now exits after a run calls a thread tool, because the device-service connection a thread tool opened is now closed with the session - fix for `omo -p` print-mode combined with thread tools, a combination the gateway does not use (gateway drives `--mode rpc`, not `omo -p`, and does not call thread tools).
- Thread-tool descriptions now name both the direct tool and its eval-cell form - cosmetic tool-description text, unused subsystem.
- `thread_list` no longer reports an offline/non-answering device's sessions as live; empty-title threads show their folder name - thread-tool listing cosmetics, unused subsystem.
- `thread_read`/control tools now answer `not_resumable`/`not_live` instead of `not_found` for a session another device holds but does not run - thread-tool refusal-code cleanup, unused subsystem.
- After a sign-in refresh, short `omo account` commands no longer stay blocked up to 30s on device binding - CLI account command timing, unrelated to the gateway's own session RPC.
- A thread-tool call that stays on this device now asks for approval once per eval cell instead of once per call - this is the permission flow for the `thread_*` tools specifically, not the gateway's own `permission-system`/`rpc-port` approval path used for `ask-user`/`nativePermission`; the gateway never invokes `thread_*` tools so this approval path is never exercised.
- `thread_create` on this device no longer leaves a prompt-less thread when the connection drops after creation; a retry under the same `idempotency_key` is now idempotent - thread-tool creation bugfix, unused subsystem.
- Linux: a locked Secret Service that can auto-unlock no longer blocks sign-in - Linux-only credential-store detail; the gateway runs on macOS.
- Cold wake: the session host service no longer restarts itself every 30s; starts once at login/bootstrap/wake instead - remote-wake/cold-wake feature, unused subsystem.
- Removed `thread_bind`/`thread_unbind`/`thread_rebind`/`thread_bindings` tools (now a plain unknown-tool answer) - removal of thread-tool chat-binding tools the gateway never called.
- `omo account store enable` adds an alternate macOS keychain-backed credential store, opt-in, CLI-only - credential storage choice for the `omo` CLI's own sign-in, not something the gateway's RPC session touches.

## Verification

- Report file written at `~/Developer/zigmini-gateway-wt/engine-5179-383c012a/.omo/evidence/engine-5.1.79/review/omo-01.md`.
- Table has 6 columns: Version, Entry, Class, zgw patch or gateway file, Risk, How to check.
- Every slice section header is covered: `## [5.1.79] - 2026-11-19`, `## [5.1.78] - 2026-11-18`, `## [5.1.77] - 2026-11-18` all appear as E-group headers above, and 5.1.78/5.1.77 also appear as table rows.
