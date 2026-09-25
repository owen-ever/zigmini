# verify-mlx-whisper-korean-m4pro
Claim under test: local Whisper-class STT on the M4 Pro is fast enough for conversational Korean, and Korean numerals are a normalization problem (home-voice pitfall #3).
Env: Apple M4 Pro, uv run --with mlx-whisper, model mlx-community/whisper-large-v3-turbo, language="ko". Input: Supertonic-generated Korean wav (7.93 s) from verify-supertonic-korean-m4pro.md (synthetic speech: optimistic for accuracy).
Reference: "redacted님, 오늘 오후 세 시에 회의가 있습니다. 빌드는 성공했고 테스트 이백열두 개가 모두 통과했어요."
Output (3 runs): text "redacted님, 오늘 오후 3시에 회의가 있습니다. 빌드는 성공했고 테스트 212개가 모두 통과했어요." | run1 28.08 s (includes model download/load), run2 0.53 s, run3 0.55 s | raw CER 0.125 (all errors = numeral orthography: 세 시->3시, 이백열두->212).
Verdict: CONFIRMED. Warm STT = ~15x real-time (0.53 s for 7.9 s audio) on M4 Pro; words perfect on clean synthetic speech; the only 'errors' are Sino-Korean numerals rendered as digits -> an ITN/TN normalization layer is needed for scoring, intent matching and TTS round-trips. Not a measure of real-mic, noisy, code-switched speech.
