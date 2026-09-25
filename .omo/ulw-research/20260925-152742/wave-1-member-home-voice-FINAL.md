# home-voice FINAL (Fable) digest
- Wake word on CLIENT (app, Porcupine Korean) -> Mac never needs a mic path; home and outside share one code path.
- VAD Silero; turn: Smart Turn v3 (ko) / LiveKit v1-mini (ko); AEC via AUVoiceProcessingIO or WebRTC AEC.
- STT: HiKE table; RTZR leaderboard; engines whisper.cpp/MLX/WhisperKit/SpeechAnalyzer/Qwen3-ASR; cloud gpt-4o-transcribe $0.006/min (best measured Korean CER).
- TTS: Supertonic 3 (archived; Pipecat plugin), MeloTTS, CosyVoice 3, Chatterbox, ElevenLabs Flash v2.5 (~75ms, no number normalization default), gpt-4o-mini-tts (English-optimized voices).
- S2S: gpt-realtime $32/$64 per 1M audio tokens, no Korean eval; Gemini Live ko-KR supported, $3/$12 per 1M. Verdict: cascade default, S2S as switchable mode.
- Frameworks: Pipecat (MLX Whisper, Supertonic plugin, Smart Turn, SmallWebRTC P2P) > LiveKit Agents (self-host needs public domain/TURN) ; Wyoming only as HA satellite bridge.
- Korean pitfalls: code-mixing, CER not WER, numerals (ITN/TN layer), STT must report 'ko', honorific register matches voice.
- UX parity: same app is the mic/speaker at home (wall iPad) and outside; differences only network path + activation.
- RECOMMEND Design A: Pipecat core on Mac + SmallWebRTC P2P + Tailscale; B LiveKit Cloud if non-tailnet devices; C S2S as mode.
## EXPAND (ids) E1 measure Korean CER on M4 Pro; E2 Qwen3-ASR MLX ports; E3 Supertonic license/quality; E4 Chatterbox Korean pack; E5 Typecast; E6 S2S Korean trial; E7 turn detector latency + -요 endings; E8 RTZR date/latency; E9 Korean microWakeWord; E10 SmallWebRTC over Tailscale cellular.
