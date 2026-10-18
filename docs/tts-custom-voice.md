# 지그 커스텀 목소리 (클로닝) — 다음 작업용 참고

2026-09-28 목소리 비교 결과, 지금 게이트웨이는 **D안(Qwen3-TTS CustomVoice 기본 화자 `sohee`)** 을 씁니다.
원하는 목소리를 직접 만들어 쓰는 "커스텀 목소리"는 아래 내용을 바탕으로 나중에 붙입니다.

## 지금 구조

- 게이트웨이 → `host/tts-server/server.py`(포트 23245, uv 스크립트, mlx-audio 0.5.6) → `generate_custom_voice(speaker, language)`.
- 화자는 `ZGW_TTS_VOICE`(`~/.zigmini/config.env`, 기본 `sohee`)로 바꿉니다. 서버가 모르는 화자면 400 `unknown_voice:<이름>`.
- CustomVoice 기본 화자 9개 중 한국어는 `sohee` 하나입니다.
- mlx-serve(23244)는 Hermes용으로 그대로 둡니다. mlx-serve 는 CustomVoice 의 speaker 를 무시해서(모든 화자가 같은 소리) D안에 못 씁니다.

## 커스텀 목소리를 만드는 두 방법 (둘 다 시험 완료, 샘플은 Notion "TTS 목소리 비교 (9/28)")

| 안 | 방법 | 속도(브리핑 1청크, D=11.4s 기준) | 비고 |
|---|---|---|---|
| C2 | **Base 모델 + 기준 음성 복제**: `ref_audio`(24kHz WAV) + `ref_text`(그 음성의 정확한 대본) | 14.0s (약 1.2~1.5배) | 음높이 안정. 대본 없이 복제(C, mlx-serve `ref_audio`)는 약 4배 느림 |
| E | **VoiceDesign 으로 목소리 설계 → 그 결과를 C2 방식으로 복제**: `generate_voice_design(instruct="20대 후반 한국 여성, 차분하고 또렷…")` 로 기준 음성 1개를 만들고 고정 | 12.8s | 설명 문장만 바꿔 원하는 목소리를 만들 수 있음. 기준 음성을 한 번 만들면 이후는 C2와 같음 |

호출 예(mlx-audio):

```python
m = load_model("~/.mlx-serve/models/mlx-community/Qwen3-TTS-12Hz-1.7B-Base-bf16")
m.generate(text=t, ref_audio="reference.wav", ref_text=REF_TEXT, lang_code="korean", max_tokens=len(t) * 3 + 60)

d = load_model("~/.mlx-serve/models/mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-8bit")
d.generate_voice_design(text=REF_TEXT, language="korean", instruct=DESIGN, max_tokens=...)
```

## 붙일 때 할 일 (제안)

1. `host/tts-server/server.py` 에 모드 추가: `TTS_MODE=preset|clone`. clone 이면 Base 모델을 올리고 `TTS_REF_AUDIO`, `TTS_REF_TEXT` 로 복제.
2. 기준 음성은 `~/.zigmini-gateway/voices/<이름>.wav` + `<이름>.txt`(대본)로 두고, 요청의 `voice` 를 이 이름으로 받게 하면 앱에서 목소리를 고를 수 있음.
3. VoiceDesign 으로 새 기준 음성을 만드는 스크립트(설명 문장 → wav+txt 저장)를 따로 둠. 모델 두 개(2.9GB씩)를 동시에 올리지 말고 설계 → 해제 → 복제 순서로.
4. 앱/웹에 목소리 선택 옵션이 필요하면 게이트웨이 `ttsVoice` 를 요청별로 넘기도록 확장.

## 함정

- temperature 를 낮추면(0.3) 같은 말을 max_tokens 까지 반복합니다("감사합니다" x N). 기본값을 두고 `max_tokens = 글자수*3+60` 으로 막습니다.
- 기준 음성은 24kHz 여야 합니다(speaker encoder 제한). 대본(`ref_text`)이 음성과 다르면 품질이 떨어집니다.
- 한 프로세스에서 MLX 추론을 동시에 돌리면 안 됩니다(서버가 lock 으로 한 번에 하나씩 처리).

## 자료 위치

- 생성·분석 스크립트, 기준 음성: `~/.zigmini-gateway/research/tts-2026-09-28/` (`gen_mlxaudio.py`, `f0.py`, `reference-low.wav`=C/C2 기준, `reference-designed.wav`=E 기준, `listen/` 비교 샘플)
- 모델: `~/.mlx-serve/models/mlx-community/Qwen3-TTS-12Hz-1.7B-{Base-bf16,CustomVoice-8bit,VoiceDesign-8bit}`
