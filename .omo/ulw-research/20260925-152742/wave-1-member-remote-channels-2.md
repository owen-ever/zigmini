# remote-channels interim 2 (Fable) - alternatives
- Telegram: Bot API 10.3; voice notes both ways (OGG/Opus); 50 MB send/20 MB download; ~1 msg/s per chat; forum topics = thread-per-task; inline keyboards (no 3 s token death); no voice-chat API. Best fallback channel.
- Slack: Socket Mode no public URL; 3 s ack, response_url 5x/30 min; no voice. Skip.
- Matrix: Element Call on MatrixRTC + LiveKit SFU (MSC4195) -> a LiveKit Agents bot could join (inference); self-host 3-4 services. 'App without an app' option.
- Signal: signal-cli only (unofficial, phone number per bot, ToS risk). Not daily driver.
- iMessage: BlueBubbles needs SIP off, stale on macOS 26 (issues #777, #832); imsg (openclaw/imsg) NDJSON/JSON-RPC, Full Disk Access, macOS 27 maintained (0.15.9 2026-09-24); OpenClaw removed BlueBubbles. Dedicated JARVIS Apple ID on the Mac -> Siri/Watch/CarPlay/AirPods dictation natively = near-home UX outside. Risk: Apple ToS gray zone, AppleScript send breakage.
- KakaoTalk: Message API send-only between users of same app (incl. 나에게 보내기) -> no personal inbound bot; Open Builder = business channel (unverified).
- Cross-channel voice-note pattern: inbound voice note -> local STT -> brain -> reply text + voice note in the SAME local TTS voice.
