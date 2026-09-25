# lead: user's local Hermes Agent voice setup (read-only, secrets redacted)
Install: Hermes Agent v0.21.3 (2026.9.14) at ~/.hermes; gateway running (gateway.sock, discord_threads.json -> Discord connected).
Config (~/.hermes/config.yaml):
- LLM: custom provider 'local-mlx' -> base_url http://localhost:23244/v1 (user's mlx-serve), model Qwen3.5-9B-MLX-4bit. => the 'local OpenAI-compatible endpoint' pattern is already in use.
- stt: enabled, language: en (!), local.model: base (faster-whisper), openai.model whisper-1. => for Korean: set language ko (or ''), model large-v3-turbo; faster-whisper runs CPU int8 on Mac (no Metal) - MLX whisper measured 15x RT warm is the faster local path (HERMES_LOCAL_STT_COMMAND / stt command provider can call it).
- tts: no section -> DEFAULT_PROVIDER 'edge' (tools/tts_tool.py:100) = Microsoft Edge online voices (free, cloud). Not local today.
How Hermes structures voice (source + docs):
- Provider registry: built-ins (edge, openai[base_url override], elevenlabs, gemini, mistral, minimax, xai, deepinfra, neutts, kittentts, piper) + 'command providers' (tts.providers.<name>.command with {input_path}/{output_path}/{voice}; secrets scrubbed from env; voice_compatible opt-in) + Python plugins (register_tts_provider, warm()/release()).
- Warm/release leases: local engines preload when a surface turns speech on and unload when the last lease ends (memory budget) - docs tts.md 'Warm-up and unload'.
- Per-provider char caps -> ordered chunking; tts_text_normalize.py; Opus/OGG conversion (native-opus vs ffmpeg set) for voice bubbles; byte sniffing (WAV in .ogg = 0-second bubble).
- STT: local faster-whisper / whisper CLI / HERMES_LOCAL_STT_COMMAND; hallucination-phrase filter (26 phrases + regex); language hint precedence.
- Desktop client-direct audio (fetch /api/audio/voice-config, call provider directly, only text to gateway) vs relay fallback for gateway-only providers; gpt-live-1 full-duplex mode delegates work to agent turns.
Probe of mlx-serve with Hermes 'openai' TTS shape (verify-mlx-serve-tts.md): accepts voice/lang_code/response_format params but ALWAYS returns audio/wav (RIFF) -> response_format ignored. => wiring mlx-serve as Hermes 'openai' provider risks 0-second voice bubbles; use a command provider (curl -> wav -> ffmpeg -> ogg/opus, voice_compatible: true).
