# zigmini-gateway 작업 규칙 (에이전트용)

- 브랜치는 세 단계로 관리합니다.
  - `main`(운영): 실제 운영에서 실행하는 코드입니다. 운영은 npm 패키지 `zigmini`로 설치한 게이트웨이입니다(홈 `~/.zigmini`, launchd `com.zigmini.gateway`·`com.zigmini.bridge`). 운영 반영은 `main`에서 발행한 npm 버전으로 업데이트해서 합니다(웹 설정의 "업데이트" 또는 `zigmini update`). `main`은 GitHub의 dev→main PR을 CI 통과 뒤 머지해서만 바꿉니다. 로컬에서 `main`에 커밋·머지하거나 `main`을 push하지 않습니다. 머지 뒤 main 체크아웃은 `git pull --ff-only origin main`으로 갱신합니다.
  - `dev`(개발): 운영 전 개발의 최종 상태입니다. 단위 작업을 끝낸 브랜치를 `dev`에 머지하고, 검증(`bun run test:all` 등)은 `dev` 기준으로 합니다.
  - 그 밖의 브랜치(`feat/…`, `fix/…` 등, 개발-단위작업): 기능 추가·버그 수정 같은 특정 작업용입니다. `dev`에서 만들고 `dev`로 머지합니다. worktree에서 작업해도 되지만, 운영 프로세스(브리지·게이트웨이·STT·TTS)는 worktree 경로에서 띄우지 않습니다.
- main 반영은 세 단계입니다. 자세한 절차는 [`docs/operator.md`의 "main 반영 규칙 (PR과 CI)"](docs/operator.ko.md#main-반영-규칙-pr과-ci)입니다.
  1. 단위 브랜치 → `dev`: CI를 기다리지 않습니다. 단위 브랜치에 최신 `dev`를 머지한 트리에서 `bun run test:all`(Android를 바꾼 경우 `./android/build.sh test`도. 이 명령은 CI `android` job과 같은 Gradle 작업 `:core:test :app:testDebugUnitTest :app:assembleDebug`를 실행합니다)을 통과시킨 뒤 `dev`에 머지하고 `dev`를 push합니다. 단위 브랜치의 PR은 만들지 않아도 됩니다.
  2. `dev` push에서는 CI가 돌지 않습니다(2026-10-13 사용자 결정 "dev push CI 끄기": GitHub Actions 무료 시간 월 2,000분 초과로 과금되지 않게 함). 그래서 1의 로컬 검사(`bun run test:all`, Android를 바꾼 경우 `./android/build.sh test`, 뮤테이션 감시 테스트가 있으면 `bun run test:mutation`)가 dev의 유일한 확인입니다. CI는 dev→main PR(필수)과 수동 실행(`workflow_dispatch`)에서만 돕니다. 수동 실행도 무료 시간을 쓰므로 꼭 필요할 때만 씁니다. CI 뮤테이션(job `mutation`)은 수동 실행에서 입력 `mutation`을 켰을 때만 돕니다(무료 시간 보호, 시드는 커밋 SHA로 정함). dev 머지 전 로컬 `bun run test:mutation`(새 무작위 시드) 규칙은 그대로입니다.
  3. `dev` → `main`: `gh pr create --base main --head dev`로 PR을 만들고, CI job `unit`·`contract`·`android`가 모두 통과해야 머지합니다. 머지는 운영 배포 허가가 있을 때 GitHub에서 merge commit(`gh pr merge <번호> --merge`)으로 합니다. PR에는 `dev`의 미배포 변경이 모두 들어가므로 PR 설명에 그 목록을 씁니다. `dev`에 이번에 내보내지 않을 작업이 있을 때만 릴리스 브랜치 → `main` PR을 씁니다([`docs/operator.md` "운영 배포의 버전 번호"](docs/operator.ko.md#운영-배포의-버전-번호)).
  - 핫픽스 경로는 보류 중입니다(사용자가 방식을 검토 중). 정해질 때까지 `main`에 직접 push하지 않습니다.
  - 이 규칙은 GitHub 설정이 아니라 작업 규칙과 로컬 훅으로 지킵니다. 저장소가 private 무료 플랜이라 GitHub 브랜치 보호를 쓸 수 없습니다. `.githooks/pre-push`가 origin `main`으로의 push와 `main`·`dev`의 강제 push·삭제를 거부합니다. 체크아웃마다 `git config core.hooksPath .githooks`로 설치합니다(main 체크아웃은 설치됨). GitHub 웹 직접 변경, 다른 기기, `--no-verify`는 막지 못하므로 쓰지 않습니다.
- 커밋하는 파일(증거·로그 포함), 커밋 메시지, 브랜치·태그 이름에 홈 절대경로(`/Users/<이름>/…`)나 사용자 이름을 쓰지 않습니다. 홈 폴더는 `~`로 씁니다. `bun run test:all`의 개인정보 검사(버그 163)가 이를 확인하며, 실패하면 dev에 머지하지 않습니다.
  - Git 객체 검사는 `refs/pull/1..19/head`·`refs/pull/1..19/merge`만 제외하고 나머지 ref와 현재 HEAD를 모두 시작점으로 검사합니다. 공유 객체는 빼지 않습니다. ref 삭제·이력 재작성·허용 완화는 하지 않습니다. 최소 환경에서도 실제 `USER`·`LOGNAME`과 비공개 목록 경로를 유지하고, 증거를 포함한 제안 파일 전부를 머지 전에 검사합니다([`docs/security-check.md`](docs/security-check.md#git-객체-검사-범위)).
- 게이트웨이가 쓰는 OMO는 `~/.zigmini/omo/current` 하나로만 정합니다. 이 링크는 `zigmini setup`과 `zigmini update`가 패키지의 `src/engine/compat.json`에 맞춰 바꿉니다. 운영 plist에 `ZGW_OMO_BIN`을 넣지 않습니다. `ZGW_OMO_BIN`은 테스트에서 후보를 지정할 때만 씁니다. 패치가 필요한 버전은 `host/omo-check/check.ts`가 `<버전>-zgw`로 빌드합니다(`host/omo-check/patches/README.md`). 개발 산출물 폴더나 worktree를 가리키는 링크를 `omo/` 안에 만들지 않습니다.
- OMO 버전 사전 검증(향후 04:00 검증 포함)은 [임시 OMO 검증 전용 절차](host/omo-check/patches/README.md#임시-omo-검증-전용-절차)를 따릅니다. 시작 시 npm 최신을 고정해 패치와 교체 가능 여부까지만 검증합니다. 게이트웨이 코드·테스트 수정은 적용 전에 원인·영향·범위를 보고하고 사용자 컨펌을 받습니다. 기존 작업 ee398023의 두 건 승인은 후속 작업의 포괄 허가가 아닙니다.
- `com.zigmini.omo-check`의 예약 조건·활성화 상태·허가 경계는 [임시 OMO 검증 전용 절차](host/omo-check/patches/README.md#임시-omo-검증-전용-절차)를 따릅니다. 기존 `--nightly`를 그대로 재활성화하지 않습니다.
- 운영 업데이트 절차는 [`docs/operator.md`의 "업데이트 절차"](docs/operator.ko.md#업데이트-절차)를 따릅니다. dev→main PR의 CI 통과 → GitHub에서 머지와 태그 → npm 발행 → 웹 설정의 "업데이트" 또는 `zigmini update` → `/api/health` 확인만 합니다. PR 머지, npm 발행, 운영 업데이트는 각각 사용자 허가가 필요합니다. 유지보수 잠금, 정지 구간 확인, 전후 대조 같은 추가 절차를 만들지 않습니다. 브리지만 다시 띄울 때는 `zigmini restart bridge`를 씁니다.
- 운영 배포(PR 머지 + npm 발행과 업데이트, 또는 폰 APK 설치)마다 다음 미사용 beta 번호(예: `0.7.0-beta.7`)와 Android `versionCode` +1을 붙입니다. `CHANGELOG.md`의 `## Unreleased` 중 배포 항목을 그 버전 절로 옮깁니다. 버전 커밋은 `dev`에서 만들어 PR로만 `main`에 넣고(CI 통과 뒤 머지, `main` 로컬 머지·직접 push 금지), `main` 머지 커밋에 `v<버전>` 태그를 붙여 push한 뒤 배포합니다. 머지 커밋의 `main` push CI 결과를 확인하고, GitHub Pre-release에 APK를 첨부합니다. 정식 버전(MINOR/PATCH) 선택은 사용자 결정입니다. 이미 배정한 번호·태그는 재사용하거나 고치지 않습니다. 절차는 [`docs/operator.md`의 "운영 배포의 버전 번호"](docs/operator.ko.md#운영-배포의-버전-번호)입니다.
- 웹 게이트웨이를 통해 이 리포를 고치는 중에도 업데이트할 수 있습니다. 게이트웨이가 다시 뜨는 몇 초 동안 연결이 끊기지만, 게이트웨이는 다시 뜨면서 이 작업에 다시 붙습니다. 무중단 전환을 지원하지 않는 버전으로 가는 업데이트는 진행 중인 턴도 끊습니다.
- `zigmini stop`은 브리지까지 꺼서 지금 돌고 있는 OMO 작업도 죽입니다. 웹 게이트웨이 작업 중에는 돌리지 마세요.
- 상태 점검은 `zigmini status`와 `zigmini doctor`, 이상 있는 launchd 에이전트만 다시 띄우기는 `zigmini doctor --fix`입니다.
- 게이트웨이가 떠 있는 동안에는 운영 DB(`~/.zigmini/data/gateway.sqlite`)를 게이트웨이 말고 다른 프로세스로 절대 열지 마세요. `sqlite3`, `bun -e` 같은 읽기 전용 조회도 안 됩니다.
  - 다른 프로세스가 같은 DB를 열었을 때 최근 기록이 사라지거나 DB가 깨졌고(2026-09-26 두 번), 같은 시각에 게이트웨이 Bun이 Bus error로 죽었습니다(2026-10-02 00:51 KST, 원인 미확정).
  - 조회는 게이트웨이 API(`/api/health` 등)와 게이트웨이 로그(`~/.zigmini/logs/gateway.log`)로 합니다.
  - 백업은 게이트웨이를 완전히 멈춘 뒤에 하거나, 게이트웨이 자신의 연결로 합니다. 업데이트는 시작 전에 DB를 백업합니다.
  - 격리된 테스트 DB와 다 만들어진 백업 사본(`~/.zigmini/data/backups/*.sqlite`)은 이 제한에 해당하지 않습니다.
- 패키지 공통 규칙은 두 유형입니다. 기본 규칙은 `assets/agent/gateway-rules.md`, 매 요청 규칙은 `assets/agent/gateway-request-rules.md`에서 독립 관리하며 개인 값을 넣지 않습니다. 확장 초기화 때 두 파일을 읽습니다. 기본 규칙은 시스템 지시문의 바탕으로 유지하고, 매 요청 규칙은 응답 생성 요청에만 한 번 붙이며 대화 이력에 추가하지 않습니다. 설치별 규칙은 `~/.zigmini/rules.md`이고 저장소에 넣지 않습니다. 파일 수정은 새 세션 확장부터 적용됩니다([`docs/operator.md`의 "에이전트 규칙 파일"](docs/operator.ko.md#에이전트-규칙-파일)).
- 폰 연결과 APK 설치는 맥의 원래 adb(`~/.zigmini-gateway/quarantine/platform-tools/platform-tools/adb`, 키 `~/.android/adbkey`, 폰에는 `redacted`으로 보임)로 합니다. 설치는 `adb install -r`만 쓰고, 앱 제거·앱 게이트웨이 주소 변경·`adb reverse`는 하지 않습니다. 절차는 `android/README.ko.md`의 "무선 디버깅으로 업데이트 (맥의 adb)"를 따릅니다.
- 사용자·공개용 문서(`README.md`, `docs/operator.md`, `docs/second-mac-check.md`, `android/README.md`)는 영어 기본이고 한국어 판은 같은 폴더의 `.ko.md`입니다. 바꿀 때는 같은 커밋에서 두 파일을 함께 고칩니다([`docs/operator.ko.md`의 "문서 언어"](docs/operator.ko.md#문서-언어)).
- 미해결 과제는 `docs/open-issues.md`에 있습니다. main 모델을 Opus 등 `anthropic-subscription`으로 바꾸거나 OMO를 재시작·교체하기 전에 확인하세요.
- 배경 설계와 이전 작업 기록: 게이트웨이 설계는 `docs/design-v0.md`에 있습니다. 그 바탕이 된 JARVIS 통신 구조 리서치는 `.omo/ulw-research/20260925-152742/`에 있고, 결론은 `SYNTHESIS.md`, 보고서는 `report.html`입니다. 리서치 목표와 진행 기록은 `.omo/ulw-loop/`, 하위 작업 지시와 결과는 `.omo/senpi-task/tasks/`에 있습니다. `.omo`에서 커밋할 것과 뺄 것은 `.gitignore`에 정해 두었습니다.
