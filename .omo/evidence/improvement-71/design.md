# Improvement 71 design note: voice setting (work bbbd1dbb)

Base: origin/dev 44f4d90. Branch: feat/voice-off-bbbd1dbb.

## User decisions (binding)

- One setting for the three servers (mlx-serve 23244, STT 8787, TTS 23245). Default on.
- Off: web and app hide mic, wake word, clap, voice reply; no voice API calls. Hide, not grey out.
- Apply without gateway restart. Change location: host command AND web settings.
- Turning off while running stops the three servers at once; turning on starts them. Gateway and bridge are not restarted.

## Storage (the contract every part reads)

- One file: `<gateway data dir>/voice-setting`. Host path `$ZGW_HOME/gateway-data/voice-setting`, container path `/data/voice-setting` (compose mounts gateway-data on /data).
- Content: one line, `on` or `off`. Missing file, unreadable file, or any other content means `on` (current behavior is the default).
- Writers write a temp file in the same folder and `rename` it (atomic). Writers: gateway PUT endpoint, `./voice.sh on|off`.
- Gateway config: `voiceSettingFile` from env `ZGW_VOICE_SETTING_FILE`, default `${dataDir}/voice-setting`.
- Not in the gateway DB: host scripts must read it while the gateway is down, and no other process may open the DB.

## Gateway contract

- The gateway reads the file on every voice request and every capability read (no cache, no restart).
- Voice API gate: `POST /api/tts`, `POST /api/tts/summary`, `POST /api/transcribe`, `POST /api/voice`. When off: status 503, body exactly `{"error":"voice_disabled"}`, returned before body parsing and before native admission. No STT/TTS adapter call, no summarizer call, no log line per request. `/api/tts/chunks` is not gated (pure text split).
- `GET /api/settings/voice` -> `{"enabled":true|false}` on both ports (web and approved app).
- `PUT /api/settings/voice` body `{"enabled":boolean}`: trusted (web, 127.0.0.1) port only; the LAN/app port gets 403 `{"error":"forbidden"}`. Bad body -> 400 `{"error":"enabled_required"}`. Success writes the file, publishes the event, returns `{"enabled":...}`.
- Event: envelope `type: "voice.updated"`, `conv: "*"`, `data: {"enabled":boolean}` to all clients (precedent `profile.updated`).
- Host-side changes (`voice.sh`): the gateway checks the file every 2 s and publishes `voice.updated` when the value differs from the last published value. A PUT updates the last published value, so one change gives one event.
- `/api/health` adds `voice: "on"|"off"`.
- Old clients ignore the unknown event and keep current behavior; with voice off they get 503 on use.

## Host contract

- `host/voice/lib.sh` (sourced): ports `ZGW_STT_PORT` (8787), `ZGW_MLX_PORT` (23244), `ZGW_TTS_PORT` (23245); start commands overridable for tests (`ZGW_STT_CMD`, `ZGW_TTS_CMD`, `MLX_SERVE_BIN`); setting read; start (existing commands and waits); stop (only PIDs listening on the port whose command line matches `server.py` or `mlx-serve`); one lock `$ZGW_HOME/run/voice.lock` around every start/stop; marker `$ZGW_HOME/run/voice-applied` = last applied value.
- `start.sh`: off -> the three servers print `꺼짐(설정)`, no start, no wait. On -> unchanged behavior. Writes the marker.
- `doctor.sh`: off -> the three rows show `꺼짐(설정)` and are not problems; `--fix` leaves them alone. Info line for the setting and the watcher.
- `./voice.sh on|off|status`: writes the file, then stops/starts the three servers at once; `status` prints setting, per-server state and watcher state.
- Web toggle actor: `host/voice/watch.sh`, a bash loop (2 s) that compares the setting with the marker and runs the apply when they differ. Marker missing -> write the current value and do nothing (boot belongs to start.sh).
- Supervisor: launchd agent `com.zigmini.voice-watch` (KeepAlive, RunAtLoad, ThrottleInterval 10), written by `host/launchd/install-voice-watch.sh`. NOT installed on this Mac in this work (deploy-time change).

### Host actor trade-off

| Option | Coupling | Crash recovery | Deploy cost |
| --- | --- | --- | --- |
| OMO bridge applies it | Voice lifecycle tied to bridge restarts and OMO replacement; a bridge change needs a bridge restart | Bridge restart | Bridge restart |
| Watcher started by start.sh (nohup) | Independent | None until next login | None |
| launchd WatchPaths on the file | Independent | OS | Install agent; file events across Docker virtiofs and atomic rename are unproven, and fs-event watchers have caused fseventsd load here |
| **launchd KeepAlive + 2 s polling bash watcher (chosen)** | Independent of bridge, gateway and start.sh | OS restarts it | Install agent once |

Polling a one-line file every 2 s costs a bash `read` and a `sleep`; it uses no fs events.

## Clients

- Web: reads `GET /api/settings/voice` on connect and on `voice.updated`. Off -> hide mic, wake word, clap, voice-reply buttons; drop `/tts`, `/wake`, `/clap` from the slash list; stop running wake/clap/mic; never call voice APIs. localStorage values are kept. A visible settings toggle calls PUT.
- Android: reads `GET /api/settings/voice` on connect and on `voice.updated` (frame counter like `profile.updated`). Off -> hide voice-reply toggle and push-to-talk; no voice calls even if KEY_TTS is on. Unknown/failed read -> current behavior (on).

## Phases

1. Gateway contract and host lane in parallel. Reason for the change from the suggested order: the host lane depends only on the file format above, not on gateway code; write scopes are disjoint.
2. Web and Android in parallel (both need the real API to test).
3. Verification: test:all with the bug 32/69 OMO candidate, full Android suite, mutation run, isolated real-surface QA.

## Test plan (binary pass criteria)

| # | Target | Command | Pass |
| --- | --- | --- | --- |
| T1 | gateway unit + guards | `bun test test/unit` | exit 0 |
| T2 | host scripts on fake servers, temp ZGW_HOME, non-production ports | `bun test test/unit/voice-host.test.ts` | exit 0; no PID on 8787/23244/23245 touched |
| T3 | typecheck + unit + contract | `ZGW_OMO_BIN=<candidate> bun run test:all` | exit 0 |
| T4 | Android full suite | `./android/build.sh test` | exit 0 |
| T5 | mutation | `bun run test:mutation` fresh seed | 0 survivors; JSON under .omo/evidence/mutation |
| T6 | isolated gateway API | curl -i on/off, flip via web PUT and voice.sh | 200/503 voice_disabled as expected, no restart |
| T7 | web screens | owned headless Chrome, desktop + mobile, on + off | buttons shown/hidden |
| T8 | dev CI | GitHub Actions on the dev push | unit, contract, android green |

At least 20% of new tests are mutation-guard tests.
