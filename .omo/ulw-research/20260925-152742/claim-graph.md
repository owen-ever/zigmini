# Claim graph

## verified-claims
Code-verified (executed this session): C1, C2, C3b, C20, C26, C28, C31, C33, C39, C41(probe), C49 -> verify-*.md
High-risk non-code cleared (>=2 independent domains, counter-search done, primary source, dated):
- C5 (revised) Discord voice receive unofficial; JS 0.19.2 works; re-key risk; voice messages v1 [docs.discord.com, github.com/discordjs, github.com/NousResearch] counter: skeptic R7
- C11 gateway must not be publicly exposed [nvd.nist.gov, cveawg.mitre.org, hunt.io, kaspersky.com] counter: skeptic R5 (CVEs predate owner's version -> used as exposure lesson only)
- C13 approvals only with read-only/ask preset; reply is JSON-RPC response [local senpi source x2 observers, learn.chatgpt.com upstream]
- C15 Korean code-switching 3-13x worse (read speech caveat) [arxiv.org, aclanthology.org] counter: skeptic R9
- C29 continuous cloud VLM ~$200/mo vs event-driven <$1 (DERIVED) [platform.openai.com, openrouter.ai]
- C43/C44/C45 owner-only access, Tailscale Serve, tiers outside the model + OS containment [docs.discord.com, tailscale.com, genai.owasp.org, simonwillison.net, docs.openclaw.ai] counter: skeptic R8
Unresolved / partial annex: C10 gateway shape (deferred to settle test), C18 vendor CER numbers (vendor-run), C35 HA discovery under Docker-on-Mac, live omo approval E2E (source-verified only)
Refuted annex: 'bot voice receive broken' as stated (R7); 'live voice through omo ThreadRealtime' (C49/R13); 'Supertonic 167x RT' for v3 default (R2); approval reply as notification (R1); '100 servers' intent rule (R4, historical)


## Nodes

### C1 omo is drivable by an external brain via app-server (Codex JSON-RPC; stdio/ws loopback+bearer/unix socket) or --mode rpc
type: code · risk: high · intents: I2 · support: O4,O5,O7 · contra: none · groups: G-local-docs, G-exec · counter: probed -32601 boundary, still drivable · primary: senpi docs/app-server.md · status: supported (code-verified, verify-omo-app-server.md)
### C2 omo defaults to no approvals (approval_policy never, danger-full-access); no built-in sandbox
type: code · risk: high · intents: I6 · support: O4,O5,O6 · groups: G-local-docs, G-exec · primary: docs/security.md · status: supported · implication: approval tiers belong in zigmini + permissionPreset + OS isolation
### C3 omo sessions are JSONL files (portable), stored under agent dir sessions/<encoded-cwd>/
type: code · risk: normal · intents: I7,I8 · support: O5, docs/sessions.md L7 · status: supported; override mechanism partial

### C4 Lessons from user's OpenClaw: state must be path-relative (one env-rooted data dir), exportable while running, secrets separate from config
type: causal/design · risk: normal · intents: I7,I8 · support: O8 · groups: G-local-openclaw (single) · exception: first-party observation of the user's own install · status: supported (single-source exception)

### C3b omo session store relocation: OMO_CODING_AGENT_SESSION_DIR is honored by app-server (flat dir of *.jsonl); `--session-dir` arg and SENPI_CODING_AGENT_SESSION_DIR are ignored in app-server mode (omo 5.0.0-0.beta.90 / senpi 2026.9.24-3)
type: code · risk: normal · intents: I7,I8 · support: verify-omo-app-server.md probe · status: supported (code-verified, version-pinned)

### C5 Discord voice channels are an unreliable JARVIS voice path in 2026: DAVE E2EE mandatory since 2026-03; bot audio receive broke in major libs (sending still works)
type: dated/technical · risk: high · intents: I1,I9 · support: O11,O12 · groups: G-discord-docs, G-community · counter-search: pending (was receive fixed? discordjs#11419, siiplasplas/discord-dave-voice-receive shows a workaround exists) · primary: docs.discord.com voice-connections · status: partial (pending counter-search + skeptic)
### C6 Discord interactions: initial response within 3 s, token valid 15 min -> approval buttons must ack immediately (deferred) and long actor turns must post via bot messages, not interaction followups
type: technical · risk: normal · support: O10 · primary: discord.com docs · status: supported

### C7 In the user's OpenClaw, the biggest operational failures were model-provider timeouts/rate limits/OAuth refresh and the derived memory index (FTS module missing, locked DB, 6.4 GB), not the channel layer
type: causal · risk: normal · support: O8,O14 (two lanes, same files -> one source domain, two observers) · status: supported (single-source exception: user's own logs are the primary)
### C8 Design implication: keep canonical memory in plain files (markdown/JSONL) and treat indexes (FTS/vector) as disposable, rebuildable caches excluded from export
type: design · risk: normal · intents: I7,I8 · support: O14 + portability member (pending) · status: partial

### C9 Korean wake word + turn detection are available off-the-shelf: Porcupine supports Korean custom keywords; Pipecat Smart Turn v3 and LiveKit turn detector both list Korean
type: technical · risk: normal · intents: I3 · support: home-voice batch1 (github.com/Picovoice, github.com/pipecat-ai, docs.livekit.io) · groups: vendor docs x3 independent · status: supported (vendor-stated; latency on M4 unmeasured)

### C10 Converged prior-art pattern: ONE gateway process owns channel adapters + sessions; devices (voice/camera) attach as typed nodes/satellites; voice media rides a separate realtime transport while control/tools/transcript stay at the gateway
type: design · risk: normal · intents: I5,I9 · support: OpenClaw docs [26-28], Hermes [35], Wyoming [33,34], Pipecat [37] · groups: 4 independent projects · counter: Leon single-process monolith (still single core) · status: supported (pending skeptic)
### C11 Exposing an agent gateway to the internet is the dominant real-world failure (OpenClaw CVE-2026-25253, 17.5k-135k exposed instances) -> JARVIS gateway must bind loopback/tailnet only; public ingress only via Discord (outbound bot connection) and an authenticated relay
type: security · risk: high · intents: I6 · support: NVD [29], hunt.io [30], kaspersky [31] · groups: G-gov, G-vendor-sec x2 · primary: NVD · status: supported (pending skeptic)
### C12 Wyoming has no auth/encryption by design (trusted LAN) -> home satellites must stay on LAN/tailnet
type: security · risk: normal · support: [33,34] · status: supported

### C13 omo emits approvals to an app-server client only when permissionPreset is read-only/ask (set in settings.json; app-server takes no preset flag); client answers with a JSON-RPC response {id,result:{decision,reason?}}; decline reason is fed back to the model
type: code · risk: high · intents: I2,I6 · support: O15,O16 · contra: O7 (lane said '/responded' notification) -> refuted by source · groups: G-member-A2, G-lead-src · status: supported (source-verified; live turn not executed - model quota)
### C14 'omo app-server' runs bare senpi without the omo plugin; plugin-aware actor path is 'omo daemon' (native RPC over <agentDir>/rpc/rpc.sock, launch spec loads omo extensions)
type: code · risk: normal · support: O15,O16 · status: supported

### C15 Korean STT: on clean Korean, cloud GPT-4o-transcribe (CER 2.5) and local Whisper-Large (3.2) are close; the real risk is Korean/English code-mixing (MER 21.8-43.5, 3-13x worse) -> JARVIS needs a normalizer + custom vocabulary for dev terms regardless of engine
type: numeric · risk: high · intents: I3 · support: HiKE [39] (MEASURED, third party) · counter: vendor claims RTZR [47] / Scribe tier [45] (Korean 'Good' tier, i.e. >10% WER) directionally consistent · groups: G-academic, G-vendor · primary: arXiv 2509.24613 · status: supported (single academic measurement + vendor corroboration of direction) · lineage MEASURED

### C16 Home/outside UX parity is achieved by ONE canonical conversation (session key) that every channel maps into, plus identity linking - not by syncing transcripts (OpenClaw main session, Letta channel->conversation binding, Hermes shared memory+search)
type: design · risk: normal · intents: I9 · support: [48],[53],[55] · groups: 3 independent projects · counter: Hermes per-chat sessions show the alternative (continuity via memory only) · status: supported (pending skeptic)
### C17 Plain-markdown memory files (SOUL/USER/MEMORY + daily notes) are the de-facto portable memory layer across 2026 agents (Hermes imports OpenClaw's; Letta MemFS git repo)
type: design · risk: normal · intents: I7,I8 · support: [53],[55], O14 · status: supported

### C18 Korean conversational STT: Korean-native engines (RTZR 5.91, Naver 7.52 avg CER) beat US clouds (~10-11.5) on AI-Hub sets; clean-read FLEURS gap is small (HiKE). Choose by domain: local Whisper/SpeechAnalyzer for home privacy, RTZR/Clova as optional cloud upgrade
type: numeric · risk: high · support: [58] (vendor-run, published data), [39] academic · counter: vendor bias of [58]; run date unstated · groups: G-vendor(RTZR), G-academic(HiKE) · status: partial (direction supported, exact numbers vendor-run) · lineage MEASURED
### C19 On-device Korean TTS on M4 Pro is viable: Supertonic (vendor 167x RT on M4 Pro, 31 langs incl ko) but repo archived -> maintenance risk; MeloTTS-KR MIT fallback; premium cloud: ElevenLabs Korean
type: technical · risk: normal · support: [60],[61],[64] · status: supported (vendor numbers; archive status is a risk flag)

### C19 (updated) On-device Korean TTS on M4 Pro: Supertonic 3 synthesizes 7.9 s of Korean in 1.3 s warm (6.1x RT, CPU, 8 steps, ~595 MB RSS) - real-time but ~1.3 s to first audio for a 2-sentence reply -> stream by sentence; vendor '167x' not reproduced for this config. Code MIT; weights from archive; repo archived (no maintenance)
type: performance · risk: normal · support: verify-supertonic-korean-m4pro.md (MEASURED, lead), [60] · contra: vendor 167x (Supertonic 1) · status: supported as measured; vendor number REFUTED for Supertonic 3 default config · lineage MEASURED
### C11 (update) NVD verified: CVE-2026-25253 text confirmed; CVE-2026-35634 (Canvas auth bypass before 2026.3.23) confirmed; CVE-2026-24763/25157 NVD API returned empty record -> unverified, not asserted

### C20 JARVIS state in SQLite WAL can be exported consistently while running with VACUUM INTO (or the online backup API) - removes the 'stop gateway to back up' pain from the user's OpenClaw
type: code · risk: normal · intents: I7 · support: [68],[69], verify-sqlite-live-backup.md (3 snapshots integrity ok under continuous writes; sqlite 3.53.4) · status: supported (code-verified)
### C21 Reinstall = declarative: Brewfile (brew bundle) for packages/services + repo of config + restore of one data archive; Litestream optional for continuous off-machine replica
type: design · risk: normal · intents: I8 · support: [70],[71] · status: supported (docs)

### C22 Recommended actor port: zigmini (non-JS) drives 'omo app-server' over unix socket/loopback ws as a Codex app-server client; one thread per conversation/task; dedicated OMO_CODING_AGENT_DIR with permissionPreset read-only; brain owns approval deadline < 15 min; internal actor interface shaped like ACP so Codex/other agents can swap in
type: design · risk: normal · intents: I2,I6,I8 · support: O15,O16, verify-omo-app-server.md, brain-actor FINAL · status: supported (pending skeptic K4)
### C23 Portability gotcha: omo session dir names embed absolute cwd and memory identity uses repo path hash -> keep the same username/paths on the new Mac or set OMO_CODING_AGENT_SESSION_DIR / a fixed workspace path
type: code · risk: normal · intents: I8 · support: brain-actor FINAL (source + fs), verify-omo-app-server.md (encoded-cwd dir observed) · status: supported

### C24 Voice architecture: cascaded pipeline on the Mac (Pipecat: Silero VAD -> Smart Turn v3 ko -> local Whisper-class STT (cloud gpt-4o-transcribe escalation) -> brain -> Supertonic/ElevenLabs TTS), clients connect by WebRTC (SmallWebRTC P2P) over LAN at home and Tailscale outside; wake word runs on the client app; realtime S2S kept as a switchable mode
type: design · risk: normal · intents: I3,I9 · support: home-voice FINAL [23][24][75][76][77], verify-supertonic-korean-m4pro.md · counter: S2S better barge-in (K6 to skeptic) · status: supported (pending skeptic K6)
### C25 Home/outside UX parity for voice: use the SAME client app as mic/speaker at home (wall iPad/phone) and outside; only network path (LAN vs tailnet) and activation (wake word vs push-to-talk) differ
type: design · risk: normal · intents: I9 · support: home-voice FINAL; OpenClaw Talk nodes [28] (phones/Mac as talk nodes) · status: supported

### C26 omo session import works across machines/dirs: a copied session JSONL (581 KB) placed in a fresh OMO_CODING_AGENT_SESSION_DIR, app-server started from a different cwd -> thread/list shows it and thread/resume succeeds. Empty threads (no turns) are never written (lazy persistence)
type: code · risk: normal · intents: I7,I8 · support: verify-omo-session-import.md (executed) · status: supported (code-verified)

### C5 (revised after counter-search) Discord voice-channel RECEIVE is unofficial and fragile post-DAVE: works again on @discordjs/voice 0.19.2 + davey per maintainers (Node, not Bun), broken in the Python public path (voice-recv #64 open), Hermes works via private internals. Discord documents only sending. => Outside voice v1 = Discord voice messages (documented, no intent needed in DM); voice channels = feature-flagged experiment
type: dated/technical · risk: high · support: [6],[81],[84],[85],[8] · contra: earlier O12 'broken' (fixed in JS 0.19.2) · groups: G-discord-docs, G-community(js maintainers), G-hermes-src · counter-search: done by remote-channels · status: supported (revised) 
### C27 A personal DM bot needs no privileged MESSAGE_CONTENT intent; interactions must be deferred within 3 s; long actor turns post new messages (token 15 min); stream by coalesced edits >= 1 s honoring rate-limit headers; 20 MiB uploads since 2026-09-03
type: technical · risk: normal · support: [4],[5],[82],[83] + user's OpenClaw logs (932 double-ack) · status: supported

### C28 Local Korean STT on M4 Pro: MLX whisper-large-v3-turbo transcribes 7.9 s of Korean in ~0.53 s warm (~15x RT); on clean speech the only deviations were numerals (세 시->3시, 이백열두->212, raw CER 0.125) -> local cascade latency budget is dominated by the LLM, not STT/TTS; add Korean ITN/TN
type: performance · risk: normal · intents: I3 · support: verify-mlx-whisper-korean-m4pro.md (MEASURED), verify-supertonic-korean-m4pro.md, HiKE [39] · caveat: synthetic audio, no noise/code-switch · status: supported (measured, narrow scope)

### C29 Camera pipeline must be event-gated: local detector (Frigate on Apple NPU, ~10 ms/frame) produces events; only event frames go to a VLM (local mlx-vlm or cloud Flash-class). Continuous cloud VLM ~ $200/mo/camera at 1 fps vs < $1/mo event-driven (DERIVED)
type: numeric/design · risk: high · intents: I4 · support: [88],[90],[91],[92] + DERIVED arithmetic (vlm-cost-scenarios.csv) · counter: Gemini tile rule not re-verified (per-frame cost could shift ~2x; conclusion insensitive) · status: supported (conclusion robust to 10x error) · lineage DERIVED
### C30 Home Assistant is the device hub (cameras via Frigate, presence, satellites, MCP server for the brain), not the brain; JARVIS talks to HA via its MCP server / websocket; HA's own backup handles its config
type: design · risk: normal · intents: I4,I8 · support: [95],[96],[94] · status: supported (pending skeptic)

### C31 The user's existing local mlx-serve already provides Korean TTS: Qwen3-TTS-12Hz-1.7B via OpenAI-compatible POST /v1/audio/speech, 8.9 s audio in ~3.6 s warm (2.4x RT), intelligible (round-trip STT exact except numerals). No STT endpoint (404). Binds 0.0.0.0 by default -> set --host 127.0.0.1
type: code/performance · risk: normal · intents: I3 · support: verify-mlx-serve-tts.md (MEASURED, executed) · status: supported
### C32 Recommended voice stack (revised by user steering 3): local-first. TTS = mlx-serve Qwen3-TTS (primary, already running) with Supertonic 3 as low-latency fallback (6.1x RT); STT = MLX whisper-large-v3-turbo (15x RT warm) or Apple SpeechAnalyzer; cloud only as optional escalation (references: gpt-4o-transcribe $0.006/min, RTZR/Clova for Korean conversational STT, ElevenLabs Flash v2.5 / OpenAI gpt-4o-mini-tts for TTS)
type: design · risk: normal · intents: I3 · support: C28, C19, C31, home-voice FINAL · status: supported (pending skeptic K6)

### C33 Local event-gated vision on M4 Pro is feasible: Qwen2.5-VL-3B-4bit ~3 s/frame warm (MEASURED); larger 12B vision model refused to load (503 OOM preflight) while TTS was resident -> plan a model-residency budget (one resident chat model, TTS, STT; VLM on demand) and prefer structured English VLM output (3B leaked Chinese characters into Korean)
type: performance · risk: normal · intents: I4 · support: verify-local-vlm-m4pro.md (MEASURED) · status: supported (narrow)

### C34 Vision privacy contract: raw video stays in Frigate/go2rtc on an isolated camera network; only text events (+ LAN snapshot refs) reach the brain; images leave only through one logged vlm.query with per-camera local/cloud policy
type: design · risk: normal · intents: I4 · support: home-vision FINAL [88],[89] · status: supported
### C35 Home devices: start with everything on the M4 Pro (OrbStack + HA Container + Frigate + host Apple NPU detector); move HA/Frigate to an always-on box when Mac sleep or USB radios bite; contract unchanged. Risk: HA Container discovery (mDNS) under Docker-on-Mac unverified; HA officially supports macOS only as HAOS VM
type: design · risk: normal · intents: I4,I8 · support: [88],[99], home-vision FINAL · status: partial (discovery risk open)

### C36 Channel choice: Discord stays primary (text, threads, approval buttons, voice messages); Telegram is the cheapest drop-in second channel (same thread/voice-note semantics); KakaoTalk has no personal inbound bot API; iMessage via imsg + a dedicated JARVIS Apple ID is the strongest 'outside feels like home' option (Siri/Watch/CarPlay dictation) but ToS-gray and macOS-upgrade-fragile
type: design · risk: normal · intents: I1,I9 · support: [102],[103],[108],[109],[110], remote-channels interim 2 · status: supported (pending skeptic)
### C37 Outside voice baseline across channels = voice notes: inbound OGG/M4A -> local STT -> brain -> text + voice note rendered by the same local TTS voice; no WebRTC needed until the app
type: design · risk: normal · intents: I9 · support: [81],[102], C31 · status: supported

### C38 Room satellites (HA Voice PE etc.) can use the user's local mlx-serve TTS through a Wyoming<->OpenAI bridge (wyoming_openai) or openai_tts custom endpoint; HA's core OpenAI integration cannot (official endpoint only); backend swap is an HA pipeline setting, no gateway/brain change
type: design · risk: normal · support: [111],[112],[113], C31 · status: supported (docs; not executed)

### C39 mlx-serve /v1/audio/speech stream:true emits progress SSE events and one final complete WAV (no incremental audio) -> sentence-split synthesis in the voice pipeline is required for low time-to-first-audio
type: code · risk: normal · support: verify-mlx-serve-tts.md (executed) · status: supported

### C40 Borrow Hermes' voice-provider pattern for JARVIS: provider registry (built-in + command providers + plugins), warm/release leases for local models, per-provider chunking + Korean text normalization, WAV->OGG/Opus transcoding for voice notes, Whisper hallucination filter, client-direct audio for app clients with gateway relay fallback
type: design · risk: normal · intents: I3,I9 · support: wave-2-lead-hermes-local-voice.md (user's install source + docs), [53],[54] · status: supported
### C41 User's current Hermes voice config is not Korean/local-ready: STT language 'en' + faster-whisper 'base' (CPU); TTS defaults to Edge (cloud). mlx-serve TTS ignores response_format (always WAV) -> integrate via command provider + ffmpeg, not the 'openai' built-in
type: code · risk: normal · support: ~/.hermes/config.yaml read, verify-mlx-serve-tts.md Hermes-compat probe · status: supported

### C42 Dedicated app: native iOS (Swift + LiveKit/Pipecat SDK) for outside voice; PWA only for home HUD / read-only mirror; reach the Mac over Tailscale (UDP P2P, no public surface); Live Activities for approvals/status on Lock Screen; App Shortcut 'Ask JARVIS' for Siri/Action Button; Cloudflare Tunnel only for must-be-public webhooks
type: design · risk: normal · intents: I5,I9 · support: [116]-[126] · status: supported (pending skeptic)

### C43 Owner-only Discord: authorize by user snowflake in the gateway before the model sees anything; DM-only allowlist, bot_public false, no user-install, gateway websocket mode (no inbound endpoint)
type: security · risk: high · intents: I6 · support: [4],[5],[131],[132],[141] · groups: discord docs, openclaw docs, hermes docs · primary: discord.com · status: supported (pending skeptic)
### C44 Reachability: Tailscale Serve (tailnet-only; replace default allow-all policy; disable key expiry on the Mac) keeps JARVIS absent from the internet and lets WebRTC work without TURN; Cloudflare Tunnel only for unavoidable public webhooks
type: security · risk: high · intents: I6,I5 · support: [121],[122],[133],[134],[124],[136] · status: supported
### C45 Action tiers T0-T3 enforced by the gateway/actor from (tool,args), never by the brain; session taint tightens tiers; approvals are single-use owner-checked Discord buttons with <=10 min expiry; T3 needs out-of-band confirm; fail closed when no approver; append-only audit log
type: security/design · risk: high · intents: I6 · support: [127],[128],[129],[130], C2, C13 · status: supported (pending skeptic K4)
### C46 Secrets: sops+age files in the config repo with a backup recipient (not Secure-Enclave-only) survive reinstall; Keychain-only fails the reinstall goal
type: design · risk: normal · intents: I8 · support: [137],[138],[139],[140] · status: supported

### C27 (correction) Privileged-intent review threshold is 10,000 unique users since 2026-06-10 (not '100 servers', which is the 2022 FAQ rule, snapshot only) - personal bot unaffected either way
support: [142] rendered live, [146] snapshot historical · status: supported (corrected)
### C13 (corroboration) Upstream Codex docs: approvals are server-initiated JSON-RPC requests answered with a decision payload; websocket transport experimental/unsupported upstream; non-loopback ws unauthenticated by default -> keep omo app-server on stdio/unix socket or loopback ws with bearer token
support: [143] (independent vendor doc) + O15,O16 · groups now 3 · status: supported

## Post-debate revisions (skeptic lane, R5-R12)
### C10 (revised) Gateway shape: two viable shapes - (A) own zigmini gateway, (B) OpenClaw 2026.9.x as gateway/adapters with zigmini as brain/policy layer and omo via delegation/plugin. Decide by a settle test (2-week OpenClaw bake on this Mac + verify OpenClaw can drive omo app-server). Either way: envelope with origin/trust/thread, signed voice app, omo contained. status: partial (decision deferred to settle test)
### C16 (revised) Parity = one identity + shared memory/recall across channels, NOT one undifferentiated context: per-origin trust tier and separate threads/turn queues (OpenClaw per-origin runtime key; omo approvals are per thread). status: supported
### C5 (revised) Discord voice receive works in @discordjs/voice >= 0.19.2 (PR #11449); residual risk = DAVE re-key deafness (Hermes #77968 open; discord.js #11441 unmeasured). v1 = voice messages; voice channels = option after 30-min soak test. status: supported
### C45 (revised) Tiers enforced outside the model + omo preset read-only/ask are necessary but NOT a boundary: run omo under a separate macOS standard user sharing only the workspace, with egress allowlist; bind approvals to owner id + exact command; voice-originated requests get a lower trust tier. status: supported
### C15/C18 (caveat) All Korean STT numbers are read speech or vendor-run; the engine choice must be settled with ~200 owner-recorded utterances (far-field + phone, Korean with English terms). status: partial
### C21 (revised) Reinstall: data layer via VACUUM INTO + plain files stands; add: voice/camera process must be a signed .app (SMAppService) because TCC grants pin to code signature and bare launchd processes get silent mic; lockfiles for Python envs (mlx-serve etc.); manifest of embedding model/revision/dimension for index rebuild; re-grant TCC after migration. status: supported
### C24/C32 (reasons revised) Local cascade kept for privacy, offline and the user's existing mlx-serve stack; S2S with brain delegation (Hermes gpt-live, OpenClaw bidi) is a valid switchable mode, not excluded on principle. status: supported

### C47 Gateway event schema v1: one JSON envelope (origin src, session/thread/turn ids, trust) + capability handshake + ~20 event types borrowing Codex app-server (turn/item/approval), AG-UI (lifecycle/state snapshot) and RTVI (voice) names; approvals fan out with one action_id, first answer wins, others retracted (prevents Discord double-ack)
type: design · risk: normal · intents: I5,I9 · support: [159],[160],[161], remote-channels FINAL, C16 revision (origin + trust tier added) · status: supported
### C36 (update) KakaoTalk: feasible only as a KakaoTalk Channel chatbot (Open Builder) behind a public URL with ~5 s fixed skill timeout + callback; text/image only -> not a primary JARVIS channel
support: [110],[162] · status: supported
### C48 Reusing OpenClaw as the gateway does not directly drive omo: OpenClaw attaches external coding agents via ACP (acpx) / A2A, while omo (senpi) exposes no ACP server -> needs an ACP<->app-server bridge (small, 1:1 mapping per brain-actor) ; this narrows but does not eliminate the 'reuse' option
type: code/design · risk: normal · support: brain-actor FINAL (no ACP in senpi), OpenClaw backup acp.backend acpx, [163],[164] · status: supported

### C49 omo app-server does NOT implement the Codex realtime voice lane: thread/realtime/start and appendAudio return -32601 (names exist only in the pinned method list) -> live voice terminates in the gateway's own voice pipeline, not in the actor
type: code · risk: normal · support: verify-omo-app-server.md realtime probe (executed) · contra: remote-channels FINAL claim (schema presence) -> refuted for omo · status: supported
