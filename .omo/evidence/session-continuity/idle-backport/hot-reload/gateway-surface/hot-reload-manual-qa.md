# manualQa: gateway-only hot reload through the real gateway surface

Date: 2026-09-30
Task: `st_01a0f44c`
Worktree: `redacted/Developer/zigmini-gateway-wt/session-continuity-idle`
Final verdict: **PASS**

This is isolated QA evidence, not authorization for deployment, a live-parent reload, compaction, device installation, or rollout.

## Criteria

- **C1 Gateway-first legacy ownership:** actual maintenance `src/main.ts` creates and owns the parent before any direct observer; initial context has `zgw_conv` and no `zgw_role`; readiness is absent.
- **C2 Real work before reload:** create a real Goal and in-progress todo through gateway browser input, pause through `/goal pause`, then establish an exact owner idle event.
- **C3 Reload authority:** pending questions and queues are empty; streaming, compaction, bash, retry, worker ownership, and additional attachments are absent; public veto is false before public reload.
- **C4 Continuity:** accepted reload preserves native PID, durable UUID/path, exact Goal/todo, fake model, high thinking, auto-compaction, gateway ownership, and the complete history prefix; readiness appears and holds unfinished work.
- **C5 Same-goal continuation:** resume the same Goal and submit `GATEWAY_HOT_RELOAD_CONTINUE` once through gateway browser input; Goal/todo complete once.
- **C6 Private UI continuity:** after reload, a real native write permission request reaches the gateway browser connection, is answered there once, and produces one real native write effect.
- **C7 Isolation and cleanup:** no production/global settings or native/product source are modified; all fixture processes and disposable roots are removed.
- **C8 Fail-closed ownership:** active child/task ownership veto and unknown ownership behavior remain as established by the prior native proof; `cancelled:false` alone is not treated as authority.

## surfaceEvidence

| scenario id | criterion reference | surface | exact invocation | verdict | artifactRefs |
|---|---|---|---|---|---|
| GHR-HTTP-01 | C1 | Gateway HTTP API, actual maintenance entrypoint | `bun src/main.ts`; then `/usr/bin/curl -i --max-time 30 http://127.0.0.1:62215/api/model` | PASS - HTTP returned 200 and caused the gateway primary to create `/.../zgw-main.jsonl` before the observer connected. The native inventory then showed one attachment and context `{"zgw_conv":"main"}` with no role. | ART-01, ART-02, ART-04, ART-05 |
| GHR-WS-SETUP-02 | C1, C2 | Gateway browser WebSocket | `WebSocket ws://127.0.0.1:62215/ws`; send `hello`, then `input.text` with `GATEWAY_HOT_RELOAD_SETUP`, `/goal pause`, and `GATEWAY_HOT_RELOAD_IDLE_CHECK`; answer setup permission cards with `input.action` / `Allow once` | PASS - the legacy parent lacked readiness, created one Goal and one in-progress todo, emitted `Goal paused`, then emitted a real owner `agent_idle` for the post-pause idle-check turn. | ART-01, ART-02, ART-03 |
| GHR-AUTHORITY-03 | C3 | Session-scoped public native RPC through the isolated bridge; observer never calls `open_session` | `list_sessions(include_workers:true,include_all:true)`, `get_state`, `get_entries`, `check_reload_veto` against gateway-created routing handle `rpc-1` | PASS - attachment count stayed 1; no worker existed; pending questions, steering/follow-up/ordered queues, stream, compaction, bash, pending messages, and retry were empty/false/zero. Veto was `{cancelled:false}` and was used only with the positive checks. | ART-01, ART-02 |
| GHR-RELOAD-04 | C4 | Public per-session reload RPC at the same loaded module path | Copy final `model-control.ts` and `continuity-control.ts` into the disposable bridge module directory, then `reload({sessionId:"rpc-1"})` without force | PASS - PID `54202`, durable UUID `01a0f45f-0635-7ed5-a742-6e109b965fea`, canonical path, paused Goal `f320f8a4-4a57-422f-ba49-d91d9eefd2eb`, todo, model, high thinking, auto-compaction, one gateway attachment, and all 36 prefix entries matched. Readiness became `unknown/unfinished_goal`. | ART-01, ART-02, ART-03, ART-05 |
| GHR-WS-CONTINUE-05 | C5 | Gateway browser WebSocket | Send `input.text` `/goal resume`; await native `Goal active`; send `input.text` `GATEWAY_HOT_RELOAD_CONTINUE` exactly once | PASS - the same Goal UUID completed, the same todo completed, persisted continuation count was 1, and exact tool counts were `todo=2`, `create_goal=1`, `update_goal=1`. | ART-01, ART-02, ART-03 |
| GHR-WS-PRIVATE-06 | C6 | Gateway browser WebSocket private UI request/response | Send `input.text` `GATEWAY_HOT_RELOAD_PRIVATE_WRITE`; await `action.request`; send `input.action` `{actionId:"amuontf3b29",value:"Allow once"}` | PASS - one permission request and one user resolution occurred on the owning gateway connection; native `write` ran once; the fixture file contained exactly `gateway-private-ui-effect-once\n`; one persisted private input and one `write` tool call were recorded. This is an actual effect, not an HTTP-only or copied-frame assertion. | ART-01, ART-02, ART-03 |
| GHR-CLEANUP-07 | C7 | OS process/root audit | Fixture `finally`: stop gateway, bridge, native, fake provider; run `python3 test/fixtures/owned-processes.py <root> --stop`; post-run `ps -axo pid=,command=` filter | PASS - cleanup helper reported `remaining:[]`, the disposable root was removed, and the post-run process search was empty. | ART-05, ART-09 |
| GHR-STATIC-08 | C7 | Strict TypeScript compiler | `bunx tsc --ignoreConfig --noEmit --strict --skipLibCheck --target ESNext --module ESNext --moduleResolution Bundler --allowImportingTsExtensions --types bun gateway-hot-reload-proof.ts gateway-hot-reload-model.ts` | PASS - exit 0. LSP diagnostics were unavailable because `typescript-language-server` is not installed; no dependency/global installation was made. | ART-09 |

## adversarialCases

| scenario id | criterion reference | adversarial class | expected behavior | verdict | artifactRefs |
|---|---|---|---|---|---|
| ADV-DUPLICATE-01 | C5, C6 | Replay/duplicate input or tool effect | Setup, continuation, private input, and private write effect occur exactly once. | PASS - input counts are `setup=1`, `continuation=1`, `privateWrite=1`; tool counts are exact and `write=1`. | ART-01, ART-02 |
| ADV-OBSERVER-02 | C1, C4, C6 | Direct observer steals private UI authority | Observer connects only after gateway creation, never opens/attaches the session, gateway attachment count remains 1, and post-reload private UI still reaches and executes through gateway. | PASS - attachment count was `[1,1]`; browser transcript and native owner trace identify the same private request and one resolution/effect. | ART-01, ART-02, ART-03 |
| ADV-HTTP-ONLY-03 | C1, C6 | False positive from HTTP 200 or copied UI frame | Require durable native state and an actual filesystem/tool result in addition to surface responses. | PASS - HTTP created the gateway parent; later native entries and the exact write effect proved execution. | ART-01, ART-02, ART-04 |
| ADV-NONQUIESCENT-04 | C3, C8 | Active child/task/wake owner | Public veto must cancel and protected state must remain unchanged. | PASS (reused evidence) - the prior installed-native run used a real resident child and active `senpi-task` wake owner; both veto and reload returned cancellation and state stayed unchanged. This fixture did not alter those conditions. | ART-10 |
| ADV-UNKNOWN-05 | C8 | Unknown/malformed/non-gateway ownership | Missing or unknown ownership/readiness must hold; `cancelled:false` alone must never authorize reload. | PASS (reused evidence) - prior proof rejected work, unknown-role, malformed-role, and non-gateway contexts; this run additionally required exact idle plus explicit empty state/inventory before accepting false veto. | ART-01, ART-10 |
| ADV-RELOAD-IDENTITY-06 | C4 | Host/session replacement during reload | Native PID, durable identity/path, ownership attachment, and complete history prefix must remain unchanged. | PASS - PID stayed `54202`, UUID/path matched, attachment count stayed 1, and all 36 prefix entries matched. | ART-01, ART-02 |
| ADV-PRIVATE-DISCONNECT-07 | C6 | Owning connection invalid after reload | A fresh private request must be answerable on the same gateway connection and produce its effect once. | PASS - action `amuontf3b29` was requested, answered `Allow once`, resolved by user, and followed by one successful native write and final response. | ART-01, ART-02, ART-03 |

## Source hashes

```text
fe006ba853e81b51711fdafc879b64f143a0d469d98024a8ac251b21d7697993  legacy bridge.ts
93847d5e419adf50dd498217bc23e536986a047fff48436ca1faa7d471e0153c  disposable legacy bridge shim (role stripping + evidence-only frame mirror)
7ca49e417284a4531f5cfa7092d1453118d39158be76d8d96e63fe3501def298  legacy model-control.ts
0df64910b0be14499c8e618fd81473e6a1a19fe1bdc592f9f0ecbc5fba9c557e  final model-control.ts
e3337ac45197e1573650b1d3b11790e52ff87e7cbc451a13f6a5a4d49147c255  final continuity-control.ts
5d34690aa175800d172c4d140f0f722cd3c6757655055349b81fb122392110d4  src/main.ts
4fde2c883b4fce72ddfa783b7910b8a00ec00dd9c5af72ab14b07cb50ae50bb6  gateway-hot-reload-model.ts
403fbdad4f801fb5379589adfec4f3837d11504aebe27e6e5ccb6236100b30a7  gateway-hot-reload-proof.ts
```

## Failed-attempt ledger

Attempts 1-11 are retained and remain failures; none is counted as a PASS.

1. Wrong disposable-root prefix and an invalid direct-child PID assumption.
2. macOS `lsof -t <unix-path>` returned no Unix listener owner.
3. `lsof -U` did not expose the path in this environment.
4. Readiness latch required a ready snapshot instead of accepting the authoritative later `omo.status:ready` event.
5. Unshimmed current `src/main.ts` supplied `zgw_role`; the allowed disposable old-bridge shim was then used to recreate the required no-role legacy parent.
6. Setup permission cards were not yet answered through browser `input.action` and timed out.
7. The fixture incorrectly expected slash-only `/goal pause` to emit a gateway `turn.completed` frame.
8. A non-attaching observer did not receive the slash-command idle frame.
9. The gateway owner received the exact pause notification but native emitted no new `agent_idle` for the slash-only command; the final fixture added a deterministic post-pause idle-check turn.
10. The fixture used routing handle `rpc-1` rather than the durable UUID for the Goal store path.
11. Resume notification text is `Goal active`, not `Goal resumed`.

Attempt 12 is the passing run. All failed-attempt transcripts and command outputs are retained in `gateway-surface/attempt-*`.

## artifactRefs

| id | kind | description | path |
|---|---|---|---|
| ART-01 | JSON result | Final identifiers, state, continuity comparisons, counts, private effect, and source hashes | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-result.json` |
| ART-02 | browser/action log | Complete gateway WebSocket sends/receives, observer controls, pre/post reload snapshots, and cleanup audit | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-transcript.jsonl` |
| ART-03 | native owner frame log | Real native NDJSON frames delivered to the gateway owner, including idle and private UI request | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-owner-native.jsonl` |
| ART-04 | HTTP transcript | Exact `curl -i` invocation, exit, headers, and body | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-http-api-model.txt` |
| ART-05 | process log | Fake provider, installed native bridge, actual gateway startup, warnings, PASS, and cleanup helper output | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-process.log` |
| ART-06 | command output | Exact final proof command output and PASS JSON | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-command.txt` |
| ART-07 | test fixture | Linear real-surface runner with bounded event latches and cleanup | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-proof.ts` |
| ART-08 | deterministic provider | Installed-native deterministic model fixture | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/gateway-hot-reload-model.ts` |
| ART-09 | verification log | Strict compiler and empty post-run fixture-process audit | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/post-run-verification.txt` |
| ART-10 | prior accepted native evidence | Active child/task veto, unknown ownership hold, and direct Unix continuity proof summary | `.omo/evidence/session-continuity/idle-backport/hot-reload/verification.md` |
| ART-11 | failed-attempt evidence set | Attempts 1-11, retained accurately and excluded from PASS | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/attempt-*` |
| ART-12 | QA matrix | This manual QA result | `.omo/evidence/session-continuity/idle-backport/hot-reload/gateway-surface/hot-reload-manual-qa.md` |
