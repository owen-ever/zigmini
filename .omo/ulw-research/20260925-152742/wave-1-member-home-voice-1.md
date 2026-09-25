# home-voice batch 1 (Fable) - wake word / VAD / turn
- Porcupine: Korean first-class; custom keyword by typing phrase in Picovoice Console; vendor benchmark FA fixed 1/10h, 10 dB SNR, keywords incl 'jarvis'; free tier personal/non-commercial [github.com/Picovoice/porcupine, picovoice.ai/docs/benchmark/wake-word/]
- openWakeWord: English shipped models; custom via synthetic TTS samples (Piper, no Korean voice -> use Korean TTS); target <5% FR, <0.5 FA/h (author) [github.com/dscripka/openWakeWord]
- microWakeWord: ESP32-S3 (HA Voice PE) [github.com/kahrendt/microWakeWord]
- Silero VAD <1ms/chunk, MIT [github.com/snakers4/silero-vad]
- Pipecat Smart Turn v3: 23 langs incl Korean, ~8M params, int8 8MB, ~65ms cloud CPU (vendor) [github.com/pipecat-ai/smart-turn]
- LiveKit turn detector: 14 langs incl Korean; v1-mini local CPU <500MB [docs.livekit.io/agents/build/turns/turn-detector/]
- Gap: no Apple-Silicon latency published for turn detectors.
