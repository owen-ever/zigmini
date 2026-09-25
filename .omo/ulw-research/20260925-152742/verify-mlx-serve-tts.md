# verify-mlx-serve-tts (user's running local server)
Claim: the user's already-running local 'mlx-serve' (MLX Core.app, pid 45528) can be JARVIS's Korean TTS.
Probe: GET http://127.0.0.1:23244/v1/models -> audio-capable model: mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16 (3.86 GB). Other models: gemma-4-12b-it-4bit (chat/tools/vision), Qwen3.5-9B-MLX-4bit (chat/tools/vision), flux2-klein-9b-4bit (image). No STT model; POST /v1/audio/transcriptions -> 404.
TTS call: POST /v1/audio/speech {model, input:<Korean sentence>, response_format:"wav", language:"korean", voice:"default"} (OpenAI-compatible) -> audio/wav.
Output: run1 5.93 s (cold load), run2 3.63 s, run3 3.81 s for 8.88 s of audio (~2.4x real-time warm).
Round-trip: MLX whisper-large-v3-turbo transcribed the mlx-serve wav as "redacted님 오늘 오후 3시에 회의가 있습니다. 빌드는 성공했고 테스트 212개가 모두 통과했어요." (raw CER 0.125, numeral orthography only) -> intelligible Korean.
Verdict: CONFIRMED usable as JARVIS local TTS via OpenAI-compatible /v1/audio/speech. Caveats: ~3.6 s per 9 s utterance (slower than Supertonic 1.3 s/8 s) -> stream sentence-by-sentence; STT must come from a separate engine (mlx-whisper / whisper.cpp / SpeechAnalyzer); server binds 0.0.0.0 (LAN-exposed, its own help says default will change) -> run with --host 127.0.0.1 and reach it via the gateway.

## Streaming probe (stream:true, response_format pcm, 3 sentences)
{"ctype": "text/event-stream", "te": null, "first_byte_s": 0.01, "total_s": 4.1, "bytes": 559298, "chunks": 84}

SSE events: 16; events are type 'progress' (Generating audio steps, Decoding audio) and one final 'complete' event carrying the whole WAV (base64) at 3.51 s for a 3-sentence input.
Verdict: stream:true streams PROGRESS only, not audio chunks -> no true incremental audio. The gateway must split replies into sentences and request each sentence separately (time-to-first-audio = synth time of the first sentence, ~1 s for a short sentence at 2.4x RT). 

## Hermes-compatibility probe (Hermes tts.provider=openai + base_url shape)
{"hermes_openai_shape(mp3, voice alloy, lang_code ko)": {"ok": true, "sec": 1.67, "bytes": 184364, "ctype": "audio/wav", "head": "b'RIFF'"}, "opus(for voice bubbles)": {"ok": true, "sec": 1.53, "bytes": 184364, "ctype": "audio/wav", "head": "b'RIFF'"}, "no language": {"ok": true, "sec": 1.54, "bytes": 184364, "ctype": "audio/wav", "head": "b'RIFF'"}}
