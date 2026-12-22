# 아키텍처 다이어그램

| 파일 | 내용 |
| --- | --- |
| `architecture.html`, `architecture.png` | 전체 아키텍처 (architecture 타입) |
| `work-delegation.html`, `work-delegation.png` | 작업 위임과 보고 순서 (sequence 타입) |

- 도구: [diagram-design](https://github.com/cathrynlavery/diagram-design) 스킬(커밋 `cb80b0d`)의 `template-full.html`과 기본 팔레트입니다. HTML은 자체 완결 파일이고, 웹 글꼴만 Google Fonts에서 받습니다.
- 기준 코드: `dev` `527099e` (2026-10-05).
- PNG는 그 저장소의 export 절차(Playwright headless Chromium, `device_scale_factor=2`)로 HTML의 `<svg>`만 찍었습니다.
- 검사: `self_check.py`, `lint-skin.py`, `verify-geometry.py`, `lint-render.py --fonts`. `lint-render.py`는 `architecture.html`의 SVG가 가로 스크롤 상자 안에 있어 잘림 여부를 재지 못했다는 안내(note)를 냅니다. 실패가 아닙니다.

## 근거 파일

| 다이어그램 요소 | 근거 |
| --- | --- |
| 포트 8700(127.0.0.1)·8701(LAN), 볼륨, STT·TTS 주소, 브리지 주소 | `compose.yaml` |
| LAN 포트와 `redacted`은 앱 전용, 브라우저 요청 403, `/internal/work`, `/api/*` | `src/main.ts` |
| 브리지 WebSocket :18990, 토큰, `omo-rpc.sock`, `omo/current`, 브리지 확장 로드 | `host/omo-bridge/bridge.ts`, `docs/operator.ko.md` "구성"·"보안 메모" |
| 작업 도구가 `POST /internal/work`로 게이트웨이에 보고 | `host/omo-bridge/task-control.ts`, `src/work.ts` |
| 작업 위임 도구와 전달 상태(pending·accepted·rejected·unknown) | `docs/task-routing-design.md` §6–7 |
| main에 미보고 업데이트 알림, `zgw_work_publish` 지시 | `src/hub.ts` (`unreportedWorkUpdates`) |
| 작업 감시자의 상태 요청 | `src/work-watch.ts`, `docs/work-watcher-design.md` |
| SQLite 저장 내용 | `src/store.ts` |
| STT(mlx-whisper :8787), TTS(mlx-audio :23245) | `start.sh`, `host/stt-server/server.py`, `host/tts-server/server.py` |
| LaunchAgent `com.zigmini.gateway`, `com.zigmini.omo-check`(04:00) | `host/launchd/install.sh`, `host/omo-check/check.ts` |
| 모델 공급자 `anthropic-subscription`, `chatgpt-subscription` | `~/.omo/agent/settings.json`, `~/.omo/agent/auth.json`의 공급자 이름만 확인 (저장소 밖) |
| CI job `unit`·`contract`·`android` | `.github/workflows/ci.yml` |

## 묶거나 뺀 것

- main 세션, 작업 세션, 하위 작업은 `OMO RPC 호스트` 노드 안에 묶었습니다. 순서는 `work-delegation`에 있습니다.
- STT와 TTS는 노드 하나로 묶었습니다. `start.sh`가 띄우는 mlx-serve(:23244)는 뺐습니다. 운영 `compose.yaml`이 게이트웨이의 TTS 주소를 :23245로 정하기 때문입니다(`src/config.ts`의 기본값 :23244는 compose 밖 실행용).
- 노션 일정 DB 노드, 그 연결선, 범례의 "에이전트 CLI"는 2026-12-22에 뺐습니다(개선 686). 이때 `architecture.png`는 HTML의 `<svg>`를 1280x600 PDF로 인쇄한 뒤 2560x1200 PNG로 바꿔 만들었습니다.
- launchd, CI, 접근 규칙의 세부는 노드 대신 HTML의 카드에 적었습니다.
- `redacted` 앞의 HTTPS 프록시(요청서에는 nginx proxy manager)는 이 저장소와 이 Mac의 컨테이너에서 확인되지 않아 별도 노드로 그리지 않았습니다. Android 노드의 주소로만 표시했습니다.
