Ask: browsing lane for the JARVIS communication-architecture research - wanted: six source families rendered in a real browser, full-page screenshots in the assets/screens dir, verbatim quoted facts, then CLAIMS and EXPAND. For you: 11/11 done. Every family was rendered in an owned headless Chrome (omowright `connectPipe`, Tier 2a); 29 PNGs sit in `/Users/janos/Documents/.omo/ulw-research/20260925-152742/assets/screens/`, all verified as valid PNGs (smallest 39 KB, the Cloudflare-challenge evidence; the rest 200 KB-3.3 MB). Quotes below come from the rendered DOM text, not from fetches. Two deviations, both labelled: the Discord Message-Content FAQ is Cloudflare-blocked for headless Chrome (two attempts) so it is a Wayback snapshot dated 2026-01-28; and `developers.openai.com/codex/app-server` redirects to `learn.chatgpt.com/docs/app-server` (same content, live). Chrome caps full-page captures at 16384 px, so five very long pages (Discord gateway/interactions/voice/change-log, Codex dev docs) are truncated at that height in the PNG while the quotes cover the whole page. Cleanup receipts: both browser PIDs (51992, 59460) dead, both temp profiles removed, smoke-test PNG deleted; only PNGs remain in the screens dir. Goal closed: 764 s elapsed, 48,422 tokens. Notepad: `/var/folders/h5/r1rlnqt13ylcw_zlpvgnbclc0000gn/T/ulw-20260925-G9hj0g/notepad.md`. Memory note: I briefly wrote a paraphrase of the zigmini steering into `system/boundaries.md`; the lead has since replaced it with the user's verbatim words, so no further memory write from this lane. Now: none. Next: none.

Self-review (LIGHT, no plan file, so no reviewer): diff-free task; evidence per criterion is the PNG table plus the quoted rendered text; tier held because nothing was built and the procedure was known.

# Per-source report

Screens dir (all paths below are relative to it): `/Users/janos/Documents/.omo/ulw-research/20260925-152742/assets/screens/`

## 1. Discord developer docs

**1a. Gateway - privileged intents / MESSAGE_CONTENT**
- URL: https://docs.discord.com/developers/events/gateway#privileged-intents (redirect from discord.com/developers/docs/events/gateway)
- Provenance: live, rendered 2026-09-25 - `discord-gateway-intents.png` (1440x16384, capped)
- Quotes:
  - "Privileged intents require you to toggle the intent for your app in your app's settings within the Developer Portal before passing said intent. For verified apps (required for apps in 100+ guilds), the intent must also be approved after the verification process to use the intent."
  - "The connection with your app will be closed if it passes invalid intents (4013 close code), or a privileged intent that hasn't been configured or approved for your app (4014 close code)."
  - "Currently, those intents include: GUILD_PRESENCES GUILD_MEMBERS MESSAGE_CONTENT"
  - "Apps with fewer than 10,000 users can access privileged intents by enabling them in the Developer Portal. When an app has more than 10,000 unique users who can see your app across all the servers it's in, it requires review for continued access to Privileged Intents." ... "you will be notified annually to reapply for continued access."
  - "MESSAGE_CONTENT (1 << 15) is a unique privileged intent that isn't directly associated with any Gateway events. Instead, access to MESSAGE_CONTENT permits your app to receive message content data across the APIs."
  - "Apps without the intent will receive empty values in fields that contain user-inputted content with a few exceptions: Content in messages that an app sends / Content in DMs with the app / Content in which the app is mentioned / Content of the message a message context menu command is used on"
  - "Apps can send 120 gateway events per connection every 60 seconds"

**1b. Getting Started with Privileged Intent Review** (the page the gateway doc links for the threshold)
- URL: https://docs.discord.com/developers/gateway/getting-started-with-privileged-intent-review
- Provenance: live - `discord-privileged-intent-review-guide.png`
- Quotes:
  - "As of June 10th, 2026, we've made some changes to the Privileged Intents review process."
  - "1. The review threshold is now based on users, not servers - Previously, apps in fewer than 100 servers could access Privileged Intents by toggling them on in the Developer Portal, and apps in 100+ servers needed to apply for access. That threshold is now based on the number of unique users who can see your app across all the servers it's in. If that number exceeds 10,000, your app needs to apply for Privileged Intent access."
  - "2. Apps must reapply annually for continued access" / "3. Apps can continue to use intents and join servers while in review"

**1c. Message Content Privileged Intent FAQ (the "100 servers" rule)**
- Live URL https://support-dev.discord.com/hc/en-us/articles/4404772028055-Message-Content-Privileged-Intent-FAQ - BLOCKED twice by a Cloudflare challenge ("보안 확인 수행 중", Ray ID a4081867cd0da7dd); evidence `discord-message-content-faq.png`
- Fallback: https://web.archive.org/web/20260128165824id_/https://support-dev.discord.com/hc/en-us/articles/4404772028055-Message-Content-Privileged-Intent-FAQ
- Provenance: **snapshot 2026-01-28 16:58:24 UTC**; page header "August 07, 2024 18:15 Updated" - `discord-message-content-faq-wayback.png`
- Quotes:
  - "On August 31, 2022, access to message content will become a Privileged Intent—like presence and guild member data—for developers building or managing verified Discord bots and apps."
  - "This change affects only verified bots that are in 100 or more servers. Unverified bots are not affected at all."
  - "unverified apps and bots will continue to be able to access message content without restrictions, just like presence and guild member data."
  - Note: this server-count rule is superseded by the June 10, 2026 users-based threshold in 1b.

**1d. Interactions - receiving and responding**
- URL: https://docs.discord.com/developers/interactions/receiving-and-responding
- Provenance: live - `discord-interactions-receiving-responding.png` (capped 16384)
- Quotes:
  - "Interaction tokens are valid for 15 minutes and can be used to send followup messages but you must send an initial response within 3 seconds of receiving the event. If the 3 second deadline is exceeded, the token will be invalidated."
  - "DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE 5 ACK an interaction and edit a response later, the user sees a loading state"
  - "If you send this request for an interaction received over HTTP, respond to the original HTTP request with a 202 and no body."
  - "POST /webhooks/<application_id>/<interaction_token> to send a new followup message" ... "Interaction tokens are valid for 15 minutes, meaning you can respond to an interaction within that amount of time."
  - "The endpoints below are not bound to the application's Global Rate Limit."

**1e. Voice connections / DAVE E2EE**
- URL: https://docs.discord.com/developers/topics/voice-connections
- Provenance: live - `discord-voice-connections.png` (capped 16384)
- Quotes:
  - "Because UDP is used for both receiving and transmitting voice data, your client must be able to receive UDP packets, even through a firewall or NAT"
  - "To ensure that you have the most up-to-date information, please use version 8."
  - "Since September 2024, Discord is migrating voice and video in DMs, Group DMs, voice channels, and Go Live streams to use end-to-end encryption (E2EE). To support our long-term privacy goals, we will only support E2EE calls starting on March 1st, 2026 for all audio and video conversations in direct messages (DMs), group messages (GDMs), voice channels, and Go Live streams on Discord."
  - "When a call is E2EE, all members of the call exchange keys via a Messaging Layer Security (MLS) group. This group is used to derive per-sender ratcheted media keys"
  - "Include the highest DAVE protocol version you support in Opcode 0 Identify as max_dave_protocol_version. Sending version 0, or omitting the max_dave_protocol_version field, indicates no DAVE protocol support." / "The voice gateway selects the lowest shared protocol version for the call."
  - Transport mode example: `"mode": "aead_aes256_gcm_rtpsize"`; silence handling: "send five frames of silence (0xF8, 0xFF, 0xFE) before stopping"
  - Voice **receive** for bots is not documented beyond UDP receipt and IP discovery ("used for receiving voice communications"); no decode/SSRC-mapping guidance exists on the page.

**1f. Change log (dates for DAVE and MESSAGE_CONTENT)**
- URL: https://docs.discord.com/developers/change-log - live - `discord-change-log.png` (capped 16384)
- Quotes:
  - "September 02, 2025 - Voice - Deprecating Non-E2EE Voice Calls ... With DAVE now supported across all platforms ... we will only support E2EE calls starting on March 1st, 2026 ... After that date, any client or application not updated for DAVE support will no longer be able to participate in Discord calls."
  - "December 01, 2023 - Experimenting with End-to-End Encryption for Voice & Video"
  - "March 19, 2026 - Search Guild Messages ... This endpoint requires the READ_MESSAGE_HISTORY permission and the MESSAGE_CONTENT Privileged Intent."

## 2. LiveKit Agents (docs.livekit.io, footer "© 2026 LiveKit")

- **Overview** https://docs.livekit.io/agents/ - live - `livekit-agents-overview.png`
  - "The Agents framework lets you add any Python or Node.js program to LiveKit rooms as full realtime participants."
  - "The agents SDK includes components for handling the core challenges of realtime voice AI, such as streaming audio through an STT-LLM-TTS pipeline, reliable turn detection, handling interruptions, and LLM orchestration. It supports plugins for most major AI providers, with more continually added. The framework is fully open source"
  - "Open source: The framework and entire LiveKit ecosystem are open source under the Apache 2.0 license."
  - "When your agent code starts, it first registers with a LiveKit server (either self hosted or LiveKit Cloud) to run as an "agent server" process. The agent server waits until it receives a dispatch request. To fulfill this request, the agent server boots a "job" subprocess which joins the room."
- **Turn detection** https://docs.livekit.io/agents/logic/turns/ (redirect from /agents/build/turns/) - live - `livekit-turn-detection.png` (capped 16384)
  - "Turn detector model - Recommended for most agents, and the default. Predicts end of turn from both the meaning of speech and its acoustic properties, on top of VAD."
  - "Realtime models - When using a realtime LLM (for example, the OpenAI Realtime API or Gemini Live API), rely on its built-in server-side detection or pair it with the turn detector model."
  - "VAD only - When you need minimal latency, or support for a spoken language the turn detector model doesn't cover."
  - "STT endpointing - When you're already using an STT with its own turn detection (for example, AssemblyAI or Deepgram Flux)." / "Manual turn control - For push-to-talk or fully explicit control over turn boundaries."
  - "Adaptive interruption handling can distinguish true interruptions from conversational backchanneling."
  - No language list (no "Korean"/"multilingual" on this page).
- **Models / plugins** https://docs.livekit.io/agents/models/ - live - `livekit-models-overview.png`
  - "You can choose to use a high-performance STT-LLM-TTS voice pipeline constructed from multiple specialized models, or to use a realtime model with direct speech-to-speech capabilities."
  - "You can use LiveKit Inference to access many of these models directly through LiveKit Cloud, or you can use the open source plugins to connect directly to a wider range of model providers." / "LiveKit Inference is included in LiveKit Cloud, and does not require any additional plugins."
- **Self-hosting** https://docs.livekit.io/transport/self-hosting/local/ (redirect from /home/self-hosting/) - live - `livekit-self-hosting-local.png`
  - "brew update && brew install livekit" / "livekit-server --dev" / "API key: devkey / API secret: secret"
  - "By default LiveKit's signal server binds to 127.0.0.1:7880. If you'd like to access it from other devices on your network, pass in --bind 0.0.0.0"
  - Sidebar: Self-hosting > Deployment, Virtual machines, Kubernetes, Distributed multi-region, Firewall configuration, Egress, Ingress, SIP server; Encryption > "E2EE with agents".

## 3. Pipecat (docs.pipecat.ai)

- **Overview** https://docs.pipecat.ai/overview/introduction (`/getting-started/overview` is 404) - live - `pipecat-overview-introduction.png`; plus `pipecat-learn-overview.png` (https://docs.pipecat.ai/pipecat/learn/overview)
  - "Pipecat is an open source ecosystem for building voice and multimodal AI agents. ... The framework is free to use under the BSD-2 license, and works with any AI provider and any hosting"
  - "Deploy - Ship to production with Pipecat Cloud or self-host on your own infrastructure."
- **SmallWebRTCTransport** https://docs.pipecat.ai/api-reference/server/services/transport/small-webrtc - live - `pipecat-small-webrtc-transport.png`
  - "SmallWebRTCTransport makes serverless peer-to-peer WebRTC connections between a client and your Pipecat bot, no provider needed." / "It implements bidirectional audio, video and data channels using WebRTC"
  - "No API keys are required since this is a peer-to-peer transport implementation. For production deployments across different networks, you may need to configure STUN/TURN servers for NAT traversal."
  - `uv add "pipecat-ai[webrtc]"` - "The webrtc extra provides audio and basic video support via aiortc." / "opencv-python-headless will be removed from the webrtc extra in 2.0.0."
  - "Manual Implementation: Custom signaling server for advanced use cases"; sibling transports listed: Daily, FastAPI WebSocket, LiveKit, MoQ, WebSocket, WhatsApp, Vonage.
- **Smart Turn** https://docs.pipecat.ai/api-reference/server/utilities/turn-detection/smart-turn-overview - live - `pipecat-smart-turn-overview.png` (+ `pipecat-speech-input-turn-detection.png` for https://docs.pipecat.ai/pipecat/learn/speech-input)
  - "Smart Turn Detection uses a machine learning model to recognize natural conversational cues like intonation patterns and linguistic signals."
  - "Pipecat provides LocalSmartTurnAnalyzerV3 which runs inference locally using ONNX. This is the recommended approach due to the fast CPU inference times in Smart Turn v3."
  - "As of v0.0.102, TurnAnalyzerUserTurnStopStrategy with LocalSmartTurnAnalyzerV3 is the default user turn stop strategy in Pipecat." / "The Smart Turn model weights are bundled with Pipecat"
  - "Smart Turn Detection requires VAD to be enabled ... We recommend 0.2 seconds, which is the default value." / `stop_secs` default "3.0": "if a turn is classified as incomplete but silence continues for longer than stop_secs, the turn is automatically marked as complete."
  - "The model supports 23 languages, see the source repository for more details" / "inference can be performed on low-cost cloud instances in under 100ms."

## 4. Home Assistant (site header shows release 2026.9.3)

- **Assist** https://www.home-assistant.io/voice_control/ - live - `ha-voice-control-assist.png`
  - "Assist is the voice assistant built into Home Assistant. It lets you control your smart home with natural language, and it can run fully on your own hardware, so your voice commands stay private."
  - "It can work locally or, if you prefer, use one of the latest large language models to handle more conversational requests."
- **Assist pipeline (developer docs)** https://developers.home-assistant.io/docs/voice/pipelines/ - live - `ha-dev-assist-pipelines.png`
  - "The Assist pipeline integration runs the common steps of a voice assistant: Wake word detection / Speech to text / Intent recognition / Text to speech"
  - "Pipelines are run via a WebSocket API: { "type": "assist_pipeline/run", "start_stage": "stt", "end_stage": "tts", "input": { "sample_rate": 16000 } }"
  - "start_stage enum Required. The first stage to run. One of wake_word, stt, intent, tts." / "end_stage ... One of stt, intent, tts." / "timeout ... (default: 300)."
  - Events: "run-start ... stt_binary_handler_id is the prefix to send speech data over."
- **Wyoming integration** https://www.home-assistant.io/integrations/wyoming/ - live - `ha-wyoming-integration.png`
  - "The Wyoming integration connects external voice services to Home Assistant using a small protocol. This enables Assist to use a variety of local speech-to-text, text-to-speech, and wake-word-detection systems, such as: Speech-to-Phrase, Whisper, Piper, openWakeWord"
- **Wyoming protocol** https://github.com/OHF-Voice/wyoming - live - `ha-wyoming-protocol-github.png` (MIT)
  - "A peer-to-peer TCP protocol for voice assistants (basically JSONL + PCM audio)" - header line `{ "type": "...", "data": { ... }, "data_length": ..., "payload_length": ... }\n`
  - "Wyoming has no authentication or encryption, by design. It is meant for a truste[d network]"
  - Events: "audio-chunk - chunk of raw PCM audio (rate, width, channels, timestamp)", "audio-start", ...; projects: openWakeWord, porcupine1, snowboy, microWakeWord, Faster Whisper, Vosk, Whisper.cpp, Piper, handle-external.
- **Voice Preview Edition** https://www.home-assistant.io/voice-pe/ - live - `ha-voice-preview-edition.png`
  - "Dual mics and XMOS audio chip hears your voice in most environments" / "Mute switch - Physically cuts power to the microphones for guaranteed privacy"
  - "Out of the box, the device can listen for "Okay Nabu," "Hey Jarvis," or "Hey Mycroft" as wake words. This is provided by the on-device wake word engine called microWakeWord."
  - Timeline: "January 2023 Year of the voice ... Assist is added to Home Assistant." / "April 2023 Home Assistant Cloud gets voice"
  - Speech-to-Phrase: "limited to predefined sentences aimed at controlling your home, but not able to process general speech."
- **Wake words** https://www.home-assistant.io/voice_control/about_wake_word/ - live - `ha-wake-word-approach.png`
  - "The wake words have to be processed extremely fast: You can't have a voice assistant start listening 5 seconds after a wake word is spoken." Sections: "About the openWakeWord app", "About on-device wake word processing (microWakeWord)".

## 5. OpenClaw (docs.openclaw.ai) - all live

- **Gateway runbook** https://docs.openclaw.ai/gateway - `openclaw-gateway.png`
  - "One always-on process for routing, control plane, and channel connections. Single multiplexed port for: WebSocket control/RPC; HTTP APIs (/v1/models, /v1/embeddings, /v1/chat/completions, /v1/responses, /tools/invoke); Plugin HTTP routes ...; Control UI and hooks"
  - "Default bind mode: loopback. Inside a detected container environment the effective default is auto (resolves to 0.0.0.0 for port-forwarding), unless Tailscale serve/funnel is active, which always forces loopback."
  - "Auth is required by default. Shared-secret setups use gateway.auth.token / gateway.auth.password (or OPENCLAW_GATEWAY_TOKEN / OPENCLAW_GATEWAY_PASSWORD), and non-loopback reverse-proxy setups can use gateway.auth.mode: "trusted-proxy"."
  - `openclaw gateway --port 18789`; "/v1/models is agent-first: it returns openclaw, openclaw/default, and openclaw/<agentId> for every configured agent."
  - Sidebar shows the protocol chapter: "Gateway protocol transport / handshake / presence and events / RPC methods / talk, config, and agent methods / session control / device, node, and approval methods / versioning / auth", plus "Node pairing", "Bonjour discovery", "Tailscale", "Cloudflare Tunnel and Access".
- **Channels** https://docs.openclaw.ai/channels - `openclaw-channels.png`
  - Rendered index: Discord (setup, access control, message behavior, threads and sessions, components and approvals, events, **voice channels**, **voice transcripts and meeting notes**, follow users in voice, troubleshooting, Activities), Google Chat, iMessage, Matrix, Microsoft Teams, Signal, Slack, SMS, Telegram, ...
  - Site self-description (from llms.txt, fetched not rendered): "Self-hosted gateway that connects Discord, Google Chat, iMessage, Matrix, Microsoft Teams, Signal, Slack, Telegram, WhatsApp, Zalo, and more to AI coding agents. Run one Gateway process on your own machine"
- **Nodes** https://docs.openclaw.ai/nodes - `openclaw-nodes.png`
  - "A node is a companion device (macOS/iOS/watchOS/Android/headless) that connects to the Gateway with role: "node" and exposes a command surface (e.g. camera.*, device.*, notifications.*, system.*) via node.invoke. Most nodes use the Gateway WebSocket on the operator port. The optional direct Apple Watch node uses signed HTTPS polling on that same port"
  - "macOS can also run in node mode: the menu bar app connects to the Gateway's WS server as one node"
- **Voice wake** https://docs.openclaw.ai/nodes/voicewake - `openclaw-voicewake.png`
  - "Wake words are one global list owned by the Gateway - there are no per-node custom lists. Any node or app UI can edit the list; the Gateway persists the change and broadcasts it to every connected client."
  - "macOS: local Voice Wake enable/disable toggle. Requires macOS 26+" / "Android: ... Requires Android on-device speech recognition."
  - "voicewake.get / voicewake.set ... keeps at most 32 triggers ... An empty result falls back to the built-in defaults (openclaw, claude, computer)."; routing `voicewake.routing.get` maps trigger -> `{ "sessionKey": "agent:main:main" }`; state in "~/.openclaw/state/openclaw.sqlite".
- **Talk mode** https://docs.openclaw.ai/nodes/talk - `openclaw-talk-mode.png`
  - "Native macOS/iOS/Android Talk: native speech recognition, Gateway chat, and talk.speak TTS. Apple Speech recognition on macOS/iOS may use network services."
  - "iOS Talk (realtime): client-owned WebRTC for OpenAI realtime configs that select webrtc transport or omit transport."
  - "Apple Watch standalone Talk: native WebRTC/Opus over UDP with Gateway-owned call control (gateway-control-v1)."
  - "Browser Talk: talk.client.create for client-owned webrtc/provider-websocket sessions, or talk.session.create for Gateway-owned gateway-relay sessions."
  - "Transcription-only clients: talk.session.create({ mode: "transcription", transport: "gateway-relay", brain: "none" }), then talk.session.appendAudio and talk.session.close"
  - "Native Talk is a continuous loop. It listens for speech. It sends the transcript to the model through the active session. It waits for the response. It then speaks the response through the configured Talk provider (talk.speak)."
- **Security** https://docs.openclaw.ai/gateway/security - `openclaw-security.png`
  - "OpenClaw ships with conservative defaults. On a regular host install the Gateway binds to loopback; most chat channels answer an unknown DM sender with a pairing code instead of processing the message; and group access is allowlisted, usually behind a mention gate."
  - "One trust boundary per gateway. ... OpenClaw is not a hostile multi-tenant security boundary for mutually adversarial users sharing one agent or gateway. For mixed-trust or adversarial-user operation, split trust boundaries: separate gateway + credentials, ideally separate OS users or hosts."
  - "Agents with message-tool access can send across conversations and channel providers by default."
  - `openclaw security audit`; sub-pages: Prompt injection, Tool and agent permissions, Browser control risks, Network exposure, Gateway exposure runbook, Threat model (MITRE ATLAS).

## 6. OpenAI Codex app-server

- **Developer docs** https://developers.openai.com/codex/app-server -> rendered at https://learn.chatgpt.com/docs/app-server ("Codex App Server | ChatGPT Learn")
- Provenance: live (redirect) - `codex-app-server-devdocs.png` (re-rendered with the inner scroll container expanded; doc is 58,676 px tall, PNG capped at 16384)
  - "Codex app-server is the interface Codex uses to power rich clients (for example, the Codex VS Code extension). Use it when you want a deep integration inside your own product: authentication, conversation history, approvals, and streamed agent events." / "If you are automating jobs or running Codex in CI, use the Codex SDK instead."
  - Transports: "Like MCP, codex app-server supports bidirectional communication using JSON-RPC 2.0 messages (with the "jsonrpc":"2.0" header omitted on the wire)." / "stdio (--listen stdio://, default): newline-delimited JSON (JSONL). websocket (--listen ws://IP:PORT, experimental and unsupported): one JSON-RPC message per WebSocket text frame. Unix socket (--listen unix:// or --listen unix://PATH) ... off (--listen off)"
  - "The app-server command and WebSocket transport are experimental and aren't supported for production workloads." / "Non-loopback WebSocket listeners currently allow unauthenticated connections by default during rollout, so configure WebSocket auth before exposing one remotely." / auth flags `--ws-auth capability-token --ws-token-file`, `--ws-auth signed-bearer-token --ws-shared-secret-file`; "app-server enforces auth before JSON-RPC initialize."
  - Remote TUI: `codex app-server --listen ws://127.0.0.1:4500` / `codex --remote ws://127.0.0.1:4500`; "The --remote option accepts ws://, wss://, unix://, and unix://PATH endpoints."
  - Health: "GET /readyz returns 200 OK ... GET /healthz ... Requests with an Origin header are rejected with 403 Forbidden."; backpressure: "JSON-RPC error code -32001 and message "Server overloaded; retry later.""
  - Schema: `{ "method": "thread/start", "id": 10, "params": { "model": "gpt-6-sol" } }`; `codex app-server generate-ts --out ./schemas` / `generate-json-schema`
  - Lifecycle: "Clients must send a single initialize request per transport connection before invoking any other method on that connection, then acknowledge with an initialized notification." -> "Call thread/start ..., thread/resume ..., or thread/fork" -> "Call turn/start with the target threadId and user input. Optional fields override model, personality, cwd, sandbox policy, and more." -> "turn/steer to append user input to the currently in-flight turn" -> notifications "thread/archived, thread/unarchived, item/started, item/completed, item/agentMessage/delta, tool progress" -> "The server emits turn/completed with final status when the model finishes or after a turn/interrupt cancellation."
  - API sections: Models, Threads (thread/name/set, thread/goal/set|get|clear), Turns, Review, Process execution, Command execution, Filesystem, Events, Errors, Approvals, Skills, Apps (connectors), Auth endpoints.
  - Approvals: "Depending on a user's Codex settings, command execution and file changes may require approval. The app-server sends a server-initiated JSON-RPC request to the client, and the client responds with a decision payload." / "Command execution decisions: accept, acceptForSession, decline, cancel, or { "acceptWithExecpolicyAmendment": ... }" / "File change decisions: accept, acceptForSession, decline, cancel." / Order: "item/started ... item/commandExecution/requestApproval includes itemId, threadId, turnId, optional reason, optional command, optional cwd, optional commandActions, optional proposedExecpolicyAmendment, optional networkApprovalContext, and optional availableDecisions ... serverRequest/resolved confirms that the pending request has been answered or cleared. item/completed returns the final commandExecution item with status: completed | failed | declined." Also `item/fileChange/requestApproval`, `item/tool/requestUserInput` (with "autoResolutionMs"), `item/permissions/requestApproval` (scope "session" or "turn"), `mcpServer/elicitation/request`.
  - Item shapes: "commandExecution - {id, command, cwd, status, commandActions, aggregatedOutput?, exitCode?, durationMs?}", "fileChange - {id, changes, status}", "mcpToolCall - {id, server, tool, status, arguments, ...}". Only date on page is example data ("startDate": "2026-06-18").
- **GitHub README** https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md - live - `codex-app-server-github-readme.png` ("456 lines (372 loc) · 28.7 KB")
  - The README on `main` is now a running notes file, not a protocol overview: "model/list ... returns JSON-RPC error -32600 asking the client to restart Codex", "mcpToolCall.mcpAppUi records the invoked descriptor's resourceUri and preferredModelDisplayMode (inline or fullscreen)", "Persistent threads accept daybreakEnabled on thread/start with the experimentalApi opt-in", "userVerification/verify RPC", feature flag "codex_apps_mcp_2026_07_28", "mcpServer/resource/read accepts target: {connectorId, linkId}". Repo tree shows crates `app-server`, `app-server-client`, `app-server-daemon`, `app-server-protocol`, `app-server-transport`, `app-server-test-client`.

## CLAIMS

1. CLAIM: A personal Discord bot can read free-form guild text by toggling MESSAGE_CONTENT in the Developer Portal with no review, because the review threshold is now 10,000 unique users (since June 10, 2026), and DMs/mentions to the bot carry content even without the intent. - RISK: low; policy moves (it changed from servers to users this year). - SOURCES: 1a, 1b, 1c. - COUNTER: the FAQ snapshot still states the old "100 or more servers" rule; treat it as historical. - PRIMARY: docs.discord.com gateway page + privileged-intent-review guide (live).
2. CLAIM: Discord interactions force a 3-second initial ack and a 15-minute followup window, so the channel<->gateway contract must ack-then-defer (type 5) and route anything slower than 15 minutes back through normal channel messages, not the interaction token. - RISK: medium if the brain's latency is unbounded. - SOURCES: 1d. - COUNTER: none on the page; the only escape is deferral. - PRIMARY: interactions page (live).
3. CLAIM: Any Discord voice path built after March 1, 2026 must speak DAVE (MLS group, per-sender ratcheted keys, `max_dave_protocol_version` in Identify); Discord's own docs do not document voice receive, so a from-scratch bot voice-receive path is high effort. - RISK: high for a Phase-1 "Discord voice" plan. - SOURCES: 1e, 1f. - COUNTER: the rendered text is forward-looking ("we will only support ... starting on"); I have no rendered evidence of actual enforcement, and OpenClaw's docs index advertises "Realtime Discord voice channels", so at least one library stack already handles it. - PRIMARY: voice-connections page + change-log 2025-09-02 entry (live).
4. CLAIM: LiveKit is a viable self-hosted transport for the actor side (Apache-2.0 SFU, `livekit-server --dev`, agents register as an "agent server" and get dispatched per room), with a semantic turn-detector default and VAD-only fallback for uncovered languages. - RISK: medium for Korean turn detection (language coverage not on the rendered page; LiveKit Inference is Cloud-only). - SOURCES: 2. - COUNTER: self-hosting shifts STT/TTS to plugins you operate. - PRIMARY: docs.livekit.io agents overview + turns page (live).
5. CLAIM: Pipecat gives provider-free P2P WebRTC (SmallWebRTCTransport, aiortc, STUN/TURN only across networks) and local CPU turn detection (Smart Turn v3, ONNX, <100 ms, default since v0.0.102, 23 languages) under BSD-2. - RISK: low-medium (Korean among the 23 not confirmed on page; aiortc scaling unknown). - SOURCES: 3. - COUNTER: "For production deployments across different networks, you may need to configure STUN/TURN servers". - PRIMARY: docs.pipecat.ai SmallWebRTC + Smart Turn pages (live).
6. CLAIM: Home Assistant already exposes a reusable voice front-end contract: `assist_pipeline/run` over the HA WebSocket with selectable stages (wake_word/stt/intent/tts, 300 s default timeout), Wyoming for local STT/TTS/wake services (JSONL+PCM over TCP, no auth/encryption by design), and Voice PE hardware with on-device microWakeWord that ships with "Hey Jarvis". - RISK: low; Wyoming is LAN-only by design. - SOURCES: 4. - COUNTER: Speech-to-Phrase is intent-only, "not able to process general speech". - PRIMARY: developers.home-assistant.io pipelines page + OHF-Voice/wyoming README (live).
7. CLAIM: OpenClaw's Gateway is a single always-on process on one multiplexed port (WS control/RPC + OpenAI-compatible HTTP), loopback and auth-required by default, with one trust boundary per gateway (explicitly not multi-tenant); nodes join with `role: "node"` and `node.invoke`; wake words are a Gateway-owned global list; Talk supports native STT/TTS loop, client-owned WebRTC, Gateway-relay, and transcription-only sessions. - RISK: low (docs-derived, not exercised). - SOURCES: 5. - COUNTER: "Agents with message-tool access can send across conversations and channel providers by default" is a cross-channel leak unless restricted. - PRIMARY: docs.openclaw.ai gateway/nodes/talk/security pages (live).
8. CLAIM: Codex app-server is a JSON-RPC 2.0 control surface (stdio JSONL default; WebSocket experimental and unauthenticated off-loopback by default; unix socket) with an initialize -> thread/start -> turn/start -> item/* stream -> turn/completed lifecycle and server-initiated approval requests (`item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, `item/permissions/requestApproval`) the client must answer. - RISK: medium - marked experimental, "v2 schema", and the README on main is a changelog of behavior shifts. - SOURCES: 6. - COUNTER: docs say CI/automation should use the Codex SDK instead. - PRIMARY: developers.openai.com/codex/app-server (live, served from learn.chatgpt.com).

## EXPAND

- LEAD: Discord DAVE enforcement status after 2026-03-01 - WHY: decides whether Phase-1 Discord voice is feasible without an MLS implementation - ANGLE: render the Discord blog/help-center enforcement notice and the discord.js / @discordjs/voice DAVE support pages (libdave bindings); render docs.openclaw.ai/channels/discord/voice-channels to see which library it relies on.
- LEAD: LiveKit turn-detector language list - WHY: Korean coverage decides turn-detector vs VAD-only - ANGLE: render https://docs.livekit.io/agents/logic/turns/turn-detector/ and the "E2EE with agents" page.
- LEAD: Pipecat smart-turn model repo - WHY: the "23 languages" list lives in the source repo - ANGLE: GitHub pipecat-ai/smart-turn README.
- LEAD: OpenClaw Gateway protocol chapter (transport, handshake, RPC methods, device/node/approval methods, versioning, auth) and "Building a Gateway client" - WHY: this is the literal channels<->gateway<->brain contract surface - ANGLE: render docs.openclaw.ai/gateway/protocol* pages; compare with Codex app-server's approval request/response shapes for a shared approval contract.
- LEAD: HA Assist pipeline event stream (stt-start/intent-progress/tts-end) and wyoming-satellite - WHY: reusing HA as the voice front-end needs the full event contract - ANGLE: remainder of the pipelines dev page + OHF-Voice/wyoming-satellite README.
- LEAD: Discord "You Might Not Need a Privileged Intent" guide - WHY: it lists the interaction-based alternatives that avoid MESSAGE_CONTENT - ANGLE: https://docs.discord.com/developers/gateway/you-might-not-need-a-privileged-intent.
- DEAD END: support-dev.discord.com - Cloudflare challenge blocks headless Chrome (Korean-locale challenge page); use Wayback (done) or the user's attached browser.
- DEAD END: github.com/openai/codex codex-rs/app-server/README.md - no longer a protocol overview (running notes only); the protocol doc is the developer site. `codex-rs/app-server-protocol/README.md` is 404.
- DEAD END: docs.pipecat.ai/getting-started/overview and /server/utilities/smart-turn/* - 404; content moved to /overview/introduction and /api-reference/server/utilities/turn-detection/smart-turn-overview.
- DEAD END: docs.discord.com/developers/tutorials/getting-started-with-privileged-intent-review - 404; live path is /developers/gateway/getting-started-with-privileged-intent-review.