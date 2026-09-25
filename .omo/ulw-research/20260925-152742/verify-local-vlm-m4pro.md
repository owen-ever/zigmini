# verify-local-vlm-m4pro
Claim (home-vision estimate, flagged): a 3-4B 4-bit local VLM takes ~1-3 s per 720p frame on M4 Pro.
Run A: user's mlx-serve, model gemma-4-12b-it-4bit (vision), POST /v1/chat/completions with 1280px JPEG -> HTTP 503 "Not enough free memory to load model: weights + warmup headroom exceed what is currently available" (Qwen3-TTS 1.7B bf16 and other processes resident; hw.memsize=25769803776 bytes).
Run B: uv run --with mlx-vlm, mlx-community/Qwen2.5-VL-3B-Instruct-4bit, same image (1280px), prompt Korean one-sentence description, max_tokens 60: load 1.7 s; runs 4.68 s / 2.95 s / 2.95 s.
Output text: "이 사진은 'Supertone Supertonic 3'라는 음성合成 기술을 소개하고 있으며 ..." (correct content; CJK leakage '合成' in Korean output).
Verdict: PARTIAL. ~3 s per frame warm for a 3B 4-bit VLM incl. 60 output tokens - fine for event-gated camera analysis, not for continuous video. Small VLMs leak Chinese characters into Korean -> ask the VLM for English/structured JSON and let the brain phrase Korean. Memory is the binding constraint: LLM + TTS + VLM + STT co-resident on one Mac need a model-residency budget (mlx-serve already enforces a preflight).
