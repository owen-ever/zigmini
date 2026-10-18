# zigmini-gateway 운영·개발 안내

이 문서는 이 저장소의 운영자와 개발 에이전트를 위한 안내입니다. 이 맥의 Docker 운영, 배포, 브리지, 브랜치·릴리스 규칙, 테스트를 다룹니다. npm으로 설치하는 사용자 안내는 [README](../README.md)에 있습니다. 이 문서의 코드 경로(`host/...`, `./deploy.sh` 등)는 저장소 루트 기준입니다.


zigmini(자비스 역할의 개인 AI 어시스턴트)의 게이트웨이입니다. 클라이언트와 실행 코어(omo) 사이에서 대화 라우팅, 이벤트 기록, 승인 중계, 음성 인식을 맡습니다. 설계는 `docs/design-v0.md`를 보세요.

지금 들어 있는 것:
- 게이트웨이 컨테이너 (Bun + TypeScript)
- Discord 비슷한 웹 개발용 채팅 클라이언트 (게이트웨이가 직접 제공)
- 호스트 STT 서버 (mlx-whisper, OpenAI 호환 `/v1/audio/transcriptions`)
- omo 브리지: omo를 플러그인까지 실린 네이티브 RPC 모드로 띄우고, 컨테이너가 붙을 수 있게 토큰 인증 WebSocket으로 열어 줌
- 독립 작업 세션: 작업과 명령을 SQLite에 먼저 기록하고, main 대화와 별도로 실행·보고
- 웹·Android 확인함: 미답변 질문, 만료된 요청, 전달 확인이 필요한 답변을 대화 기록과 별도로 조회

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
   게이트웨이의 기존 `~/.zigmini-gateway/omo-agent` 설정·인증은 전역 폴더로 복사하지 않습니다. 대화 기록은 기존 `~/.zigmini-gateway/omo-agent/sessions`에 유지합니다. 게이트웨이는 세션을 열 때 `ZGW_OMO_PERMISSION_PRESET` 프리셋을 직접 지정합니다. 운영 compose는 `full-access`를 쓰므로 도구를 쓸 때 권한 요청 카드가 뜨지 않습니다. OMO 5.1부터 이 프리셋이 실제로 적용되므로, `read-only`로 바꾸면 읽기 외 도구마다 권한 카드가 뜹니다.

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
./deploy.sh
```

그다음 브라우저에서 http://127.0.0.1:8700 을 엽니다.

### 한 번에 켜기 / 끄기 / 점검

```sh
./start.sh          # Docker Desktop, STT, TTS(mlx-serve), omo 브리지, 게이트웨이 컨테이너를 차례로 띄움 (떠 있는 건 건너뜀)
./doctor.sh         # 상태 점검
./doctor.sh --fix   # 이상 있는 서버만 다시 띄움
./voice.sh off      # 음성 서버 3개(STT, mlx-serve, 지그 음성)를 바로 끄고 웹·앱 음성 기능을 숨김 (on: 다시 켜기, status: 상태)
./stop.sh           # 게이트웨이 컨테이너, omo 브리지, STT 종료 (Docker Desktop과 mlx-serve는 다른 프로그램도 써서 안 끔)
./deploy.sh         # 코드 바꾼 뒤 게이트웨이 컨테이너만 다시 배포: 의존성 설치(--frozen-lockfile)+타입 검사+단위 테스트 → 새 이미지 빌드(기존 컨테이너는 계속 동작) → 교체 → 헬스체크, 실패하면 이전 이미지로 롤백
host/omo-bridge/restart.sh  # 브리지와 OMO만 다시 띄움 (브리지 코드·OMO 버전 적용). 아래 "업데이트 절차" 참고
```

### 게이트웨이가 다시 떴을 때 작업 이어가기

게이트웨이는 omo 세션을 `retain_on_disconnect`로 열기 때문에, 게이트웨이 컨테이너가 재시작돼도 omo는 하던 작업을 계속합니다. 다시 뜬 게이트웨이는 omo에 붙자마자 기록상 끝나지 않은 턴이 있는 대화를 같은 세션 경로로 다시 열어 이렇게 처리합니다.

- 아직 진행 중: 그 세션에 다시 붙어 이후 답을 그대로 이어 받습니다.
- 꺼져 있던 동안 끝남: 세션 기록에서 못 받은 답을 채우고 턴을 마무리합니다.
- omo 쪽에서도 끊김(브리지 재시작 등): "끊긴 지점부터 이어서 하라"는 지시를 자동으로 보냅니다. 한 지시당 최대 2번까지만 하고, 그래도 안 끝나면 알림을 남기고 멈춥니다.

놓친 답은 세션 항목 id 커서(`conversations.omo_cursor`)를 기준으로 찾습니다. 채팅 화면에는 회색 알림 줄로 무엇을 했는지 표시됩니다.

작업 세션의 복구는 위 main 대화의 이어하기와 구분합니다. 게이트웨이의
요청자 연결 ID는 DB에 보존하며, 브리지는 프런트 연결이 바뀌어도 기존 native
요청자 연결과 미답변 UI 요청을 유지합니다. 소유권 복구가 끝난 뒤 UI 요청을
다시 전달합니다. native 호스트 자체가 사라지면 작업과 승인 소유권을 `unknown`
또는 `needs_review`로 남기며, 이전 승인이나 이미 접수된 작업 명령을 재실행하지
않습니다.

프런트 전송에 backpressure가 걸리면 브리지는 크기 제한이 없는 pending frame
하나를 별도로 보존하고, 그 뒤의 추가 backlog만 8 MiB로 제한합니다. 따라서
8 MiB보다 큰 응답 하나는 순서를 유지한 채 전달할 수 있지만, 먼저 보류된 큰
frame이 빠지기 전에 또 다른 큰 frame이 도착하면 응답을 버리거나 제한을 늘리지
않고 `gateway_frontend_backpressure`로 연결을 끊습니다. 여러 큰 응답을 동시에
요청하면 여전히 이 제한에 걸릴 수 있습니다.

### 작업 중인 세션 유지

진행 중인 goal·todo·자식 작업·대기 입력·승인 또는 확인되지 않은 활동이 있으면
기존 부모를 유지합니다. 경과 시간이나 기록 크기만으로 새 부모를 만들지 않습니다.
수동 교체도 같은 검사를 받으며, 게이트웨이 입력 잠금과 재확인을 거쳐 실제 유휴가
확인된 대화만 교체합니다.

컨텍스트 정리는 OMO의 native 자동 컴팩션에 맡깁니다. 컴팩션이 실패하거나
취소되어도 부모를 교체하거나 기존 입력을 재전송하지 않습니다. 준비 상태를
제공하지 않는 이전 실행 환경은 유휴로 추정하지 않고 기존 세션을 유지합니다.

### 업데이트 절차

업데이트 대상은 세 가지입니다. 대상마다 적용 방법이 다릅니다.

| 대상 | 파일 | 적용 방법 | 세션 영향 |
| --- | --- | --- | --- |
| 게이트웨이 컨테이너 | `src`, `web`, `Dockerfile`, `compose.yaml`, `package.json`, `bun.lock` | `./deploy.sh` | 없음. 수 초 동안 연결만 끊깁니다. |
| 브리지 코드 | `host/omo-bridge/*.ts` | `host/omo-bridge/restart.sh` | 브리지와 OMO가 다시 뜹니다. 진행 중인 턴은 끊깁니다. |
| OMO 버전 | `~/.zigmini-gateway/omo/current` | 사전 검증 뒤 별도 교체 승인 시 `./check-omo.sh <버전> --accept` 뒤 `restart.sh`. 04:00 예약은 비활성 | 위와 같습니다. |
| npm 설치 전체(게이트웨이·브리지·엔진) | 전역 패키지 `zigmini`, `~/.zigmini` | `zigmini update` 또는 웹 설정의 "업데이트" | 대상 버전이 `package.json` `zigmini.updateStrategies`에 `generationHandoff`를 두면 무중단 전환(개선 77)입니다. 새 실행 세대를 빈 슬롯(a·b)에서 띄우고, 게이트웨이만 다시 시작하고, 이전 세대를 배수합니다. 진행 중인 턴은 끊기지 않습니다. 그렇지 않으면 브리지와 게이트웨이를 함께 다시 시작합니다. |

무중단 전환의 상태는 `~/.zigmini/run/runtime-slots.json`(슬롯마다 `starting`·`active`·`draining`, 포트, 실행본 사본 `~/.zigmini/generations/<버전>-<해시>`, 엔진 폴더)과 `/api/health`의 `runtime`에 있습니다. 슬롯 b의 브리지는 launchd 라벨 `com.zigmini.bridge-b`, 로그 `logs/bridge-b.log`를 씁니다. 이 파일은 업데이트 도우미만 씁니다. 손으로 고치지 않습니다. 계획: `.omo/plans/gateway-zero-downtime-upgrade.md` 0절.

#### main 반영 규칙 (PR과 CI)

코드는 세 단계로 올라갑니다. `main`은 GitHub의 dev→main PR 머지로만 바뀝니다.

1. 단위 브랜치 → `dev`: CI를 기다리지 않습니다. 단위 브랜치의 PR은 만들지 않아도 됩니다.
   1. 단위 브랜치에 최신 `dev`를 머지합니다.
   2. 그 결과 트리에서 `bun run test:all`을 실행합니다. Android를 바꾼 경우 `./android/build.sh test`도 실행합니다. 이 명령은 CI `android` job과 같은 Gradle 작업(`:core:test :app:testDebugUnitTest :app:assembleDebug`)을 실행합니다. 실패가 0건이어야 합니다.
      뮤테이션 감시 테스트가 있는 변경이면 같은 트리에서 `bun run test:mutation`도 새 무작위 시드로 실행합니다. 살아남은 변이가 0건이어야 하고, 결과 파일은 `.omo/evidence/mutation/`에 남습니다(`ZGW_MUTATION_SEED`로 같은 실행을 재현).
   3. 단위 브랜치를 `dev`에 `--no-ff`로 머지합니다.
   4. `dev`를 origin에 push합니다.
2. `dev` push의 CI: `dev` push에서는 CI가 돌지 않습니다(2026-10-13 사용자 결정 "dev push CI 끄기": GitHub Actions 무료 시간 월 2,000분 초과로 과금되지 않게 함). 그래서 1의 로컬 검사가 `dev`의 유일한 확인입니다. CI는 3의 dev→main PR(필수)과 수동 실행(`workflow_dispatch`)에서만 돕니다. 수동 실행도 무료 시간을 쓰므로 꼭 필요할 때만 씁니다.
3. `dev` → `main`: CI 통과가 필수입니다.
   1. `gh pr create --base main --head dev`로 PR을 만듭니다. PR에는 `dev`의 미배포 변경이 모두 들어갑니다. PR 설명에 그 목록을 씁니다. `dev`에 이번에 내보내지 않을 작업이 있을 때만 "운영 배포의 버전 번호" 3의 릴리스 브랜치 → `main` PR을 씁니다.
   2. PR의 CI job `unit`, `contract`, `android`가 모두 통과해야 합니다. 실패하면 `dev`에서 고치고 다시 push합니다.
   3. 운영 배포 허가가 있을 때 GitHub에서 merge commit으로 머지합니다(`gh pr merge <번호> --merge`). squash와 rebase는 쓰지 않습니다.
   4. main 체크아웃(`~/Developer/zigmini-gateway`)에서 `git pull --ff-only origin main`을 실행합니다.

로컬에서 `dev`를 `main`에 머지하거나 `main`을 push하지 않습니다. 핫픽스 경로는 보류 중입니다(사용자가 방식을 검토 중). 정해질 때까지 `main`에 직접 push하지 않습니다.

이 규칙은 GitHub 설정이 아니라 작업 규칙과 로컬 훅으로 지킵니다. 저장소가 private 무료 플랜이라 GitHub 브랜치 보호와 규칙셋을 쓸 수 없습니다(API가 403 `Upgrade to GitHub Pro or make this repository public`을 돌려줍니다).

- 로컬 훅: `.githooks/pre-push`가 origin의 `main`으로 가는 push, `main`·`dev`의 강제 push(빨리감기가 아닌 갱신)와 삭제를 거부합니다. 태그, `dev` 빨리감기, 그 밖의 브랜치 push는 허용합니다.
- 설치: 체크아웃마다 한 번 `git config core.hooksPath .githooks`를 실행합니다. 같은 체크아웃의 모든 worktree에 적용됩니다. main 체크아웃에는 설치되어 있습니다.
- 한계: GitHub 웹에서 직접 바꾸는 일, 훅을 설치하지 않은 다른 기기·클론, `git push --no-verify`는 막지 못합니다.

#### 게이트웨이 컨테이너

1. 위 "main 반영 규칙"으로 dev→main PR을 CI 통과 뒤 머지하고, main 체크아웃을 `git pull --ff-only origin main`으로 갱신합니다.
2. main 체크아웃에서 `./deploy.sh`를 실행합니다. `deploy.sh`는 검사 전에 `bun install --frozen-lockfile`로 의존성을 `bun.lock`에 맞춥니다. `bun.lock`이 `package.json`과 맞지 않으면 배포가 멈춥니다.
3. `curl -s http://127.0.0.1:8700/api/health`에 `"omo":"ready"`가 있는지 확인합니다.

세션이 작업 중이어도 기다리지 않습니다. 게이트웨이는 다시 뜨면서 같은 OMO 세션에 다시 붙습니다. 유지보수 잠금, 정지 구간 확인, 전후 대조는 필요하지 않습니다. `deploy.sh`는 브리지 코드가 실행 중인 브리지와 다르면 끝에 안내를 출력합니다.

#### 운영 배포의 버전 번호

운영 배포(`main` 머지 뒤 `./deploy.sh`, 또는 폰 APK 설치)마다 새 번호를 붙입니다.

1. 다음 미사용 beta 번호를 정합니다(예: `0.7.0-beta.7`). `git tag -l`, `git ls-remote --tags origin`, `gh release list`에 없는 번호여야 합니다.
2. `dev`에서 릴리스 단위 브랜치를 만들고 버전 커밋을 만듭니다. `package.json`의 `version`, `android/app/build.gradle.kts`의 `versionName`(같은 번호)과 `versionCode`(+1)를 바꿉니다. `CHANGELOG.md`의 `## Unreleased` 중 배포 항목을 `## <버전> - <날짜>` 절로 옮기고 사용자 변화, 호환성, 검증 결과, 알려진 문제를 씁니다. dev→main PR에는 `dev` 전체가 들어가므로 이때는 `## Unreleased` 항목을 모두 옮깁니다.
3. 릴리스 단위 브랜치를 "main 반영 규칙"의 1단계로 `dev`에 머지하고 push한 뒤 `dev` → `main` PR을 엽니다. `dev`에 이번에 내보내지 않을 작업이 있으면 배포할 커밋에서 만든 릴리스 브랜치 → `main` PR을 열고, 그 이유를 PR 설명에 씁니다. 릴리스 커밋은 `dev`에도 머지하고, `dev`의 미배포 항목은 `## Unreleased`에 남깁니다.
4. PR의 GitHub Actions CI가 통과하면 GitHub에서 merge commit으로 PR을 머지합니다. CI가 실패하면 머지·배포하지 않고 원인을 기록합니다. `main`에 로컬 머지하거나 직접 push하지 않습니다.
5. `main`의 머지 커밋에 `v<버전>` 태그를 붙여 push합니다(`git push origin v<버전>`, 강제 push 금지).
6. npm 패키지를 만들고 발행합니다. 이 단계는 릴리스 맥에서 사용자가 합니다.
   1. 태그 커밋의 깨끗한 체크아웃에서 릴리스 서명 변수(`ZIGMINI_ANDROID_*` 4개)를 정하고 `bun scripts/release-pack.ts`를 실행합니다. 이 스크립트는 작업 트리와 `v<버전>` 태그, 권한 안내문, Android `versionName`을 확인하고, 비밀 값을 검사하고, `./android/build.sh release`로 `assets/android/zigmini.apk`와 `zigmini.apk.json`을 만들고, `npm pack`으로 `dist/release/zigmini-<버전>.tgz`를 만듭니다. tarball을 다시 검사하고(비밀 값 0건, 파일 목록, 60MB 이하, APK sha256) 결과를 `.omo/evidence/release/<버전>/pack.json`에 씁니다. 검사가 하나라도 실패하면 tarball을 지우고 종료 코드 1로 끝납니다. 발행은 하지 않습니다.
   2. `npm whoami`로 npm 로그인을 확인합니다. 로그인하지 않았으면 `npm login`을 합니다.
   3. 스크립트가 출력한 명령 `npm publish dist/release/zigmini-<버전>.tgz --access public --tag latest --otp <코드>`를 실행합니다.
   4. `npm view zigmini@<버전> version`이 새 버전을 출력하는지 확인합니다.
   5. GitHub Pre-release `v<버전>`에 같은 APK(`assets/android/zigmini.apk`)를 첨부합니다.
7. main 체크아웃을 `git pull --ff-only origin main`으로 갱신하고 게이트웨이를 새 버전으로 바꿉니다. 방법은 설치 방식마다 다릅니다.
   - Docker·저장소 설치: `./deploy.sh`를 실행합니다.
   - npm 설치(6의 발행 뒤): 웹 설정의 "업데이트"에서 "지금 확인"을 누르고, 새 버전이 보이면 "업데이트"를 누릅니다. 터미널에서는 `zigmini update`(버전을 비우면 latest)를 실행합니다. 두 방법 모두 DB 백업 → 새 버전 설치 → 게이트웨이·브리지 재시작 → 상태 확인을 하고, 실패하면 이전 버전으로 되돌립니다. 재시작하는 동안 연결과 진행 중인 턴이 잠시 끊깁니다. 웹은 다시 연결되면 설정의 "지금 버전"과 결과 줄을 다시 보입니다.

   `/api/health`와 채팅 `/version`의 버전·빌드 커밋을 확인합니다. APK는 같은 커밋에서 `./android/build.sh apk`로 빌드해 설치합니다.
8. 머지 커밋의 `main` push CI 결과를 확인합니다. 실패하면 우회하지 않고 원인을 기록합니다.
9. GitHub Pre-release `v<버전>`을 만들고 APK를 첨부합니다. npm에 발행한 릴리스는 6의 `assets/android/zigmini.apk`를, npm 발행 전 릴리스는 `zigmini-debug.apk`를 첨부합니다.

기능 묶음이 끝났을 때 정식 버전(MINOR/PATCH)을 고르는 일은 사용자가 결정합니다. 이미 배정한 번호, 태그, 릴리스는 다시 쓰거나 고치지 않습니다.

#### 릴리스 서명 키

npm 패키지에 넣는 APK(`./android/build.sh release`)는 릴리스 키 하나로만 서명합니다. 키 회전(lineage)은 쓰지 않습니다. 인증서 SHA-256 지문은 다음과 같습니다. 공개 README의 "앱 서명 지문" 절과 같은 값입니다.

```text
F0:AB:B3:B2:DC:70:1A:45:19:85:69:7D:58:68:F5:FB:4F:AC:33:4F:D8:6A:68:DD:04:5C:53:B2:5C:94:77:8C
```

- 키 파일: 릴리스 맥의 `~/.zigmini-release/android-release.jks`(PKCS12, 별칭 `zigmini-release`, RSA 4096, 유효 기간 30년). 폴더 권한은 700, 파일 권한은 600입니다. 저장소, 증거 폴더, 로그에 복사하지 않습니다.
- 비밀번호: 무작위 32자이고 로그인 키체인의 일반 암호 항목 `zigmini-android-release`(계정 `zigmini`)에만 있습니다. 키 저장소 비밀번호와 키 비밀번호는 같습니다.
- 백업: 키 파일과 비밀번호를 맥 밖의 오프라인 저장소(예: 암호화한 USB 저장 장치)에 따로 보관합니다. 키를 잃으면 새 키로 서명한 APK는 기존 앱 위에 설치되지 않습니다. 모든 설치자가 앱을 지우고 다시 설치해야 합니다.
- 빌드할 때 비밀번호 파일은 실행하는 동안만 권한 700 임시 폴더에 만들고 끝나면 지웁니다. 비밀번호는 명령 인자나 화면에 내보내지 않습니다.

```sh
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
(umask 077; security find-generic-password -s zigmini-android-release -w >"$tmp/store.pass")
cp "$tmp/store.pass" "$tmp/key.pass"
export ZIGMINI_ANDROID_KEYSTORE="$HOME/.zigmini-release/android-release.jks" ZIGMINI_ANDROID_KEY_ALIAS=zigmini-release
export ZIGMINI_ANDROID_STORE_PASSWORD_FILE="$tmp/store.pass" ZIGMINI_ANDROID_KEY_PASSWORD_FILE="$tmp/key.pass"
bun scripts/release-pack.ts   # 또는 ./android/build.sh release
```

키체인 항목이 없으면 `security`가 종료 코드 44로 끝나고 비밀번호 파일은 비어 있습니다. 이때는 빌드하지 않습니다. 빌드가 끝나면 `./android/build.sh release`가 출력한 `apksigner verify --print-certs`의 인증서가 하나이고 SHA-256이 위 지문과 같은지 확인합니다.

#### 브리지 코드

1. 위 "게이트웨이 컨테이너"의 1~2를 마칩니다.
2. `host/omo-bridge/restart.sh`를 실행합니다. `/api/health`의 `busy`가 `true`이면 스크립트가 거부합니다.
3. 진행 중인 턴을 끊어도 되면 `--force`를 붙입니다. 웹 지그의 OMO가 직접 부를 때는 `--delay 30`을 붙여 자기 턴을 끝낼 시간을 둡니다.
4. 스크립트가 `gateway health`에 `"omo":"ready"`를 출력하는지 확인합니다.

그 뒤 스크립트는 운영 `omo/current`가 아닌 OMO 버전의 분리된 RPC 호스트 데몬 중 연결된 클라이언트가 없는 것을 SIGTERM으로 멈추고 결과를 출력합니다(`host/omo-bridge/rpc-host-gc.ts`, 버그 62). 현재 버전 데몬, 브리지와 그 OMO, `~/.omo` CLI 데몬은 건드리지 않습니다. `./doctor.sh`는 같은 대상을 나열만 합니다.

main이 Claude(`anthropic-subscription`) 모델이고 문맥이 크면 재시작 뒤 첫 요청이 한도를 넘을 수 있습니다. 재시작 전에 `docs/open-issues.md`를 확인합니다.

#### OMO 버전

- 사전 검증의 기준 문서는 [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차)입니다. work `ee398023`처럼 시작 시 npm 최신 버전을 고정하고, 운영과 분리한 후보의 패치·비교 테스트로 교체 가능 여부까지만 보고합니다. 향후 04:00 검증도 같은 방식입니다. 검증 완료와 운영 교체 완료를 구분합니다.
- 게이트웨이 코드·테스트 수정은 원인·영향·범위를 보고하고 **적용 전에 사용자 컨펌**을 받습니다. OMO 패치 포팅과 제품 코드 수정은 별개입니다.
- `com.zigmini.omo-check`의 버전 변경 조건, 예약 재개 허가와 실제 활성화 상태는 [기준 문서의 예약 절](../host/omo-check/patches/README.md#예약-상태와-기존-자동-교체의-차이)을 확인합니다.
- 게이트웨이가 쓰는 OMO는 `~/.zigmini-gateway/omo/current` 하나로만 정합니다. 운영 시작 설정에는 `ZGW_OMO_BIN`을 넣지 않습니다.
- `check.ts`는 새 버전을 `omo/<버전>`에 설치합니다. 그 버전의 패치 매니페스트가 있으면 `omo/<버전>-zgw`를 빌드합니다(`host/omo-check/patches/README.md`). 그다음 계약 테스트와 단위 테스트를 실행합니다.
- 일반 실행 `./check-omo.sh <고정 버전>`은 검증만 합니다. `--accept`는 유지보수 잠금을 얻어 테스트를 통과한 빌드로 `current`와 `src/engine/compat.json`을 바꿉니다. 실행 중인 OMO는 별도 `restart.sh`로 바꿉니다. 이 `restart.sh`가 이전 버전의 유휴 RPC 호스트 데몬도 멈춥니다(버그 62). `--accept`·배포·재시작·launchd 활성화는 사전 검증에서 제외합니다. `check-omo.sh`와 `host/omo-check/check.ts`는 checkout 전용 개발자 명령입니다(`bin`에 없고 패키지에 `test/`가 없음). 테스트 묶음이 실패하면 체크 JSON에 `processes`(bun·omo 프로세스 요약)와 `slots`(슬롯 상태)가 남습니다.
- **아래는 기존 자동 교체 동작이며 검증 전용 예약에 쓰지 않습니다.** `--nightly`는 유지보수 잠금을 얻어 `current`와 `compat.json`을 바꾼 뒤 OMO를 재시작하고 검증합니다. 실패하면 이전 버전 복구를 시도합니다. 테스트에 실패한 버전은 `omo/blocked`에 적고 다음 야간 실행에서 건너뜁니다. 검증 전용 예약의 허가 경계는 위 기준 문서를 따릅니다.
- 잠금을 막는 것: 진행 중인 턴, OMO 대기 메시지, 답을 기다리는 질문과 대화상자, 끝나지 않은 작업, 전달이 불확실한 작업 명령, main의 미완료 Goal·todo. 이 상태는 OMO 메모리에만 있어 재시작하면 사라집니다.
- 잠금을 막지 않는 것: 쉬는 작업 세션(열려 있어도 됩니다), 확인함의 미해결 결정(SQLite에 남습니다).
- 일시적인 사유로 잠금을 얻지 못하면 06:30까지 60초마다 다시 시도합니다.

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

**음성 설정 감시 (선택, 개선 71)**: 웹 화면의 "음성 켜짐/꺼짐"으로 호스트의 음성 서버 3개까지 바로 멈추고 띄우려면 감시 에이전트를 한 번 등록합니다. `host/voice/watch.sh`가 2초마다 `~/.zigmini-gateway/gateway-data/voice-setting`을 보고 바뀌면 `./voice.sh apply`를 돌립니다. 게이트웨이와 브리지는 다시 띄우지 않습니다. 등록하지 않으면 웹 토글은 게이트웨이·웹·앱에만 적용되고, 호스트 서버는 `./voice.sh on|off`로 바꿉니다.
```sh
host/launchd/install-voice-watch.sh              # com.zigmini.voice-watch 등록 (KeepAlive, 로그 ~/.zigmini-gateway/logs/voice-watch.log)
host/launchd/install-voice-watch.sh --uninstall  # 해제
```

## 웹 클라이언트

- 왼쪽 목록: 대화. `+`로 새 대화를 만들고, 대화마다 omo thread가 하나씩 붙습니다. 노란 점은 승인 대기 중인 대화입니다.
- 가운데: 메시지. 답변은 실시간으로 흘러오고, 명령 실행과 파일 변경은 회색 진행 줄로, 승인 요청은 카드(승인 / 이 대화에서 항상 승인 / 거절)로 보입니다. 거절할 때 적은 이유는 omo에게 전달됩니다.
- 마이크 버튼: 눌러서 말하고 다시 누르면 STT를 거쳐 메시지로 보냅니다. 음성으로 보낸 메시지에는 "음성" 표시와 `owner-voice` 신뢰 등급이 붙습니다.
- 오른쪽 이벤트 패널: 게이트웨이와 주고받는 원본 메시지. "이벤트" 버튼으로 숨길 수 있습니다.
- 확인함: 배지의 미결정 수와 목록을 서버 상태에 맞춰 갱신합니다. 창을 닫아도
  항목은 사라지지 않습니다. 답변 제출은 실행 완료가 아니며 실제 수신 확인과
  구분합니다. 만료된 권한 요청은 새 요청과 새 사용자 승인이 필요하고, 이전
  승인값을 재사용하지 않습니다. 동시에 제출한 답변은 revision 검사로 한 건만
  채택합니다.

## 설정 (환경변수)

| 변수 | 기본값 | 뜻 |
|---|---|---|
| `ZGW_PORT` | 8700 | 게이트웨이 포트 |
| `ZGW_OMO_URL` | ws://127.0.0.1:18990 | omo 브리지 주소 (컨테이너에서는 host.docker.internal) |
| `ZGW_OMO_AGENT_DIR` | ~/.omo/agent | 브리지가 사용하는 전역 omo 설정·인증 폴더. 별도 테스트 환경에서만 재정의 |
| `ZGW_OMO_SESSION_DIR` | ~/.zigmini-gateway/omo-agent/sessions | 대화별 omo 세션 파일 경로 (호스트 기준) |
| `ZGW_OMO_PERMISSION_PRESET` | read-only (운영 compose는 full-access) | 세션을 열 때 쓰는 omo 권한 프리셋 |
| `ZGW_OMO_TOKEN_FILE` | ~/.zigmini-gateway/secrets/omo-ws-token | 브리지 토큰 파일 |
| `ZGW_OMO_CWD` | $HOME | omo가 작업할 호스트 경로 |
| `ZGW_STT_PROVIDER` | openai-compatible | STT 제공자 어댑터 |
| `ZGW_STT_BASE_URL` | http://127.0.0.1:8787/v1 | STT 서버 주소 |
| `ZGW_STT_LANGUAGE` | ko | 인식 언어 |
| `ZGW_APPROVAL_TIMEOUT_MS` | 600000 | 실시간 요청 대기 기한. 만료는 사용자 거절이나 승인으로 간주하지 않음 |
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

여러 작업자가 같은 맥에서 돌 때는 무거운 명령을 호스트 슬롯(개선 40, `host/heavy-slot.ts`)으로 실행합니다. 슬롯은 종류별 상한(`android` 1, `test` 2, `mutation` 1, `omo-check` 1)과 전체 상한 2를 지킵니다. 슬롯이 차 있으면 "슬롯 대기: <종류> (사용 중: <PID 목록>)"을 10초마다 출력하며 기다립니다.
```sh
bun run heavy test -- bun run test:all
bun run heavy mutation -- bun run test:mutation
```
`./android/build.sh`(apk, test, release, mutation, app-test, test-live)와 `./check-omo.sh`의 테스트 실행은 스스로 슬롯을 얻습니다. 슬롯 폴더는 실행 홈(`src/runtime/paths.ts`: `ZIGMINI_HOME` → `ZGW_HOME` → `~/.zigmini`) 아래 `heavy-slots`입니다. 슬롯 안에서 실행된 명령은 `ZGW_HEAVY_SLOT=<종류>`를 받고, 같은 종류를 다시 요청하면 슬롯을 더 얻지 않습니다(예: `bun run heavy omo-check -- ./check-omo.sh`). `ZGW_HEAVY_SLOTS=off` 또는 `CI=true`이면 슬롯 없이 바로 실행합니다. 죽은 프로세스가 쥐던 슬롯은 다음 요청이 회수합니다. 슬롯은 프로세스에 신호를 보내지 않습니다.

| 파일 | 확인하는 것 |
|---|---|
| `versions.contract.test.ts` | 설치된 omo/senpi가 마지막으로 계약 테스트를 통과한 버전(`compat.json`)과 같은지 |
| `senpi-rpc.contract.test.ts` | 게이트웨이가 쓰는 RPC: 프로토콜/기능, `open_session`(재접속 attach, worker 세션), 턴 이벤트 모양, `get_entries`, 권한 요청 카드, steer, abort |
| `omo-plugin.contract.test.ts` | `omo --version` 형식, `--mode rpc --listen`, 전역 설정 공유와 게이트웨이 세션 분리, RPC 모드의 omo 플러그인과 도구 로드, 알림 이벤트 |

omo나 senpi를 올린 뒤에는 `versions` 테스트가 먼저 실패합니다. `bun run test:contract`의 나머지가 모두 통과하면 `src/engine/compat.json`의 버전을 같은 커밋에서 갱신하세요.

CI(`.github/workflows/ci.yml`)는 dev→main PR, `main` push, 수동 실행에서 세 job(`unit`·`contract`·`android`)을 동시에 돌립니다. 네 번째 job `mutation`은 수동 실행에서만 돕니다. `dev` push에서는 돌지 않습니다(2026-10-13, "main 반영 규칙" 2). 실제 모델 호출과 비밀 값은 쓰지 않습니다.

| job | 하는 일 |
|---|---|
| `unit` | `bun run typecheck`, `npm pack --dry-run` 파일 목록 검사(`bun test test/unit/package-shape.test.ts`), `bun test test/unit` |
| `contract` | `compat.json`의 omo를 설치하고, 패치 매니페스트가 있으면 `buildPatched`로 운영과 같은 `<버전>-zgw`를 만든 뒤 `ZGW_OMO_BIN`으로 `bun run test:contract`(가짜 모델) |
| `android` | Android 빌드 도구 이미지와 같은 JDK 17·SDK 36·Gradle 8.14.5로 `:core:test :app:testDebugUnitTest :app:assembleDebug`. 로컬의 `./android/build.sh test`가 같은 작업을 실행합니다(`test/unit/android-ci-parity.test.ts`가 두 목록이 같은지 확인) |
| `mutation` | 수동 실행(`workflow_dispatch`)에서 입력 `mutation`을 켰을 때만 `bun run test:mutation`. 시드 `ZGW_MUTATION_SEED`는 커밋 SHA 앞 8자리(16진수)를 10진수로 바꾼 값이라 같은 커밋은 같은 변이를 고릅니다. 상한 15분. dev→main PR의 필수 job이 아닙니다 |

`android/build.sh test-live`(실제 OMO와 게이트웨이를 띄우는 연동 테스트)와 `test/runtime`, `test/e2e`는 CI에 넣지 않았습니다. 로컬에서 필요할 때 실행합니다. `test/mutation`(뮤테이션 테스트, `bun run test:mutation`)은 `test:all`과 자동 CI에 넣지 않습니다. CI 뮤테이션은 수동 실행 전용입니다(무료 시간 보호). dev 머지 전 로컬 실행 규칙(새 무작위 시드)은 그대로입니다([패치 예정 44·47](patch-notes-next.md)). `test/unit/ci-workflow.test.ts`가 트리거·조건·시간 상한을 확인합니다.

작업·확인함의 native 수신 계약은 `test/runtime`의 런타임 테스트가 운영 OMO 빌드
(`omo/current`)로 확인합니다. 실행 명령과 2026-10-04 결과는 `test/runtime/README.md`에 있습니다.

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
- 운영 배포마다 다음 beta 번호를 붙입니다. 절차는 "업데이트 절차"의 "운영 배포의 버전 번호"에 있습니다.

Android APK를 새로 배포할 때는 해당 빌드의 `versionName`을 릴리스 버전과 맞추고 `versionCode`를 증가시킵니다. 단위 테스트나 화면 검증만으로 앱 버전을 올리지는 않습니다.

## 보안 메모

- Docker Desktop에서는 이 Mac의 모든 컨테이너가 `host.docker.internal`로 호스트 루프백 포트에 닿습니다. 브리지 토큰이 유일한 접근 통제이므로 토큰 파일은 0600으로 두고 공유하지 마세요. omo 네이티브 RPC 소켓 자체는 macOS에서 인증이 없으니 브리지만 쓰게 두세요.
- 게이트웨이 웹 포트는 `127.0.0.1`에만 열려 있습니다. 밖에서 쓰려면 Tailscale Serve 같은 방식으로 여세요.
- 앱 연결은 기기별 페어링 자격 증명을 사용하며, 권한을 회수하면 해당 API·소켓
  접근도 차단합니다. 실행 권한은 별도로 OMO 세션 권한 프리셋(운영: full-access)을
  따릅니다. 페어링된 기기는 게이트웨이 주인과 같은 실행 권한을 갖습니다.
