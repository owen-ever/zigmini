# 울트라·스웜 버튼: 물결치는 투명 유리 (작업 270511de, 개선 709, 버그 708)

2026-12-23 KST에 모은 증거입니다. 그림(PNG)과 로그는 저장소에 올리지 않고 작업한 맥에만 둡니다.

| 폴더 | 내용 | 다시 하는 방법 |
| --- | --- | --- |
| `cpu/` | 웹 버튼의 CPU. `three/`는 3.0.0-beta, 시안, 고친 웹을 번갈아 잰 값, `web-1x.json`은 보임·멈춤·숨음의 값 | `cpu/three.sh`, `cpu/measure.ts` |
| `look/` | 시안, 웹, 앱의 비교 그림을 만드는 도구와 웹 글자 대비의 값 | `look/compare.ts`와 `look/sheet-all.json` |
| `app-measure/` | 가상 폰(API 33, 31)의 CPU와 프레임 시간, 실제 폰에서 잰 3.0.0-beta의 값 | `app-measure/measure-app.ts`, `app-measure/look-check.sh` |
| `stage/` | 앱 버튼을 시안과 같은 배경과 순간으로 찍는 시험용 화면과 빌드 | `stage/build-stage.sh`, `stage/shoot-app.ts` |
| `emulator/` | 이 작업만 쓰는 가상 폰(API 33, 31, 26) | `emulator/prepare.py`, `emulator/emulator.sh` |
| `gate/` | `launchctl` 대역을 두고 운영 게이트웨이와 브리지를 지켜보며 시험을 돌리는 도구 | `gate/run-gate.sh` |

## 확인하지 않은 것

- 안드로이드 8~11(API 26~30)에서 본 앱 버튼의 모습. 시험은 API 35에서 돌고, 눈으로 본 것은 API 33과 31입니다. 가장 낮은 API 26의 가상 폰은 준비했습니다.
- 사파리와 파이어폭스에서 본 모습. 이 브라우저에서는 가장자리가 휘지 않고 뒤가 흐려지기만 합니다(코드 `bendsBackdrop`).
- 실제 폰에서 잰 새 버튼의 CPU. 운영자의 폰에서 따로 잽니다.
