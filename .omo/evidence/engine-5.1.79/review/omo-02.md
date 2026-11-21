# Engine changelog review — slice omo-02

Slice: omo-02.md (source: omo-ai plugin/CHANGELOG.md, omo-ai 5.1.79 npm package).
Sections covered: first `## [5.1.76] - 2026-11-18`, last `## [5.1.74] - 2026-11-16` (3 sections: 5.1.76, 5.1.75, 5.1.74).
Entry count per class: A overlap = 2, B absorbed = 0, C contract = 0, D default/behavior = 4, E unrelated = 89 (total 95 entries read).

No B or C entries were found in this slice: nothing here fixes the same bug a zgw patch works around, and none of the 11 enumerated RPC commands/fields in the gateway contract checklist (open_session, close_session, get_state, list_sessions, set_model, set_thinking_level, compact, append_session_entry, session_status, compaction_end, extension_request, retain_on_disconnect, promptSurface "app", clientInputId/originalInput, session file format, question/permission cards, shared auth folder, model list, extension loading, git hook paths, RPC socket auth, --mode rpc --listen unix://, session-dir) changed wording or shape in this slice.

## A, B, C, D entries

| Version | Entry (short) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.76 | A JS eval cell that calls `process.exit` now reports the error and keeps its globals; bunshin-ts SDK path note (#14023) | A | patch `agent-tool-authority` touches `senpi-codemode/src/tool/eval-tool.ts` and `senpi/core/cursor-exec-bridge.js` (same manifest files, host/omo-check/patches/omo-5.1.51-agent-tool-authority.patch lines ~419-435); gateway's own `src/agent/tool-delivery.ts` relies on the engine's eval tool behavior | confirmed in code: eval-tool.ts is one of the 91 manifest-bound files the agent-tool-authority patch edits, so this upstream change lands inside a patched file and the 5.1.79 merge must be checked for conflicts there | manual check: diff 5.1.79's `senpi-codemode/src/tool/eval-tool.ts` process.exit handling against the zgw `agent-tool-authority` patch hunk; run `host/omo-check/check.ts` against 5.1.79 to see if this file still applies cleanly |
| 5.1.76 | Sessions no longer have `thread_bind`, `thread_unbind`, `thread_rebind`, `thread_bindings` tools; the always-on OmO device-gateway now binds a chat thread to a session automatically (#13942) | A | gateway file `src/agent/tool-catalog.ts` line 40 lists exactly `"thread_bind", "thread_unbind", "thread_rebind", "thread_bindings"` as grantable agent tool names | confirmed in code: grep shows zigmini-gateway's own tool catalog still names these four tools; if 5.1.79 truly removes them from the session's tool list, any grant/permission flow that still offers them to the agent will dispatch to a tool that no longer exists | manual check: after pinning 5.1.79, open a session, call `zgw.agent_tool_policy` granting `thread_bind`, then have the agent attempt to call it; expect either a clean "unknown tool" refusal or update `tool-catalog.ts` to drop the four names |
| 5.1.76 | `thread_rename` and `thread_close` take this session when `thread` is omitted or `self` (#14024) | D | gateway file `src/agent/tool-catalog.ts` line 39 lists `thread_rename` as a grantable tool | from changelog only — the entry describes a tool-level default-argument behavior change for `thread_rename`, which is an agent-exposed tool in the gateway's catalog, but the gateway does not call `thread_rename` itself, so nothing in gateway code needs editing; only the agent-visible behavior differs | manual check: grant `thread_rename` to a session and call it with no `thread` argument on 5.1.79; expect it to rename the calling session instead of erroring |
| 5.1.76 | When a session's report/outbox/answer call is refused, the next-step hint now points at `thread_report` and "the chat binding the gateway keeps for it" instead of telling the agent to run `omo thread bindings` in a shell (#13972) | D | gateway file `src/agent/tool-catalog.ts` line 40 lists `thread_report` as a grantable tool; the changelog text itself uses the word "gateway" for OmO's own built-in binding feature (not zigmini-gateway), but the hint text an agent sees when `thread_report` is refused will change | confirmed in code: `thread_report` is one of the tools zigmini-gateway grants (tool-catalog.ts), so this hint-text change is visible to agents running under zigmini-gateway; no gateway code change is required because the gateway does not parse this hint string | manual check: deny `thread_report` for a session via `zgw.agent_tool_policy`, have the agent call it, and read the refusal's next-step text on 5.1.79 vs 5.1.51 |
| 5.1.76 | "OmO now runs on senpi 2026.11.15-4 (from 2026.11.15-2)" (#14077) | D | compat.json's `senpi` pin field | from changelog only — this is a point-release bump inside the 5.1.76 release itself (not the 5.1.79 target senpi 2026.11.18-3), included only because it shows the senpi version was already moving during this slice's window | manual check: compare `src/engine/compat.json`'s recorded senpi pin after the 5.1.79 upgrade against the expected `2026.11.18-3` from the shared context doc |
| 5.1.74 | `thread_interrupt` also stops the background jobs an interrupted turn started, and now returns `background: { status, stopped, failed }` (or `not_supported` on an older engine) (#13444) | D | gateway file `src/agent/tool-catalog.ts` line 39 lists `thread_interrupt` as a grantable tool | confirmed in code: `thread_interrupt` is in zigmini-gateway's own tool catalog, so an agent granted this tool on 5.1.79 gets a richer result shape (`background` field) than on 5.1.51; this is an additive/behavior change, not a breaking one, since callers that ignore the new field are unaffected | manual check: grant `thread_interrupt`, start a background bash job in a turn, interrupt the turn, and confirm the result on 5.1.79 includes `background.status` |

## E entries (unrelated), grouped per version

### 5.1.76 — 2026-11-18

- Remote enabled after `omo login` on Windows, background `omo remote enable`/`bootstrap` (#13883): Windows-only remote-device bootstrap flow; gateway never calls `omo remote`.
- Desktop app sign-out makes memory sync go idle (#13639): OmO desktop app's own cloud memory sync, a feature the gateway does not use.
- Team-mode messaging test fix on busy host (#13262): test-only, explicitly "no behavior change".
- DAG lock wait raised from 1s to 30s (#14129): the DAG-runner feature is unrelated to the gateway's RPC session protocol.
- `thread_create` resolves a device by display name/id/prefix (#14124): multi-device `thread_*` addressing, not a tool zigmini-gateway calls itself (only grants to the agent, and name resolution logic doesn't touch gateway code).
- `omo remote` CLI test gets a stub operator endpoint (#14114): test-only.
- RPC child process-tree termination bounded on Windows (#14106): Windows-only fix; gateway runs on macOS.
- macOS keychain helper deletes the exact item it created (#14102): fixes `omo login`/`omo account forget` keychain storage for the OmO cloud account, separate from the shared `~/.omo/agent` provider-credential files the gateway's provider-port patch touches.
- Memory-sync wake test counts only its own timers on Windows CI (#14100): test-only.
- Remote session test files close device-service connections after each test (#14085): test-only.
- Device identity dedup after sign-in refresh (#14081): OmO cloud account/device naming, not engine RPC.
- `omo remote` session commands close their connection state (#14078): remote-device feature.
- Device service pinned to 0.1.40, fixes large-history deadlock (#14057): the separate OmO device service binary used by `omo remote`/thread tools, not the engine process the gateway spawns.
- `createThreadSdk()` throws a named TypeError for missing options (#14067, first bullet): the thread SDK used by `omo thread`/remote tooling, not the gateway's own RPC client.
- Thread tools time-box remote calls to 120s/30s (#14041): cross-device thread addressing, unrelated to gateway's direct RPC session calls.
- `thread_create({ thread: <id> })` reopens an exited local thread (#14063, 1st): local multi-thread addressing by durable id, a feature layered above the RPC the gateway uses directly.
- `not_found` no longer calls a durable thread id a `sessionId` (#14063, 2nd): error-message wording for the thread tool layer.
- `thread_create` with neither `prompt` nor `name`/`alias` is refused (#14063, 3rd): validation in the thread tool, not the RPC `open_session` the gateway calls.
- Thread tools' skill docs now point at the eval form, not a direct call (#14038): skill/documentation text for agents, no RPC or file overlap.
- `omo login/logout/whoami/account` lock-holder errors (#14030, 1st): OmO cloud sign-in lock, unrelated to engine RPC.
- macOS keychain helper lifecycle bounded to 10 minutes (#14030, 2nd): same OmO account keychain area.
- `omo logout` names the keychain item owned by another program (#14030, 3rd): same area.
- Internal source-check fixes on `dev` (formatting, dead export, bundle rebuild, goldens) (#14026): maintainer-only housekeeping.
- `omo account show` `refreshState: "expired"` semantics (#14021, 1st): OmO cloud account refresh state, not provider credentials.
- Keychain item pinned by path hash instead of random name (#14021, 2nd): same OmO account keychain area.
- Windows device-service install applies exact directory DACL (#14020): Windows-only.
- Linux group-writable umask agent-folder permission fix (#14005): Linux-only; gateway runs on macOS.
- `omo remote`'s local-only verbs reach the network only through the local API (#13971): remote-device module internals.
- TypeScript source-parser restarts after a crash (#13963): internal source-audit tooling.
- Session-not-found vs device-unavailable wording after engine closes (#13957): multi-device thread addressing error text, not the gateway's own `get_state`/session handling.
- `thread_list` docs clarify `aliases_unavailable: not_asked` on Free plan (#13950): documentation wording for a multi-device feature.
- Remote-module test now checks its own 10s limit (#13947): test-only.
- `thread_list` reports `aliases_unavailable` reasons (#13934): multi-device alias feature, not used by the gateway's own session listing.
- Memory-sync keychain empty-read retry (#13922): OmO cloud memory sync.
- Thread creation with first message reports delivery failure separately; `omo remote` usage-error wording (#13825): multi-device thread creation and CLI text.
- Remote module can open a session when the device list omits this device (#13787): "nothing calls these yet" per the entry itself; dead code for now.
- `omo remote status/devices/sessions/...` report the real failure reason and specific exit codes (#13775): `omo remote` CLI only.
- Memory-sync cycle failures report a specific reason/cause (#13655): OmO cloud memory sync error reporting.
- Launcher passes `SIGUSR2` through to a re-started engine runtime instead of exiting (#13652): grep of `src/` and `host/` finds no `SIGUSR2` handling in the gateway; this is internal to omo's own CLI launcher wrapper, which the gateway does not use (the gateway spawns the engine directly with `--mode rpc --listen unix://`).
- omob dev builds refuse to replace an out-of-cache senpi copy (#13628): build tooling for omo's own dev builds.
- "fleet" skill-hint false-positive tuning (#13467): agent skill-pointer wording, not engine RPC.
- Thread SDK runtime no longer exports unused `SDK_VERSION` (#14088): thread SDK internal export, nothing reads it per the entry.
- ulw-plan/ulw-loop dependency-matrix and no-backoff-doubling changes (#14083): planning-skill behavior, unrelated to the engine.
- Thread field renamed to `thread` everywhere in thread-tool results (#14056): reshapes the `thread_*` tool result objects (a different surface from the gateway's own RPC session fields); the gateway does not parse these tool results.
- `thread_read` of another device pages instead of downloading the whole transcript (#14053): multi-device read optimization.
- `thread_read` with `wait_ms` now also works for local threads (#14061): thread-tool wait semantics, not the gateway's own RPC waits.
- Remote test's idle-attach-detach counting helper unified (#14075): test-only.
- `omo login` registers the computer under its machine name (#14046): OmO cloud account naming.
- Code comment clarified in `remote-session-verbs.ts` (#13875): comment-only, explicitly "no behavior change".
- Thread tools read device-online status through one remote-module round trip (#13758): internal remote-module refactor.
- Remote module can open/message/read/interrupt/close a session on any device (#13756): "nothing calls these yet" per the entry.
- Remote module can attach to, follow and wait on a session on any device (#13753): same, unused so far.
- `omo remote status/devices/sessions/...` run on one shared client (#13746): `omo remote` CLI refactor.
- `omo account devices` list/revoke (#14080): OmO cloud account device management.
- Thread tools resolve an 8+ character unique prefix of a thread id (#14067, 2nd): thread-tool addressing convenience.
- `omo login` offers to replace an existing device registration (#14055): OmO cloud account sign-in flow.
- Remote module supports a local attach via `localAttach` (#13868): "the omo remote CLI wires it in a later change" per the entry; unused so far.
- Computer use v3 observation model (stable element refs, diffing) (#13368): desktop computer-control feature; zigmini-gateway is a chat/session gateway and does not drive computer-use.

### 5.1.75 — 2026-11-16

- `omo remote devices` shows this device offline correctly; unknown `--device` name reported (#13916): `omo remote` CLI only.
- Memory-sync test teardown stops the engine before removing files (#13887): test-only.
- First memory-sync cycle after sign-in retries one empty keychain read (#13879): OmO cloud memory sync.
- Computer-use prelude generation runs through `bun fmt` (#13855): desktop computer-use build tooling.
- Memory-sync capture of incoming files no longer rescans every known file (#13862): OmO cloud memory sync performance, a different subsystem from the gateway's memory-receipts patch (which touches `omo-ai/plugin/extensions/omo.js`, a memory *estimate* feature, not cloud sync).

### 5.1.74 — 2026-11-16

- Secret-input/grant-approval UI dismissed on terminal reconnect after `omo remote attach` (#13773): this is the `omo remote attach` terminal UI reconnect path, not the gateway's own RPC permission/question-card flow (the gateway talks to the engine over its own RPC socket, never through `omo remote attach`).
- Computer-use preflight test cleanup on Windows (#13299): Windows-only QA tooling for computer use.
- EQ.omo golden-recording driver resolves symlinked temp dirs on macOS (#13865): QA/eval tooling for engine evaluation recordings, not the gateway runtime.
- CI desktop-bench summary prints real thresholds instead of `undefined` (#13838): CI reporting tooling.
- `omo remote bootstrap` installs device service 0.1.39 (#13803, 1st): remote-device service version pin.
- Wake toward an old device service names the version/minimum/fix (#13803, 2nd): remote-device wake error text.
- `omo remote devices` lists this device first, `--device` on unknown device fails loudly (#13458): `omo remote` CLI.
- Computer-use v3 source guard also catches grouped `use std::{...}` imports with a leading comment (#13363): computer-use safety-lint tooling, Rust crate internals.
- Desktop engine retries a connection reset only on Unix sockets, never Windows named pipes (#12744, 1st): desktop-app engine client transport, Windows-specific half.
- `thread_read` wait limit made internal to the thread schema (#13864): thread-tool internal constant, "no behavior change" per the entry.
- Windows backend doc for posted-key routing under held Alt (#13824): documentation only, Windows backend.
- X11 input client-process reader module doc (#13820): documentation only, Linux/X11 backend.
- TUI `/remote enable/disable/control` answer in a sentence instead of raw JSON (#13796): terminal UI text for the `omo` TUI, which the gateway does not render.
- Remote module's public types decoupled from internal modules (#13782): internal module-boundary cleanup.
- Remote module gains per-caller client factories (#13750): internal remote-module build-out, unused so far.
- Remote module declares the full operation set a surface needs (#13747): same, unused so far.
- Remote-access module (typed results, codes, deadlines, clock seam) (#13498): same, unused so far.
- Device-service client takes an injectable clock for its waits (#13473): remote-device-service client internals.
- Computer-use v3 Windows interaction lock via OS file lock (#13367, 1st): Windows computer-use backend.
- Windows live-tier ledger job fails on an unexplained verdict change (#13274): Windows computer-use CI ledger.
- Computer-use v3 side-effect funnel (gate, audit, pre-input marker) (#13367, 2nd): computer-use safety plumbing, "existing desktop engine is untouched" per the entry.
- Computer-use v3 safety crate (gate order, stop latch, protected tables) (#13353): same, computer-use only.
- Computer-use v3 walking skeleton (fake backend, NDJSON RPC) (#13352): same, computer-use only, and its own "NDJSON JSON-RPC" has no relation to the gateway's RPC protocol.
- SP-R relay-pipe probe and ledger (#13166): computer-use relay research spike, probe-only.
- SP-W Wayland probe and ledger (#13163): computer-use research spike, probe-only.
- Desktop engine: several clients attach to one shared `--serve` daemon session (#12744, 2nd): desktop-app engine daemon sharing, a different process model from the gateway's own RPC session-per-connection use.

Known issue noted in 5.1.74 ("`bun fmt` still flags the generated desktop prelude") is a formatting-only caveat on omo's own build, not a changelog entry to classify; it does not affect the gateway.
