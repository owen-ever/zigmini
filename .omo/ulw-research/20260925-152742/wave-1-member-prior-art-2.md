# prior-art interim 2 (Fable)
## OpenClaw architecture (docs.openclaw.ai/concepts/architecture, /gateway/protocol, /nodes/talk, /gateway/security)
- One Gateway per host owns all messaging surfaces; loopback :18789. All else = WS clients w/ role+scope: operators vs nodes (camera.*, screen.record, location.get, canvas.*, talk.*).
- Wire: JSON frames; first 'connect'; req/res + event{seq,stateVersion}; events not replayed; idempotency keys for side effects; TypeBox->JSON Schema->Swift; N-1 version window.
- Trust: device identity + signed challenge; pairing approval for non-loopback; gateway.auth for all.
- Talk: native on-device ASR -> gateway chat -> talk.speak TTS; iOS realtime client-owned WebRTC to OpenAI realtime with gateway-owned control; tools/transcript on gateway; 8 realtime sessions, 30-min TTL.
- Security statement: one trust boundary per gateway; ships security audit.
## Incidents
- CVE-2026-25253 (NVD): gatewayUrl from query string -> auto WS connect sending token; CVSS 8.8; patched <24h. hunt.io 17.5k exposed panels (98.6% cloud hosts). CVE-2026-24763/25157 cmd injection; CVE-2026-35634 canvas auth bypass; CVE-2026-45006. Kaspersky 'unsafe'. ClawHavoc: 341/2,857 malicious ClawHub skills (thehackernews), later 1,184+.
## Wyoming / HA Assist
- JSONL header + PCM payload; events audio-*, transcribe/transcript, synthesize, detect, run-pipeline, satellite info; port 10700 zeroconf; NO auth/encryption by design (trusted LAN).
## Hermes / Letta / Pipecat / Leon / JARVIS projects
- Hermes Agent: one agent loop, one gateway, many surfaces; session per user+platform+thread; all platforms share one SQLite WAL state.db (FTS5) + MEMORY.md; /approve from any platform; per-platform toolsets.
- Letta: memory as git repo (MemFS); channel adapters Inbound/OutboundChannelMessage.
- Pipecat: frame pipeline transport.in->stt->llm->tts->transport.out; WebRTC/WebSocket transports.
- Leon: web client <-> Node core WS; hotword->ASR->NLU->skills->TTS.
- OpenJarvis (Stanford), fedcal/Open-Jarvis WIP.
