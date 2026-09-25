# home-vision addendum: wiring local mlx-serve into HA Assist
- wyoming_openai (roryeckel) bridges HA Wyoming STT/TTS to any OpenAI-compatible endpoint (http://host.docker.internal:23244/v1), streaming STT + chunked TTS.
- openai_tts (HACS, sfortis) = TTS entity with custom OpenAI-compatible endpoint.
- HA core OpenAI integration refuses non-official endpoints.
- STT: mlx-serve has none -> local whisper server behind the same bridge, or HA faster-whisper Wyoming container.
- Contract impact: none (backend choice is an HA pipeline setting).
