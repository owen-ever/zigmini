# Brief: JARVIS communication layer (zigmini brain + omo actor)

Session start: 2026-09-25 15:27:42 KST. Requester: redacted (redacted). Language: Korean deliverable, English retrieval.

## User request (verbatim, Korean)
자비스 만들기 프로젝트를 시작할거야. 필요한거 준비 해보자. zigmini(github.com/redacted/zigmini)를 두뇌로, omo를 아이언맨 슈트처럼 액터로 사용.
자비스와 통신은 무엇으로? 외부: 당장 Discord, 차차 전용 앱. 집: 카메라, STT, TTS 등 부가 기능 전부 활용.

## Phase 0 findings (scoping, direct tools)
- `redacted/zigmini` is PRIVATE and EMPTY on GitHub (size 0, created 2026-09-14, no commits). The brain has no code yet, so the comms layer must be designed brain-agnostic with a contract zigmini will implement.
- Prior art on this machine: OpenClaw backup `redacted/openclaw-backup-20260728` with a multi-agent "zig" family (pro/back/front/qa/sec/sys/biz/eco/inter-zig), a `discord/` channel dir and config backups mentioning `discord-presence-online`. The user already ran a Discord-connected agent gateway.
- `zigmini-hud` (Next.js, JARVIS HUD landing, port 3388) and `zigmini-rader` (FastAPI+Next+Postgres) exist in the backup: "zigmini" is the user's brand for the assistant.
- `zigrix` is the user's orchestration runtime contract (task dispatch/worker/finalize).
- omo v5.0.0-0.beta.90 exposes machine surfaces: `--mode json|rpc`, `-p` print, `omo app-server [--listen <url>]` (Codex app-server protocol), `omo host ensure|status|stop|handoff` (shared RPC daemon). These are the actor-side integration points.

<analysis>
Core question: What channel(s) and transport architecture should redacted use to talk to a JARVIS whose brain is zigmini (to be built) and whose actor is omo, covering remote (Discord now, dedicated app later) and at-home multimodal (camera, STT, TTS, etc.)?
Axes:
 A1 discord-remote — Discord bot as remote channel: text/threads/slash cmds/buttons for approvals/DM/voice channels/attachments, rate limits, privacy, libs; OpenClaw's Discord design as prior art.
 A2 brain-actor-contract — how zigmini drives omo: omo app-server / rpc / json / host daemon, Codex app-server protocol, ACP, MCP; event bus between channel adapters, brain, actor; approval gating.
 A3 assistant-prior-art — how existing personal-assistant/agent gateways structure multi-channel I/O (OpenClaw, Home Assistant Assist, Leon, Open Interpreter 01, Letta, Hermes-agent etc.).
 A4 home-voice — wake word, VAD, STT (Korean), TTS (Korean), turn-taking/barge-in, realtime speech-to-speech APIs vs cascaded local pipeline; frameworks (Pipecat, LiveKit Agents, Wyoming).
 A5 home-vision-sensors — cameras (RTSP, go2rtc, Frigate), presence, VLM analysis, satellites (HA Voice PE, ESP32-S3), privacy/on-device.
 A6 app-transport — future dedicated app: WebRTC vs WebSocket, LiveKit, push (APNs), PWA vs native, watch/CarPlay/Shortcuts, remote reachability.
 A7 security-trust — remote access (Tailscale vs Cloudflare Tunnel), channel authN, prompt injection from inbound channels/camera, action-risk tiers for the omo actor, data residency of Discord.
Codebase relevant: yes (omo local package; OpenClaw backup) · External: yes · Browsing: yes · Verification likely: yes (omo app-server/rpc behaviour, Discord API facts) · X/social signal: no (tech architecture, not time-sensitive news)
Scale: 7 axes, many territories, target: chat answer + markdown architecture doc (~standard) · Precision demand: medium (architecture choice; wrong claims cost rework, not money) → lifecycle: single team
Debate need: "Discord is the right remote channel" vs Telegram/Slack/Matrix/own app; "realtime S2S API vs local cascaded Korean pipeline"; "omo app-server is a stable integration surface"; skeptic attacks all.
</analysis>

## Roster (team ulw-research-jarvis-comms)
| member | axis | category (requested -> spawned) |
|---|---|---|
| discord-remote | A1 | deep-low -> deep-low |
| brain-actor | A2 | deep-high -> deep-high (contract crossing process boundary) |
| prior-art | A3 | deep-low -> deep-low |
| home-voice | A4 | deep-low -> deep-low |
| home-vision | A5 | deep-low -> deep-low |
| app-transport | A6 | deep-low -> deep-low |
| security | A7 | deep-low -> deep-low |
| skeptic | attack | ultrabrain -> ultrabrain |

Lanes (task): explore lane on omo-ai package (A2 codebase), explore lane on OpenClaw backup Discord/channel design (A1/A3 codebase), librarian lane Korean STT/TTS benchmarks (A4), librarian lane channel comparison Discord/Telegram/Slack/Matrix (A1), browsing lane (ultimate-browsing) on JS-heavy docs (Discord dev docs, LiveKit, Pipecat, HA), repo-dive lane (pipecat / livekit agents / openclaw source).
Floor (single topic, both): 13 → fielded 8 members + 6 lanes = 14.

## Expected truths (seed intent-diff)
- I1 Discord can carry text + attachments + interactive approvals + (optionally) voice for a single-user bot, within free tier.
- I2 omo exposes a programmatic, long-lived interface (app-server/rpc) zigmini can drive and stream events from.
- I3 A usable Korean STT + TTS exists with conversational latency (<~1s turn) either locally on Apple Silicon or via API.
- I4 Home camera feeds can be ingested and summarized by a VLM without streaming raw video to the cloud continuously.
- I5 A dedicated app can reuse the same brain gateway (channel-adapter pattern) without rewriting brain logic.
- I6 Remote control of an actor with shell access can be made safe enough (authN + approval tiers).

## Deliverable
lane: template-vibe
state: none
formats: html, post (answered_by: user - "결과물 형식은 html로")
destination: standalone HTML report in session dir + chat summary (answered_by: user)
audience: redacted (builder), standard (answered_by: default)
template: clean analyst register, dark JARVIS-leaning accent allowed (answered_by: default)
format description: none
QA tier: full

## User steering (2026-09-25, verbatim)
"결과물 형식은 html로 하고 추가로 고려해야 할 것은 내가 집에서 사용하는 것과 외부에서 사용하는 것의 사용자 경험적 차이가 최소가 되면 좋겠고, 지금 맥북에서 사용하면서 쌓이고 저장되는 데이터는 import, export가 편리한 구조였으면 좋겠고, 최종적으로 다른 맥북으로 재설치도 유리했으면 좋겠음"

New requirements -> axes:
 R1 home/remote UX parity (minimal experiential difference) -> cross-cutting: A1, A4, A6 must answer "same session, same memory, same voice/text in both places"
 R2 data import/export friendly storage -> new axis A8 data-portability (lane-portability)
 R3 easy reinstall onto another MacBook -> A8 + A2 (omo config/session portability)
Expected truths added: I7 all JARVIS state (memory, sessions, logs, config, media index) lives under one root in open formats and round-trips export/import; I8 fresh Mac to working JARVIS is one bootstrap command + one restore; I9 the same conversation continues across Discord/app/home voice with no mode switch.
