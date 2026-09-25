# verify-supertonic-korean-m4pro
Claim: vendor says Supertonic runs 'up to 167x faster than real-time on M4 Pro' (Supertonic 1); Korean supported in Supertonic 3.
Env: Apple M4 Pro, macOS (Darwin 27.0.0), CPU ONNX Runtime (onnxruntime        1.23.1
tts-onnx           1.0.0     /private/tmp/supertonic/py), repo supertone-oss-archive/supertonic @ 1e9799e964ea4c0dad7cde993b65c3c813a7b373, model supertonic-3 @ aafc6e32416a594460b32413efc49d7fe4ce6d46, LICENSE MIT (code).
Command: uv run example_onnx.py --voice-style ../assets/voice_styles/F1.json --lang ko --n-test 3 --text "redacted님, 오늘 오후 세 시에 회의가 있습니다. 빌드는 성공했고 테스트 이백열두 개가 모두 통과했어요."
Output (per run: audio seconds, synth seconds, x real-time):
- run1: 7.93s audio / 1.85s synth = 4.3x RT
- run2: 7.93s audio / 1.29s synth = 6.1x RT
- run3: 7.93s audio / 1.30s synth = 6.1x RT
Whole process wall 5.62 s (incl. model load), peak RSS ~595 MB.
Verdict: PARTIAL. Korean synthesis works on-device on M4 Pro CPU at ~6x real-time warm (first run 4x) with default 8 steps - comfortably real-time for JARVIS replies, but far below the vendor's '167x' (that figure is for Supertonic 1 / likely different steps/length). Audio quality not judged here (listen: results/*.wav).
