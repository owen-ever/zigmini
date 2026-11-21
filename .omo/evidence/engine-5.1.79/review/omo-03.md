# Engine changelog review: omo-03

Slice: `lab/changelog/omo-03.md` (source: omo-ai plugin CHANGELOG.md, shipped in omo-ai 5.1.79). Sections covered: first `## [5.1.73] - 2026-11-16`, last `## [5.1.73] - 2026-11-16` (one version section only; the slice file contains a single `## [` header repeated in the task range).

Entry counts: A = 2, B = 0, C = 0, D = 0, E = 54.

Note on method: "gateway file" below is the zigmini-gateway-wt source file that calls the relevant engine behavior, found by grep. "zgw patch" is one of the 13 named patches from `lab/context.md`. Confirmed in gateway source: the gateway spawns the engine itself (`src/engine/install.ts`, `Bun.spawn([... "omo.js", "--mode", "rpc", "--listen", "unix://...", "-e", extension])`) and drives it over a single direct RPC connection (`src/hub.ts`, `src/decisions.ts`). It never calls `omo login`, `omo remote`, `thread_create`, `thread_set_model`, `thread_list`, `monitor({type:"rpc"})`, or any multi-device/account feature (no matches for any of those in `src/` or `host/`), and it does not use `omo host ensure` / `supervisor_bootstrap` / `host_bootstrap` (no matches). Model switches go through the gateway's own extension command `zgw.set_model` (`src/hub.ts:1312,1334,1355`), not the upstream `thread_set_model` RPC command.

## A/B/C/D entries

| Version | Entry (short, your words) | Class | zgw patch or gateway file | Risk | How to check |
|---|---|---|---|---|---|
| 5.1.73 | `open_session` for a remote create/open/fork now runs on a fresh per-call ("dialer") connection instead of sharing the long-lived connection `session.attach` uses, fixing doubled streamed deltas on multi-device remote sessions (#13761) | A | rpc-port (`senpi/modes/rpc/session-router-open.js`, `senpi/modes/rpc/multi-session-host.js`) | confirmed in code: gateway's `install.ts` spawns one engine process per listen socket and `hub.ts`/`decisions.ts` drive it over that one connection; there is no "shared connection with a later attach" pattern in the gateway, so the duplicate-delta bug this fixes does not describe the gateway's own `open_session` usage. The patch still touches the same two files, so re-applying `omo-5.1.51-rpc-port.patch` onto 5.1.79 can produce merge conflicts even though gateway behavior is unaffected. | manual check: diff `node_modules/@code-yeongyu/senpi/dist/modes/rpc/session-router-open.js` and `multi-session-host.js` between the 5.1.51 and 5.1.79 trees under the patch hunks in `host/omo-check/patches/omo-5.1.51-rpc-port.patch`; no existing test/ file targets this path |
| 5.1.73 | A question or permission prompt raised on a session now reaches every `omo remote attach` watching it (not just the terminal that sent the prompt), and is dismissed once another device answers it (#12750) | A | rpc-port (`senpi/core/extensions/builtin/ask-user/pending.js`, `senpi/core/extensions/builtin/permission-system/*`) | confirmed in code: the gateway's own question/permission wiring (`src/decisions.ts`, `src/hub.ts` `nativePermission`/`hasNativePermissionAsked` logic) is a single-consumer RPC client, not the multi-attach broadcast this entry adds; the gateway never has more than one attach watching a session. Same files the patch touches, so reapplying `omo-5.1.51-rpc-port.patch` can conflict even though the gateway's single-consumer behavior is unaffected. | manual check: apply `host/omo-check/patches/omo-5.1.51-rpc-port.patch` against the 5.1.79 `ask-user/pending.js` and `permission-system/` files and inspect for conflict markers; no existing test/ file exercises multi-attach broadcast (gateway never opens more than one attach) |

No B (absorbed), C (contract), or D (default/policy) entries were found in this slice. The two A entries above are the only ones that touch a file a zgw patch also touches; neither changes an RPC command the gateway contract checklist lists (`open_session` itself keeps its request/response shape) and neither entry changed a default model, prompt preset, fallback ladder, retry, or compaction policy.

## E entries (unrelated), grouped by version

### 5.1.73

- `omo remote` memory-sync race on a brand-new device (#13493/#13627): device/account memory-sync feature; gateway never signs in or runs `omo remote`.
- Memory sync drops a replaced desktop account cleanly (#13334/#13627): same device/account memory-sync feature, not used by the gateway.
- Split-session first-paint startup gate (#12329/#13627): desktop "tool side of a split session" feature; gateway runs a plain `--mode rpc` process, not a split session.
- Computer-use foreground control tied to split-session lifecycle (#12328/#13627): computer-use feature the gateway does not enable.
- Computer-use screenshot-per-call proof test (#12337/#13627): test-only, no behavior change.
- Computer-use foreground follows device exec setting on tool side (#12332/#13627): computer-use/split-session feature, unused.
- Computer-use one-foreground-holder-at-a-time on tool side (#12339/#13627): computer-use/split-session feature, unused.
- Computer-use missing-OS-permission reporting on tool side (#12450/#13627): computer-use/split-session feature, unused.
- Computer-use v3 result contract refuses unverified-delivery receipts (#13137): computer-use backend contract, not used by the gateway.
- CI computer-use bench regression job (#12876): CI-only, nightly/manual job, not shipped engine behavior.
- Remote sessions on by default after `omo login`; `omo remote enable/disable` (#13602/#13594/#13627): CLI/account default toggle for the `omo remote` feature; the gateway never calls `omo login` or `omo remote` (no matches in `src/` or `host/`).
- `device-service-core` local-API test coverage for unserved request types (#13491): test-only, device-service internal.
- `omo remote`/thread tools/memory sync vendor their local-API client from omo-relay-daemon (#13475): internal refactor of the `omo remote`/device-service code path the gateway never calls.
- ulw-plan/ulw-execute/ulw-loop wave-sizing wording change (#13851): skill/doc text, no engine contract or RPC change.
- mass-ulw skill listing description wording (#13848): skill/doc text only.
- ulw-loop wave-sizing + mass-research handoff file change (#13847): skill/doc text only.
- mass-ulw workflow graph sizing rewrite (#13834): skill/doc text only.
- Desktop-service fake-engine test harness moved to a package export (#13712): internal test-harness refactor, "nothing changes for users."
- Memory-sync lost-wakeup test coverage (#13656): test-only, explicitly "no behavior change."
- Fanout typed-error unification for timeout/invalid targets (#13813): fleet/device (bunshin) ops API, not used by the gateway.
- Rebuilt device-account/device-service/memory-sync/wake/thread-client/bunshin/omo-ai launcher sign-in bundles (#13810): packaging fix for the omo-ai CLI launcher and device/account bundles; none of these files are in the 13 zgw patch file lists, and the gateway does not use the launcher's sign-in module.
- Thread client/thread SDK bundles pick up the session-only model-scope fix (#13786, same change as #13494 below): bundle rebuild of the `thread_set_model` code path, which the gateway does not call (confirmed: gateway uses its own `zgw.set_model` extension command instead).
- Memory lock-removal race on Windows (#13745): Windows-only memory-sync path; the gateway's Macs/Linux build never hits this, and memory-sync is unused anyway.
- Bunshin device-op typed errors (`{code, message, next_action}`) (#13744): fleet/device-ops API, not used by the gateway.
- Computer-use X11 background-input toolkit detection (#13736): computer-use/X11 backend, unused.
- Computer-use Windows background keyboard-chord refusal (#13734): computer-use/Windows backend, unused.
- Computer-use Linux `desktop.elementAt` hit-test fix (#13732): computer-use/Linux backend, unused.
- Computer-use Linux accessibility-occlusion check (#13732): computer-use/Linux backend, unused.
- Memory line-level merge dedup across devices (#13730): memory-sync feature, unused.
- Launch-spec runtime build id matches `omo host ensure` prediction (#13729): confirmed in code, the gateway never calls `omo host ensure`/`host_bootstrap`/`supervisor_bootstrap` (no matches in `src/` or `host/`); it spawns the engine directly.
- Memory space migration for repos with no git remote (#13726): memory-sync feature, unused.
- Compiled `omo` binary host reports the same build id as `omo host ensure` (#13700): same host-ensure/handover path the gateway does not use (confirmed, no matches).
- omo-native trust test suites and group-writable `TMPDIR` (#13698): test-runner-only fix.
- `omo remote open --model` resolves durable vs. relay session IDs (#13666): `omo remote` CLI feature, unused.
- `omo remote` prints the credential store's own sign-in error message (#13644): `omo remote`/credential-store CLI feature, unused.
- `omo remote wake --help` default wording fix (#13637): CLI help text only.
- Session host start no longer times out on a trust-step re-run, keeping the startup pipe (#13632, `host_bootstrap`/`supervisor_bootstrap`): confirmed in code, these identifiers do not appear anywhere in `src/` or `host/`; the gateway's own spawn path (`src/engine/install.ts`) has no bootstrap-pipe handoff of this kind.
- Thread gateway: the omo daemon's own agent-dir registration with a relative endpoint-registry path (#13609/#13627): this is senpi's internal device/endpoint registry ("thread gateway" is the engine's own feature name), unrelated to any zigmini-gateway file or RPC command.
- Memory keeps working after an extension hot reload; fixes a `session worker data "omo.memory-sync.v1" is already provided` error (#13101/#13627): confirmed in code, the touched file is `senpi/modes/rpc/session-worker-data.js`, which is not in any of the 13 zgw patch file lists; the feature itself (memory sync) is also unused by the gateway.
- omob dev builds now bundle one senpi engine consistently (#13620/#13621): build/packaging fix for omo-ai's own dev build, not a shipped runtime contract change.
- `thread_set_model`/`thread_set_reasoning` now carry `scope: "session"` so a remote model/reasoning change no longer rewrites the device default (#13494): confirmed in code, the gateway never calls `thread_set_model` or `thread_set_reasoning` (no matches in `src/`); its own model switching goes through `zgw.set_model` (`src/hub.ts:1312,1334,1355`), so this RPC-command behavior change cannot reach the gateway.
- `omo remote send` turn-interruption/duplicate-answer/partial-answer fixes, five related entries (#13481): all `omo remote send` CLI behavior, unused.
- `omo logout --help`/`omo whoami --help` exit 0 while accounts are closed (#13466): CLI help-flag behavior, unused (and account/login flow is unused).
- Standalone `omo` binary kill-guard check reaches the engine's judge (#13460): standalone-binary-specific kill-guard path, not part of the gateway's spawn/RPC contract.
- `thread_list`/`omo thread list` list every device's threads by default (#13394): `thread_list` CLI/RPC feature, unused by the gateway.
- Computer-use v3 fake backend: scripted-failure/capture-extent/env-read guard fixes (#13133/#13120): computer-use fake-backend test tooling, unused feature.
- cu-eval live runs restore/teardown on every exit path (#12849): computer-use eval harness, unused feature.
- Relay transport re-vendor adds `createRelayTransport`, `uploadArtifact`/`fetchArtifact` (#13813): device/relay transport API, unused.
- `thread_create` takes `model`/`reasoning`/`permission_preset`/`prompt`/`delivery` in one step (#13748): `thread_create` RPC/CLI command, unused (the gateway opens sessions with `open_session`, not `thread_create`).
- `omo remote open`'s printed session id now works with every other `omo remote` verb (#13748): `omo remote` CLI feature, unused.
- `monitor({type:"rpc", target:"<device>/<session>"})` wakes an agent from another device's session (#13743): cross-device agent-wake feature, unused.
- `thread_read` takes `wait_ms` to wait for a remote turn to end (#13743): `thread_read` RPC command, unused.
- `/remote` TUI walkthrough for other devices' sessions (#13741): terminal-UI-only feature, unused (gateway does not run the OmO TUI).
- Memory-sync recovery-phrase key parsing/derivation/redaction, BIP39 + HKDF, no key creation yet (#13330/#13627): memory-sync feature, unused.
- Memory-sync recovery-phrase first-device creation, flag-gated (#13335/#13627): memory-sync feature, unused.
- Memory-sync recovery-phrase recovery/enroll/rotate/remove, flag-gated (#13336/#13627): memory-sync feature, unused.
- macOS live-QA Chrome two-window background-typing scenario (#12823/#13627): QA harness scenario, not shipped runtime behavior.
- macOS live-QA dense-window (5,000+ node) partial-snapshot scenario (#12823/#13627): QA harness scenario only.
- Live macOS QA driver `--list` flag (#12823/#13627): QA driver CLI flag only.
- Live macOS QA driver `--dense-rows <n>` flag (#12823/#13627): QA driver CLI flag only.
- Desktop engine request-size cap, frame cap, idle flush, "P12b" (#12807/#13627): desktop/split-session engine bound, unused feature area.
- Computer-use v3 SP-B bunshin-hosting-gap probe ledger (#13156): spike/probe tooling, no engine code change, explicitly "nothing user-visible changes."
- Computer-use v3 SP-T macOS TCC/launchd spike probe (#13143): spike/probe tooling, no engine code change.
- Computer-use v3 scriptable fake backend scaffolding (#13120): computer-use fake-backend scaffolding, unused feature, explicitly "nothing user-visible changes yet."
- Latency bench + 7-task cu-eval for computer-use v2, "P13b" (#12849): computer-use eval/bench tooling, unused feature.
