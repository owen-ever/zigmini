# omo-07 changelog slice classification

Slice: `plugin/CHANGELOG.md` from omo-ai 5.1.79, sections `## [5.1.63] - 2026-11-07` through `## [5.1.60] - 2026-11-03` (first section: 5.1.63; last section: 5.1.60; 4 version sections total).

Entry counts per class: A overlap = 4, B absorbed = 0, C contract = 1, D default = 1, E unrelated = 36 (grouped below).

## A / B / C / D entries

| Version | Entry (short) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.62 | Claude subscription account whose Claude CLI login is signed out shows "needs /login anthropic-subscription" instead of being re-checked every 15 minutes | A | provider-port (`anthropic-subscription/auth-lane.js`, `failover.js`) | confirmed in code: 5.1.79 `auth-lane.js`/`failover.js` carry a `recheckedAccounts` set that the patch's auth-lane logic also manipulates | Manual check: sign out the Claude CLI under a connected Anthropic Subscription account, start a gateway session, confirm the engine reports a login-needed state without a 15-minute retry loop in the log |
| 5.1.61 | Anthropic Subscription no longer refuses a working Claude login as blocked when an older omo process is still running or Claude Code can't read its login behind a locked keychain | A | provider-port (`anthropic-subscription/auth-lane.js`, `refusal.js`) | from changelog only (not independently re-confirmed beyond the 5.1.62 auth-lane check above; same file family) | Manual check: run two omo engine processes against the same Claude Code login while the keychain is locked, confirm the second process does not report the account blocked |
| 5.1.61 | A usage limit with an ISO reset time blocks that account until the reset instead of retrying every minute | A | provider-port / provider-failover (`anthropic-subscription/affinity.js`, `errors.js`, `failover.js`) | confirmed in code: 5.1.79 `affinity.js` builds a "usage limit ... until `<time>`" message, matching an ISO-reset-based block rather than a fixed retry interval | Manual check or existing test: exercise an Anthropic Subscription account hitting a model usage limit and confirm the account is skipped until the reported reset time, not retried every minute |
| 5.1.61 | Engine socket adds opt-in compact message updates (`compact_message_updates_v1`) with `event_resync` recovery, off unless `SENPI_ENGINE_SOCKET_COMPACT_UPDATES=1` | C | rpc-port (`senpi/modes/rpc/*`); new files `compact-negotiation.js`/`host-capabilities.js` not in the current 13-patch file list | confirmed in code: 5.1.79 ships `modes/rpc/compact-negotiation.js` and `host-capabilities.js` with the `compact_message_updates_v1`/`event_resync` capability strings | Manual check: open an RPC session without setting the env var and confirm `engine.hello`/connection handshake is unchanged; the gateway does not need to set `SENPI_ENGINE_SOCKET_COMPACT_UPDATES=1`, so no gateway-side action is required unless this capability is later adopted |
| 5.1.60 | Built-in reasoning defaults reverted to pre-5.1.59 values: daily mode runs Claude Opus 5.5 at medium effort again; every other rung raised to high in 5.1.59 returns to medium or xhigh | D | none of the 13 zgw patches touch this file; gateway contract item "model list" / default reasoning settings | from changelog only | Manual check: inspect the gateway's own `set_thinking_level` / default-model config against the 5.1.79 built-in defaults and confirm the gateway does not hardcode the 5.1.59 "high" values anywhere (grep gateway `src/` and `host/` for a hardcoded reasoning-effort default) |

## E entries (unrelated), grouped per version

### 5.1.63
- macOS keychain helper lookup paths/tests fixed for Windows CI — Windows CI plumbing for the macOS keychain helper; gateway runs its own engine processes and does not depend on this CI path.
- First device listing no longer waits ~10s for a signed-out device — multi-device "bunshin" device listing feature the gateway does not use.
- Vendored bunshin SDK imports its own pinned typebox — internal dependency isolation fix, explicitly no user-visible change.
- Thread ops on another device spend fewer relay round trips (set_model/get_state mentioned, but in the cross-device thread-tools relay path) — gateway talks to one local engine process directly over RPC, not the CLI's cross-device thread-tools relay.
- Starting omo no longer restarts a device service that is only slow to answer — device-service startup robustness, unrelated to the gateway's own process lifecycle.
- Message sent to a thread on another device confirmed via get_state instead of idempotency_uncertain — same cross-device thread-tools relay path, not the gateway's direct RPC session.
- Closing a thread on another device answers closed instead of uncertain — same cross-device relay path.
- A thread created on another device is named correctly — same cross-device relay path.
- knip ignores a closed-device-login test fixture — internal test tooling only.
- Delegated child with no connected provider in its model chain now fails with a named-model error message — subagent/task model-chain error text, a CLI/TUI concern, not an RPC contract field the gateway reads.
- trust-stage TLS probe test reports "timeout" instead of false — internal test-only change.
- Skills audit fixes to `rg -iE` examples and a retired category name in shipped skill text — skill prose, not engine code.
- `refactor-squad` member prompts reverted to `team_send_message`/`team_task_update` — skill prose for a team-mode feature the gateway does not use.
- Second skills-audit pass fixes 24 more text/skill disagreements — skill prose only.
- Shipped skills de-duplicated/corrected across many skill files (#12528) — skill prose and CLI-only categories/agents, not engine RPC behavior.
- Computer-use split-session audit directory and capture sizing fix — computer-use feature, not used by the gateway's RPC session management.
- omo-senpi sessions on macOS stop over-watching HOME for config files — session filesystem-watch performance fix, no file in the 13-patch list.
- `omo remote attach` forwards every engine command to a remote session — CLI remote-attach feature; the gateway connects directly over its own RPC socket, not through remote attach.
- Desktop memory sync uses the desktop's own account — desktop app feature, not used by the gateway.
- Desktop memory sync attaches on Windows — desktop app / Windows-only feature.
- macOS sign-in gets a signed keychain-helper client — macOS desktop sign-in UX, unrelated to gateway auth files.
- Session locks can be handed to a child process for one call (`withLock`/`handOver`) — used by the macOS keychain helper only.
- macOS sign-in stops repeatedly asking for keychain access — macOS desktop sign-in UX.
- `omo doctor` checks the macOS keychain helper — CLI diagnostic command, not a gateway-used contract.
- `thread_send`/`thread_handoff` to another device skip an extra state read — cross-device thread-tools relay path.
- `visualize`/`data-scientist`/`frontend` skills teach inline HTML charts — skill prose only.
- Internal: memory-component launch classification shares one function — explicitly no behavior change.
- Internal: a test guards that shared launch-classification module imports nothing — explicitly no behavior change.
- Thread create/fork endpoint-lookup timeout now reported refused instead of uncertain — cross-device thread-tools relay path.
- `omo login --device`/`--no-browser` can sign in while OmO accounts are closed — CLI device-code login UX, not the shared auth-file format the gateway reads.
- A published omo build can't ship an all-zero device-service release key — build-time release-signing guard, not gateway runtime.
- A memory-sync key naming a FIFO path no longer hangs the sync cycle — desktop/device memory-sync feature.
- memory-core exec-timeout diagnostics test asserts by contract instead of requiring an exact process table — internal test fix.
- Onboarding context no longer embeds an absolute skills-root path — CLI onboarding tour text, not a gateway contract file.
- Skill named `onboarding` shadowing the built-in falls back correctly — skill-loading edge case in the CLI tour.
- Contributed skills (computer-use, x-search) yield to a same-name loaded skill — skill-loading edge case.
- `ls`/`find`/`grep`/`glob` on `~/.omo`/`~/.omo/memory` no longer refused for stray `.DS_Store`/`desktop.ini` — memory-identity filesystem guard, unrelated to the RPC contract or any of the 13 patches.
- Thread tools reach other devices via the device service — cross-device thread-tools feature.
- Thread tools gain account-wide alias/device targeting and a `thread_close` — cross-device thread-tools feature.
- Headless desktop fake backend gains more scripting hooks — computer-use test-only backend.
- Desktop engine protocol gains an opt-in action-report vocabulary (`engine.hello` features, `ActionReport`) — this is the separate computer-use desktop-engine protocol, not the `modes/rpc` session protocol the gateway's rpc-port patch touches.
- omo Native eval cells can reach other machines via the bunshin TS SDK — eval-tool/computer-use feature, not used by the gateway.

### 5.1.62
- Tool calls run on the "prepared execution pipeline" by default (same events/results/order) — internal execution-path change explicitly preserving observable behavior.
- `/resume` no longer lists the empty session you are in, and asks before taking over a session another process runs — TUI `/resume` command behavior.
- A command submitted while the TUI is still starting now runs once startup finishes — TUI startup queuing.
- A fallback to a smaller-window model reduces context instead of refusing the switch — CLI/TUI model-switch UX wording; the gateway drives `set_model` directly and does not go through this interactive fallback path.
- Retryable gateway (upstream provider) failures show one retry status line instead of the raw response body — TUI/CLI display formatting only.
- Native skills no longer point Senpi sessions at OpenCode-only agents/tools/commands — skill prose for a different harness (OpenCode), not senpi/engine code.
- `omo doctor` explains dropped OpenSSL default certificates — CLI diagnostic message, not an RPC contract field.
- Skills/prompts no longer reference nonexistent skills/files/agents; new CI check added — skill prose and CI tooling.
- omo verifies the downloaded device service against a pinned release key set — device-service build/release integrity, not gateway runtime.
- `omo doctor` reports a broken generated `omo` wrapper and warns on two installs on PATH — CLI diagnostic.
- A device whose memory-sync sign-in ends loses its sync trust pin — desktop/device memory-sync feature.
- Fedora/RHEL CA bundles with non-ASCII comment lines import correctly — engine CA/trust-store parsing for OS certificate bundles, not a file in the 13-patch list or the contract checklist.
- `omo trust ensure` reports `trust-lease-failed` instead of silently reusing a generation — CLI trust command.
- Senpi task/LSP tool descriptions get clearer text, explicitly no behavior change.
- Engine CA importer design-9.7 mutation checks run in CI — CI/test infra only.
- A Linux container matrix checks the compiled engine's CA import per distro — CI/test infra only.
- Known issue: TLS trust v1 does not yet block distrusted intermediates under an allowed root — tracked upstream TLS-trust limitation, not a gateway contract.

### 5.1.61
- Claude Opus and Fable get their full (pre-diet) system prompt back — built-in system-prompt wording, not a file any of the 13 patches touch.
- A goal waits for the first limited account to come back instead of spending turns — CLI "goal" feature.
- Shift+Enter inserts a newline in macOS Terminal.app — terminal input UX only.
- macOS computer use holds a display-awake power assertion and reports locked/asleep screens — computer-use feature, platform-specific, not used by the gateway.
- Desktop first-run "Understanding you" no longer stops with a stale scan-id error — desktop onboarding feature.
- Engine registers its agent dir with the device service even if the service's state dir appears late — device-service registration robustness.
- Other signed-in devices can see this device's sessions after the device service (re)starts — device-service feature.
- A reflection sandbox probe timeout no longer disables the sandbox until restart — memory-reflection sandbox (Linux bubblewrap) robustness.
- A session whose Stop was released but whose background task children stayed paused is released by the next message — background subagent/task admission bookkeeping (TUI Stop/task feature), not an RPC session-state field in the contract checklist.
- Memory sync replicates between devices again (a `batch_id` field was wrongly refused) — desktop/device memory-sync wire format.
- A dev-browser CDP-port test now waits for the port holder to exit before asserting SIGTERM delivery — internal test-only timing fix.
- Background task children paused by a Stop resume correctly after the Stop — same task/Stop admission bookkeeping as above, TUI-level.
- A paused child that cannot be restored retries then reports an error instead of hanging forever — same task/Stop admission bookkeeping.
- The task widget shows a paused child as `paused`, and `/task-kill` offers it — TUI widget display only.
- Memory-reflection children in the Linux bubblewrap sandbox no longer exit with "unsafe trust ancestor" — Linux sandbox trust-ancestor check for the memory-reflection subprocess, unrelated to the gateway's own trust files.
- RPC liveness tests keep pre-existing async work on the real clock so leaked-timer assertions stay reliable — described explicitly as a test-reliability fix, not an RPC behavior change.
- Buffered logging gets its own scheduler/cancellation pair so virtual clocks can't capture log flushes — internal logging/test-isolation fix.
- A disposed process child refuses late aborts/steers/state-probes/timers after teardown instead of acting on them — internal process-child teardown hardening; from the changelog wording this guards against a child that is already gone acting after disposal, not a change to the request/response contract itself.
- A memory session's shutdown waits for every in-flight memory read before returning — memory-subsystem shutdown ordering (distinct "memory session", not an RPC session), not a gateway contract file.
- Thread tools no longer cap a cross-device message chain at 5 hops/64 messages/revisits — cross-device thread-tools feature.
- Thread, subagent, workflow, workpool and team tools declare they run on the "brain" side of a split session — split-session/computer-use architecture flag, not used by non-split gateway sessions.
- The OmO Native extension bundle shrinks ~27.9 KB by de-duplicating ultrawork directive text — pure size optimization, explicitly no behavior change.
- Every interactive `omo` start now sets up the device service in the background — device-service feature, off-switchable, not something the gateway's own engine invocation needs.

### 5.1.60
- The `architect` task category can now implement as well as design; model routing explicitly unchanged — task-category description/prompt text for a CLI/task feature, not an engine RPC contract change.
- The native-binary-parity CI check no longer fails on a leftover task-host shard — CI/test infra only.
