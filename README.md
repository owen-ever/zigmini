# zigmini-gateway

zigmini(자비스 역할의 개인 AI 어시스턴트)의 게이트웨이입니다. 클라이언트와 실행 코어(omo) 사이에서 대화 라우팅, 이벤트 기록, 승인 중계, 음성 인식을 맡습니다. 설계는 `docs/design-v0.md`를 보세요.

지금 들어 있는 것:
- 게이트웨이 컨테이너 (Bun + TypeScript)
- Discord 비슷한 웹 개발용 채팅 클라이언트 (게이트웨이가 직접 제공)
- 호스트 STT 서버 (mlx-whisper, OpenAI 호환 `/v1/audio/transcriptions`)
- omo 브리지: omo를 플러그인까지 실린 네이티브 RPC 모드로 띄우고, 컨테이너가 붙을 수 있게 토큰 인증 WebSocket으로 열어 줌

Discord 봇은 아직 없습니다.

## 구성

```
브라우저 (http://127.0.0.1:8700)
   │ WebSocket /ws, POST /api/voice
게이트웨이 컨테이너 ── host.docker.internal ──┬─ omo 브리지  ws://127.0.0.1:18990 (토큰 인증) ── unix 소켓 ── omo --mode rpc (플러그인 포함)
                                              └─ STT 서버        http://127.0.0.1:8787/v1
```

## 처음 한 번 준비

1. **전역 omo에 모델 인증과 기본 모델 설정.** 게이트웨이도 평소 CLI가 쓰는 `~/.omo/agent`의 인증·모델·확장 설정을 공유합니다. 일반 omo에서 로그인하면 됩니다.
   ```sh
   omo
   ```
   게이트웨이의 기존 `~/.zigmini-gateway/omo-agent` 설정·인증은 전역 폴더로 복사하지 않습니다. 대화 기록은 기존 `~/.zigmini-gateway/omo-agent/sessions`에 유지합니다. 게이트웨이는 세션을 열 때 `read-only` 프리셋을 직접 지정하므로 전역 권한 기본값과 관계없이 파일 수정과 셸 실행마다 웹 화면에 권한 요청 카드가 뜹니다.

   웹·앱에서 고른 모델은 게이트웨이 DB에 별도로 저장하고 열린 대화와 이후 생성되는 세션에 적용합니다. 새로고침·재시작·세션 교체 후에도 유지되며, 전역 omo의 기본 모델은 바꾸지 않습니다. 이를 위해 브리지가 `model-control.ts`를 실행 인자로만 로드하고 세션 전용 모델 변경 API를 사용합니다. 전역 확장 설정에는 등록하지 않습니다.

   `omo app-server`가 아니라 네이티브 RPC를 쓰는 이유: app-server 모드는 omo 플러그인 없이 떠서 Anthropic 구독 모델을 못 쓰고, 플러그인을 붙이면 크래시합니다(omo 5.0.0-0.beta.90).
2. **(선택) 뱅크 시스템 연결.** 전역 omo에 이미 연결했다면 같은 확장·MCP 설정을 사용합니다. 새로 연결할 때는 `zigmini integrations install --tool omo --mcp-file ~/.omo/agent/mcp.json --settings-file ~/.omo/agent/settings.json ...`를 쓰고, 브리지를 띄울 때 `ZIGMINI_HOME`, `ZIGMINI_SCOPE`, `ZIGMINI_CONNECTION`을 환경변수로 넘깁니다. 홈 경로는 심볼릭 링크가 아닌 실제 경로여야 합니다.

## 실행

호스트 터미널 1, STT 서버 (첫 실행 때 모델을 내려받습니다):
```sh
cd host/stt-server && uv run server.py
```

호스트 터미널 2, omo 브리지 (omo를 띄우고 토큰 파일을 자동으로 만듭니다):
```sh
bun host/omo-bridge/bridge.ts
```

게이트웨이 컨테이너:
```sh
docker compose up --build
```

그다음 브라우저에서 http://127.0.0.1:8700 을 엽니다.

### 한 번에 켜기 / 끄기 / 점검

```sh
./start.sh          # Docker Desktop, STT, TTS(mlx-serve), omo 브리지, 게이트웨이 컨테이너를 차례로 띄움 (떠 있는 건 건너뜀)
./doctor.sh         # 상태 점검
./doctor.sh --fix   # 이상 있는 서버만 다시 띄움
./stop.sh           # 게이트웨이 컨테이너, omo 브리지, STT 종료 (Docker Desktop과 mlx-serve는 다른 프로그램도 써서 안 끔)
./deploy.sh         # 코드 바꾼 뒤 게이트웨이 컨테이너만 다시 배포: 타입 검사+단위 테스트 → 새 이미지 빌드(기존 컨테이너는 계속 동작) → 교체 → 헬스체크, 실패하면 이전 이미지로 롤백
```

### 게이트웨이가 다시 떴을 때 작업 이어가기

게이트웨이는 omo 세션을 `retain_on_disconnect`로 열기 때문에, 게이트웨이 컨테이너가 재시작돼도 omo는 하던 작업을 계속합니다. 다시 뜬 게이트웨이는 omo에 붙자마자 기록상 끝나지 않은 턴이 있는 대화를 같은 세션 경로로 다시 열어 이렇게 처리합니다.

- 아직 진행 중: 그 세션에 다시 붙어 이후 답을 그대로 이어 받습니다.
- 꺼져 있던 동안 끝남: 세션 기록에서 못 받은 답을 채우고 턴을 마무리합니다.
- omo 쪽에서도 끊김(브리지 재시작 등): "끊긴 지점부터 이어서 하라"는 지시를 자동으로 보냅니다. 한 지시당 최대 2번까지만 하고, 그래도 안 끝나면 알림을 남기고 멈춥니다.

놓친 답은 세션 항목 id 커서(`conversations.omo_cursor`)를 기준으로 찾습니다. 채팅 화면에는 회색 알림 줄로 무엇을 했는지 표시됩니다.

### 로그인할 때 자동 실행 (launchd)

LaunchAgent `com.zigmini.gateway`가 로그인할 때 `start.sh`를 한 번 돌립니다. 계속 감시하며 되살리지는 않으므로, 도중에 죽은 서버는 `./doctor.sh --fix`로 다시 띄웁니다.

리포는 `~/Documents`, `~/Desktop`, `~/Downloads` 밖(예: `~/Developer/zigmini-gateway`)에 있어야 합니다. 이 폴더들은 macOS 개인정보 보호 대상이라 launchd가 띄운 셸이 `Operation not permitted`로 막힙니다. 설치 스크립트가 이 경우 등록을 거부합니다.

**등록** (평소 쓰는 터미널에서 실행하세요. launchd는 셸 PATH를 모르므로 그 터미널의 PATH를 plist에 적어 둡니다):
```sh
host/launchd/install.sh
```
- `~/Library/LaunchAgents/com.zigmini.gateway.plist`를 만들고 바로 등록합니다. 등록하면서 `start.sh`가 한 번 돕니다.
- 다시 실행하면 기존 등록을 지우고 새로 씁니다. 저장소 위치를 옮겼거나 docker/uv/bun/omo/node 경로가 바뀌었으면 다시 실행하세요.

**해제**:
```sh
host/launchd/install.sh --uninstall
```
스크립트가 없을 때 손으로 지우려면:
```sh
launchctl bootout gui/$(id -u)/com.zigmini.gateway
rm ~/Library/LaunchAgents/com.zigmini.gateway.plist
```
해제해도 이미 떠 있는 서버는 그대로입니다. 끄려면 `./stop.sh`.

**확인**:
```sh
launchctl print gui/$(id -u)/com.zigmini.gateway | grep -E 'state|last exit code'   # 등록 여부와 마지막 실행 결과 (0이면 정상)
tail -f ~/.zigmini-gateway/logs/launchd.log                                           # 로그인 때 돈 start.sh 출력
launchctl kickstart gui/$(id -u)/com.zigmini.gateway                                  # 로그아웃 없이 지금 한 번 다시 돌리기
```

## 웹 클라이언트

- 왼쪽 목록: 대화. `+`로 새 대화를 만들고, 대화마다 omo thread가 하나씩 붙습니다. 노란 점은 승인 대기 중인 대화입니다.
- 가운데: 메시지. 답변은 실시간으로 흘러오고, 명령 실행과 파일 변경은 회색 진행 줄로, 승인 요청은 카드(승인 / 이 대화에서 항상 승인 / 거절)로 보입니다. 거절할 때 적은 이유는 omo에게 전달됩니다.
- 마이크 버튼: 눌러서 말하고 다시 누르면 STT를 거쳐 메시지로 보냅니다. 음성으로 보낸 메시지에는 "음성" 표시와 `owner-voice` 신뢰 등급이 붙습니다.
- 오른쪽 이벤트 패널: 게이트웨이와 주고받는 원본 메시지. "이벤트" 버튼으로 숨길 수 있습니다.

## 설정 (환경변수)

| 변수 | 기본값 | 뜻 |
|---|---|---|
| `ZGW_PORT` | 8700 | 게이트웨이 포트 |
| `ZGW_OMO_URL` | ws://127.0.0.1:18990 | omo 브리지 주소 (컨테이너에서는 host.docker.internal) |
| `ZGW_OMO_AGENT_DIR` | ~/.omo/agent | 브리지가 사용하는 전역 omo 설정·인증 폴더. 별도 테스트 환경에서만 재정의 |
| `ZGW_OMO_SESSION_DIR` | ~/.zigmini-gateway/omo-agent/sessions | 대화별 omo 세션 파일 경로 (호스트 기준) |
| `ZGW_OMO_PERMISSION_PRESET` | read-only | 세션을 열 때 쓰는 omo 권한 프리셋 |
| `ZGW_OMO_TOKEN_FILE` | ~/.zigmini-gateway/secrets/omo-ws-token | 브리지 토큰 파일 |
| `ZGW_OMO_CWD` | $HOME | omo가 작업할 호스트 경로 |
| `ZGW_STT_PROVIDER` | openai-compatible | STT 제공자 어댑터 |
| `ZGW_STT_BASE_URL` | http://127.0.0.1:8787/v1 | STT 서버 주소 |
| `ZGW_STT_LANGUAGE` | ko | 인식 언어 |
| `ZGW_APPROVAL_TIMEOUT_MS` | 600000 | 승인 기한. 지나면 이유와 함께 거절 |
| `ZGW_DATA_DIR` | ./data (컨테이너는 /data) | SQLite 저장 위치 |

compose는 `~/.zigmini-gateway/gateway-data`를 `/data`로 연결합니다. 실행 중 백업은 SQLite `VACUUM INTO`로 할 수 있습니다.

## 테스트

```sh
bun install
bun run typecheck
bun test test/unit
```

senpi/omo 계약 테스트 (인증 없이 가짜 모델로 실제 브리지와 omo를 임시 폴더에 띄움, 약 40초):
```sh
bun run test:contract      # test/contract/*.contract.test.ts
bun run test:all           # 타입 검사 + 단위 + 계약
```

| 파일 | 확인하는 것 |
|---|---|
| `versions.contract.test.ts` | 설치된 omo/senpi가 마지막으로 계약 테스트를 통과한 버전(`compat.json`)과 같은지 |
| `senpi-rpc.contract.test.ts` | 게이트웨이가 쓰는 RPC: 프로토콜/기능, `open_session`(재접속 attach, worker 세션), 턴 이벤트 모양, `get_entries`, 권한 요청 카드, steer, abort |
| `omo-plugin.contract.test.ts` | `omo --version` 형식, `--mode rpc --listen`, 전역 설정 공유와 게이트웨이 세션 분리, RPC 모드의 omo 플러그인과 도구 로드, 알림 이벤트 |

omo나 senpi를 올린 뒤에는 `versions` 테스트가 먼저 실패합니다. `bun run test:contract`의 나머지가 모두 통과하면 `test/contract/compat.json`의 버전을 같은 커밋에서 갱신하세요. CI(`.github/workflows/ci.yml`)는 `compat.json`의 omo 버전을 설치해 같은 테스트를 돌립니다.

끝에서 끝 확인 (가짜 모델로 승인과 음성까지):
```sh
bun test/fixtures/fake-model.ts                     # 가짜 OpenAI 호환 모델 (127.0.0.1:18994)
# omo 에이전트 폴더의 models.json/settings.json이 fake 제공자를 기본으로 쓰게 한 뒤 브리지(ZGW_OMO_AGENT_DIR로 지정)와 게이트웨이를 띄우고
ZGW_URL=http://127.0.0.1:8700 ZGW_VOICE_FILE=/path/to/voice.webm bun test/e2e/smoke.ts
```

## 버전

시멘틱 버저닝(`MAJOR.MINOR.PATCH`)을 쓰되, 커밋과 릴리스 버전의 단위를 분리합니다.

- 검증한 작업은 자주 커밋하고 push합니다. 내부 태스크 완료나 문서·테스트 변경마다 버전과 태그를 자동으로 올리지 않습니다.
- MINOR는 확인함처럼 사용자에게 제공할 기능 묶음의 완성·릴리스를 기준으로 결정합니다. 같은 기능의 서버·웹·Android 태스크를 각각 다른 MINOR로 나누지 않습니다. 1.0 전의 호환성 변경도 별도 MINOR 릴리스로 관리하며 MAJOR는 올리지 않습니다.
- PATCH는 기존 제공 기능의 버그 수정 릴리스에 사용합니다.
- 개발 중간 빌드는 대상 기능 버전의 `-beta.N` 번호를 올립니다(예: `0.7.0-beta.1`, `0.7.0-beta.2`). 현재 확인함 작업은 `0.7.0` 묶음으로 이어가며, 이미 공개한 `v0.7.0-beta`와 이전 태그는 재작성하지 않습니다.
- 버전이 바뀌는 릴리스 커밋에는 `package.json` 변경을 함께 넣고 `v<버전>` 태그를 붙여 push합니다. 커밋 전에 기존 버전·태그와 릴리스 범위를 확인하고 CI 결과를 검증합니다.

Android APK를 새로 배포할 때는 해당 빌드의 `versionName`을 릴리스 버전과 맞추고 `versionCode`를 증가시킵니다. 단위 테스트나 화면 검증만으로 앱 버전을 올리지는 않습니다.

## 보안 메모

- Docker Desktop에서는 이 Mac의 모든 컨테이너가 `host.docker.internal`로 호스트 루프백 포트에 닿습니다. 브리지 토큰이 유일한 접근 통제이므로 토큰 파일은 0600으로 두고 공유하지 마세요. omo 네이티브 RPC 소켓 자체는 macOS에서 인증이 없으니 브리지만 쓰게 두세요.
- 게이트웨이 웹 포트는 `127.0.0.1`에만 열려 있습니다. 밖에서 쓰려면 Tailscale Serve 같은 방식으로 여세요.
- 사용자 인증과 위험 등급 정책(설계 문서 8절)은 아직 구현하지 않았습니다. 지금은 omo의 read-only 프리셋과 승인 버튼이 유일한 안전장치입니다.
