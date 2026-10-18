# npm-distribution - Work Plan

**결정 사항 (전부 정리)**

| 항목 | 결정 |
| --- | --- |
| 대상 플랫폼 | macOS만, Apple Silicon(M칩)만 지원합니다. Intel 맥과 Linux는 지원하지 않습니다. |
| 대상 사용자 | 누구나 설치합니다. 공개 npm 레지스트리로 배포합니다. |
| 실행 환경 | Bun이 필수입니다. 사용자가 Bun을 미리 설치합니다. 설치 명령은 `bun add -g zigmini`입니다. |
| 패키지·CLI 이름 | 둘 다 `zigmini`입니다(2026-10-14 `npm view zigmini` 404로 비어 있음 확인). |
| 상업 사용 | 아직 정하지 않았습니다. 무료 공개로 시작합니다. |
| 게이트웨이 코드 라이선스 | 비상업 Sustainable Use License 1.0입니다. |
| OMO 받기 | 설치(`zigmini setup`) 때 정식 `omo-ai`를 npm에서 받고 게이트웨이 패치를 적용합니다. |
| OMO 라이선스 | Sustainable Use License를 지킵니다: 원문 포함, 수정본 표시, 무료 배포. |
| omo-ai 경계 | omo-ai(비 MIT) 의존을 엔진 경계 뒤로 격리합니다. 나중에 MIT senpi 엔진만으로 옮길 수 있게 합니다. |
| OMO 에이전트 폴더 | 게이트웨이 OMO는 사용자의 `~/.omo/agent`를 공유합니다. 버그 73 유형의 위험은 감지·대응합니다. |
| 음성 서버 | 기본은 꺼짐입니다. 웹·앱 설정에서 원할 때 설치하고 켭니다. 무거운 부분(Python 환경, MLX, 모델)은 npm 패키지 밖에 설치합니다. 이 맥의 운영 음성은 켜짐을 유지합니다. |
| 업데이트 | 웹·앱이 새 버전을 알립니다. 사용자가 업데이트 버튼을 누릅니다. 나중에 개선 77(무중단)과 연결합니다. |
| APK 제공 | 게이트웨이가 APK를 직접 제공합니다. setup과 웹 설정이 내려받기 QR을 보입니다. |
| 런처 이름·아이콘 | "지그미니"와 지금 아이콘으로 고정합니다. 에이전트 프로필은 앱 안에서만 씁니다. |
| 다중 게이트웨이(88) | 최대 격리, 모든 게이트웨이 알림 수신, 알림을 누르면 전환, 프로필로 구분합니다. |
| 외부 접속 | setup에서 고릅니다: (a) Tailscale 안내, (c) 집 Wi-Fi만 또는 자기 도메인과 리버스 프록시. |
| 기기 등록(89) | QR에 일회용·만료 토큰을 넣습니다. 앱은 기기 전용 인증 값으로만 접속합니다. (a)·(c) 모두 적용합니다. |
| 모델 계정 | 설치한 사람은 자기 모델 계정으로 로그인합니다. |
| 실행 구조 | Docker를 없애고 게이트웨이와 브리지를 호스트 프로세스(launchd)로 실행합니다. CLI는 `zigmini setup/start/stop/doctor`이고, 같은 CLI에 `restart`, `status`, `update`, `pair`, `migrate`, `stop --uninstall`을 둡니다. |
| OMO 권한 | 게이트웨이 OMO는 `full-access`로만 돕니다(이 맥과 같음, 사용자 결정 2026-10-15). |
| 권한 동의 | `zigmini setup`은 서비스 등록·OMO 설치 전에 풀 액세스 안내문을 보입니다. 기본값은 '동의 안 함'입니다. 동의하지 않으면 아무것도 설치·등록하지 않고 끝나며 게이트웨이를 쓸 수 없습니다. 동의 기록(안내문 버전, 시각)이 없거나 안내문 버전이 바뀌면 게이트웨이와 브리지가 시작하지 않습니다(사용자 원문 "게이트웨이 omo 권한 풀 액세스 안내해서 동의 안하면 사용 못하는걸로해", 명령 3). |
| 릴리스 | 릴리스 흐름에 npm publish를 넣습니다. |
| 최종 목표 | 단일 macOS 앱(C 구조)입니다. npm은 중간 단계입니다. 이 계획은 그 길을 막지 않습니다. |
| 기본값(사용자 반대 없음) | 데이터 폴더 `~/.zigmini`, 웹 포트 8700, postinstall은 아무것도 실행하지 않음, Bun은 사용자가 미리 설치. |
| 이 맥 전환 시점 | 발행 뒤에 옮깁니다. 다른 맥에서 새로 설치해 시험하고 npm에 발행한 뒤에 이 맥을 옮깁니다. 그때까지 이 맥은 지금처럼 Docker로 운영합니다. |
| GitHub 저장소 | 비공개를 유지합니다. 커밋 이력 전체와 npm 패키지 파일의 비밀 값 검사는 합니다. CI 무료 시간(월 2,000분) 제한은 그대로입니다. |
| APK 서명 키 | 6단계(새 설치 검증)까지는 지금 키(Docker 볼륨 `zigmini-android-home`의 debug 키)를 씁니다. 7단계(발행) 직전에 새 릴리스 키로 깨끗하게 교체합니다. 공개 APK에는 새 키만 들어갑니다. 이 폰은 사용자가 앱을 한 번 지우고 다시 설치한 뒤 QR로 다시 등록합니다. |
| 패치 예정 노트 | 이 계획을 위해 `docs/patch-notes-next.md`에 새 항목을 쓰지 않습니다. 계획 문서에만 씁니다. |
| 작업량 추정 | 쓰지 않습니다. 단계와 병렬 묶음만 씁니다. |

**기본값 목록 (질문하지 않고 정한 값, 되돌릴 수 있음)**

| 항목 | 기본값 | 이유 |
| --- | --- | --- |
| 패키지 구조 | 패키지 하나(`zigmini`)에 게이트웨이·브리지·CLI·웹을 넣고, 안에서 경계를 나눕니다 | 브리지가 게이트웨이 코드를 가져옵니다(`host/omo-bridge/bridge.ts:5`). 패키지를 나누면 버전이 엇갈립니다 |
| 음성 코드 위치 | Python 서버 소스(수 KB)는 패키지에 넣습니다. uv, Python 환경, MLX, 모델은 원할 때 `~/.zigmini/voice`에 설치합니다. 새 설치는 `mlx-serve` 앱을 쓰지 않습니다 | 저장소가 비공개라 공개 내려받기 출처가 npm뿐입니다 |
| APK 전달 | 릴리스 맥이 릴리스 커밋에서 APK를 빌드·서명해 npm 패키지에 넣습니다 | 비공개 저장소의 GitHub 첨부는 외부 사람이 받을 수 없습니다 |
| npm 발행 위치 | 릴리스 맥에서 `npm publish`를 합니다. npm 토큰을 GitHub에 두지 않습니다 | 서명 키와 npm 토큰이 같은 맥에 있고, CI 시간을 쓰지 않습니다 |
| npm 배포 태그 | 1.0 전까지 모든 릴리스를 `--tag latest`로 발행합니다 | prerelease 번호(`beta.N`)만 쓰므로, 태그를 지정하지 않으면 `bun add -g zigmini`가 받을 버전이 없습니다 |
| 웹 UI 접근 | 웹 UI는 맥 안(`127.0.0.1`)에서만 엽니다. 다른 컴퓨터의 브라우저 접근은 추가하지 않습니다 | 지금 동작과 같습니다(`src/config.ts:50`) |
| 앱 인증 전달 | 새 앱은 `Authorization: Bearer` 헤더로 보냅니다. 게이트웨이는 기존 `zgw_device` 쿠키도 받습니다 | 리버스 프록시와 게이트웨이별 저장이 쉽고, 기존 앱이 끊기지 않습니다 |
| 기존 페어링 기기 | 기존 기기 인증 값은 계속 유효합니다. 이미 기기별 비밀 값이고 해시로 저장합니다(`src/devices.ts:21-31`) | 다시 등록하지 않아도 됩니다 |
| 4자리 코드 요청 | 앱 포트(LAN·외부)에서 `/api/device/request`를 없애고 QR 등록만 받습니다 | 외부에서 요청 3번으로 주인 등록을 막을 수 있습니다(`src/devices.ts:12-15`) |
| 등록 토큰 | 유효 10분, 한 번만 씁니다. 언제든 새로 만듭니다. IP당 요청 수를 제한하고, 주인을 잠그지 않습니다 | 89의 보안 메모 |
| APK 내려받기 링크 | 유효 10분 토큰 링크입니다. setup에서 고른 주소(LAN, tailnet, 도메인)에서 씁니다 | 토큰 없이는 받지 못하므로 외부 주소에서도 안전합니다 |
| 자기 도메인 노출 | 89(QR 등록과 인증 강제)를 출하한 뒤에만 고를 수 있습니다. HTTPS가 필수입니다 | User-Agent 검사는 인증이 아닙니다 |
| CI 47 | 뮤테이션 job은 수동 실행(`workflow_dispatch`)에서만 돕니다. 시드는 커밋 SHA에서 정합니다. 시간 상한 15분입니다. PR 필수 job이 아닙니다 | 월 2,000분 제한 안에서 자동 소비가 없습니다. dev 머지 전 로컬 실행 규칙은 그대로입니다 |
| Android 빌드 도구 | Android 빌드용 Docker 이미지는 개발 도구로 남깁니다. "Docker 제거"는 게이트웨이 실행 구조의 제거입니다 | 설치하는 사람은 Android 빌드를 하지 않습니다 |
| Notion 일정 | 선택 기능입니다. setup이 토큰을 물어보고, 토큰이 없으면 기능이 꺼집니다 | 새 사용자에게 필수가 아닙니다 |
| 새 설치의 음성 설정 | `zigmini setup`이 `voice-setting` 파일이 없을 때만 `off`를 씁니다. 파일이 없으면 켜짐인 지금 규칙(`src/voice-setting.ts:10-18`)은 바꾸지 않습니다 | 이 맥의 음성(켜짐)이 바뀌지 않습니다 |
| 이 맥 이전 방식 | 옛 폴더 `~/.zigmini-gateway`는 복사만 하고 지우지 않습니다. 포트 8700·8701·18990과 OMO 세션 폴더 경로는 그대로 둡니다 | DB에 세션 파일의 절대 경로가 있습니다. 되돌리기가 쉽습니다 |
| Docker 파일 | `Dockerfile`, `compose.yaml`, `deploy.sh`, `start.sh`, `stop.sh`, `doctor.sh`는 이 맥 이전이 끝날 때까지 저장소에 남고 계속 동작합니다 | 그 전의 모든 dev 상태를 이 맥에 `./deploy.sh`로 배포할 수 있어야 합니다 |
| 비대화 동의 플래그 | 두지 않습니다. 동의는 대화형 입력으로만 받습니다. 터미널이 아니면 표준 입력 한 줄이 정확히 `동의`일 때만 동의로 봅니다(시험은 이 방식으로 답을 넣음) | 명령 3의 권장입니다. 동의를 건너뛰는 길을 만들지 않습니다 |
| 동의 게이트 대상 | npm 설치에만 적용합니다. 이 맥의 checkout·Docker 실행은 이전(Todo 36) 전까지 검사하지 않고, 이전 때 사용자가 동의합니다 | 발행 전 운영 보호(IS-17) |
| 업데이트와 재동의 | 안내문 버전이 바뀌는 업데이트는 맥에서만(웹 화면 또는 `zigmini update`) 새 안내문에 동의한 뒤 진행합니다. 앱에서는 그 업데이트를 시작하지 않습니다 | 업데이트 뒤 상태 확인이 동의 없음으로 실패해 되돌아가는 일을 막습니다 |
| 라이선스 표기 | `LICENSE.md`의 licensor는 "zigmini authors"로 씁니다 | 개인 이름을 공개 패키지에 넣지 않습니다 |
| 첫 npm 버전 | 첫 발행 시점의 다음 미사용 `0.7.0-beta.N`입니다. 정식 버전(MINOR) 변경은 그 단계에서 사용자에게 묻습니다 | 버전 규칙: 정식 버전 선택은 사용자 결정입니다 |

## TL;DR (For humans)

**Who this is for and what changes for them:** 맥(M칩)을 가진 누구나 Bun을 설치한 뒤 명령 두 개(`bun add -g zigmini`, `zigmini setup`)로 지그미니 게이트웨이를 설치하고, 폰에서 QR을 찍어 앱을 받고 등록합니다. 지금 운영 중인 이 맥은 npm 발행 전까지 바뀌지 않고, 발행 뒤에 되돌릴 수 있는 방식으로 옮깁니다.

**What you'll get:** 설치 때 풀 액세스 권한 안내와 필수 동의, Docker 없이 맥 로그인 때 자동으로 도는 게이트웨이, 설치·시작·중지·점검 명령, 설치 때 받아 패치하는 OMO, QR 기기 등록과 여러 게이트웨이를 쓰는 Android 앱, 웹·앱의 새 버전 알림과 업데이트 버튼(실패하면 자동 되돌리기), 원할 때 설치하는 음성, 정리(GC) 보고, '/' 사용량 명령, npm 발행이 들어간 릴리스 절차.

**Why this approach:** 모든 실행 경로를 한 곳(경로 모듈)에서 정하고 OMO는 엔진 경계 하나 뒤에 두어, 같은 코드가 이 맥의 Docker 운영과 새 npm 설치에서 함께 돌게 합니다. 그래서 발행 전까지 운영을 건드리지 않고, 나중에 단일 맥 앱으로 감쌀 수 있습니다.

**What it will NOT do:** C 목록 항목(10, 11, 72 남은 부분 등)과 개선 77의 무중단 구현 자체는 하지 않습니다. Intel 맥, Linux, 맥 앱 빌드는 하지 않습니다. 발행 릴리스의 운영 배포 허가 전에는 이 맥의 Docker 운영을 바꾸지 않습니다.

**Effort:** 쓰지 않음(사용자 지시: 작업량·기간 추정 금지). 크기는 할 일 40개와 단계 8개로 봅니다.
**Risk:** High - 실행 구조 교체, 인증 방식 교체, 공개 발행, 운영 맥 이전이 한 계획에 있습니다.
**Decisions to sanity-check:** APK를 npm 패키지에 넣는 것, 음성 Python 소스를 패키지에 넣는 것, CI 47을 수동 실행 전용으로 두는 것, 4자리 코드 요청을 앱 포트에서 없애는 것.

Your next move: 실행은 `/ulw-execute npm-distribution`(이 세션이나 새 세션)으로 시작합니다. Full execution detail follows below.

---

> TL;DR (machine): effort not estimated (user rule), High risk; 40 todos in 8 waves + F1-F4 + F4-final; deliverables: zigmini npm package (host launchd runtime, CLI, OMO installer behind engine adapter), 89/88/87 app+server, updater, GC, /usage, voice on demand, release+publish flow, this-Mac migration after publish.

## Scope
### Affected user and ideal state

**Affected user:**
- U1 새 설치자(누구나, M칩 맥, Bun 설치됨): 지금은 설치할 방법이 없습니다(비공개 저장소, Docker, checkout 경로). 뒤: `bun add -g zigmini` → `zigmini setup` → 폰 QR → 사용.
- U2 운영자(이 맥): 지금은 Docker 컨테이너와 `~/Developer/zigmini-gateway` checkout, 데이터 `~/.zigmini-gateway`. 발행 전: 그대로. 발행 뒤: npm 설치로 옮기고 되돌릴 수 있음.
- U3 개발 에이전트(저장소 작업): 단위 브랜치 → dev → main PR, 로컬 테스트, 뮤테이션. 뒤: 같은 흐름 + 패키지 검사 + npm 발행 단계, 무거운 명령 동시 실행 상한.
- U4 Android 앱 사용자: 지금은 게이트웨이 하나, 4자리 페어링, 고정 이름. 뒤: QR 등록, 여러 게이트웨이 격리, 모든 알림, 앱 안 프로필.
- U5 프로그램: 게이트웨이 OMO 세션과 브리지(공유 `~/.omo/agent`), launchd, npm 레지스트리, 리버스 프록시.

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | 새 맥에서 Bun, `bun add -g zigmini`, `zigmini setup`만으로 설치가 끝납니다. postinstall은 아무것도 실행하지 않습니다 | 누구나 설치하는 공개 배포의 전제입니다 |
| GAP-1 | 지금은 `private: true`(`package.json:4`), `bin`·`files` 없음, checkout과 Docker가 필요합니다 | 설치할 수 있는 패키지가 없습니다 |
| IS-2 | 게이트웨이와 브리지는 launchd 호스트 프로세스(KeepAlive)로 돕니다. `zigmini start/stop/status/doctor`가 관리합니다 | Docker 제거 결정 |
| GAP-2 | 지금은 컨테이너(`Dockerfile:1-17`, `compose.yaml`)와 한 번만 도는 `com.zigmini.gateway`(`host/launchd/install.sh:55-80`, KeepAlive 없음)입니다 | 죽은 프로세스를 되살리지 않습니다 |
| IS-3 | 모든 실행 경로·포트는 경로 모듈 하나가 정합니다. 실행 중에 checkout 경로나 `test/` 파일을 읽지 않습니다 | npm 설치에는 checkout이 없습니다 |
| GAP-3 | `~/.zigmini-gateway` 문자열이 약 20곳에 있고(`src/config.ts:56,58`, `host/omo-bridge/bridge.ts:8-13` 등), `src/version.ts:126-156`이 `test/contract/compat.json`을 읽습니다 | npm 설치에서 깨집니다 |
| IS-4 | setup이 고정 버전 OMO를 받아 해시를 확인하며 패치하고, 라이선스와 수정본 표시를 보이고 남깁니다. 게이트웨이·브리지는 엔진 경계 하나로만 엔진을 씁니다 | OMO 라이선스와 omo-ai 경계 결정 |
| GAP-4 | 지금은 `check.ts`가 `npm`과 `git apply`로 패치합니다(`host/omo-check/check.ts:190-266`). 새 맥에는 git이 없을 수 있습니다. 엔진 이름이 여러 파일에 흩어져 있습니다 | 새 설치에서 실패하고, 엔진 교체가 어렵습니다 |
| IS-5 | 공유 `~/.omo/agent`의 스키마가 엔진 지원보다 새면 start·업데이트 전에 감지하고 할 일을 알립니다 | 공유 결정(8)의 위험 대응 |
| GAP-5 | 지금은 doctor 경고만 있습니다(버그 73 감지, `host/omo-check/thread-gateway-schema.ts`) | 막지도 안내하지도 않습니다 |
| IS-6 | 폰은 QR(일회용·만료 토큰)으로 등록하고 기기 인증 값으로만 접속합니다. (a)·(c) 모두 같습니다 | 89 필수 조건 |
| GAP-6 | 지금은 4자리 코드와 User-Agent 검사(`src/main.ts:414-489`, `src/devices.ts:63-66`)입니다 | 외부 노출 때 보안이 부족합니다 |
| IS-7 | 앱 하나가 여러 게이트웨이에 격리해 연결하고, 모든 알림을 받고, 알림을 누르면 전환하고, 프로필로 구분합니다 | 88 |
| GAP-7 | 지금은 주소 하나, 인증 값 하나, 소켓 하나입니다(`AppModel.kt:64-77,191,245-259`, `SecretStore.kt:18,57,60`, `ConnectionService.kt:24-78`) | 게이트웨이를 바꾸면 다시 페어링해야 합니다 |
| IS-8 | 웹·앱 채팅과 앱 화면이 에이전트 프로필 이름·아이콘을 따르고 바로 바뀝니다. 런처는 고정입니다 | 87 |
| GAP-8 | 지그 말풍선이 "zigmini"/"Z"로 고정입니다(`web/app.js:456,522`, `ui/Screens.kt:860-878,979`) | 프로필을 바꿔도 채팅이 그대로입니다 |
| IS-9 | 게이트웨이가 APK를 제공하고 QR로 내려받습니다. 발행 뒤의 모든 APK는 같은 릴리스 키로 서명해 기존 설치 위에 갱신됩니다(발행 전 debug 키 설치는 한 번 다시 설치) | APK 결정, 서명 키 결정 |
| GAP-9 | 지금은 APK 제공이 없고(`src`·`web`에 없음), Docker 볼륨의 debug 키로 서명합니다(`android/build.sh:92`) | 새 사용자가 앱을 받을 방법이 없습니다 |
| IS-10 | 웹·앱이 새 버전을 알리고, 업데이트 버튼은 DB 백업 → 업데이트 → 재시작 → 상태 확인 → 실패 시 자동 되돌리기를 합니다 | 업데이트 결정 |
| GAP-10 | 지금은 OMO 최신만 알리고(`src/version.ts:38-46,94-99`) 게이트웨이 업데이트는 `./deploy.sh`뿐입니다 | npm 설치자는 업데이트할 방법이 없습니다 |
| IS-11 | 음성은 새 설치에서 꺼짐이고, 설정에서 설치·켭니다. 이 맥은 켜짐을 유지합니다 | 음성 결정 |
| GAP-11 | 지금은 저장소 스크립트(`host/voice/lib.sh:103-145`), `uv`, `mlx-serve` 앱에 의존하고 설치기가 없습니다 | 새 사용자는 음성을 켤 수 없습니다 |
| IS-12 | setup에서 외부 접속(a/c)을 고르고, 고른 주소가 QR에 들어갑니다. (c)의 외부 주소는 HTTPS만 받습니다 | 외부 접속 결정 |
| GAP-12 | 지금은 LAN 포트 기본값이 0(꺼짐, `src/config.ts:51`)이고 선택 절차가 없습니다 | 폰이 접속할 주소가 정해지지 않습니다 |
| IS-13 | 릴리스 흐름이 패키지 파일 목록과 비밀 값을 검사하고 npm에 발행합니다. 저장소는 비공개로 남습니다 | 릴리스·저장소 결정 |
| GAP-13 | 지금 릴리스 절차(`README.md:146-159`)에 npm 단계와 비밀 값 검사가 없습니다. 공개될 파일에 개인 값이 있습니다(`AppModel.kt:64`, `src/main.ts:478`, 패치 매니페스트의 `candidate`/`pristine`) | 개인 정보가 공개됩니다 |
| IS-14 | 이 맥의 Docker 운영은 발행 전까지 그대로이고, 발행 뒤 백업·복사·같은 포트·되돌리기로 옮깁니다 | 사용자 결정(발행 뒤 이전) |
| GAP-14 | 이전 절차와 도구가 없습니다 | 운영 중단과 데이터 손실 위험 |
| IS-15 | B 항목이 호스트 실행에 맞게 바뀝니다: 30 '/' 사용량, 40 무거운 명령 슬롯, 26 OMO 검증 절차, 58 check-omo 실패 근거, 47 CI 뮤테이션(예산 안), 66 GC, 73 예방, 77 연결 지점 | 사용자 범위 지시 |
| GAP-15 | 각 항목이 Docker 안 실행이나 checkout을 전제로 합니다(패치 예정 노트 30·40·26·58·47·66·73·77) | 전환 뒤 맞지 않습니다 |
| IS-16 | 경로 모듈, CLI 핵심, launchd 생성기는 나중에 맥 앱이 감쌀 수 있게 라이브러리로 둡니다 | 최종 목표 C |
| GAP-16 | 지금 시작·중지·점검은 셸 스크립트입니다(`start.sh`, `stop.sh`, `doctor.sh`) | 앱이 다시 쓸 수 없습니다 |
| IS-17 | 이 계획의 모든 dev 상태는 이 맥에 `./deploy.sh`로 그대로 배포됩니다(이전 전까지) | 발행 전 운영 보호 |
| GAP-17 | 경로·인증·포트를 바꾸면 Docker 실행이 깨질 수 있습니다 | 배포가 운영을 깨뜨립니다 |
| IS-18 | 설치자는 풀 액세스 권한 안내를 읽고 명시적으로 동의해야만 설치·사용합니다. 동의 기록이 없거나 안내문이 바뀌면 다시 동의하기 전까지 게이트웨이가 시작하지 않습니다 | 사용자 필수 요구(명령 3) |
| GAP-18 | 지금은 권한 안내도 동의도 없습니다. 권한은 환경 변수 하나로 정해집니다(`compose.yaml:18`, `src/config.ts:59`) | 공개 설치자가 모른 채 풀 액세스 에이전트를 돌리게 됩니다 |

### Must have
- 아래 Todos 1~40과 F1~F4, F4-final을 모두 끝냅니다.
- A 묶음: 89, 88(APK 제공·QR 설치 포함, 70 대체), 87, 73 예방, 77 연결 지점(업데이트 전략 경계), 66.
- B 묶음: 30, 40, 26, 58, 47.
- 노트에 없는 필요 작업 7개: Docker 제거와 launchd, `zigmini setup/start/stop/doctor`, OMO 설치·패치·라이선스·omo-ai 경계, 새 버전 알림·업데이트 버튼, 음성 원할 때 설치, 외부 접속 선택, 릴리스 흐름의 npm publish.
- 비밀 값 검사: 커밋 이력 전체와 npm 패키지 파일, APK에 들어가는 소스.
- 풀 액세스 권한 안내와 필수 동의(명령 3, Todo 38).
- 이 맥 이전(발행 뒤)과 되돌리기.
- 새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정하고, 각 단위 브랜치를 통합 브랜치에 넣기 전에 `bun run test:mutation`(Android는 `./android/build.sh mutation`)을 새 시드로 돌립니다.

### Must NOT have (guardrails, anti-slop, scope boundaries)
- C 목록을 구현하지 않습니다: 10, 11, 72 남은 부분, 74, 81, 83, 86, 8, 14, 39, 56, 79, 85, 36, 41, 49, 80, 84, 90, 44.
- 개선 77의 무중단 구현(실행 세대 2개, 세션 이관)을 하지 않습니다. 업데이트 전략 경계만 만듭니다.
- `docs/patch-notes-next.md`에 이 계획 때문에 새 항목을 쓰지 않습니다. 발견한 다른 버그는 작업 보고에 따로 적습니다.
- Todo 35의 운영 배포 허가 전에는 이 맥의 실행·운영 상태를 바꾸지 않습니다: `./deploy.sh`, `./start.sh`, `./stop.sh`, `host/omo-bridge/restart.sh`를 실행하지 않고, `launchctl`의 운영 라벨 `com.zigmini.gateway`·`com.zigmini.voice-watch`·`com.zigmini.omo-check`와 그 plist(`~/Library/LaunchAgents/<운영 라벨>.plist`; 시험 라벨 `com.zigmini.qa-*`는 제외), `~/.zigmini-gateway/omo/current`를 바꾸지 않습니다. 저장소 안의 이 스크립트 파일 편집은 허용합니다(Todo 2, 37). 운영 포트 8700·8701·18990·8787·23244·23245를 시험에 쓰지 않습니다.
- 운영 DB(`~/.zigmini-gateway/gateway-data/gateway.sqlite`)를 어떤 프로세스로도 열지 않습니다. 이전(Todo 36)에서도 게이트웨이를 멈춘 뒤 복사본만 엽니다.
- 사용자의 전역 Bun 폴더(`~/.bun/install/global`)에 시험 설치를 하지 않습니다. 시험은 `BUN_INSTALL`을 임시 폴더로 바꿉니다.
- 앱을 제거하지 않습니다(`adb uninstall` 금지). 폰 설치는 `adb install -r`만 씁니다. 이 폰의 재설치(새 키)는 사용자가 합니다.
- `main`에 직접 커밋·push하지 않습니다. dev→main은 GitHub PR과 CI 통과 뒤 사용자 배포 허가가 있을 때만 머지합니다.
- 비밀 값(토큰, 키, 비밀번호)을 커밋, 로그, 증거 파일, 오류 메시지에 남기지 않습니다. 증거에는 앞 4글자와 길이만 남깁니다.
- 저장소 이력을 다시 쓰지 않습니다(저장소는 비공개로 남음). 이력에서 실제 비밀 값이 나오면 그 값의 교체를 사용자에게 묻습니다.
- Intel 맥, Linux, Windows 지원 코드를 넣지 않습니다. 맥 앱 빌드를 하지 않습니다.
- postinstall·preinstall 스크립트를 넣지 않습니다.
- 빈 함수, TODO 주석, `test.skip`, `.only`, 가짜 통과를 출하하지 않습니다.

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: tests-after. 게이트웨이·CLI·브리지는 `bun test`(단위 `test/unit`, 계약 `test/contract`), Android는 Robolectric(`./android/build.sh test`), 뮤테이션은 자체 실행기 `test/fixtures/mutation.ts`(`bun run test:mutation`)와 `./android/build.sh mutation`. 새 테스트의 20% 이상은 감시 테스트(`test/unit/*.guards.ts` 형식)이고, 각 todo는 `test/mutation/<이름>.test.ts`를 둡니다.
- Evidence: `.omo/evidence/npm-distribution/task-<N>-npm-distribution.<ext>` (ulw-loop 안에서는 attemptDir = `result.currentAttemptDir` from `await agentToolkit.status()`; `.omo/evidence/ulw/<session>/<goalId>/a<attempt>`). 뮤테이션 기록은 `.omo/evidence/mutation/`.
- 시험 격리 규칙(모든 QA에 적용):
  - 홈: `ZIGMINI_HOME=/tmp/zigmini-qa-<todo>-<시각>`. 끝나면 지웁니다.
  - Bun 전역: `BUN_INSTALL=/tmp/zigmini-qa-<todo>-<시각>-bun`(홈 폴더 옆; 홈 안에 두지 않음).
  - 포트: todo 번호 N마다 기준 B = 18000 + N×20을 씁니다. 웹 B, 앱 B+1, 브리지 TCP B+2, STT B+3, TTS B+4, 가짜 모델 B+5(`bun test/fixtures/fake-model.ts`에 포트 인자). 예: Todo 9는 18180~18185. 브리지 소켓은 임시 홈 안의 unix 경로입니다(`bridge.ts:11`). F3와 Todo 32는 N=40(18800~18805)을 씁니다.
  - launchd 라벨 접두사: `ZIGMINI_LAUNCHD_PREFIX=com.zigmini.qa-<todo>`. 끝나면 `launchctl bootout`과 plist 삭제를 하고 `launchctl list | grep com.zigmini.qa-`가 비었는지 확인합니다.
  - 모델: `bun test/fixtures/fake-model.ts`(127.0.0.1:B+5)와 임시 에이전트 폴더(`ZGW_OMO_AGENT_DIR`)를 씁니다(`README.md:285-293`의 방식). 실제 모델 호출을 하지 않습니다.
  - 공유 에이전트 폴더 시험은 임시 폴더 복제본으로 합니다. 사용자의 `~/.omo/agent`를 시험에서 쓰지 않습니다.
- 정리 확인: 각 QA 끝에 `pgrep -fl zigmini-qa-`가 비고, `/tmp/zigmini-qa-<todo>-*`가 없어야 합니다.
- 시험 주입 규칙: 출하 코드에 시험용 환경 변수 스위치를 넣지 않습니다. 플랫폼, 시계, 유효 시간, plist 읽기, 레지스트리 주소는 함수 인자로 주입해 단위 테스트에서 바꿉니다. 시험 전용 스위치로 허용하는 환경 변수는 `ZIGMINI_UPDATE_SOURCE`(업데이트 tarball 경로)와 `ZIGMINI_REGISTRY_URL`(레지스트리 주소) 둘뿐입니다(운영 설정 변수 `ZIGMINI_HOME`, `ZIGMINI_LAUNCHD_PREFIX`, `ZGW_*`는 이 규칙의 대상이 아님). 실패 상황은 실패하는 산출물(예: `src/main.ts`를 `throw` 한 줄로 바꾼 tarball)로 만듭니다.
- 사람이 하는 확인은 세 개뿐입니다: Todo 33의 다른 맥 설치(권한 동의 입력 포함), 폰 QR 등록, 채팅 한 번; Todo 34의 키 오프라인 백업; Todo 36의 이 맥 권한 동의 입력과 폰 재설치. 그 밖의 통과 기준은 모두 명령과 기대 출력입니다. 문서(README, operator.md, 라이선스 고지)는 의도와 대조해 읽고 링크 테스트로 확인합니다. 문장 grep으로 확인하지 않습니다.
- 범위 대응표(F1이 씀): 89 → 14, 15, 16, 27 / 88(70 대체) → 16, 17, 19, 20 / 87 → 18, 19(파티클 허브, 작업 상태, 전환 목록, 알림 제목은 87 제안 1의 4) / 73 → 12 / 77 → 23 / 66 → 24 / 30 → 25(Grok·Kimi는 30의 omo-usage 방식) / 40 → 1 / 26 → 13 / 58 → 13 / 47 → 29 / 필요 1 → 2, 9, 37 / 필요 2 → 9, 10, 11 / 필요 3 → 4, 7, 8 / 필요 4 → 22, 23 / 필요 5 → 26 / 필요 6 → 27 / 필요 7 → 28, 35 / 비밀 값 검사 → 5, 6 / 이 맥 이전 → 30, 36.

## Execution strategy
### Parallel execution waves
> Target 5-8 todos per wave. Fewer than 3 (except the final) means you under-split.

참조의 파일 행 번호는 `origin/dev` 7d5e0f9(이 계획 커밋의 부모) 기준입니다. `main` 체크아웃의 사본과 다를 수 있습니다.

브랜치 흐름(전역 규칙과 사용자 기록 "기능 묶음은 dev에 한 번만 통합"):
1. 시작할 때 `dev`에서 통합 브랜치 `integrate/npm-distribution`을 만들고 origin에 push합니다. worktree는 `~/Developer/zigmini-gateway-wt/npm-distribution-integrate`입니다.
2. 각 todo는 통합 브랜치 끝에서 `feat/npm-<N>-<짧은이름>` 브랜치와 worktree(`~/Developer/zigmini-gateway-wt/npm-<N>`)를 만듭니다. `git config core.hooksPath .githooks`를 확인합니다.
3. todo가 끝나면: 최신 통합 브랜치를 todo 브랜치에 머지 → `bun run test:all` → Android를 바꿨으면 `./android/build.sh test` → 새 감시 테스트의 `bun run test:mutation`(새 시드) → 통합 브랜치에 `--no-ff` 머지 → 통합 브랜치 push. CHANGELOG `## Unreleased`에 한 줄을 같은 커밋에서 씁니다.
4. 각 wave를 시작할 때 최신 `origin/dev`를 통합 브랜치에 머지합니다.
5. Wave 5와 F1~F4가 모두 통과하면 통합 브랜치를 `dev`에 한 번 머지합니다(최신 dev 머지 → `bun run test:all`, `./android/build.sh test`, `bun run test:mutation`, `bash scripts/docker-image-check.sh` → `--no-ff` → push). Wave 6~7은 그 뒤입니다.

무거운 명령의 동시 실행 상한(Todo 1의 슬롯이 생기기 전에는 실행 조정자가 같은 상한을 직접 지킵니다):

| 명령 | 동시 최대 |
| --- | --- |
| `./android/build.sh`(test, apk, release, mutation) | 1 |
| `bun run test:all`, `bun run test:contract` | 2 |
| `bun run test:mutation` | 1 |
| `./check-omo.sh`, Todo 32 새 설치 검사 | 1 |
| 무거운 명령 전체 합계 | 2 |
| 동시에 도는 작업자 수 | wave 안 todo 수(최대 8) |

- Wave 0 (기반, 7개): 1, 2, 3, 4, 5, 6, 39(Todo 39는 Todos 끝에 있음). Wave 0 안 순서: 39 → 3. 39는 지금 트리 그대로 검사하므로 다른 todo에 기대지 않습니다
- Wave 1 (호스트 실행·엔진·동의, 8개): 7, 8, 9, 10, 11, 12, 13, 38(Todo 38은 Todos 끝에 있음). Wave 1 안 순서: 7 → 8, 9 → 10 → 38 → 12 → 11. 13은 7 뒤 언제든
- Wave 2 (기기·앱·프로필, 8개): 14, 15, 16, 17, 18, 19, 20, 21
- Wave 3 (업데이트·정리·음성·접속, 6개): 22, 23, 24, 25, 26, 27
- Wave 4 (릴리스·이전 도구·문서, 4개): 28, 29, 30, 31
- Wave 5 (새 설치 검증, 2개, 순서 고정): 32 → 33. 그 뒤 F1~F4, 그 뒤 dev 머지 1회
- Wave 6 (발행, 2개, 순서 고정): 34 → 35
- Wave 7 (이 맥 이전, 3개, 순서 고정): 36 → 40 → 37(Todo 40은 Todos 끝에 있음). 그 뒤 F4-final
- Wave 5~7이 3개 미만인 이유: 앞 단계의 결과가 다음 단계의 입력인 운영 관문입니다. 나눌 수 없습니다.

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 13, 28, 32 | 2-6 |
| 2 | - | 7-14, 22-27, 30 | 1, 3-6 |
| 3 | 39 | 7, 8, 29 | 1, 2, 4-6 |
| 4 | - | 28, 29, 31 | 1-3, 5, 6 |
| 5 | - | 6, 28 | 1-4 |
| 6 | 4, 5 | 28, 31 | 1-3 |
| 7 | 2, 3, 39 | 8, 12, 13, 25 | 9-11 |
| 8 | 7 | 10, 12, 23, 32 | 9, 11 |
| 9 | 2 | 10, 11, 23, 26 | 7, 8, 12 |
| 10 | 8, 9 | 11, 23, 26, 27, 30, 32 | 12, 13 |
| 11 | 9, 10, 12, 38 | 32 | 13 |
| 12 | 7, 8, 9 | 11, 23 | 13 |
| 13 | 1, 7 | - | 9-12 |
| 14 | 2 | 15, 16, 20, 27 | 18, 21 |
| 15 | 14 | 20, 32 | 16-19, 21 |
| 16 | 14 | 17, 19, 20 | 15, 18, 21 |
| 17 | 16 | 32 | 15, 18-21 |
| 18 | - | - | 14-17, 19-21 |
| 19 | 16 | - | 15, 17, 18, 20, 21 |
| 20 | 14, 15, 16, 21 | 28 | 17-19 |
| 21 | - | 20, 28, 34 | 14-19 |
| 22 | 2 | 23 | 24-27 |
| 23 | 8, 9, 10, 12, 22, 38 | 32 | 24-27 |
| 24 | 2, 11 | 32 | 22, 23, 25-27 |
| 25 | 2, 7 | 32 | 22-24, 26, 27 |
| 26 | 9, 10 | 32 | 22-25, 27 |
| 27 | 10, 14 | 32 | 22-26 |
| 28 | 1, 4, 5, 6, 20, 21 | 32, 35 | 29-31 |
| 29 | 3, 4 | 35 | 28, 30, 31 |
| 30 | 2, 10 | 36 | 28, 29, 31 |
| 31 | 4, 6, 10-27, 38 | 32, 35 | 28-30 |
| 32 | 8, 10, 11, 15, 17, 23, 24, 25, 26, 27, 28, 31, 38 | 33 | - |
| 33 | 32 | F1-F4 | - |
| 34 | F1-F4, dev 머지 | 35 | - |
| 35 | 28, 29, 31, 34 | 36 | - |
| 36 | 30, 35 | 40 | - |
| 37 | 40 | F4-final | - |
| 38 | 9, 10 | 11, 23, 31, 32 | 12, 13 |
| 39 | - | 3, 7, F1-F4, dev 머지 | 1, 2, 4-6 |
| 40 | 36 | 37 | - |

## Todos
> Implementation + Test = ONE todo. Never separate.
<!-- APPEND TASK BATCHES BELOW THIS LINE WITH edit/apply_patch - never rewrite the headers above. -->

### Wave 0 - 기반

- [x] 1. 무거운 명령의 호스트 실행 슬롯 (개선 40)
  What to do: `host/heavy-slot.ts`를 만듭니다. `mkdir` 원자 잠금으로 슬롯을 얻고, 소유 PID가 죽은 슬롯은 회수합니다. 슬롯 폴더는 `$ZGW_HOME/heavy-slots`(경로 모듈이 생기면 그 값)입니다. 종류별 상한은 위 표와 같습니다(`android` 1, `test` 2, `mutation` 1, `omo-check` 1, 합계 2). CLI `bun host/heavy-slot.ts run <종류> -- <명령...>`이 슬롯을 얻은 뒤 명령을 실행하고, 끝나면 풉니다. 기다리는 동안 "슬롯 대기: <종류> (사용 중: <PID 목록>)"을 10초마다 한 줄 출력합니다. `android/build.sh`(apk, test, release, mutation, app-test, test-live)와 `host/omo-check/check.ts`의 테스트 실행 부분이 슬롯을 얻게 합니다. `package.json`에 `"heavy": "bun host/heavy-slot.ts run"`을 넣고, `test:all`은 바꾸지 않습니다(CI가 같은 명령을 씀). `ZGW_HEAVY_SLOTS=off` 또는 `CI=true`이면 슬롯 없이 바로 실행합니다. 작업자 지침(README "테스트" 절)에 `bun run heavy test -- bun run test:all` 사용을 씁니다.
  Must NOT do: 프로세스에 신호를 보내지 않습니다(회수는 죽은 PID의 잠금만 지움). CI 동작을 바꾸지 않습니다.
  Closes: GAP-15(40)
  Parallelization: Wave 0 | Blocked by: - | Blocks: 13, 28, 32
  References: 패치 예정 노트 40절(`docs/patch-notes-next.md:591-601`), Dori `heavy-slot.ts:16-68`(MIT, 다시 쓰면 고지 유지), `android/build.sh:101-198`(case 목록), `host/omo-check/check.ts:300-361`(suite 실행).
  Acceptance criteria: `bun test test/unit/heavy-slot.test.ts` 통과(상한 2에서 세 번째 요청이 대기, 죽은 PID 회수, `CI=true` 우회, 명령 종료 코드 전달). 감시 테스트 비율 20% 이상, `bun run test:mutation` 생존 변이 0.
  QA scenarios: happy - 임시 슬롯 폴더에서 `sleep 3` 세 개를 동시에 `run test`로 띄우고 시작 시각을 기록해 세 번째가 첫 번째 종료 뒤 시작했는지 확인. failure - 슬롯을 쥔 프로세스를 `kill -9`로 끝낸 뒤 새 요청이 5초 안에 회수하고 시작하는지 확인. Evidence `.omo/evidence/npm-distribution/task-1-npm-distribution.txt`.
  Commit: Y | feat(host): add heavy command slots (improvement 40)
  Recommended task executor category: unspecified-high - 잠금·회수·여러 호출 지점을 함께 바꿉니다.

- [x] 2. 실행 경로 모듈 `src/runtime/paths.ts`
  What to do: 홈·데이터·로그·비밀 값·OMO·세션·음성·백업·launchd 라벨 접두사·포트를 정하는 순수 함수 모듈을 만듭니다. 우선순위: 명시 환경 변수(기존 이름 `ZGW_DATA_DIR`, `ZGW_PORT`, `ZGW_LAN_PORT`, `ZGW_OMO_URL`, `ZGW_OMO_TOKEN_FILE`, `ZGW_OMO_SESSION_DIR`, `ZGW_NOTION_TOKEN_FILE` 등 `src/config.ts:47-84`의 이름 전부) → `ZIGMINI_HOME` → `ZGW_HOME` → 기본 `~/.zigmini`. 기본 포트: 웹 8700, 앱 8701, 브리지 18990, STT 8787, TTS 23245(지금 `src/config.ts:65`의 23244에서 바뀜; 이 맥은 `compose.yaml`이 23245를 지정하므로 영향 없음). 권한 기본값 `read-only`(`src/config.ts:59`)는 코드에서 바꾸지 않습니다. npm 설치의 `full-access`는 setup이 launchd 환경에 넣습니다(Todo 10). `src/config.ts`의 기본값(`:53` `./data`, `:56`, `:58`, `:78` `/run/secrets/notion-token`)과 호스트 TS 파일의 `~/.zigmini-gateway` 기본값(`host/omo-bridge/bridge.ts:8-13`, `host/omo-bridge/task-control.ts:122-123`, `host/omo-bridge/rpc-host-gc.ts:230`, `host/omo-check/check.ts:5-41`, `host/omo-check/scheduler.ts:25,60-67`, `host/omo-check/thread-gateway-schema.ts:41,198`, `host/schedule/cli.ts:40-43`)을 이 모듈 호출로 바꿉니다. 하위 폴더 배치는 두 가지입니다: 홈에 `gateway-data/`가 있으면 옛 배치(`gateway-data/`, `omo-agent/sessions`, `logs/`, `secrets/`, `gateway-data/schedule.json` 등 지금 이름 그대로; `host/schedule/cli.ts:41`, `bridge.ts:10`), 없으면 새 배치(`data/`, `sessions/`, `logs/`, `secrets/`). 테스트 `runtime-paths.test.ts`에 `ZGW_HOME=~/.zigmini-gateway`(옛 배치 픽스처)일 때 하위 경로가 지금 값과 모두 같은 경우를 넣습니다. 운영 셸 스크립트(`start.sh`, `stop.sh`, `doctor.sh`, `deploy.sh`, `voice.sh`, `host/voice/lib.sh`, `host/omo-bridge/restart.sh`, `host/launchd/*.sh`)는 맨 앞에 `export ZGW_HOME="${ZGW_HOME:-$HOME/.zigmini-gateway}"`를 두어 이 맥 운영이 옛 홈을 계속 쓰게 합니다. `src/runtime/install-kind.ts`의 `installKind()`도 이 todo가 만듭니다(`import.meta.dir`이 Bun 전역 설치 폴더 아래면 `npm`, 아니면 `checkout`; Todo 7·22·38이 씀). `compose.yaml`의 환경 변수는 그대로 둡니다. `compose.yaml`은 Notion 토큰 경로를 지정하지 않고 `/run/secrets/notion-token` 기본값에 기대므로, `Dockerfile`에 `ENV ZGW_NOTION_TOKEN_FILE=/run/secrets/notion-token`을 넣어 Docker의 값을 유지합니다.
  Must NOT do: 이 맥의 실제 경로를 바꾸지 않습니다. Docker 기본값(컨테이너 `/data`)을 깨지 않습니다.
  Closes: GAP-3, GAP-16, GAP-17
  Parallelization: Wave 0 | Blocked by: - | Blocks: 7-13, 22-27, 30
  References: `src/config.ts:47-84`, `Dockerfile:1-17`, `compose.yaml:13-29`, 위 호스트 파일 행.
  Acceptance criteria: `bun test test/unit/runtime-paths.test.ts` 통과(환경 변수 없음 → `~/.zigmini`, `ZGW_HOME` → 그 값, 명시 변수 우선, compose 환경 그대로면 `/data`). `bun test test/unit/no-legacy-home.test.ts`: `src/`, `host/**/*.ts`에서 `.zigmini-gateway` 문자열이 `src/runtime/paths.ts`의 `LEGACY_HOME` 상수 한 곳만 있음. `bun run test:all` 통과. 뮤테이션 생존 0.
  QA scenarios: happy - compose와 같은 환경 변수로 `bun -e 'import("./src/config.ts")...'`를 돌려 기존 값과 전부 같음을 JSON으로 비교. failure - `ZIGMINI_HOME`과 `ZGW_HOME`을 둘 다 주면 `ZIGMINI_HOME`이 이기는지 확인. Evidence `.omo/evidence/npm-distribution/task-2-npm-distribution.json`.
  Commit: Y | refactor(runtime): resolve all paths in one module
  Recommended task executor category: unspecified-high - 여러 파일의 기본값을 같은 규칙으로 바꿉니다.

- [x] 3. 엔진 고정 버전 파일을 `test/` 밖으로 옮기기
  What to do: `test/contract/compat.json`을 `src/engine/compat.json`으로 옮깁니다. `src/version.ts:126-156`, `host/omo-check/check.ts`의 `--accept`/`--nightly` 쓰기, `.github/workflows/ci.yml:39-49`, `test/contract/versions.contract.test.ts`, README "테스트" 절, 그리고 Docker 배포 경로의 `Dockerfile:8`(`COPY`), `.dockerignore:65`(예외 줄), `deploy.sh:33,72`(해시 입력), `doctor.sh:80`의 경로를 바꿉니다. `src/version.ts`는 `package.json`을 모듈 기준 경로로 읽습니다(이미 그러면 그대로).
  Must NOT do: 고정 버전 값을 바꾸지 않습니다.
  Closes: GAP-3
  Parallelization: Wave 0 | Blocked by: - | Blocks: 7, 8, 29
  References: `src/version.ts:126-156`, `host/omo-check/check.ts:269-274,300-361`, `.github/workflows/ci.yml:33-55`, `README.md:271`.
  Acceptance criteria: `grep -rn "test/contract/compat.json" src host .github README.md Dockerfile .dockerignore deploy.sh doctor.sh start.sh --exclude=README.md --include="*"`에서 `host/omo-check/patches/README.md`의 과거 기록 줄(:95, :198, :544, :627 부근)을 뺀 결과가 0줄(과거 기록은 고치지 않음). Todo 39의 이미지 검사가 통과(이 todo를 통합 브랜치에 넣기 전). `bun run test:all` 통과. `bun test test/unit/version*.test.ts` 통과.
  QA scenarios: happy - `test/` 폴더를 지운 임시 사본에서 `bun -e`로 버전 보고 함수를 불러 OMO 고정 버전이 나오는지 확인. failure - `src/engine/compat.json`을 지운 사본에서 버전 보고가 "고정 버전 읽기 실패" 문구를 내고 예외로 죽지 않는지 확인. Evidence `.omo/evidence/npm-distribution/task-3-npm-distribution.txt`.
  Commit: Y | refactor(engine): move engine pin out of test/
  Recommended task executor category: quick - 경로 이동과 참조 갱신입니다.

- [x] 4. 공개 패키지 형태와 라이선스 파일
  What to do: `package.json`: `name` `zigmini`, `private` 삭제, `bin` `{ "zigmini": "bin/zigmini" }`(`bin/zigmini`는 POSIX `sh` 스크립트: `command -v bun`, `uname -s` = Darwin, `uname -m` = arm64를 확인하고, 아니면 Bun 설치 안내(종료 코드 127)나 지원 플랫폼 안내(종료 코드 2)를 출력하고 끝남. 맞으면 `exec bun <패키지>/src/cli/main.ts "$@"`. Bun은 `os`·`cpu`·`engines`를 강제하지 않기 때문), `files` 허용 목록(`bin/`, `src/`, `web/`, `host/`(테스트 제외), `assets/`, `LICENSE.md`, `THIRD_PARTY_NOTICES.md`, `README.md`, `CHANGELOG.md`), `license` `"SEE LICENSE IN LICENSE.md"`, `engines` `{ "bun": ">=1.4.0" }`, `os` `["darwin"]`, `cpu` `["arm64"]`, `scripts`에 `preinstall`/`postinstall`/`prepare` 없음. `src/cli/main.ts`는 이 todo에서 `--version`과 `--help`만 처리합니다(나머지 명령은 Todo 9~11). `LICENSE.md`: Sustainable Use License 1.0 원문(upstream `https://github.com/code-yeongyu/oh-my-openagent` dev `LICENSE.md`와 같은 본문), licensor "zigmini authors". `THIRD_PARTY_NOTICES.md`: omo-ai(Sustainable Use License 1.0, 설치 때 받음, 게이트웨이가 패치함), `@code-yeongyu/senpi`·`senpi-agent-core`·`senpi-ai`(MIT), `web/vendor`의 각 라이브러리(`web/vendor/VERSIONS.txt`와 각 파일 머리의 라이선스로 확인: marked, DOMPurify, onnxruntime-web, Silero VAD, three, vad-web). `test/unit/package-shape.test.ts`가 `bun pm pack --dry-run`(또는 `npm pack --dry-run --json`) 결과의 파일 목록을 검사합니다: 반드시 포함(`bin/zigmini`, `src/main.ts`, `web/index.html`, `host/omo-bridge/bridge.ts`, `LICENSE.md`), 반드시 제외(`android/`, `.omo/`, `test/`, `docs/`, `.github/`, `.githooks/`, `*.sqlite`, `secrets`, `Dockerfile`, `compose.yaml`), 압축 크기 상한 60MB(APK 포함 기준).
  Must NOT do: 발행하지 않습니다. 설치 스크립트를 넣지 않습니다.
  Closes: GAP-1, GAP-13
  Parallelization: Wave 0 | Blocked by: - | Blocks: 28, 29, 31
  References: `package.json:1-22`, `web/vendor/`(17MB, `ort-wasm-simd-threaded.wasm` 14MB), upstream LICENSE.md(Notices 절: 사본에 조건 포함, 수정본에 눈에 띄는 표시).
  Acceptance criteria: `bun test test/unit/package-shape.test.ts` 통과. `bun run test:all` 통과. `./bin/zigmini --version`이 `package.json` 버전을 출력. bun이 없는 PATH(`env PATH=/usr/bin:/bin ./bin/zigmini --version`)에서 Bun 설치 안내와 종료 코드 127.
  QA scenarios: happy - `npm pack --dry-run --json | jq '.[0].files[].path'` 목록을 증거로 남기고 금지 경로 0개 확인. failure - 임시 사본에 `test/x.test.ts`를 `files`에 넣으면 테스트가 실패하는지 확인. Evidence `.omo/evidence/npm-distribution/task-4-npm-distribution.json`.
  Commit: Y | feat(package): publishable zigmini package shape and licenses
  Recommended task executor category: unspecified-low - 설정과 문서 파일, 검사 테스트 하나입니다.

- [x] 5. 비밀 값·개인 값 검사기와 이력 전체 검사
  What to do: `scripts/secret-scan.ts`(Bun)를 만듭니다. 검사 대상 입력 세 가지: (1) `--history`: 커밋마다 변경 내용(`git log -p --all --no-color --format=%H`)에는 모든 규칙을, 커밋 메시지와 작성자 정보에는 자격 증명 규칙만 적용(작성자 이메일은 비공개 저장소에만 있고 패키지에 들어가지 않음), (2) `--pack <tarball 또는 dry-run 목록>`: 패키지에 들어가는 파일, (3) `--apk-sources`: `android/app/src/main`, `android/core/src/main`. 규칙 파일 `scripts/secret-scan.rules.json`: 개인 키 머리(`-----BEGIN .* PRIVATE KEY-----`), GitHub(`gh[pousr]_`), npm(`npm_`), OpenAI(`sk-`), Anthropic(`sk-ant-`), Notion(`secret_`, `ntn_`), Slack, AWS(`AKIA`), JWT, 32자 이상 고엔트로피 대입문, 이메일, IPv4(사설·공인), `/Users/<이름>/`, 개인 도메인 목록(`dm.zigmini.com`), adb 키 이름(`janos@`). 허용 목록 `scripts/secret-scan.allow.json`(테스트 고정값 등, 항목마다 이유; 기본 허용 127.0.0.0/8, 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24, 10.0.2.0/24, `example.com`). 심각도 두 가지: `secret`(자격 증명, 모든 입력에서 실패)과 `personal`(이메일, IP, 개인 경로·도메인; `--pack`과 `--apk-sources`에서만 실패, `--history`에서는 보고만). 결과는 JSON(규칙, 파일, 행 또는 커밋, 가린 값 = 앞 4글자 + 길이). 종료 코드: 발견 있으면 1. 이력 검사를 한 번 실행해 `.omo/evidence/npm-distribution/secret-scan-history.json`에 남깁니다. 실제 자격 증명으로 보이는 발견이 있으면 실행 조정자가 ask_user_question(required)으로 교체 여부를 묻습니다. `gitleaks`가 설치되어 있으면 `gitleaks detect --redact`를 두 번째 의견으로 함께 돌립니다(없으면 건너뜀).
  Must NOT do: 비밀 값 원문을 출력·저장하지 않습니다. 이력을 다시 쓰지 않습니다.
  Closes: GAP-13
  Parallelization: Wave 0 | Blocked by: - | Blocks: 6, 28
  References: `.gitignore:66-68`, 사용자 지시(명령 2: 커밋 이력 전체와 npm 패키지 파일, 토큰·키·개인 주소·IP·도메인).
  Acceptance criteria: `bun test test/unit/secret-scan.test.ts` 통과(규칙마다 탐지 1건, 허용 목록 제외, 원문 미출력). 감시 테스트 20% 이상, 뮤테이션 생존 0. 이력 검사 증거 파일이 있음.
  QA scenarios: happy - 고정 문자열 `ghp_` + 36자를 넣은 임시 파일에서 탐지되고 출력에 원문이 없는지 확인. failure - 허용 목록에 있는 테스트 고정값은 탐지되지 않는지 확인. Evidence `.omo/evidence/npm-distribution/task-5-npm-distribution.json`.
  Commit: Y | feat(scripts): secret and personal value scanner
  Recommended task executor category: unspecified-high - 규칙 설계와 이력 전체 처리가 필요합니다.

- [x] 6. 공개 파일에서 개인 값 없애기
  What to do: Todo 5 규칙으로 `--pack`(dry-run 목록)과 `--apk-sources`를 돌려 나온 값을 고칩니다. 이미 확인된 것: `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:64` `DEFAULT_SERVER = "http://172.30.1.75:8701"` → 빈 문자열(첫 화면에서 QR 등록 또는 주소 입력), `android/app/src/main/res/xml/network_security_config.xml:2` 주석의 IP, `src/main.ts:478` 주석의 `dm.zigmini.com`, 패치 매니페스트의 `candidate`/`pristine` 값(`host/omo-check/patches/*.manifest.json:7-8`, 5.1.10판의 `/Users/janos/...`) → 설치기가 쓰지 않는 필드이므로 `~/` 상대 표기로 바꾸거나 지움(`check.ts`가 쓰는지 먼저 확인하고 맞춤), `host/omo-check/patches/README.md:330,352`의 개인 경로. 이 맥의 운영 앱 주소는 앱 저장 값이라 영향이 없습니다(확인: `AppModel.kt:71-72` 저장 값 우선).
  Must NOT do: 동작을 바꾸지 않습니다(빈 기본 주소 처리 제외).
  Closes: GAP-13
  Parallelization: Wave 0 | Blocked by: 4, 5 | Blocks: 28, 31
  References: 위 파일 행, Todo 5 결과.
  Acceptance criteria: `bun scripts/secret-scan.ts --pack <dry-run 목록> --apk-sources` 종료 코드 0. `bun run test:all`, `./android/build.sh test` 통과(기본 주소 빈 값 처리 테스트 포함).
  QA scenarios: happy - 검사 결과 0건 JSON. failure - 기본 주소가 빈 값일 때 Robolectric 테스트로 연결 화면이 열리고 연결을 시도하지 않는지 확인. Evidence `.omo/evidence/npm-distribution/task-6-npm-distribution.json`.
  Commit: Y | chore: remove personal values from shipped files
  Recommended task executor category: quick - 검사 결과에 따른 작은 수정입니다.

- [x] 41. 테스트 샌드박스가 `ZIGMINI_HOME`을 격리하도록 고치기 (Todo 2 후속, 실행 중 발견)
  What to do: Todo 2 뒤 `ZIGMINI_HOME`이 `ZGW_HOME`보다 우선합니다. `...process.env`를 펼친 뒤 `HOME`/`ZGW_HOME`만 바꾸는 테스트 샌드박스(`test/unit/omo-check-maintenance.test.ts`, `bridge-omo-pin.test.ts`, `thread-gateway-schema.test.ts`, 버그 62 `rpc-host-gc` guard 등)가 호출자의 `ZIGMINI_HOME`을 물려받아 실패합니다(호출자가 설정하면 16개 실패, 검증 st_01a13d2a). 모든 샌드박스가 `ZIGMINI_HOME`을 샌드박스 홈으로 정하거나 지웁니다.
  Must NOT do: 출하 코드의 우선순위를 바꾸지 않습니다.
  Acceptance criteria: `ZIGMINI_HOME=<tmp> bun run test:all`과 `ZIGMINI_HOME` 없는 `bun run test:all`이 모두 실패 0.
  Parallelization: Wave 0 후속 | Blocked by: 2 | Blocks: Wave 0 통합 관문
  Commit: Y | test: isolate ZIGMINI_HOME in test sandboxes
  Recommended task executor category: quick - 테스트 환경 값 수정입니다.

- [x] 42. Android 라이브 시험 `GatewayLiveTest`를 QR 등록 방식으로 바꾸기 (Todo 14 후속, 실행 중 발견)
  What to do: Todo 14가 앱 포트의 4자리 페어링 요청(`/api/device/request`)을 없앤습니다. `./android/build.sh test-live`만 돌리는 `GatewayLiveTest`는 아직 이 요청을 써서 새 게이트웨이에서 실패합니다(Todo 16 작업자 발견). 등록 토큰 발급 → 교환 → Bearer 인증으로 바꿉니다.
  Must NOT do: 운영 게이트웨이나 폰을 대상으로 실행하지 않습니다.
  Acceptance criteria: `./android/build.sh test` 통과(라이브 시험 컴파일 포함). 격리 게이트웨이를 대상으로 할 수 있으면 그 실행 결과.
  Parallelization: Wave 2 후속 | Blocked by: 14, 16 | Blocks: Wave 2 통합 관문
  Commit: Y | test(android): enroll GatewayLiveTest via QR token
  Recommended task executor category: unspecified-low - 시험 코드 수정입니다.

- [x] 43. `zigmini setup` 동의 거부 분기의 뮤테이션 빈틈 막기 (Todo 10·38 후속, 실행 중 발견)
  What to do: `test/mutation/cli-setup.test.ts`에서 `return EXIT_DECLINED;` 삭제 변이가 살아남습니다(시드 1548786753). cli-setup 감시 테스트가 setup을 checkout 방식으로만 돌려 동의 단계를 건너뛰기 때문입니다(Todo 15 작업자 발견). npm 설치 방식으로 동의를 거부하는 감시 테스트를 더합니다.
  Must NOT do: 출하 코드를 바꾸지 않습니다.
  Acceptance criteria: 시드 1548786753과 새 시드 2개에서 살아남은 변이 0, `bun run test:all` 통과.
  Parallelization: Wave 2 후속 | Blocked by: 10, 38 | Blocks: Wave 2 통합 관문
  Commit: Y | test(setup): guard the consent-declined exit for npm installs
  Recommended task executor category: unspecified-low - 감시 테스트 추가입니다.

- [x] 44. Android 등록 감시 테스트의 뮤테이션 빈틈 막기 (Todo 16 후속, 실행 중 발견)
  What to do: `EnrollmentMutationTest`에서 `legacyGatewayEntry@BIPUSH#1:48to49` 변이가 살아남습니다(시드 2449376876323326). 감시 테스트가 임시·기존 게이트웨이 id의 문자 상수를 고정하지 않기 때문으로 추정합니다(Todo 19 작업자 발견). 정확한 id를 확인하는 감시 테스트를 더합니다.
  Must NOT do: 출하 코드를 바꾸지 않습니다. 폰에 설치하지 않습니다.
  Acceptance criteria: 같은 시드·구간 재실행과 새 시드 실행에서 살아남은 변이 0, `./android/build.sh test` 통과.
  Parallelization: Wave 2 후속 | Blocked by: 16 | Blocks: Wave 2 통합 관문
  Commit: Y | test(android): pin the legacy gateway id in the enrollment guards
  Recommended task executor category: unspecified-low - 감시 테스트 추가입니다.

- [x] 45. 앱 설정에 음성 설치 상태 읽기 전용 표시 (Todo 26 후속, 사용자 결정 2026-10-15 "앱은 상태만 표시")
  What to do: Todo 26은 음성 설치·진행률·켜기/끄기를 웹에만 두었습니다(음성 설정 변경은 웹 포트 전용). Android 앱 설정의 음성 영역에 설치 여부, 설치 중이면 진행률(`voice.install.progress`), 켜짐/꺼짐을 읽기 전용으로 보이고 "설치·켜기는 맥의 웹 설정에서" 안내를 둡니다. 상태는 앱 포트의 인증된 읽기 요청으로만 받습니다.
  Must NOT do: 앱 포트에 음성 설치·켜기·끄기 같은 변경 요청을 열지 않습니다. 폰에 설치하지 않습니다.
  Acceptance criteria: `./android/build.sh test` 통과(설치 안 됨·진행 중·설치됨 켜짐/꺼짐 표시 시험), 앱 포트 변경 요청은 여전히 403/401, 뮤테이션 생존 0, `bun run test:all` 통과.
  Parallelization: Wave 3 후속 | Blocked by: 26 | Blocks: 32
  Commit: Y | feat(android): show voice install status read-only
  Recommended task executor category: unspecified-high - 서버 읽기 경로 확인과 Android 화면입니다.

- [x] 46. 음성 호스트 부팅 시험을 시간에 의존하지 않게 바꾸기 (Todo 26 후속, 실행 중 발견)
  What to do: 기존 시험 'boot-stops-at-the-first-server-that-never-becomes-ready'가 다른 무거운 작업이 도는 동안 한 번 실패했고 단독으로는 20/20 통과했습니다(Todo 26 작업자 발견). 시간 가정을 결정적 신호나 주입한 시계로 바꿉니다.
  Must NOT do: 고정 sleep을 늘려 가리지 않습니다. 운영 음성 프로세스를 건드리지 않습니다.
  Acceptance criteria: 부하를 건 상태에서 30회 연속 통과, `bun run test:all` 통과.
  Parallelization: Wave 3 후속 | Blocked by: - | Blocks: Wave 3 통합 관문
  Commit: Y | test(voice): make the host boot test deterministic
  Recommended task executor category: unspecified-low - 시험 수정입니다.

- [x] 47. Wave 2 통합 관문 실패 3건 고치기 (실행 중 발견)
  What to do: (1) `voice-host.guards.ts`의 'off-stops-only-matching-listeners'가 시간에 의존해 한 번 실패. (2) voice-host 뮤테이션 시험이 세 번 모두 시간 예산 초과(Todo 46의 대기 기본값 10→30초 변경이 원인으로 추정). (3) cli-launchd 뮤테이션에서 `src/cli/main.ts`의 `const apk = ...` 줄 변이 2개 생존(Todo 20 코드).
  Must NOT do: 시간 예산이나 대기를 늘려 감추지 않습니다. 감지 능력을 줄이지 않습니다.
  Acceptance criteria: 부하 중 30회 연속 통과, voice-host·cli-launchd 뮤테이션 각 3회 생존 0과 결과 줄 출력, `ZIGMINI_HOME` 있음·없음 두 번의 `bun run test:all` 통과.
  Parallelization: Wave 2 후속 | Blocked by: 20, 46 | Blocks: Wave 2 통합 관문 재실행
  Commit: Y | fix(test): Wave 2 gate failures
  Recommended task executor category: unspecified-high - 시험·뮤테이션 문제 세 가지입니다.

- [x] 48. 앱 안 업데이트 버튼 (Todo 23 후속, 실행 중 발견)
  What to do: Todo 23 문구는 앱 포트의 인증된 기기가 `POST /api/update`를 보내고 안내문 버전이 바뀌면 409를 받는다고 가정하지만, 앱에는 버튼이 없습니다. 새 버전 알림에 npm 설치일 때만 '업데이트' 버튼(확인, 진행 표시, 409 consent_on_mac 안내, 오류 안내)을 넣습니다.
  Must NOT do: checkout·Docker 게이트웨이에는 버튼을 보이지 않습니다. 앱 포트 인증 규칙을 바꾸지 않습니다. 폰에 설치하지 않습니다.
  Acceptance criteria: `./android/build.sh test` 통과(버튼 표시 조건, 확인, 요청, 409, 오류 시험), 뮤테이션 생존 0, `bun run test:all` 통과.
  Parallelization: Wave 3 후속 | Blocked by: 22, 23 | Blocks: 32
  Commit: Y | feat(android): update button in the version notice
  Recommended task executor category: unspecified-high - Android 화면과 요청 흐름입니다.

- [x] 49. 음성 설정 뮤테이션 빈틈 막기 (Todo 26 후속, Wave 3~5 관문에서 발견)
  What to do: `src/voice-api.ts:50`의 `voice_not_installed` 409 막기를 지우는 변이가 살아남습니다(시드 1026900787). npm 설치에서 installed.json 없이 음성을 켜면 409와 설정 불변을 확인하는 감시 테스트를 더합니다.
  Must NOT do: 출하 코드를 바꾸지 않습니다. CHANGELOG 줄에 IP·경로 같은 개인 값을 쓰지 않습니다.
  Acceptance criteria: 같은 시드와 새 시드 2회에서 살아남은 변이 0, `bun run test:all` 통과.
  Parallelization: Wave 3 후속 | Blocked by: 26 | Blocks: Wave 3~5 통합 관문 재실행
  Commit: Y | test(voice): guard the voice_not_installed refusal
  Recommended task executor category: unspecified-low - 감시 테스트 추가입니다.

- [x] 50. launchd 소유 판별의 음성 분기 뮤테이션 빈틈 막기 (Todo 26 후속, Wave 3~5 관문 재실행에서 발견)
  What to do: `src/cli/launchd.ts` ownership()의 `voice !== null` 등호 반전 변이가 살아남습니다(시드 1257454095). 음성 폴더로 시작하는 에이전트 인자를 판별하는 감시 테스트를 더합니다.
  Must NOT do: 출하 코드를 바꾸지 않습니다. CHANGELOG 줄에 개인 값을 쓰지 않습니다.
  Acceptance criteria: 같은 시드 20/20, 모든 후보 생존 0, `bun run test:all` 통과.
  Parallelization: Wave 3 후속 | Blocked by: 26 | Blocks: Wave 3~5 관문
  Commit: Y | test(launchd): guard voice agent ownership
  Recommended task executor category: unspecified-low - 감시 테스트 추가입니다.

- [x] 51. doctor 음성 분기 뮤테이션 빈틈과 전체 후보 일괄 점검 (Wave 3~5 좁힌 관문에서 발견)
  What to do: `src/cli/doctor.ts`의 `!voiceInstall.installed` 부정 제거 변이가 살아남습니다(시드 2045827631). 감시 테스트를 더하고, 표본 관문이 빈틈을 하나씩만 찾으므로 모든 뮤테이션 묶음의 모든 후보를 한 번씩 돌려 남은 빈틈을 테스트로 막습니다.
  Must NOT do: 출하 코드를 바꾸지 않습니다. 단언을 약하게 하거나 후보를 줄이지 않습니다. 동등 변이만 근거와 함께 제외합니다. CHANGELOG 줄에 개인 값을 쓰지 않습니다.
  Acceptance criteria: 모든 묶음의 전체 후보에서 살아남은 변이 0, `bun run test:all` 종료 코드 0.
  Parallelization: Wave 3 후속 | Blocked by: 50 | Blocks: Wave 3~5 관문
  Commit: Y | test(mutation): close gaps found by a full candidate sweep

- [x] 52. `zigmini stop --uninstall`이 브리지 자식 프로세스를 남기는 문제 (Todo 33 다른 맥 시험에서 발견)
  What to do: 다른 맥 정리 단계에서 `zigmini stop --uninstall`이 브리지 자식 프로세스 2개를 남기고 종료 코드 1로 끝났습니다(사용자 보고). 브리지 프로세스 트리 전체를 멈추고, 남은 것이 없으면 0으로 끝내게 고칩니다.
  Must NOT do: 이 설치의 것이 아닌 프로세스를 죽이지 않습니다. 운영 라벨·프로세스로 시험하지 않습니다.
  Acceptance criteria: 격리 재현 또는 가짜 프로세스 테스트에서 자식까지 종료, 종료 코드 0, 해당 뮤테이션 묶음 전체 후보 생존 0, `bun run test:all` 통과.
  Parallelization: Wave 5 후속 | Blocked by: 33 | Blocks: F1-F4
  Commit: Y | fix(cli): stop the whole bridge process tree on stop --uninstall
  Recommended task executor category: unspecified-high - 프로세스 트리 종료와 시험입니다.
  Recommended task executor category: unspecified-high - 전체 후보 점검과 감시 테스트 추가입니다.

- [x] 53. 패키지 모양 시험의 실행기 확인을 Linux CI에서도 통과시키기 (PR #12 CI unit 실패에서 발견)
  What to do: CI run 38995489849의 `unit` job(ubuntu)에서 `test/unit/package-shape.test.ts`의 `bin/zigmini --version prints the package.json version through Bun`(기대 0, 실제 2)과 `bin/zigmini without Bun on PATH exits 127 with the install hint`(기대 127, 실제 2)가 실패했습니다. 원인(확인됨): `bin/zigmini`는 Apple Silicon 맥이 아니면 Bun을 찾기 전에 종료 코드 2로 멈추고(계획 결정 "macOS Apple Silicon만"), 두 시험은 실제 `uname`을 썼습니다. 두 시험이 가드 시험(`package-shape.guards.ts`)처럼 PATH 맨 앞의 가짜 `uname`(Darwin arm64)을 쓰게 합니다. `--version` 시험은 실제 Bun 폴더를 PATH에 두고, 127 시험은 가짜 `uname`과 `/usr/bin:/bin`만 둡니다.
  Must NOT do: `bin/zigmini`와 출하 `src/`를 바꾸지 않습니다. `test.skip`·`.only`·플랫폼별 건너뛰기나 약한 단언을 쓰지 않습니다. dev·main 머지, CI 재실행, PR 변경을 하지 않습니다.
  Acceptance criteria: Linux 컨테이너(`node:22-bookworm` + Bun 1.4.2)에서 `bun test test/unit/package-shape.test.ts`가 수정 전 18/2, 수정 후 20/0. 이 맥에서도 20/0. `test/mutation/package-shape.test.ts` 전체 후보(`ZGW_MUTATION_SLICE=1/1`, 새 시드) 생존 0. `bun run test:all` 통과. 패키지 비밀 검사 total 0. Evidence `.omo/evidence/npm-distribution/task-53-npm-distribution.txt`.
  Parallelization: Wave 6 후속 | Blocked by: - | Blocks: PR #12 머지
  Commit: Y | test: pin the platform in the package-shape launcher tests
  Recommended task executor category: unspecified-high - 플랫폼 독립 시험과 Linux 재현입니다.

- [x] 54. 단위 시험을 Linux CI에서도 통과시키기 (PR #12 CI unit 2차 실패에서 발견)
  What to do: CI run 38996641777(head dev 8cbfe3a)의 `unit` job(ubuntu) `bun test test/unit`이 1496 통과, 8 실패였습니다. 원인(확인됨): (A) `test/unit/cli-launchd.test.ts`의 세 시험이 macOS `plutil`을 직접 부르거나(시험 1), 실제 plist 읽기(`launchd.systemDeps().readAgent`)로 `plutil`을 부릅니다(Linux에 없음). (B) 실제 CLI(`src/cli/main.ts`)를 부르는 다섯 시험(`consent.test.ts` 넷, `cli-doctor.test.ts` 하나)은 `bin/zigmini`를 거치지 않으므로 가짜 `uname`으로는 고칠 수 없습니다. setup은 프로세스 안의 `process.platform`·`process.arch`로 종료 코드 2를 내고(`src/cli/setup.ts:106`), 동의 거부(`stopCommand`)와 doctor는 `launchctl`을 실행해 ENOENT로 죽습니다. (A)는 기존 관례대로 `test.if(process.platform === "darwin")`로 막고, `plutil`이 필요 없는 "없는 파일은 missing" 단언은 따로 떼어 모든 플랫폼에서 돌립니다. (B)는 `test/unit/mac-platform.ts`로 플랫폼을 고정합니다: Bun `--preload test/fixtures/mac-platform-preload.ts`(Darwin arm64)와 PATH 맨 앞의 가짜 `launchctl`(`print`는 macOS처럼 등록 안 된 라벨에 113, 다른 하위 명령은 125로 거부). macOS와 Linux에서 같은 방식입니다.
  Must NOT do: 출하 코드(`src/`, `bin/`, `host/`, `scripts/`, `android/`)를 바꾸지 않습니다. `test.skip`·`.only`, (B)의 건너뛰기나 약한 단언을 쓰지 않습니다. dev·main 머지, CI 재실행을 하지 않습니다.
  Acceptance criteria: CI와 같은 Linux 컨테이너(`ubuntu:24.04`, 사용자 `runner`, Bun 1.4.3, git·lsof·npm)에서 `bun test test/unit`이 수정 전 1496 통과·4 건너뜀·8 실패(CI와 같은 8개), 수정 후 1502 통과·7 건너뜀·0 실패. `bun run typecheck`와 `package-shape` 단계 통과. 이 맥의 `bun run test:all` 통과(가드된 시험 포함, 건너뜀 0). 가드 파일을 바꾸지 않았으므로 뮤테이션 대상이 없습니다. 패키지 비밀 검사 total 0. Evidence `.omo/evidence/npm-distribution/task-54-npm-distribution.txt`.
  Parallelization: Wave 6 후속 | Blocked by: 53 | Blocks: PR #12 머지
  Commit: Y | test: run the unit suite on Linux CI
  Recommended task executor category: unspecified-high - 플랫폼 독립 시험과 Linux 재현입니다.

- [x] 55. deploy.sh 헬스 대기를 늘리기 (0.7.0-beta.15 배포 실패에서 발견)
  What to do: 2026-10-18 운영 `./deploy.sh`(0.7.0-beta.15)가 "새 컨테이너가 60초 안에 준비되지 않았습니다"로 실패했고, 롤백한 이전 이미지도 60초를 넘겨 약 6분 뒤에 omo ready로 응답했습니다. 원인(확인됨): 재시작 직후 게이트웨이가 몇 분 동안 CPU 약 100%로 HTTP에 늦게 응답합니다. `deploy.sh`의 `healthy`를 시간 기준으로 바꿉니다: 대기 `HEALTH_WAIT_SECONDS`(기본 600, env로 바꿈), curl `-m 10`, 30초마다 "헬스체크 대기 중: N초 / 600초 (최근 응답: …)". 새 컨테이너와 롤백한 컨테이너에 같은 대기를 쓰고, omo ready 조건, 롤백, 변경 없음 경로의 `healthy 3`을 유지합니다.
  Must NOT do: `./deploy.sh`, `docker compose`, `restart.sh` 등 운영 실행. 운영 체크아웃·`~/.zigmini-gateway` 변경. dev 머지.
  Acceptance criteria: `bash -n deploy.sh`. `test/unit/deploy-script.test.ts` 통과(가짜 curl·docker·lsof·date·sleep, 가짜 시계). 뮤테이션 전체 후보를 같은 시드의 ZGW_MUTATION_SLICE 조각으로 실행해 생존 0. 이 맥 `bun run test:all`, Linux 컨테이너에서 바꾼 시험 파일 통과. 패키지 비밀 검사 total 0. Evidence `.omo/evidence/npm-distribution/task-55-npm-distribution.txt`.
  Parallelization: Wave 6 후속 | Blocked by: - | Blocks: 다음 beta 운영 배포
  Commit: Y | fix(deploy): wait up to 10 minutes for the gateway health after a restart
  Recommended task executor category: unspecified-high - 배포 스크립트와 셸 뮤테이션 시험입니다.

### Wave 1 - 호스트 실행과 엔진

- [x] 7. 엔진 경계 `src/engine/`와 경계 검사
  What to do: `src/engine/adapter.ts`에 인터페이스 `EngineAdapter { id; pinnedVersion(); installDir(home, version); binPath(home); launchArgs({ socket, sessionDir, extensions }); env(agentDir); supportedThreadSchema(home); smoke(home) }`를 둡니다. `src/engine/omo-ai.ts`가 지금 동작을 구현합니다: 실행 파일 `omo/current/node_modules/.bin/omo`(`bridge.ts:24-42`), 인자 `--mode rpc --listen unix://… --session-dir … -e model-control.ts -e task-control.ts`(`bridge.ts:44-67`), 환경 `OMO_CODING_AGENT_DIR`·`SENPI_CODING_AGENT_DIR`(`bridge.ts:67`), 지원 스키마 읽기(`thread-gateway-schema.ts:75-85`). `host/omo-bridge/bridge.ts`, `host/omo-check/thread-gateway-schema.ts`, `host/omo-bridge/rpc-host-gc.ts:46-48`이 어댑터를 씁니다. `test/unit/engine-boundary.test.ts`: `omo-ai`, `@code-yeongyu/`, `@earendil-works/`, `senpi` 문자열은 `src/engine/`, `host/omo-check/`, `host/omo-bridge/model-control.ts`, `task-control.ts`, `continuity-control.ts`, `test/`, 문서에만 있어야 합니다(`src/`에서는 `src/engine/`만; 지금 `src/version.ts:16,51`과 `src/omo-check-instructions.ts:3`의 문자열은 `src/engine/`의 상수로 옮김). 엔진 경계를 `src/engine/`에 두는 이유: Docker 이미지는 `src/`·`web/`만 복사하고(`Dockerfile:6-8`) `.dockerignore:64-67`이 `host/`를 빼므로, 게이트웨이가 쓰는 엔진 코드는 `src/` 안에 있어야 이 맥의 `./deploy.sh`가 계속 동작합니다(IS-17). 브리지(`host/`)는 이미 `src/`를 가져옵니다(`bridge.ts:5`).
  실행 해석기: `omo-ai/bin/omo.js:1`은 `#!/usr/bin/env node`이고 지금 브리지는 이 파일을 직접 실행합니다(`bridge.ts:53-54`). Node가 없는 새 맥에서는 이 방식이 실패합니다. 그래서 어댑터의 `launchCommand()`는 npm 설치 방식(Todo 2의 `installKind()`)에서 `[<bun 절대 경로>, <installDir>/node_modules/omo-ai/bin/omo.js, ...args]`를 돌려줍니다. checkout 방식(이 맥 이전 전)은 지금처럼 실행 파일을 직접 부릅니다.
  Must NOT do: checkout 방식의 실행 인자와 환경을 바꾸지 않습니다(같은 값). `ZGW_OMO_BIN` 테스트 우선 규칙(`bridge.ts:24-42`)을 유지합니다.
  Closes: GAP-4
  Parallelization: Wave 1 | Blocked by: 2, 3 | Blocks: 8, 12, 13, 25
  References: `host/omo-bridge/bridge.ts:5-67`, `host/omo-bridge/continuity-control.ts:89,182`, `task-control.ts:161`, `model-control.ts:6-7`, `src/omo/client.ts`.
  Acceptance criteria: `bun test test/unit/engine-boundary.test.ts` 통과. `bun run test:all`(계약 포함) 통과 - 브리지 실행 결과가 같음.
  QA scenarios: happy - 격리 홈(Todo 7 포트 18140~18145)에서 브리지를 띄우고 `ps`의 인자 목록이 바꾸기 전과 같은지 비교. failure - `src/hub.ts`에 `import "omo-ai"`를 넣은 임시 사본에서 경계 테스트가 실패하는지 확인. Evidence `.omo/evidence/npm-distribution/task-7-npm-distribution.txt`.
  Commit: Y | refactor(engine): isolate omo-ai behind an engine adapter
  Recommended task executor category: deep-low - 여러 모듈의 엔진 의존을 한 인터페이스로 모읍니다.

- [x] 8. OMO 설치기: 받기·패치·라이선스 표시·기본 동작 확인
  What to do: (0) 먼저 확인(코드를 쓰기 전): 임시 폴더에 `package.json` `{"private":true}`를 두고 `bun add --exact omo-ai@5.1.30`을 실행한 뒤, 매니페스트 30개 파일의 경로(`patchRoot: node_modules`)가 있고 `originalSha256`이 모두 같은지, `node`·`npm`·`git`이 없는 PATH(`env PATH=<bun 폴더>:/usr/bin:/bin`)에서 `bun node_modules/omo-ai/bin/omo.js --version`과 RPC 모드 시작이 도는지 확인합니다. Bun으로 OMO가 돌지 않으면 구현을 멈추고 ask_user_question(required)으로 "Node도 필수 조건으로 할지"를 묻습니다(결정 표의 "Bun 필수"가 바뀌는 일이므로). Bun이 의존 패키지의 설치 스크립트를 건너뛰는 점도 같이 확인합니다(필요하면 `trustedDependencies`). 배치가 다르면 매니페스트를 Bun 배치 기준으로 다시 만들고, CI `contract` job(`ci.yml:41`)과 `check.ts`도 같은 설치기를 쓰게 합니다. 결과를 증거에 남깁니다. 그다음 `src/engine/install.ts`를 만듭니다(설치기는 호스트에서만 돕니다; 컨테이너는 OMO를 설치하지 않음. 패치 파일은 `host/omo-check/patches/`에서 읽음). (1) 받기: Bun만으로 `omo-ai@<src/engine/compat.json의 버전>`을 `<home>/omo/<버전>`에 설치합니다(`bun add --cwd <dir> --exact omo-ai@<ver>`; npm 없이 동작해야 함). (2) 패치: `src/engine/apply-patch.ts`가 unified diff를 TS로 적용합니다(git 없이). 매니페스트(`host/omo-check/patches/omo-<ver>-gateway-port.manifest.json`)의 `originalSha256`을 적용 전, `patchedSha256`을 적용 후 확인합니다. 하나라도 다르면 중단하고 `<ver>-zgw`를 만들지 않습니다. 순정 폴더는 복사해서 쓰고 그대로 둡니다(`check.ts:190-232`와 같은 순서). (3) 라이선스: `<home>/omo/<ver>-zgw/ZIGMINI-MODIFIED.md`에 "이 사본은 zigmini가 수정함", 수정 파일 30개 목록, Sustainable Use License 1.0 전문을 씁니다. setup은 라이선스 요약과 전문 경로를 보이고 동의를 받습니다(`--accept-license` 비대화). 동의하면 `<home>/omo/LICENSE-ACCEPTED.json`(`{ license: "Sustainable Use License 1.0", sha256, acceptedAt }`)을 씁니다. `--engine-only`는 이 기록의 sha256이 같으면 다시 묻지 않고, 다르면 "엔진 라이선스가 바뀌었습니다. `zigmini setup`으로 다시 동의하세요"로 멈춥니다. (4) 기본 동작 확인 `smoke`: 시험 소켓으로 엔진을 RPC 모드로 띄우고 `OmoClient` 핸드셰이크, 세션 열기·닫기, 확장 도구 등록을 확인한 뒤 끕니다. (5) `current` 링크를 바꿉니다. `host/omo-check/check.ts`의 `install`/`buildPatched`가 이 모듈을 씁니다(같은 결과).
  Must NOT do: 사용자의 `~/.omo`를 바꾸지 않습니다. 이 맥의 `~/.zigmini-gateway/omo`를 시험에 쓰지 않습니다.
  Closes: GAP-4
  Parallelization: Wave 1 | Blocked by: 7 | Blocks: 10, 12, 23, 32
  References: `host/omo-check/check.ts:190-274`, `host/omo-check/patches/omo-5.1.30-gateway-port.manifest.json`(30개: senpi 26, pi-agent-core 2, pi-ai 1, omo-ai/bin 1), `omo-5.1.30-gateway-port.patch`, `omo-5.1.30-required-question-resume.patch`.
  Acceptance criteria: `bun test test/unit/engine-install.test.ts` 통과(해시 불일치 중단, 패치 실패 시 폴더 미생성, 라이선스 파일 내용, git 없는 PATH에서 동작). 계약 테스트가 이 설치기로 만든 후보로 통과(`ZGW_OMO_BIN`). 뮤테이션 생존 0.
  QA scenarios: happy - `node`·`npm`·`git`이 없는 PATH의 격리 홈에서 실제 npm 레지스트리로 5.1.30을 받아 `-zgw`를 만들고 30개 파일 해시가 매니페스트와 같음과 Bun으로 띄운 smoke 통과를 증거로 남김. failure - 순정 파일 하나를 1바이트 바꾼 뒤 설치기가 그 파일 이름과 함께 중단하는지 확인. Evidence `.omo/evidence/npm-distribution/task-8-npm-distribution.json`.
  Commit: Y | feat(engine): install and patch OMO without git or npm
  Recommended task executor category: deep-low - 패치 적용기와 무결성 검사, 설치 흐름을 함께 다룹니다.

- [x] 9. launchd 생성기와 `zigmini start/stop/status`
  What to do: `src/cli/launchd.ts`가 plist 두 개를 만듭니다: `<prefix>.gateway`(`<bun 절대 경로> <패키지>/src/main.ts`), `<prefix>.bridge`(`<bun> <패키지>/host/omo-bridge/bridge.ts`). 기본 접두사 `com.zigmini`, `ZIGMINI_LAUNCHD_PREFIX`로 바꿈. `KeepAlive` `{ SuccessfulExit: false }`(비정상 종료만 다시 띄움; 동의 없음 같은 정상 거부 종료는 다시 띄우지 않음, Todo 38), `RunAtLoad` true, `ThrottleInterval` 10, 로그 `<home>/logs/<이름>.log`, `EnvironmentVariables`에 경로 모듈 값(`ZIGMINI_HOME`, 포트)과 `PATH`(bun 폴더, `/usr/bin:/bin:/usr/sbin:/sbin`), `BUN_INSTALL`(실행 중인 패키지 경로에서 구한 Bun 전역 설치 루트), 그리고 `<home>/config.env`가 있으면 그 `KEY=VALUE` 줄(`PATH`가 있으면 기본 PATH 대신 그 값을 씀)(Todo 10의 권한·접속 값, Todo 30이 쓰는 이 맥 값)을 합칩니다. `config.env`를 읽는 곳은 이 plist 생성기 하나입니다. 패키지 위치는 `import.meta.dir` 기준입니다. `src/cli/main.ts`에 `start`(bootstrap 또는 kickstart, `/api/health`의 `omo:"ready"`를 120초까지 기다림), `stop`(bootout, 남은 프로세스 확인), `stop --uninstall`(bootout과 함께 자기 plist 전부 삭제: gateway, bridge, updater, stt, tts; `bun remove -g zigmini` 전에 씀), `restart [gateway|bridge]`(`launchctl kickstart -k`), `status`(라벨 상태와 health 요약)를 넣습니다. 라벨 충돌 규칙: 같은 라벨의 plist(`~/Library/LaunchAgents/<라벨>.plist`)가 이미 있고 그 `ProgramArguments`가 이 패키지의 `src/main.ts`를 가리키지 않으면(예: 이 맥의 옛 `com.zigmini.gateway`는 `start.sh`를 도는 형태, `host/launchd/install.sh:55-80`), `setup`·`start`는 그 plist를 덮어쓰지 않고 거부하며 "이 맥은 옛 실행 방식입니다. `zigmini migrate`를 쓰세요"를 출력합니다. `--force`는 없습니다(옛 에이전트 해제는 Todo 36의 `host/launchd/install.sh --uninstall`만 함). plist 읽기는 함수 인자로 주입합니다. `~/Documents`·`~/Desktop`·`~/Downloads` 아래 패키지 경로는 거부합니다(`host/launchd/install.sh:27-32`).
  Must NOT do: 옛 라벨을 지우거나 바꾸지 않습니다.
  Closes: GAP-2, GAP-16
  Parallelization: Wave 1 | Blocked by: 2 | Blocks: 10, 11, 23, 26
  References: `host/launchd/install.sh:7-80`, `host/launchd/install-voice-watch.sh:55-84`, `start.sh:19-84`, `stop.sh:13-58`.
  Acceptance criteria: `bun test test/unit/cli-launchd.test.ts` 통과(plist XML 내용, 접두사, `KeepAlive` `SuccessfulExit:false`, 옛 형태 plist 픽스처에서 거부와 파일 불변, 보호 폴더 거부, `--uninstall`이 다섯 plist를 지움). 뮤테이션 생존 0.
  QA scenarios: happy - 격리 홈·Todo 9 포트(18180~18185)·접두사 `com.zigmini.qa-9`로 `start` → health ready → `kill -9 <게이트웨이 PID>` → 15초 안에 KeepAlive로 다시 뜸 → `restart bridge` 뒤 ready → `stop --uninstall` → 라벨·plist·프로세스 0. failure - `~/Library/LaunchAgents/com.zigmini.qa-9.gateway.plist`에 `start.sh`를 도는 옛 형태 plist를 두고 `start`하면 거부 문구, 종료 코드 1, plist sha256 불변(끝나면 그 픽스처를 지움). Evidence `.omo/evidence/npm-distribution/task-9-npm-distribution.txt`.
  Commit: Y | feat(cli): launchd agents and start/stop/status
  Recommended task executor category: unspecified-high - launchd 동작과 CLI를 함께 만듭니다.

- [x] 10. `zigmini setup` 명령
  What to do: `src/cli/setup.ts`가 단계 목록을 차례로 돌립니다. 각 단계는 다시 돌려도 결과가 같습니다(멱등). (1) 플랫폼: `process.platform === "darwin"`, `process.arch === "arm64"`, Bun 1.4 이상이 아니면 중단. (2) 홈 폴더 트리와 권한(비밀 값 폴더 0700). (3) 비밀 값: `secrets/omo-ws-token` 생성(브리지와 같은 형식, `bridge.ts:20`). (4) 엔진 설치(Todo 8)와 라이선스 동의. (5) 에이전트 폴더: 기본 `~/.omo/agent` 공유(결정 8), `--agent-dir <path>`로 전용 폴더 지정(브리지 `ZGW_OMO_AGENT_DIR`), 스키마 검사(Todo 12). OMO 권한은 launchd 환경 `ZGW_OMO_PERMISSION_PRESET=full-access`로 고정합니다(선택 없음). 권한 안내와 동의는 (1) 플랫폼 검사 바로 뒤, 다른 모든 단계 전에 Todo 38의 단계가 합니다. (6) 모델 계정: 에이전트 폴더 `auth.json`에 제공자가 하나도 없으면 고정 엔진의 로그인 방법을 안내합니다(실행자가 `omo --help`로 정확한 명령을 확인해 문구에 씀). 이미 있으면 "로그인됨(제공자 N개)"만 보입니다. 계정 식별자는 출력하지 않습니다. 제공자가 0개이면 `/api/health`에 `providers: 0`을 넣고, 웹 상단과 `zigmini doctor`가 "모델 계정에 로그인하세요"를 보입니다. (7) Notion 토큰(선택, 비우면 일정 기능 꺼짐). (7-1) `config.env`에 `PATH`가 없으면 setup을 실행한 셸의 `PATH`(bun 폴더를 맨 앞에)를 씁니다(`host/launchd/install.sh:35-50`과 같은 이유: launchd는 셸 PATH를 모름). (8) 음성: `voice-setting` 파일이 없을 때만 `off`를 씁니다(이전한 이 맥의 켜짐 값을 덮지 않음). (9) 외부 접속(Todo 27이 단계를 추가). (10) launchd 등록과 start(Todo 9). (10-1) 외부 접속 확인(도메인이면 HTTPS ping, Todo 27). (11) 결과 요약과 다음 할 일(폰 등록 QR은 Todo 15가 추가). 비대화 옵션: `--non-interactive --accept-license --access <tailscale|lan|domain> --domain <url> --notion-token-file <path> --agent-dir <path>`. 권한 동의는 비대화 옵션으로 건너뛸 수 없습니다(Todo 38). `--engine-only`는 엔진 설치 단계만 돌립니다(업데이트 도우미가 씀, Todo 23). setup은 `<home>/config.env`의 기존 키를 지우거나 바꾸지 않고, 이번 실행의 옵션으로 준 키만 씁니다.
  Must NOT do: postinstall에서 돌지 않습니다. 사용자의 `auth.json`에 쓰지 않습니다.
  Closes: GAP-1, GAP-2
  Parallelization: Wave 1 | Blocked by: 8, 9 | Blocks: 11, 23, 26, 27, 30, 32
  References: `start.sh:19-31`, `bridge.ts:8-20`, `src/config.ts:78`, `src/voice-setting.ts:9-19`.
  Acceptance criteria: `bun test test/unit/cli-setup.test.ts` 통과(Intel·Linux 거부, 두 번 실행 결과 같음, 비밀 값 권한 0600, 음성 off). 뮤테이션 생존 0.
  QA scenarios: happy - 격리 홈에서 `printf '동의\n' | zigmini setup --non-interactive --accept-license --access lan`(가짜 모델 에이전트 폴더) → health ready, launchd 환경에 `ZGW_OMO_PERMISSION_PRESET=full-access`. failure - 플랫폼 검사 함수에 `{ platform: "darwin", arch: "x64" }`를 주입한 단위 테스트가 중단 문구와 종료 코드 2를 돌려줌, 그리고 같은 격리 홈에서 setup을 두 번 돌려 `find <home> -type f -not -path '*/logs/*' -not -name '*.sqlite*' -exec shasum {} +` 결과가 같음. Evidence `.omo/evidence/npm-distribution/task-10-npm-distribution.txt`.
  Commit: Y | feat(cli): zigmini setup
  Recommended task executor category: unspecified-high - 여러 단계를 하나의 멱등 흐름으로 묶습니다.

- [x] 11. `zigmini doctor`
  What to do: `src/cli/doctor.ts`로 `doctor.sh:38-213`의 검사를 TS로 옮깁니다: launchd 라벨 상태, 브리지 포트, 게이트웨이 health와 `omo` 상태, 음성(켜짐일 때만) health, OMO 버전(`current`, 고정 버전, npm 최신), RPC 호스트 데몬 목록(`rpc-host-gc.ts` 규칙, 나열만), thread gateway 스키마(Todo 12), 디스크 여유, GC 후보 수(Todo 24가 추가), 동의 상태(Todo 38), 그리고 게이트웨이의 웹 포트 `GET /api/doctor`(이 todo가 추가; 승인된 기기 수 `devices.approved`, 저장된 대화 턴 수 `conversations.turns`, 제공자 수 `providers`, 숫자만이고 식별자 없음). `--json` 출력, `--fix`(이상 구성요소만: 라벨이 등록되어 있으면 `launchctl kickstart -k`, 등록되어 있지 않으면 plist로 `launchctl bootstrap`). 종료 코드: 이상 있으면 1. `doctor.sh`는 이 맥 운영용으로 그대로 둡니다.
  Must NOT do: `--fix`에서 데몬에 신호를 보내지 않습니다(나열만).
  Closes: GAP-16
  Parallelization: Wave 1 | Blocked by: 9, 10 | Blocks: 32
  References: `doctor.sh:38-213`, `host/omo-bridge/rpc-host-gc.ts`, `host/omo-check/thread-gateway-schema.ts:150-188`.
  Acceptance criteria: `bun test test/unit/cli-doctor.test.ts` 통과(가짜 health 서버로 각 상태 판정, `--json` 형식). 뮤테이션 생존 0.
  QA scenarios: happy - 격리 설치에서 `zigmini doctor --json`의 모든 항목 정상, `consent.version` = 1. failure - 브리지를 `launchctl bootout`으로 내린 뒤 doctor가 브리지 이상과 종료 코드 1, `--fix` 뒤 정상. Evidence `.omo/evidence/npm-distribution/task-11-npm-distribution.json`.
  Commit: Y | feat(cli): zigmini doctor
  Recommended task executor category: unspecified-low - 기존 셸 검사를 옮깁니다.

- [x] 12. 공유 에이전트 폴더 스키마 충돌 예방 (버그 73)
  What to do: `src/engine/schema-guard.ts`: 저장소 스키마(`<agentDir>/gateway/gateway.sqlite`의 `user_version`, 복사본으로 읽음 - `thread-gateway-schema.ts:93-109`)와 엔진 지원 최대를 비교합니다. 브리지 시작 전(`bridge.ts` 시작 부분)과 `zigmini start`, 업데이트 사전 검사(Todo 23)에서 부릅니다. 저장소 > 지원이면: 브리지를 띄우지 않고 이유를 로그·health(`omo: "schema_too_new"`)·웹/앱 알림으로 보입니다. 안내 문구: "다른 OMO(전역 <버전>)가 공유 폴더 스키마를 <n>으로 올렸습니다. `zigmini update`로 맞는 버전을 받거나, 이 게이트웨이 전용 에이전트 폴더를 쓰세요(`zigmini setup --agent-dir`)". 전역 OMO(`~/.bun/install/global/node_modules/omo-ai/package.json`)가 엔진 고정 버전보다 새면 doctor 경고. 업데이트(새 엔진 버전)가 스키마를 올리는 경우 사전 검사가 "이 업데이트는 공유 스키마를 <a>→<b>로 올립니다. 같은 폴더를 쓰는 다른 OMO <버전>은 <b>를 지원/미지원" 경고를 보이고 사용자 확인을 받습니다. 이 맥의 운영 Docker 경로(브리지)도 같은 검사를 받습니다(경고만, 운영 정지 금지: `ZGW_SCHEMA_GUARD=warn`을 옛 셸 스크립트가 설정).
  Must NOT do: 사용자의 저장소를 열거나 고치지 않습니다(복사본만). 스키마를 내리지 않습니다.
  Closes: GAP-5
  Parallelization: Wave 1 | Blocked by: 7, 8 | Blocks: 23
  References: 패치 예정 노트 73절(`docs/patch-notes-next.md:229-256`), `host/omo-check/thread-gateway-schema.ts`, `.omo/evidence/bug73-272e885b/`.
  Acceptance criteria: `bun test test/unit/schema-guard.test.ts` 통과(user_version 6/7 고정 DB 픽스처, 원본 미변경 확인, warn 모드). 뮤테이션 생존 0.
  QA scenarios: happy - 격리 에이전트 폴더 스키마 7, 엔진 지원 7 → 시작. failure - 픽스처 스키마를 8로 만든 폴더에서 `zigmini start`가 브리지를 띄우지 않고 health `schema_too_new`. Evidence `.omo/evidence/npm-distribution/task-12-npm-distribution.txt`.
  Commit: Y | feat(engine): guard shared agent schema (bug 73 prevention)
  Recommended task executor category: unspecified-high - 시작 경로 세 곳과 안내를 함께 바꿉니다.

- [x] 13. OMO 검증 절차 이전 (개선 26, 버그 58)
  What to do: `host/omo-check/check.ts`가 경로 모듈과 엔진 어댑터를 씁니다. 테스트 실행은 무거운 명령 슬롯(`omo-check`)을 얻습니다. suite가 실패하면 체크 JSON에 실패 시각의 `ps -axo pid,ppid,rss,etime,command` 요약(bun·omo 프로세스만)과 슬롯 상태를 남깁니다(58의 동시 부하 추정을 확인할 근거). `--accept`는 `src/engine/compat.json`을 씁니다. `host/omo-check/patches/README.md`의 "임시 OMO 검증 전용 절차"를 npm 구조(엔진 고정 버전 = zigmini 릴리스, 설치기 `src/engine/install.ts`)에 맞게 고칩니다. 예약 `com.zigmini.omo-check`는 disabled·미등록을 유지합니다(26의 허가 경계 그대로). `check-omo.sh`와 `check.ts`는 개발자 명령입니다(checkout 전용, `bin`에 없음; 패키지에서 `test/`가 빠지므로). 설치자 쪽 확인은 Todo 8의 smoke입니다. README에 이 구분을 씁니다.
  Must NOT do: 예약을 활성화하지 않습니다. 이 맥의 `omo/current`를 바꾸지 않습니다.
  Closes: GAP-15(26, 58)
  Parallelization: Wave 1 | Blocked by: 1, 7 | Blocks: -
  References: 패치 예정 노트 26절·58절(`docs/patch-notes-next.md:85-104,529-540`), `host/omo-check/check.ts:276-361`, `host/omo-check/suite-result.ts`, `host/omo-check/scheduler.ts`.
  Acceptance criteria: `bun test test/unit/omo-check*.test.ts` 통과(실패 JSON에 프로세스 요약 포함). 격리 `ZGW_HOME`에서 `./check-omo.sh 5.1.30`(accept 없음) 통과.
  QA scenarios: happy - 격리 홈에서 검증 전용 실행 결과 JSON. failure - 격리 후보 폴더의 `node_modules/.bin/omo`를 `exit 1` 셸 스크립트로 바꾼 후보로 계약 suite가 실패하게 해서 실패 JSON에 `processes`와 `slots`가 있는지 확인. Evidence `.omo/evidence/npm-distribution/task-13-npm-distribution.json`.
  Commit: Y | feat(omo-check): host-mode check with failure context (26, 58)
  Recommended task executor category: unspecified-low - 기존 검사 경로를 새 모듈에 연결합니다.

### Wave 2 - 기기 등록, Android, 프로필, APK

- [x] 14. QR 기기 등록 서버 (개선 89)
  What to do: `src/store.ts`에 `enroll_tokens`(id, token_hash, created_at, expires_at, used_at, created_by) 마이그레이션과 설정 `gateway.id`(처음 한 번 무작위 생성)를 넣습니다. 경로: `POST /api/enroll/tokens`(웹 포트만; 응답 `{ token, expiresAt, payload }`, payload = `zigmini://enroll?v=1&u=<접속 주소>&t=<토큰>&g=<gateway.id>&n=<agentName>`), `POST /api/enroll/exchange`(앱 포트; 본문 `{ token, deviceName, model }`; SQLite 트랜잭션으로 한 번만 소비; 성공 시 기존 `newDeviceCredentials`(`src/devices.ts:25-31`)로 승인된 기기 생성, 응답 `{ deviceId, credential, gatewayId }`), `GET /api/gateway`(앱 포트, 인증 필요; `{ gatewayId, agentName, agentIcon, version }`), `GET /api/enroll/ping`(앱 포트, 인증 없음, 본문 `{ ok: true }`만; 외부 접속 확인용, Todo 27). 앱 포트 인증: `Authorization: Bearer <id>.<secret>` 또는 기존 쿠키 `zgw_device`; 둘 다 없으면 401(`exchange`, APK 내려받기(Todo 20) 제외). 앱 포트에서 `/api/device/request`와 4자리 코드 흐름을 없앱니다(웹 포트의 기존 기기 목록·승인 API는 유지). 단 `GET /api/device/status`는 남깁니다: 쿠키 또는 Bearer로 인증된 기기에는 지금처럼 2xx `{state:"approved"}`를 돌려줍니다(지금 앱의 `refresh()`가 이 응답을 받을 때까지 재시도함, `AppModel.kt:263-286`, `Protocol.kt:176`; 옛 앱이 Todo 35 배포 뒤에도 멈추지 않게). 요청 수 제한: `exchange`는 IP당 분당 10회, 넘으면 429; 잠금은 없습니다. 토큰 유효 10분. 토큰·인증 값은 해시만 저장하고 로그에 남기지 않습니다. 기존 승인 기기는 그대로 유효합니다. 인증 예외 경로는 `exchange`, `ping`, APK 내려받기(Todo 20) 세 개뿐입니다. `ping`과 APK 내려받기는 `app_only` User-Agent·Origin 검사(`src/main.ts:479-481`)에서도 뺍니다(setup의 Bun fetch와 폰 브라우저가 부르기 때문). 접속 주소는 이 todo가 만드는 `accessUrl()`이 정합니다: `<home>/access.json`의 `url`, 없으면 기본 경로 인터페이스의 사설 IP와 앱 포트. Todo 27은 이 파일을 씁니다.
  Must NOT do: 웹 포트(127.0.0.1)의 동작을 바꾸지 않습니다. 기존 기기 해시를 다시 만들지 않습니다.
  Closes: GAP-6
  Parallelization: Wave 2 | Blocked by: 2 | Blocks: 15, 16, 20, 27
  References: 패치 예정 노트 89절(`docs/patch-notes-next.md:851-884`), `src/devices.ts:4-66`, `src/main.ts:408-494`, `src/store.ts:127,137,440-443,1005-1008`.
  Acceptance criteria: `bun test test/unit/enroll.test.ts` 통과: 인증 없는 `/api/*`·`/ws` 401, 만료 토큰 거부, 재사용 거부(동시 두 요청 중 하나만 성공), 취소한 기기의 소켓 즉시 닫힘(`src/main.ts:451` 동작), 429 제한, 기존 쿠키 유효, 쿠키 인증 `GET /api/device/status` → 200 `{state:"approved"}`, 로그에 토큰 없음. 감시 테스트 20% 이상, 뮤테이션 생존 0. `bun run test:all` 통과.
  QA scenarios: happy - 격리 게이트웨이에서 `curl -X POST 127.0.0.1:18280/api/enroll/tokens` → `curl 127.0.0.1:18281/api/enroll/exchange` → Bearer로 `/api/gateway` 200. failure - 같은 토큰 두 번째 교환 410, 인증 없이 `/api/gateway` 401, User-Agent를 앱 값으로 위장해도 401. Evidence `.omo/evidence/npm-distribution/task-14-npm-distribution.txt`.
  Commit: Y | feat(devices): QR enrollment tokens and credential-only app port (89)
  Recommended task executor category: deep-low - 인증 경로 전체와 경쟁 조건을 다룹니다.

- [x] 15. 기기 등록 화면(웹 설정)과 터미널 QR
  What to do: QR 생성 라이브러리 하나를 `web/vendor/`에 넣습니다(MIT, 예: `qrcode-generator` 1.4.x, `VERSIONS.txt`와 `THIRD_PARTY_NOTICES.md` 갱신). 웹 설정에 "기기 등록" 영역을 만듭니다: QR(등록 payload), 남은 시간 표시, 만료되면 QR을 지우고 "새로 만들기" 버튼, 기기 목록(이름, 모델, 마지막 접속, 취소 버튼). `zigmini setup` 마지막 단계와 `zigmini pair` 명령이 같은 라이브러리로 터미널에 QR을 그립니다(ANSI 블록 문자). QR 화면과 터미널에 토큰 문자열을 따로 출력하지 않습니다.
  Must NOT do: 웹 UI를 외부 포트에 열지 않습니다.
  Closes: GAP-6
  Parallelization: Wave 2 | Blocked by: 14 | Blocks: 32
  References: `web/app.js`(프로필 영역 `:80-177`), `web/boot.js`, `web/DESIGN.md`, `src/cli/setup.ts`(Todo 10).
  Acceptance criteria: `bun test test/unit/enroll-web.test.ts` 통과(만료 뒤 QR 제거, 취소 버튼 요청). 뮤테이션 생존 0. 화면 확인은 Aside 브라우저(작업이 연 백그라운드 탭)로 데스크톱·모바일 폭 캡처.
  QA scenarios: happy - 격리 게이트웨이 웹에서 QR을 만들고 캡처의 QR을 디코드(devDependency `jsqr`(Apache-2.0)로 캡처를 디코드)해 payload 형식 확인. failure - 만료 시각이 지난 토큰 응답을 돌려주는 가짜 서버에 웹 화면을 붙여 QR이 사라지고 "새로 만들기"만 보이는지 캡처로 확인(유효 시간은 서버 함수 인자로 주입한 단위 테스트로 따로 확인). Evidence `.omo/evidence/npm-distribution/task-15-npm-distribution.png`.
  Commit: Y | feat(web): device enrollment screen and terminal QR
  Recommended task executor category: visual-engineering - 웹 화면과 QR 표시입니다.

- [x] 16. Android 게이트웨이별 저장과 QR 등록 (개선 88·89)
  What to do: `android/core`에 `GatewayEntry(gatewayId, baseUrl, addedAt)` 목록 저장(SharedPreferences JSON)과 게이트웨이별 `SecretStore`(파일 `zigmini.secret.<gatewayId>`, Keystore 별칭 `zigmini-device-<gatewayId>`)를 만듭니다. 게이트웨이별로 따로 두는 것: 주소, 인증 값, 채팅 캐시, 기록 커서·seq, 받은함·결정, 게이트웨이별 설정(음성, 자동 복사), 알림 상태. 첫 실행 이전: 기존 `server` 값과 `zigmini.secret`이 있으면 `/api/gateway`로 `gatewayId`를 받아 첫 항목으로 옮깁니다(인증 값 그대로). QR 읽기: `com.journeyapps:zxing-android-embedded`(Apache-2.0, Google Play 서비스 불필요)로 `zigmini://enroll` payload를 읽고 `/api/enroll/exchange`를 부릅니다. 주소 직접 입력은 "등록 토큰 붙여 넣기"와 함께 남깁니다. 모든 요청은 `Authorization: Bearer`를 씁니다(`Gateway.kt`의 쿠키 헤더 대체). 단 기존 단일 설정에서 옮긴 첫 항목은 `/api/gateway`가 200을 줄 때까지 기존 `Cookie: zgw_device`와 Bearer를 함께 보냅니다(이 맥의 운영 게이트웨이는 Todo 35 배포 전까지 쿠키만 알고 `/api/gateway`가 없음). `/api/gateway`가 404이면 임시 gatewayId(주소의 SHA-256 앞 16자)로 두고, 200이 오면 진짜 id로 바꿉니다. 연결 화면: 게이트웨이 목록, 추가, 삭제, 활성 선택. 외부 주소 검사: `http://`는 사설 IP, `100.64.0.0/10`, `*.ts.net`, `.local`만 허용하고 그 밖은 거부합니다(HTTPS 필수).
  Must NOT do: 다른 게이트웨이로 요청·답을 보내지 않습니다. 기존 인증 값을 지우지 않습니다.
  Closes: GAP-7, GAP-6
  Parallelization: Wave 2 | Blocked by: 14 | Blocks: 17, 19, 20
  References: 패치 예정 노트 88절(`docs/patch-notes-next.md:818-850`), `AppModel.kt:64-77,191,202,245-259`, `SecretStore.kt`, `PairingDecision.kt`, `core/Gateway.kt`, `ui/Screens.kt:332,348`.
  Acceptance criteria: `./android/build.sh test` 통과: 게이트웨이별 저장 격리(A 인증 값으로 B 요청 불가), 기존 단일 설정 이전, QR payload 파싱(잘못된 v/u 거부), 외부 http 거부. 감시 테스트 20% 이상, `./android/build.sh mutation` 생존 0.
  QA scenarios: happy - Robolectric으로 게이트웨이 두 개를 추가하고 각 요청의 Authorization 헤더가 해당 게이트웨이 값인지 확인. failure - `http://203.0.113.5:8701` 등록이 거부되는지 확인. Evidence `.omo/evidence/npm-distribution/task-16-npm-distribution.txt`.
  Commit: Y | feat(android): per-gateway stores and QR enrollment (88, 89)
  Recommended task executor category: deep-low - 저장 구조 전환과 이전, 인증 교체를 함께 합니다.

- [x] 17. Android 다중 연결 알림과 알림에서 전환 (개선 88)
  What to do: `ConnectionService`가 게이트웨이마다 알림 전용 소켓(`role=notify`)을 하나씩 둡니다. 활성 게이트웨이는 채팅 소켓도 둡니다. 포그라운드 알림은 하나이고 게이트웨이별 연결 상태를 줄로 보입니다. 알림 채널과 알림 id를 게이트웨이별로 나눕니다(채널 id `<종류>.<gatewayId>`, 알림 id = gatewayId 해시 + 종류). 알림 제목·아이콘은 그 게이트웨이의 agentName·agentIcon입니다. 알림을 누르면 PendingIntent extras(`gatewayId`, `itemType`, `itemId`)로 앱이 그 게이트웨이로 전환하고 해당 받은함 질문이나 채팅을 엽니다. 한 게이트웨이의 인증 거부(401)는 그 게이트웨이만 멈추고 다른 게이트웨이 연결은 유지합니다(지금은 서비스 전체가 멈춤, `ConnectionService.kt:72`).
  Must NOT do: 진동 전용 알림 규칙을 바꾸지 않습니다.
  Closes: GAP-7
  Parallelization: Wave 2 | Blocked by: 16 | Blocks: 32
  References: `ConnectionService.kt:24-78`, `ReminderNotifier.kt:31-150`, `QuestionNotifications.kt`.
  Acceptance criteria: `./android/build.sh test` 통과: A 활성 중 B 질문 알림 생성, 알림 id 충돌 없음, 알림 누름 → 활성 전환과 항목 열기, B 401이 A에 영향 없음. 뮤테이션 생존 0.
  QA scenarios: happy - Robolectric에서 가짜 소켓 두 개로 B 질문 이벤트 → B 채널 알림 → 클릭 intent → 활성 B. failure - B 401 뒤 A 소켓이 열려 있는지 확인. Evidence `.omo/evidence/npm-distribution/task-17-npm-distribution.txt`.
  Commit: Y | feat(android): notifications from every gateway and tap-to-switch (88)
  Recommended task executor category: unspecified-high - 서비스와 알림 구조를 함께 바꿉니다.

- [x] 18. 웹 채팅이 에이전트 프로필을 따름 (개선 87, 웹)
  What to do: 지그 말풍선의 이름을 `agentName`, 아바타를 `agentIcon`(없으면 지금 기본)으로 그립니다(`web/app.js:456,522,765,915,948`). `profile.updated`가 오면 이미 그린 지그 말풍선도 `applyNickname()`(`web/app.js:109-121`)과 같은 방식으로 바꿉니다. 웹 참조 표시도 agentName을 씁니다.
  Must NOT do: 사용자 말풍선 동작을 바꾸지 않습니다.
  Closes: GAP-8
  Parallelization: Wave 2 | Blocked by: - | Blocks: -
  References: 패치 예정 노트 87절 제안 0(`docs/patch-notes-next.md:783-817`), `web/app.js`, `web/profile.js`, `web/agent-icon.js`.
  Acceptance criteria: `bun test test/unit/profile-web.test.ts`에 지그 말풍선 이름·아바타와 갱신 테스트 추가, 통과. 뮤테이션(`chat-order-web` 형식의 웹 변이) 생존 0. Aside로 데스크톱·모바일 캡처.
  QA scenarios: happy - 격리 게이트웨이에서 agentName을 "바리"로 바꾸면 기존 지그 말풍선 이름이 바뀌는지 캡처. failure - 아이콘 삭제 뒤 기본 아바타로 돌아오는지 캡처. Evidence `.omo/evidence/npm-distribution/task-18-npm-distribution.png`.
  Commit: Y | feat(web): agent bubbles follow agent profile (87)
  Recommended task executor category: visual-engineering - 웹 채팅 표시입니다.

- [x] 19. Android 화면이 에이전트 프로필을 따름 (개선 87, 앱)
  What to do: 앱이 활성 게이트웨이의 `/api/profile`에서 agentName·agentIcon을 읽고, 아이콘을 `/api/profile/icon?v=<버전>`에서 받아 게이트웨이별·버전별로 캐시합니다. `profile.updated`로 다시 적용하고, 느린 GET이 새 값을 덮지 않게 합니다(`AppModel.kt:909-915` 방식). 적용 위치: 채팅 지그 말풍선 이름·아바타(`ui/Screens.kt:865-878`), 참조 표시(`:979`), 사용자 말풍선은 `nickname`(값이 없으면 "나", `:860`), 파티클 허브 아이콘 샘플(`ui/ParticleHub.kt:144`), 작업 상태 화면, 게이트웨이 전환 목록, 알림 제목. 값이 없거나 오프라인이면 내장 `zigmini_profile`과 "지그". 런처 이름·아이콘(`AndroidManifest.xml:15-17`)은 바꾸지 않습니다.
  Closes: GAP-8, GAP-7
  Parallelization: Wave 2 | Blocked by: 16 | Blocks: -
  References: 패치 예정 노트 87절 제안 1, `core/Gateway.kt:53-54`, `AppModel.kt:133-134,418-420,909-915`.
  Acceptance criteria: `./android/build.sh test` 통과(프로필 읽기, 갱신, 대체 표시, 게이트웨이별 캐시 분리). 뮤테이션 생존 0.
  QA scenarios: happy - Robolectric에서 `profile.updated` 뒤 말풍선 이름 변경 확인. failure - 아이콘 요청 실패 시 내장 그림 사용 확인. Evidence `.omo/evidence/npm-distribution/task-19-npm-distribution.txt`.
  Commit: Y | feat(android): in-app agent profile (87)
  Recommended task executor category: unspecified-high - 여러 화면에 같은 값을 연결합니다.

- [x] 20. 게이트웨이가 APK를 제공하고 내려받기 QR을 보임
  What to do: 게이트웨이는 패키지의 `assets/android/zigmini.apk`와 `zigmini.apk.json`(`versionCode`, `versionName`, `sha256`)을 읽습니다(파일이 없으면 기능 꺼짐 표시). `POST /api/app/download-link`(웹 포트): 유효 10분 토큰 링크 `<접속 주소>/app/zigmini.apk?t=<토큰>` 생성. `GET /app/zigmini.apk?t=`(앱 포트, 인증 예외, 토큰 필수, 유효 시간 안에서 여러 번 받기 허용, `Content-Type: application/vnd.android.package-archive`, `Content-Disposition` 파일 이름 `zigmini-<versionName>.apk`). 이 경로만 `app_only` 브라우저 차단(`src/main.ts:479-481`)에서 뺍니다. `GET /api/app/version`(인증 필요): 제공 APK 버전. 웹 설정과 `zigmini setup`/`zigmini pair --apk`가 내려받기 QR을 보이고 "출처를 알 수 없는 앱 설치 허가가 필요합니다" 안내를 씁니다. Android: 활성 게이트웨이의 `versionCode`가 설치된 값보다 크면 "새 앱 버전" 안내와 내려받기 버튼(시스템 설치 화면 열기)을 보입니다.
  Must NOT do: 토큰 없는 내려받기를 열지 않습니다. 웹 UI를 앱 포트에 열지 않습니다.
  Closes: GAP-9
  Parallelization: Wave 2 | Blocked by: 14, 15, 16, 21 | Blocks: 28
  References: 패치 예정 노트 88절 "APK 내려받기와 QR 설치", 70절 제약 2, `src/main.ts:472-494`.
  Acceptance criteria: `bun test test/unit/app-download.test.ts` 통과(토큰 없음 403, 만료 410, 정상 200과 헤더, sha256 일치). `./android/build.sh test`(새 버전 안내) 통과. 뮤테이션 생존 0.
  QA scenarios: happy - 격리 게이트웨이에 시험 APK를 두고 `curl -o`로 받아 sha256 비교. failure - 만료 토큰 410, 브라우저 Origin 헤더로 `/api/gateway` 요청은 여전히 거부. Evidence `.omo/evidence/npm-distribution/task-20-npm-distribution.txt`.
  Commit: Y | feat(gateway): serve APK with one-time download QR
  Recommended task executor category: unspecified-high - 서버 경로, 웹, 앱을 함께 바꿉니다.

- [x] 21. Android 릴리스 빌드와 서명 설정
  What to do: `android/app/build.gradle.kts`에 `release` 서명 설정을 넣습니다. 키 경로와 비밀번호는 환경 변수 `ZIGMINI_ANDROID_KEYSTORE`, `ZIGMINI_ANDROID_KEY_ALIAS`, `ZIGMINI_ANDROID_STORE_PASSWORD_FILE`, `ZIGMINI_ANDROID_KEY_PASSWORD_FILE`(비밀번호는 파일에서 읽음)로 받습니다. 값이 없으면 release 빌드는 실패합니다(debug 서명으로 몰래 떨어지지 않음). `android/build.sh release`: 슬롯을 얻고 컨테이너에 키 파일을 읽기 전용으로 마운트해 `:app:assembleRelease`, 결과 `android/dist/zigmini.apk`와 sha256, `apksigner verify --print-certs`의 인증서 SHA-256 출력. 6단계까지는 지금 debug 키(볼륨 `zigmini-android-home`의 `debug.keystore`, 별칭 `androiddebugkey`)를 이 변수로 지정해 씁니다(결정: APK 서명 키). `versionCode`·`versionName` 규칙은 그대로입니다. CI `android` job은 debug 빌드를 그대로 씁니다(`test/unit/android-ci-parity.test.ts` 유지).
  Must NOT do: 키 파일을 저장소나 증거에 복사하지 않습니다. 키를 새로 만들지 않습니다(Todo 34).
  Closes: GAP-9
  Parallelization: Wave 2 | Blocked by: - | Blocks: 20, 28, 34
  References: `android/app/build.gradle.kts:14-19`, `android/build.sh:92,101-110`, `android/toolchain/`.
  Acceptance criteria: `./android/build.sh test` 통과. `bun test test/unit/android-ci-parity.test.ts` 통과. 변수 없이 `./android/build.sh release` 종료 코드 1.
  QA scenarios: happy - 지금 debug 키로 release 빌드 → `apksigner verify --print-certs` 인증서가 지금 폰 앱과 같은 SHA-256(`adb shell dumpsys package dev.zigmini.app`의 서명과 비교하지 않고, 볼륨 키의 인증서와 비교). failure - 잘못된 비밀번호 파일로 빌드 실패와 비밀번호 미출력. Evidence `.omo/evidence/npm-distribution/task-21-npm-distribution.txt`.
  Commit: Y | build(android): release signing from external keystore
  Recommended task executor category: unspecified-low - 빌드 설정과 스크립트 case 하나입니다.

### Wave 3 - 업데이트, 정리, 사용량, 음성, 외부 접속

- [x] 22. 새 버전 알림
  What to do: `src/update/check.ts`: 설치 방식은 Todo 2의 `installKind()`로 판별합니다. `npm`이면 6시간마다 `https://registry.npmjs.org/zigmini`의 `dist-tags.latest`를 읽고(`LatestOmoLookup` 방식, `src/version.ts:51-82`), 지금 버전보다 새면 이벤트 `version.available { current, latest, changelogUrl? }`를 보냅니다. `checkout`(이 맥 Docker)이면 알림만 하고 버튼은 보이지 않습니다. 웹: 상단 알림 줄과 설정의 "업데이트" 영역. Android: 활성 게이트웨이의 알림 줄. 조회 실패는 조용히 다음 주기로 넘기고 doctor에만 보입니다.
  Closes: GAP-10
  Parallelization: Wave 3 | Blocked by: 2 | Blocks: 23
  References: `src/version.ts:38-99`, `src/hub.ts`(`/version` 처리).
  Acceptance criteria: `bun test test/unit/update-check.test.ts` 통과(prerelease 비교 `0.7.0-beta.15 > 0.7.0-beta.14`, 설치 방식 판별, 실패 처리). 뮤테이션 생존 0.
  QA scenarios: happy - 가짜 레지스트리(`ZIGMINI_REGISTRY_URL=http://127.0.0.1:<port>`)로 새 버전 이벤트 확인. failure - 레지스트리 500에서 이벤트 없음과 doctor 경고. Evidence `.omo/evidence/npm-distribution/task-22-npm-distribution.txt`.
  Commit: Y | feat(update): new version notice
  Recommended task executor category: unspecified-low - 조회와 이벤트 하나입니다.

- [x] 23. 업데이트 버튼, 도우미, 자동 되돌리기 (77 연결 지점 포함)
  What to do: `POST /api/update`(웹 포트, 또는 앱 포트의 인증된 기기; 본문 `{ version, force? }`). 사전 검사: 권한 안내문 버전(Todo 38; 바뀌면 맥에서 동의 필요, 앱 요청은 409). health `busy`가 true이면 `force` 없이는 409 "진행 중인 턴이 끊깁니다". 엔진 고정 버전이 바뀌는 업데이트면 Todo 12의 스키마 경고를 보이고 확인을 받습니다. 순서: (1) 게이트웨이 자신의 연결로 `VACUUM INTO <home>/data/backups/preupdate-<시각>.sqlite`(`src/store.ts:2223`의 기존 함수). (2) 요청 파일 `<home>/update/request.json`을 쓰고 일회 launchd 작업 `<prefix>.updater`(`zigmini _update-helper`)를 띄웁니다. (2-1) 재동의: 사전 검사가 대상 버전의 레지스트리 문서 `versions[<v>].zigmini.permissionNotice.version`을 읽어 지금 `consent.json`과 다르면, 웹 업데이트 창(맥의 127.0.0.1 화면)에 새 안내문을 보이고 `동의` 입력을 받은 뒤에만 진행합니다. CLI `zigmini update`도 같은 확인을 합니다. 앱에서 누른 업데이트가 안내문 버전을 바꾸면 409 "맥에서 새 권한 안내에 동의해야 합니다". 새 동의는 `writePending`으로 `consent.pending.json`에 씁니다. (2-2) 공유 스키마: 새 엔진이 공유 저장소 스키마를 올리는 업데이트(Todo 12의 사전 경고)는 "되돌리면 옛 엔진이 공유 폴더를 읽지 못할 수 있습니다"를 보이고 사용자 확인을 받습니다. 그 업데이트가 실패해 되돌리면 게이트웨이 패키지·DB·동의·엔진 링크는 옛 것으로 돌아가고, 옛 브리지는 Todo 12의 검사로 시작하지 않습니다. 이때 웹은 떠 있고 health는 `omo:"schema_too_new"`, 안내는 "다시 업데이트하세요(새 엔진 필요)"입니다. 이것이 정해진 복구 경로입니다(다음 업데이트로 복구). (3) 도우미: 실행 중인 패키지 경로(`import.meta.dir`)에서 Bun 전역 설치 루트를 구해 `BUN_INSTALL`로 정합니다(격리 시험 설치가 사용자의 `~/.bun/install/global`에 쓰지 않게). 이전 버전 기록과 되돌리기 출처 만들기(npm 없이 `bun pm pack --destination <home>/update/`로 지금 패키지 폴더를 `prev-<버전>.tgz`로 저장) → 지금 `omo/current`가 가리키는 폴더 이름을 `<home>/update/prev-engine`에 기록 → `bun add -g zigmini@<version>` → 동의 기록 전환(`promotePending`: 지금 `consent.json`을 `consent.prev.json`으로, pending을 `consent.json`으로; 안내문 버전이 같으면 건너뜀; 엔진 설치기의 동의 검사가 새 동의를 보도록 엔진 설치보다 먼저 함) → 새 패키지의 `zigmini setup --non-interactive --engine-only`(엔진 고정 버전이 바뀐 경우만; 동의 검사를 건너뛰지 않음) → `launchctl kickstart -k` 게이트웨이·브리지 → `/api/health` `omo:"ready"`를 120초까지 기다림 → 실패하면 되돌리기: 게이트웨이 정지, 백업 DB 복원, `bun add -g <home>/update/prev-<버전>.tgz`, 엔진 링크 복원(`omo/current`를 `prev-engine`의 폴더로; 그 폴더는 GC의 "직전 버전"으로 보호됨, Todo 24), 동의 복원(`restorePrev`), 재시작, 결과 기록. 성공하면 `consent.prev.json`을 지웁니다. (4) 결과 이벤트 `update.result { ok, from, to, rolledBack, logPath }`. CLI `zigmini update [version]`은 같은 흐름을 터미널에서 돌립니다(버전을 비우면 `latest`). 진행 단계는 `update.progress`로 웹·앱에 보입니다. `src/update/strategy.ts`에 `UpdateStrategy { name; run(ctx) }` 경계를 두고 이번에는 `restartAll` 하나만 구현합니다. 개선 77(무중단)은 나중에 `generationHandoff` 전략으로 이 경계에 붙습니다(`.omo/plans/gateway-zero-downtime-upgrade.md` 6.6절). 되돌리기 뒤에는 백업 이후 생긴 기록이 없어질 수 있다고 결과 문구에 씁니다.
  Must NOT do: 77의 세대 이관을 구현하지 않습니다. 이 맥(checkout 방식)에서는 버튼을 보이지 않습니다.
  Closes: GAP-10, GAP-15(77)
  Parallelization: Wave 3 | Blocked by: 8, 9, 10, 12, 22, 38 | Blocks: 32
  References: `deploy.sh:68-92`(백업·되돌리기 순서), `src/store.ts:2223`, `.omo/plans/gateway-zero-downtime-upgrade.md:381-391`.
  Acceptance criteria: `bun test test/unit/update-helper.test.ts` 통과(성공, health 실패 → 되돌리기, busy 409, 스키마 경고, 안내문 버전 차이 → 동의 요구와 앱 요청 409, 동의 전환과 복원, npm 없는 PATH에서 pack). 감시 테스트 20% 이상, 뮤테이션 생존 0.
  QA scenarios: happy - 이 todo 안에서 failure 1~5와 같은 임시 설치 방식(격리 홈·`BUN_INSTALL`·시험 포트, node·npm 없는 PATH)으로 tarball N → N+1 업데이트(`ZIGMINI_UPDATE_SOURCE=<tarball>`) → `ok:true`, 새 버전 ready. Todo 32는 같은 흐름을 전체 검사 안에서 다시 돌립니다. failure - `src/main.ts`를 `throw new Error("qa")` 한 줄로 바꾼 N+1 tarball로 업데이트하면 자동으로 N으로 돌아오고 DB가 백업과 같은지 `PRAGMA integrity_check`와 행 수로 확인. failure 2 - 안내문 version을 올린 N+1로 웹 업데이트(창에서 `동의` 입력) → `update.result`가 `ok:true, rolledBack:false`, `consent.json`의 `noticeVersion` = 2. failure 3 - 안내문 version을 올리고 `src/main.ts`를 `throw` 한 줄로 바꾼 N+1 → `rolledBack:true`, `consent.json`의 sha256이 업데이트 전과 같음, 옛 버전 ready. failure 4 - 엔진 5.1.19-zgw(지원 스키마 6, `host/omo-check/patches/omo-5.1.19-*` 사용)의 N에서 안내문 version과 엔진(5.1.30-zgw, 스키마 7)을 함께 올린 N+1로 업데이트(창에서 `동의`) → `ok:true`, `consent.json` 버전 2, 엔진 링크 5.1.30-zgw. failure 5 - 같은 N에서 엔진을 올리고 `src/main.ts`를 `throw` 한 줄로 바꾼 N+1(격리 에이전트 폴더 스키마 6에서 시작) → `rolledBack:true`, `omo/current`가 5.1.19-zgw로 복원, `consent.json` sha256 불변, 웹 200, health `omo:"schema_too_new"`와 안내 문구(새 브리지가 스키마를 7로 올린 뒤이므로). 시나리오 모두 node·npm이 없는 PATH와 격리 `BUN_INSTALL`에서 돌리고, 끝에 `~/.bun/install/global/node_modules/zigmini`가 없음(사용자 전역 미변경)을 확인. Evidence `.omo/evidence/npm-distribution/task-23-npm-distribution.txt`.
  Commit: Y | feat(update): update button with backup and automatic rollback
  Recommended task executor category: deep-high - 자기 자신을 바꾸는 프로세스, 되돌리기, 77과의 경계를 불변식으로 설계해야 합니다.

- [x] 24. 리소스 정리 보고와 확인 뒤 정리 (개선 66)
  What to do: `src/gc.ts`(게이트웨이 안에서 실행)가 후보를 찾습니다. checkout·Docker 방식(이 맥 이전 전)에서는 컨테이너가 호스트 프로세스와 폴더를 볼 수 없으므로 DB 백업 후보만 계산합니다. 프로세스 후보는 npm 방식에서 `bun host/omo-bridge/rpc-host-gc.ts list --json`을 하위 프로세스로 불러 얻습니다(게이트웨이가 `host/` 코드를 import하지 않음; 지금 CLI는 위치 인자 `list|stop`이고 JSON 출력이 없으므로 이 todo가 `--json`을 더함, `rpc-host-gc.ts:224-237`). 종류: OMO 버전 폴더(`current`가 아니고 직전 버전이 아니고 그 버전 프로세스가 없음), DB 백업(최근 10개와 30일 안 유지, 나머지 후보), 업데이트 남은 파일(`<home>/update/`의 오래된 로그·요청), 임시 폴더(`$TMPDIR/zgw-*`·`zigmini-*`, 여는 프로세스 없음, 7일 지남), 이전 버전 RPC 호스트 데몬(`rpc-host-gc.ts` 규칙, 부모 PID 1). 후보마다 종류, 대상, 이유, 경과 시간, 크기. 표시: `zigmini doctor`, 웹 설정의 "정리" 영역(후보 수와 목록), `GET /api/gc`. 정리는 사용자가 항목 또는 종류를 골라 누를 때만 합니다(`POST /api/gc/clean`, 웹 포트). 데몬은 SIGTERM만 씁니다. 작업 카드 자동 닫기, worktree 정리, Docker 정리는 하지 않습니다(66의 사용자 결정 미정 항목).
  Must NOT do: 운영 데이터, 현재·직전 OMO, `.omo/evidence`, 비밀 값을 후보로 넣지 않습니다. SIGKILL을 쓰지 않습니다.
  Closes: GAP-15(66)
  Parallelization: Wave 3 | Blocked by: 2 | Blocks: -
  References: 패치 예정 노트 66절(`docs/patch-notes-next.md:664-725`), `host/omo-bridge/rpc-host-gc.ts`.
  Acceptance criteria: `bun test test/unit/gc.test.ts` 통과(종류별 규칙, 금지 대상 제외, 확인 없이 삭제 없음). 감시 테스트 20% 이상, 뮤테이션 생존 0.
  QA scenarios: happy - 격리 홈에 백업 15개를 만들고 후보 5개, 정리 뒤 10개. failure - `current` 링크가 가리키는 폴더가 후보에 없음. Evidence `.omo/evidence/npm-distribution/task-24-npm-distribution.json`.
  Commit: Y | feat(gc): report and user-confirmed cleanup (66)
  Recommended task executor category: unspecified-high - 종류별 안전 규칙이 여럿입니다.

- [x] 25. '/' 사용량 명령 (개선 30)
  What to do: 채팅 명령 `/usage`를 게이트웨이가 처리합니다(`/version`과 같은 방식, OMO로 보내지 않음). 엔진 어댑터의 에이전트 폴더에서 `auth.json`과 `credential-pool-state.json`을 읽기 전용으로 읽고(omo-usage 0.1.0 `src/auth.ts`, `src/pool.ts` 방식), 계정 슬롯마다 제공자 사용량 API를 병렬로 부릅니다(Claude `api.anthropic.com/api/oauth/usage`, ChatGPT `chatgpt.com/backend-api/wham/usage`, Grok, Kimi). 출력: 슬롯 이름, 제공자, 남은 비율, 초기화 시각, 고정 슬롯 표시. 한 계정이 실패해도 나머지를 보입니다. 이메일·계정 id·토큰을 응답·로그·알림에 넣지 않습니다. 이 맥의 Docker 실행에서는 `auth.json`이 마운트되지 않으므로 "이 실행 방식에서는 쓸 수 없습니다(이전 뒤 사용)"를 답합니다. 슬래시 메뉴에 `/usage`를 넣습니다(웹 `web/slash.js`, 앱 명령 목록).
  Must NOT do: `auth.json`과 풀 파일에 쓰지 않습니다. `compose.yaml` 마운트를 바꾸지 않습니다.
  Closes: GAP-15(30)
  Parallelization: Wave 3 | Blocked by: 2, 7 | Blocks: -
  References: 패치 예정 노트 30절(`docs/patch-notes-next.md:541-566`), `src/version.ts:3-7`, `src/hub.ts`, `web/slash.js`, `web/commands.js`.
  Acceptance criteria: `bun test test/unit/usage-command.test.ts` 통과(가짜 auth.json과 가짜 제공자 서버, 식별자 미노출, 부분 실패, Docker 모드 문구). 뮤테이션 생존 0.
  QA scenarios: happy - 격리 게이트웨이에서 `/usage` 응답에 슬롯 두 개. failure - 제공자 하나 500일 때 그 슬롯만 "조회 실패". Evidence `.omo/evidence/npm-distribution/task-25-npm-distribution.txt`.
  Commit: Y | feat(chat): /usage account usage command (30)
  Recommended task executor category: unspecified-high - 비밀 값 취급과 외부 API 여러 개입니다.

- [x] 26. 음성을 원할 때 설치하고 켜기
  What to do: 패키지에 `host/stt-server/server.py`, `host/tts-server/server.py`를 넣습니다(Todo 4의 `files`). `src/voice/install.ts`: (1) `uv`: `<home>/voice/bin/uv`가 없으면 astral-sh/uv GitHub 릴리스의 `uv-aarch64-apple-darwin.tar.gz`를 받아 고정 sha256으로 확인하고 풉니다(버전과 sha256은 `host/voice/uv.lock.json`에 고정). (2) 서버 파일을 `<home>/voice/{stt,tts}`로 복사. (3) `uv run --script`로 의존성 미리 설치. ffmpeg: `host/stt-server/server.py:36`이 파일 경로를 넘기는 `mlx_whisper`는 `load_audio()`에서 외부 `ffmpeg` 명령을 부릅니다. Bun만 있는 맥에는 ffmpeg가 없으므로, 이 todo에서 `server.py`의 인라인 의존성에 `av`(PyAV; macOS arm64 휠에 디코딩 라이브러리가 들어 있음)를 넣고, 받은 파일을 PyAV로 16kHz 모노 float32 배열로 디코딩해 `mlx_whisper.transcribe`에 배열로 넘깁니다(외부 ffmpeg 불필요). 이 맥의 STT도 같은 서버 파일을 쓰므로 동작이 같아야 합니다(webm/opus, wav, m4a). (4) 모델 받기: STT `mlx-community/whisper-large-v3-turbo`, TTS Qwen3-TTS(지금 `host/tts-server/server.py:1-29`의 모델 이름, 경로는 `<home>/voice/models`로 바꿈, `ZGW_TTS_MODEL_DIR`). 진행률 이벤트 `voice.install.progress`. (5) launchd `<prefix>.stt`, `<prefix>.tts`(KeepAlive, 음성 켜짐일 때만 등록). 설치가 끝나면 `<home>/voice/installed.json`을 씁니다. npm 설치의 게이트웨이는 음성 켜짐 판정을 `voice-setting`이 켜짐이고 `installed.json`이 있을 때만 참으로 봅니다(checkout·Docker 방식은 지금 규칙 그대로). 켜짐인데 설치가 없으면 doctor가 경고합니다. 웹·앱 설정의 음성 영역: "음성 설치"(예상 크기 표시), 진행률, 켜기·끄기(개선 71 토글과 연결: 끄면 두 에이전트 bootout, 켜면 bootstrap). 새 설치는 `mlx-serve`(23244)를 쓰지 않고 TTS 주소를 23245로 둡니다. 이 맥은 지금 음성 구성(`host/voice/*`, `voice-watch`, `mlx-serve`)을 그대로 씁니다.
  Must NOT do: npm 설치 때 음성을 받지 않습니다. 이 맥의 `~/.mlx-serve`와 음성 프로세스를 건드리지 않습니다.
  Closes: GAP-11
  Parallelization: Wave 3 | Blocked by: 9, 10 | Blocks: 32
  References: `host/voice/lib.sh:21,103-145`, `host/stt-server/server.py:1-16,36,71-76`, `host/tts-server/server.py:1-29,88`, `src/voice-setting.ts`, `src/voice-api.ts:9-29`, `src/main.ts:496-502`, 개선 71(CHANGELOG 0.7.0-beta.13).
  Acceptance criteria: `bun test test/unit/voice-install.test.ts` 통과(sha 불일치 중단, 단계 재시작, 끄기 시 bootout 호출). 뮤테이션 생존 0.
  QA scenarios: ffmpeg 없음 - `command -v ffmpeg`가 실패하는 PATH에서 STT를 띄우고, 커밋한 고정 파일 `test/fixtures/voice/ko-hello.webm`(opus, 50KB 이하, 개발 맥에서 한 번 만들어 커밋)과 `say -v Yuna -o <tmp>.aiff "안녕하세요"` → `afconvert -f WAVE -d LEI16`로 만든 wav를 전사해 둘 다 결과에 "안녕"이 들어 있음. happy - 격리 홈에서 실제 설치(모델 받기 포함, Todo 26 포트 18523/18524) → STT health 200 → 끄기 → 프로세스 0 → 정리. failure - 잘못된 uv sha256으로 중단 문구와 설치 폴더 미생성. Evidence `.omo/evidence/npm-distribution/task-26-npm-distribution.txt`.
  Commit: Y | feat(voice): install voice on demand outside the package
  Recommended task executor category: unspecified-high - 내려받기, 무결성, launchd, 설정 화면을 함께 다룹니다.

- [x] 27. setup의 외부 접속 선택
  What to do: `src/cli/access.ts`와 setup 단계 "외부 접속": (a) Tailscale - `tailscale` CLI가 있으면 `tailscale status --json`으로 MagicDNS 이름과 100.x 주소를 읽고, 없으면 설치 안내(맥과 폰 모두). 접속 주소 `http://<magicdns>:<앱 포트>`. (c1) 집 Wi-Fi만 - 기본 경로 인터페이스의 사설 IP로 `http://<ip>:<앱 포트>`. (c2) 자기 도메인 - `https://` 주소만 받고, setup은 이 단계에서 주소만 검사(`https://` 형식)하고 저장합니다. 연결과 인증서 확인(`https://<도메인>/api/enroll/ping`, 인증 없는 200 경로, Todo 14)은 서비스가 시작된 뒤 setup의 마지막 확인 단계에서 합니다. 실패하면 설치는 그대로 두고 경고와 프록시 설정 안내, `zigmini doctor`의 접속 항목 이상을 보입니다. 웹 설정에서 다시 고를 때는 서버가 이미 떠 있으므로 바로 확인합니다. 리버스 프록시 예시(Caddy 한 블록)를 안내합니다. 결과를 `<home>/access.json`에 쓰고, 앱 포트(경로 모듈의 값: 기본 8701, 시험에서는 B+1)를 `ZGW_LAN_PORT`, `ZGW_LAN_HOST=0.0.0.0`과 함께 launchd 환경에 넣습니다. 등록 QR과 내려받기 QR은 이 주소를 씁니다. 웹 설정에서 다시 고를 수 있습니다. (c2)는 Todo 14(인증 강제) 뒤에 만듭니다(의존 관계로 보장). 접속 주소 계산 `accessUrl()`은 Todo 14 것이고, 이 todo는 `access.json`을 씁니다.
  Must NOT do: 사용자의 Tailscale·라우터·프록시 설정을 바꾸지 않습니다(안내만).
  Closes: GAP-12
  Parallelization: Wave 3 | Blocked by: 10, 14 | Blocks: 32
  References: `src/config.ts:51-52`, `src/main.ts:643-646`, 89절 보안 메모 3(TLS 필수).
  Acceptance criteria: `bun test test/unit/cli-access.test.ts` 통과(세 선택의 주소, http 도메인 거부, ping 실패 처리). 뮤테이션 생존 0.
  QA scenarios: happy 1 - 격리 setup `--access lan`에서 `access.json`과 QR payload의 주소가 같음. happy 2 (도메인 첫 설치) - 자체 서명 인증서의 Bun TLS 프록시를 Todo 27 포트 B+6(18546)에 띄워 앱 포트로 전달하고, `NODE_EXTRA_CA_CERTS=<시험 CA>`로 `printf '동의\n' | zigmini setup --non-interactive --accept-license --access domain --domain https://localhost:18546` → 서비스 시작 뒤 ping 200, `access.json` 저장. failure 1 - `--access domain --domain http://example.com` 거부. failure 2 - 프록시를 띄우지 않고 같은 도메인 설치 → 설치는 끝나고 경고 출력, `zigmini doctor --json`의 접속 항목 이상. Evidence `.omo/evidence/npm-distribution/task-27-npm-distribution.txt`.
  Commit: Y | feat(cli): external access choice in setup
  Recommended task executor category: unspecified-low - 선택 흐름과 주소 계산입니다.

### Wave 4 - 릴리스 흐름, 이전 도구, 문서

- [x] 28. 릴리스 패키지 만들기와 npm 발행 절차
  What to do: `scripts/release-pack.ts`: (1) git 작업 트리가 깨끗하고 HEAD가 `v<package.json 버전>` 태그인지 확인(아니면 중단). (2) `./android/build.sh release`(슬롯 사용)로 APK를 만들고 `assets/android/zigmini.apk`와 `zigmini.apk.json`을 씁니다(`versionName`이 패키지 버전과 같은지 확인). (3) `bun scripts/secret-scan.ts --pack --apk-sources`가 0건이어야 함. (4) `npm pack`으로 tarball, 파일 목록·크기·sha256을 `.omo/evidence/release/<버전>/pack.json`에 씀. (0) 사전 확인: `npm whoami`(로그인 상태; 로그인 전이면 멈추지 않고 "발행 전에 `npm login`이 필요합니다"만 출력), `npm view zigmini`(404이면 이름이 비어 있음; 다른 사람이 가졌으면 중단하고 `@<npm 사용자>/zigmini`로 바꿀지 ask_user_question). (4-1) tarball이 60MB를 넘으면 중단하고 크기를 기록합니다. `package.json`의 `zigmini.permissionNotice`가 기준 파일과 같은지 확인합니다(Todo 38). (5) 발행 명령 안내: `npm publish <tarball> --access public --tag latest --otp <코드>`(사용자 `npm login`과 2FA 코드 필요). README "운영 배포의 버전 번호"(`README.md:146-159`)에 태그 push 뒤 단계로 "release-pack → 사용자 npm 로그인 확인 → publish → `npm view zigmini@<버전> version` 확인 → GitHub Pre-release에 같은 APK 첨부"를 넣습니다. `assets/android/`는 `.gitignore`에 넣습니다(산출물을 커밋하지 않음).
  Must NOT do: 이 todo에서 발행하지 않습니다. npm 토큰을 파일에 저장하지 않습니다.
  Closes: GAP-13
  Parallelization: Wave 4 | Blocked by: 1, 4, 5, 6, 20, 21 | Blocks: 32, 35
  References: `README.md:146-159`, `package.json`, Todo 4·5·21.
  Acceptance criteria: `bun test test/unit/release-pack.test.ts` 통과(더러운 트리 거부, 태그 불일치 거부, 비밀 값 발견 시 중단). 시험 태그가 있는 임시 클론에서 tarball 생성 성공.
  QA scenarios: happy - 임시 클론에 시험 태그를 만들고 release-pack → tarball 안 `assets/android/zigmini.apk` sha256이 json과 같음. failure - tarball 대상 파일에 `ghp_` 시험 값을 넣으면 중단. Evidence `.omo/evidence/npm-distribution/task-28-npm-distribution.json`.
  Commit: Y | feat(release): release-pack and npm publish procedure
  Recommended task executor category: unspecified-high - 빌드, 검사, 절차 문서를 함께 묶습니다.

- [x] 29. CI 갱신과 CI 뮤테이션 (개선 47)
  What to do: `.github/workflows/ci.yml`: 엔진 고정 버전 경로(Todo 3)를 따릅니다. `unit` job에 `npm pack --dry-run --json` 파일 목록 검사 단계(Todo 4 테스트 재사용, 몇 초)를 넣습니다. 새 job `mutation`: `if: github.event_name == 'workflow_dispatch' && inputs.mutation == true`, 시드 `ZGW_MUTATION_SEED`는 커밋 SHA 앞 8자리를 10진수로 바꾼 값, `ZGW_MUTATION_COUNT` 기본값, `timeout-minutes: 15`. dev→main PR의 필수 job은 `unit`·`contract`·`android` 그대로입니다. Wave 4가 끝나면 통합 브랜치에서 `workflow_dispatch`를 한 번 돌려 Linux CI(unit·contract·android)가 통과하는지 확인하고, 쓴 시간(분)을 증거에 기록합니다(PR에서 처음 실패해 시간을 낭비하지 않게). README "테스트"와 AGENTS.md의 뮤테이션 실행 장소 문구에 "CI 뮤테이션은 수동 실행 전용(무료 시간 보호), dev 머지 전 로컬 실행 규칙은 그대로"를 씁니다.
  Must NOT do: dev push 트리거를 켜지 않습니다. 자동 실행 job을 늘리지 않습니다.
  Closes: GAP-15(47)
  Parallelization: Wave 4 | Blocked by: 3, 4 | Blocks: 35
  References: `.github/workflows/ci.yml:3-72`, 패치 예정 노트 47절(`docs/patch-notes-next.md:651-663`), 사용자 결정(명령 2: 월 2,000분).
  Acceptance criteria: `bun test test/unit/ci-workflow.test.ts`(YAML을 파싱해 트리거·조건·timeout 확인) 통과. `bun test test/unit/android-ci-parity.test.ts` 통과.
  QA scenarios: happy - YAML 파싱 결과에서 `mutation` job이 dispatch 조건만 가짐. failure - 시험 사본에서 `push: branches: [dev]`를 넣으면 테스트 실패. Evidence `.omo/evidence/npm-distribution/task-29-npm-distribution.txt`.
  Commit: Y | ci: pack check and dispatch-only mutation job (47)
  Recommended task executor category: quick - 워크플로 파일과 검사 하나입니다.

- [x] 30. `zigmini migrate` 이전 도구
  What to do: `src/cli/migrate.ts`: `zigmini migrate --from ~/.zigmini-gateway [--dry-run]`와 분리 실행용 `zigmini migrate-run`(Todo 36의 유휴 대기와 (a)~(h)를 순서대로 돌리고 실패하면 (g)로 되돌림; 유휴 대기는 health 조회 함수를 인자로 주입; 시작할 때 `~/.zigmini/migrate-state.json`이 있고 완료 표시가 없으면 다시 돌지 않고 "이전 시도가 끝나지 않았습니다. 결과를 확인하세요"로 멈춤(재진입 금지), 단계마다 이 파일에 진행 상태를 씀; 정지·시작 스크립트 경로와 launchctl 호출은 함수 인자로 주입; `--dry-run`은 계획만 출력). 사전 조건: 옛 게이트웨이가 멈춰 있음(`docker compose ps`에 게이트웨이 없음, 8700·8701·18990 포트 비어 있음; 아니면 "먼저 사용자 허가를 받고 ./stop.sh" 안내 후 중단). migrate는 `/api/health`를 부르지 않습니다. 유휴 확인(`busy:false`)은 정지 전에 Todo 36 (1)이 합니다. 순서: (1) `<from>/gateway-data`를 `<home>/data`로 복사(이동 아님), 복사본에 `PRAGMA integrity_check`. (2) `secrets/` 복사(권한 유지). (3) 설정 파일 `<home>/config.env`에 이 맥 값 유지(`PATH`는 옛 `~/Library/LaunchAgents/com.zigmini.gateway.plist`의 `EnvironmentVariables.PATH` 값을 그대로 옮김; 그래야 OMO의 bash 도구가 `gh`, `docker`, `uv`를 찾음, `host/launchd/install.sh:35-50`): `ZGW_OMO_SESSION_DIR=<from>/omo-agent/sessions`(DB의 세션 절대 경로 보존), 포트 8700/8701/18990, `ZGW_LAN_HOST`, Notion 토큰 경로, 음성 구성(TTS 23245, 모델 경로 `~/.mlx-serve/...` 유지, `voice-setting` 복사), 그리고 `compose.yaml`의 `environment`에 있는 값 중 컨테이너 경로·컨테이너 주소가 아닌 것 전부(예: `ZGW_TTS_MODEL`, `ZGW_TTS_VOICE`, `compose.yaml:25,27`; `ZGW_OMO_PERMISSION_PRESET`). 컨테이너 경로(`/data` 등)와 `host.docker.internal` 주소는 호스트 값으로 바꿉니다. (4) OMO: `<from>/omo/current`가 가리키는 버전이 엔진 고정 버전과 같으면 그 폴더를 복사, 다르면 설치기로 설치. (4-0) 사전 조건에 하나를 더합니다: 유효한 동의 기록(`<home>/consent.json`, Todo 38)이 있어야 합니다. 없으면 "먼저 `zigmini consent`" 안내 후 중단합니다. (5) 음성 넘겨받기: 옛 `voice-setting`을 복사해 유지하고, 지금 `host/voice/lib.sh`의 `voice_apply`가 띄우는 프로세스 전부(STT 8787, TTS 23245)를 같은 명령(단 `uv`는 migrate 때 `command -v uv`로 찾은 절대 경로)·포트·모델 경로(`~/.mlx-serve/models/...`, Hugging Face 캐시)로 launchd 에이전트 `<prefix>.stt`, `<prefix>.tts`로 등록하는 계획을 만들고(`mlx-serve` 23244는 넘겨받지 않음: `stop.sh`가 끄지 않고 다른 프로그램과 함께 쓰며, 게이트웨이 TTS는 23245, `compose.yaml:24`), `<home>/voice/installed.json`에 `{ "adopted": true, "servers": [...], "models": [...] }`를 씁니다. 서버 소스는 패키지의 `host/stt-server`, `host/tts-server`를 씁니다. 등록 자체는 `zigmini setup`의 launchd 단계(Todo 9·26의 음성 에이전트)가 합니다. (6) 결과 요약과 되돌리기 명령. migrate는 동의를 묻지 않습니다(동의는 Todo 36에서 migrate 전에 한 번). `--dry-run`은 계획만 출력합니다. 되돌리기 문서: 새 에이전트 bootout → `host/launchd/install.sh` → `./start.sh`(옛 폴더 그대로이므로 Docker 운영 복귀, 이전 뒤 생긴 기록은 옛 DB에 없음).
  Must NOT do: 옛 폴더의 `gateway-data/`와 `secrets/`를 지우거나 바꾸지 않습니다(OMO 세션 폴더는 같은 경로를 계속 쓰므로 새 실행이 그 안에 세션 파일을 씀; 되돌리면 옛 실행이 같은 엔진 버전으로 이어 받음). 실행 중인 옛 게이트웨이의 DB를 열지 않습니다.
  Closes: GAP-14
  Parallelization: Wave 4 | Blocked by: 2, 10 | Blocks: 36
  References: `deploy.sh:68-92`, AGENTS.md DB 규칙, 아키텍트 조언(세션 절대 경로 `sessionPath`, `source_session_path`).
  Acceptance criteria: `bun test test/unit/cli-migrate.test.ts` 통과(옛 홈 픽스처로 복사, 세션 경로 보존, compose 픽스처의 비경로 환경 값이 `config.env`에 같은 값으로 옮겨짐, 실행 중이면 거부, 옛 `gateway-data/`·`secrets/` 해시 불변). 감시 테스트 20% 이상, 뮤테이션 생존 0.
  QA scenarios: migrate-run - 주입한 health가 `busy:true`를 두 번 돌려준 뒤 `false` → 진행, 끝까지 `true`(대기 상한을 인자로 줄임) → `not_idle`이고 옛 홈·launchd 호출 기록이 비어 있음. 옛 홈 픽스처와 가짜 정지·시작 스크립트를 주입해 성공 경로 전체와, (e) setup 실패 → (g) 되돌리기 경로(가짜 `./start.sh` 호출 기록)를 확인. happy - 옛 홈 픽스처(가짜 DB, 세션 파일)를 격리 이전 → 격리 게이트웨이가 같은 세션 경로를 읽음, 옛 `gateway-data/`·`secrets/` 해시 불변. failure - 픽스처의 8700 대신 시험 포트에 가짜 서버를 띄워 "실행 중" 거부 확인. Evidence `.omo/evidence/npm-distribution/task-30-npm-distribution.txt`.
  Commit: Y | feat(cli): zigmini migrate from the Docker install
  Recommended task executor category: deep-low - 데이터 보존 규칙을 정확히 지켜야 합니다.

- [x] 31. 공개 README와 운영 문서 나누기
  What to do: `README.md`를 공개 사용자 안내로 다시 씁니다(패키지에 들어감): 요구 사항(M칩 맥, Bun), 설치, setup, 외부 접속 세 가지, 폰 등록, 음성 설치, 업데이트, 문제 해결(`zigmini doctor`), 제거(`zigmini stop`, launchd 해제, 폴더 삭제), 라이선스(비상업). 지금 README의 운영·개발 내용(브랜치 규칙, 배포, 버전 번호, 테스트, launchd, 보안 메모)은 `docs/operator.md`로 옮깁니다(패키지에 안 들어감). AGENTS.md와 다른 문서의 README 절 링크를 새 위치로 고칩니다. 공개 README는 Todo 5 검사 0건이어야 합니다.
  Must NOT do: 운영 규칙의 내용을 바꾸지 않습니다(위치만 옮김, Todo 40 전까지).
  Closes: GAP-1, GAP-13
  Parallelization: Wave 4 | Blocked by: 4, 6, 10-27, 38 | Blocks: 32, 35
  References: `README.md` 전체, `AGENTS.md`, `android/README.md`.
  Acceptance criteria: `grep -rn 'README.md#' AGENTS.md docs host android`의 모든 링크가 실제 절을 가리킴(`test/unit/doc-links.test.ts`). 검사기 0건.
  QA scenarios: happy - 공개 README에 `bun scripts/secret-scan.ts --pack`이 0건이고 링크 테스트 통과(README 명령의 실제 실행은 Todo 32가 README 순서대로 함). failure - 링크 테스트가 없는 절 이름을 잡는지 시험 사본으로 확인. Evidence `.omo/evidence/npm-distribution/task-31-npm-distribution.txt`.
  Commit: Y | docs: public README and operator guide
  Recommended task executor category: writing - 문서 재구성입니다.

### Wave 5 - 새 설치 검증

- [x] 32. 격리 새 설치 검사 스크립트와 실행
  What to do: `scripts/fresh-install-check.ts`: (1) 통합 브랜치에서 시험 버전(`0.0.0-qa.<시각>`)으로 tarball 두 개(N, N+1)를 만듭니다(APK는 debug 키 release 빌드). (2) node·npm이 없는 PATH를 만듭니다: `<tmp>/bin`에 bun 실행 파일 하나만 링크하고 `PATH=<tmp>/bin:/usr/bin:/bin:/usr/sbin:/sbin`(`command -v node npm`이 실패하는지 먼저 확인). 이 PATH와 격리 홈·`BUN_INSTALL`·시험 포트·라벨 접두사로 `bun add -g <N tarball>`. setup과 업데이트·되돌리기 단계도 이 PATH에서 돌립니다. (3) `printf '동의\n' | zigmini setup --non-interactive --accept-license --access lan`(가짜 모델 에이전트 폴더, 실제 npm에서 OMO 받기; 거부 입력으로 미설치도 한 번 확인). (4) 확인: health ready, `zigmini doctor --json` 정상, 등록 토큰 → 교환 → Bearer `/api/gateway` 200, 인증 없는 요청 401, APK 내려받기 sha256, `/usage` 응답 형식, 음성 설치(`--with-voice` 선택 시), 업데이트 N → N+1(`ZIGMINI_UPDATE_SOURCE`), 실패하는 N+1로 자동 되돌리기, GC 보고. (5) `zigmini stop --uninstall` → 라벨·plist·프로세스·포트 0 → 폴더 삭제. `--from-registry <버전>` 방식: (1)~(2) 대신 격리 `BUN_INSTALL`로 `bun add -g zigmini@<버전>`(레지스트리)을 받고, 업데이트·되돌리기 단계는 건너뜁니다(Todo 35가 씀). 설치 명령 순서는 공개 README(Todo 31)의 순서를 그대로 따릅니다. 결과 JSON에 단계별 통과·시간. 슬롯 `fresh-install`(omo-check와 같은 상한 1).
  Must NOT do: 운영 포트·라벨·홈을 쓰지 않습니다. 사용자의 전역 Bun을 쓰지 않습니다.
  Closes: GAP-1, GAP-2, GAP-4, GAP-6, GAP-10
  Parallelization: Wave 5 | Blocked by: 8, 10, 11, 15, 17, 23, 24, 25, 26, 27, 28, 31, 38 | Blocks: 33
  References: Todo 8~30, `README.md:285-293`(가짜 모델).
  Acceptance criteria: `bun scripts/fresh-install-check.ts` 종료 코드 0, 결과 JSON 모든 단계 pass, 정리 확인 pass.
  QA scenarios: happy - 전체 실행 1회. failure - 실행 도중 `kill -9`로 스크립트를 멈춘 뒤 `bun scripts/fresh-install-check.ts --cleanup <id>`가 남은 라벨·프로세스를 모두 지우는지 확인. Evidence `.omo/evidence/npm-distribution/task-32-npm-distribution.json`.
  Commit: Y | test: isolated fresh install check
  Recommended task executor category: deep-low - 전체 흐름을 하나의 재현 가능한 검사로 묶습니다.

- [x] 33. 다른 맥에서 새 설치 시험 (사용자 결정: 발행 전)
  What to do: Todo 32의 N tarball과 `docs/second-mac-check.md`(명령 순서: Bun 확인 → `bun add -g ./zigmini-<버전>.tgz` → `zigmini setup` → 폰 QR 등록 → 채팅 한 번 → `zigmini doctor --json > report.json`)를 준비합니다. 다른 맥에 SSH가 설정되어 있으면(실행 조정자가 ask_user_question으로 호스트 이름을 물음, 필수 아님) 에이전트가 직접 실행합니다. SSH가 없으면 ask_user_question(required, waitForAnswer true)으로 사용자에게 실행을 부탁하고 `report.json`의 위치를 받습니다. 폰 QR 등록과 채팅 한 번은 사용자가 합니다(실제 폰과 실제 모델 계정이 필요함). 결과의 이상은 새 todo로 고칩니다.
  Must NOT do: 다른 맥의 사용자 데이터를 지우지 않습니다.
  Closes: GAP-1, GAP-6, GAP-9
  Parallelization: Wave 5 | Blocked by: 32 | Blocks: F1-F4
  References: Todo 32, 사용자 결정(명령 2: 다른 맥에서 새로 설치해 시험).
  Acceptance criteria: `report.json`(`zigmini doctor --json`)의 모든 검사 정상, `consent.version` 있음, `devices.approved >= 1`, `conversations.turns >= 1`.
  QA scenarios: happy - report.json 정상. failure - report.json에 이상이 있으면 그 항목으로 새 todo를 만들고 Todo 32부터 다시 실행. Evidence `.omo/evidence/npm-distribution/task-33-npm-distribution.json`.
  Commit: N | -
  Recommended task executor category: unspecified-low - 준비와 결과 수집입니다.

### Wave 6 - 발행 (F1~F4 통과와 dev 머지 1회 뒤)

- [x] 34. 새 릴리스 서명 키로 깨끗하게 교체 (결정: APK 서명 키)
  What to do: 릴리스 맥에서 `keytool -genkeypair -alias zigmini-release -keyalg RSA -keysize 4096 -validity 10950 -keystore ~/.zigmini-release/android-release.jks`로 새 키를 만듭니다. 비밀번호는 무작위 32자이고 macOS 키체인에 저장합니다(`security add-generic-password -s zigmini-android-release`). 빌드용 비밀번호 파일은 실행 때만 임시로 만들고 지웁니다. 인증서 SHA-256 지문을 `docs/operator.md`와 공개 README의 "앱 서명 지문" 절에 씁니다. 사용자에게 키 파일의 오프라인 백업을 부탁합니다(ask_user_question, required: 키를 잃으면 모든 설치자가 앱을 다시 설치해야 함). 이 키로 release APK를 만들어 `apksigner verify --print-certs`로 새 지문만 있는지 확인합니다.
  Must NOT do: 키 파일과 비밀번호를 저장소·증거·로그에 넣지 않습니다. 키 회전(lineage)을 쓰지 않습니다.
  Closes: GAP-9
  Parallelization: Wave 6 | Blocked by: F1-F4, dev 머지 | Blocks: 35
  References: Todo 21, 결정 표의 APK 서명 키.
  Acceptance criteria: 새 키로 서명한 APK의 인증서가 하나이고 지문이 문서와 같음. `security find-generic-password -s zigmini-android-release` 종료 코드 0. 오프라인 백업은 사용자에게 묻는 일이며 통과 기준이 아닙니다.
  QA scenarios: happy - verify 출력에 새 지문 하나. failure - 키체인 항목이 없을 때 빌드가 비밀번호 미출력으로 실패. Evidence `.omo/evidence/npm-distribution/task-34-npm-distribution.txt`(지문만).
  Commit: Y | docs: publish release signing fingerprint
  Recommended task executor category: unspecified-low - 키 생성과 확인 절차입니다.

- [x] 35. 첫 npm 발행 릴리스
  What to do: `docs/operator.md`(옛 README) "운영 배포의 버전 번호" 절차대로 합니다. (1) 다음 미사용 `0.7.0-beta.N`을 정합니다(`git tag -l`, `git ls-remote --tags origin`, `gh release list`). 정식 버전(MINOR) 변경을 원하는지 ask_user_question(required)으로 묻습니다. (2) dev에서 릴리스 단위 브랜치로 `package.json` 버전, Android `versionName`, `versionCode` +1, CHANGELOG 절 이동. dev 머지·push. (3) `gh pr create --base main --head dev`, CI `unit`·`contract`·`android` 통과. (4) 사용자 운영 배포 허가를 받은 뒤 `gh pr merge <번호> --merge`. (5) `main` 머지 커밋에 `v<버전>` 태그 push. (6) 이 맥: main 체크아웃 `git pull --ff-only origin main` → `./deploy.sh` → `/api/health` 확인(이 맥은 아직 Docker 운영; 새 코드가 Docker에서도 동작하는지 확인 - IS-17). (7) 태그 체크아웃에서 `bun scripts/release-pack.ts`(새 키). (8) 사용자가 `npm login`(2FA)을 하고, 에이전트가 출력한 발행 명령 한 줄(`npm publish <tarball> --access public --tag latest --otp <코드>`)을 사용자가 실행합니다(OTP는 30초 안의 사용자 입력이라 에이전트가 실행하지 않음). (9) 에이전트가 `npm view zigmini@<버전> version`으로 발행을 확인합니다. (10) `npm view zigmini@<버전> version`과 `bun scripts/fresh-install-check.ts --from-registry <버전>`(격리). (11) GitHub Pre-release에 같은 APK 첨부, 같은 SHA의 main push CI 결과 확인.
  Must NOT do: CI 실패를 우회하지 않습니다. 이미 쓴 번호를 다시 쓰지 않습니다.
  Closes: GAP-13, GAP-17
  Parallelization: Wave 6 | Blocked by: 28, 29, 31, 34 | Blocks: 36
  References: `README.md:146-159`(옮긴 뒤 `docs/operator.md`), AGENTS.md 버전 규칙.
  Acceptance criteria: `npm view zigmini version`이 새 버전. 레지스트리 설치 검사 pass. 이 맥 `/api/health` `omo:"ready"`. 같은 SHA CI 통과.
  QA scenarios: happy - 레지스트리에서 격리 설치 성공. failure - 발행 뒤 격리 설치가 실패하면 `npm deprecate zigmini@<버전> "<이유>"`(72시간 안이면 사용자 허가 뒤 unpublish 검토)와 다음 beta로 수정. 레지스트리가 크기로 거부하면 APK를 같은 버전의 별도 패키지 `zigmini-apk`로 나누는 안을 기록하고 사용자에게 묻습니다(이 계획에서 만들지 않음). Evidence `.omo/evidence/npm-distribution/task-35-npm-distribution.json`.
  Commit: Y | chore(release): <버전> (릴리스 커밋)
  Recommended task executor category: git - 릴리스 절차와 태그·PR 작업입니다.
  Note: 0.7.0-beta.15 배포 실패(헬스 대기 60초) → Todo 55 → 0.7.0-beta.16으로 배포

### Wave 7 - 이 맥 이전 (발행 뒤)

- [ ] 36. 이 맥을 npm 설치로 옮기기
  What to do: 이 이전은 이 작업을 돌리는 OMO(브리지)를 멈춥니다(`stop.sh`, `AGENTS.md`의 `./stop.sh` 주의). 그래서 에이전트는 정지 뒤 단계를 직접 실행하지 않고, OMO와 독립된 일회 launchd 작업에 넘깁니다. 순서: (0) 사용자 실행 허가를 ask_user_question(required)으로 받습니다(질문에 "진행 중인 OMO 작업과 이 작업이 끊깁니다. 이전은 OMO와 따로 돌고, 끝나면 결과 파일을 남깁니다"를 씀). (1) `/api/work-status`로 이 작업 말고 실행 중인 작업이 없는지 봅니다(정보용; `src/hub.ts:391`의 `busy()`는 이 작업 자신도 세므로 여기서는 쓰지 않음). (2) `bun add -g zigmini@<발행 버전>`(전역 설치만; 실행 중인 운영은 바뀌지 않음). (3) 사용자가 맥 터미널에서 `zigmini consent`를 실행해 권한 안내문을 읽고 `동의`를 입력합니다(사람 확인; 이 이전의 동의는 이것 하나). (4) 에이전트가 `zigmini migrate-run --from ~/.zigmini-gateway --dry-run` 출력을 증거에 남기고, KeepAlive가 없는 일회 plist `~/Library/LaunchAgents/com.zigmini.migrate-once.plist`(`RunAtLoad` true, `KeepAlive` false, ProgramArguments `<bun 절대 경로> <패키지>/src/cli/main.ts migrate-run --from ~/.zigmini-gateway --access domain --domain https://dm.zigmini.com`)를 만들고 `launchctl bootstrap gui/$(id -u)`로 넘깁니다(브리지·OMO 프로세스 트리 밖에서 돌고, 비정상 종료해도 다시 뜨지 않음). 넘긴 뒤 에이전트는 작업 보고(progress, "이전 작업을 넘겼습니다. 제 턴이 끝나고 게이트웨이가 유휴가 되면 시작합니다")를 보내고 곧바로 턴을 끝냅니다. `migrate-run`은 (a) 전에 `/api/health`의 `busy:false`를 10초마다 확인하며 최대 60분 기다립니다. 그 안에 유휴가 되지 않으면 아무것도 바꾸지 않고 결과 `not_idle`을 쓰고 끝납니다. `migrate-run`(Todo 30)이 하는 일: (a) main 체크아웃에서 `./stop.sh`. (b) `~/.zigmini-gateway/gateway-data`를 `~/.zigmini-gateway-backup-<시각>`에 `cp`로 별도 백업. (c) `zigmini migrate --from ~/.zigmini-gateway`. (d) `host/launchd/install.sh --uninstall`, `host/launchd/install-voice-watch.sh --uninstall`. (e) `zigmini setup --non-interactive --accept-license --access domain --domain https://dm.zigmini.com`(LAN 8701 유지; 유효한 동의가 있어 다시 묻지 않음; `config.env`의 기존 값(migrate가 쓴 Notion 토큰 경로, 세션 폴더, 포트)을 덮어쓰지 않음). (f) `zigmini start`, `zigmini doctor --json`, 음성 확인(`launchctl print gui/$(id -u)/com.zigmini.stt`와 `.tts` 실행 중, `curl 127.0.0.1:8787/health`와 `127.0.0.1:23245/health` 200), setup 마지막 확인의 `https://dm.zigmini.com/api/enroll/ping` 200. (g) 하나라도 실패하면 자동 되돌리기: `zigmini stop --uninstall` → `host/launchd/install.sh` → `host/launchd/install-voice-watch.sh` → `./start.sh` → health 확인. (h) 결과를 `~/.zigmini/migrate-result.json`(단계별 통과·시간·되돌리기 여부)에 쓰고 `launchctl bootout gui/$(id -u)/com.zigmini.migrate-once`와 그 plist 삭제. (5) 새 게이트웨이(또는 되돌린 옛 게이트웨이)가 뜬 뒤, 이 작업이 다시 붙으면 이 작업이, 아니면 main이 `migrate-result.json`을 읽고 웹 채팅 한 번과 음성 입력 한 번을 확인합니다. (6) 폰: 사용자가 옛 앱을 지우고 새 APK를 QR로 받아 설치하고 QR로 등록합니다(에이전트는 앱을 지우지 않음). (7) 성공하면 작업 보고(zgw_work_report)로 main에 임시 규칙을 알립니다: "이 맥은 npm 실행입니다. Todo 40이 main에 들어갈 때까지 `./deploy.sh`·`./start.sh`·`./stop.sh`·`./doctor.sh`·`restart.sh`를 쓰지 않고 `zigmini` 명령을 씁니다". 되돌린 경우에는 이전 뒤 생긴 기록이 옛 DB에 없다는 점을 보고합니다. (8) `start.sh:54`(`voice_apply boot`)가 로그인 때 하던 `mlx-serve`(23244) 시작이 없어집니다. 게이트웨이 TTS(23245)는 영향이 없습니다. 다른 프로그램을 위해 로그인 때 `mlx-serve`를 계속 띄울지 ask_user_question(필수 아님)으로 묻고, 원하면 23244가 비어 있을 때만 띄우는 일회 에이전트를 등록합니다.
  Must NOT do: 옛 폴더를 지우지 않습니다(Todo 37 뒤에도 사용자 결정 전까지 유지). Docker 이미지를 지우지 않습니다.
  Closes: GAP-14
  Parallelization: Wave 7 | Blocked by: 30, 35 | Blocks: 40
  References: Todo 30, AGENTS.md(`./stop.sh` 주의, DB 규칙).
  Acceptance criteria: 새 실행에서 `/api/health` `omo:"ready"`, 기존 대화 기록이 웹에 보임, 음성 health 200, 폰 등록 기기 1개, `consent.json` 있음, 옛 `gateway-data/`·`secrets/` 해시 불변.
  QA scenarios: happy - 위 확인 모두 pass. failure - 되돌리기 절차를 시험 시점에 실행하지 않고, `zigmini migrate --dry-run` 출력과 되돌리기 명령 목록을 증거로 남겨 각 명령이 존재하는지 확인. Evidence `.omo/evidence/npm-distribution/task-36-npm-distribution.txt`.
  Commit: N | -
  Recommended task executor category: unspecified-high - 운영 전환이며 단계마다 확인이 필요합니다.

- [ ] 37. Docker 실행 파일 제거와 운영 규칙 갱신
  What to do: Todo 40(운영 규칙 전환과 업데이트 버튼 적용)이 끝난 뒤 단위 브랜치에서: `Dockerfile`, `compose.yaml`, `.dockerignore`, `deploy.sh`, `start.sh`, `stop.sh`, `doctor.sh`, `host/launchd/install.sh`, `host/launchd/install-voice-watch.sh`, `host/voice/watch.sh`(새 음성 관리로 대체)를 지웁니다. `test/unit`의 해당 스크립트 테스트와 `test/mutation/deploy-script.test.ts`, Todo 39의 `scripts/docker-image-check.sh`를 함께 정리합니다. 남은 문서에서 지운 파일을 가리키는 링크·문장만 지웁니다(운영 규칙의 내용은 Todo 40에서 이미 바뀜). `.omo/plans/gateway-zero-downtime-upgrade.md` 6.2절 앞에 "컨테이너 단계는 npm 전환으로 대체됨(업데이트 전략 경계 `src/update/strategy.ts`)" 한 줄을 넣습니다. 남은 경로 문자열 `LEGACY_HOME`은 `zigmini migrate`만 씁니다.
  Must NOT do: 옛 데이터 폴더를 지우지 않습니다. Android 빌드용 Docker 도구(`android/toolchain`)는 남깁니다.
  Closes: GAP-2, GAP-16
  Parallelization: Wave 7 | Blocked by: 40 | Blocks: F4-final
  References: 위 파일들, AGENTS.md 전체.
  Acceptance criteria: `bun run test:all`, `./android/build.sh test`, `bun run test:mutation` 통과. `grep -rn 'deploy.sh\|docker compose' AGENTS.md docs/operator.md README.md`가 0줄(Android 빌드 설명은 검사 대상 밖인 `android/README.md`에만 둠).
  QA scenarios: happy - 지운 뒤 격리 새 설치 검사(Todo 32) pass. failure - 링크 테스트(Todo 31)가 지운 스크립트를 가리키는 링크를 잡음. Evidence `.omo/evidence/npm-distribution/task-37-npm-distribution.txt`.
  Commit: Y | chore: remove Docker runtime after migration
  Recommended task executor category: unspecified-low - 파일 삭제와 규칙 문서 갱신입니다.

- [x] 38. 풀 액세스 권한 안내와 필수 동의 (명령 3)
  What to do: 안내문의 기준 파일 `assets/permission-notice.json`(`{ version: 1, text }`)을 둡니다. 안내문에는 코드로 확인한 사실만 씁니다. 각 문장의 근거(file:line)를 증거 파일에 남기고, 확인하지 못한 문장은 쓰지 않습니다. 이미 확인한 사실: (1) 게이트웨이 OMO의 권한 프리셋은 `full-access`이고, 이 프리셋은 모든 권한·모든 대상에 `allow` 규칙 하나입니다(senpi 2026.10.11 `dist/core/extensions/builtin/permission-system/config.js:8` `{ permission: "*", pattern: "*", action: "allow" }`). 그래서 도구 호출마다 사용자 승인을 받지 않습니다. (2) 게이트웨이와 브리지는 로그인한 macOS 사용자의 LaunchAgent로 돕니다(Todo 9). 실행자가 확인해 쓸 것: 사용자 계정 권한 안의 파일 읽기·쓰기·삭제(엔진의 read/edit/write 도구), 셸 명령 실행(bash 도구), 네트워크 접근(웹 가져오기·검색 도구, 모델 API), 로그인한 모델 계정 사용과 사용량 소비(`<agentDir>/auth.json`), 공유 `~/.omo/agent`(세션, 메모리, 설정)를 같이 씀, 등록한 폰 앱의 요청도 같은 권한으로 실행됨, 샌드박스 유무(senpi 설정에서 확인; 없으면 "격리 없음"). `src/consent/consent.ts`: 동의 기록 `<home>/consent.json`(`{ noticeVersion, noticeSha256, acceptedAt, zigminiVersion }`, 권한 0600)을 읽고 씁니다. setup 단계(Todo 10의 (1) 플랫폼 검사 바로 뒤, 폴더 생성·OMO 설치·launchd 등록 전): 안내문 전체를 보이고 "동의하려면 '동의'를 입력하세요. 다른 입력이나 Enter는 동의 안 함입니다"를 묻습니다. 터미널이 아니면 표준 입력 한 줄을 읽습니다. 정확히 `동의`가 아니면 "동의하지 않아 아무것도 설치하지 않았습니다. 게이트웨이를 쓸 수 없습니다"를 출력하고 종료 코드 3으로 끝납니다(홈 폴더도 만들지 않음). 동의하면 기록을 쓰고 다음 단계로 갑니다. 시작 게이트(npm 설치에만, Todo 2의 `installKind()`로 판별): `zigmini start`, 게이트웨이 서버 시작(`src/main.ts` 서버 생성 전), 브리지 시작(`host/omo-bridge/bridge.ts` 시작 부분)이 기록을 확인합니다. 기록이 없거나 `noticeVersion`이 패키지 안내문과 다르면 포트를 열지 않고, 로그에 "권한 동의가 없습니다(안내문 버전 N). 맥 터미널에서 `zigmini consent`를 실행하세요"를 쓰고 종료 코드 0으로 끝납니다(KeepAlive `SuccessfulExit:false`라 다시 뜨지 않음). `zigmini consent`: 안내문을 보이고 동의를 기록합니다(홈 폴더가 없으면 `consent.json`만 담은 홈 폴더를 만듦; 거부하면 기록을 지우고 `zigmini stop`). setup은 지금 안내문 버전의 유효한 기록이 이미 있으면 다시 묻지 않습니다. `zigmini doctor`·`status`: 동의 상태(버전, 시각, 없음/만료)를 보입니다. 업데이트 때의 재동의와 동의 기록 전환은 Todo 23이 이 todo의 `src/consent/consent.ts` 함수(`readConsent`, `writePending`, `promotePending`, `restorePrev`)로 구현합니다. `package.json`에 `"zigmini": { "permissionNotice": { "version", "sha256", "text" } }`를 두고(레지스트리 문서에 package.json 필드가 그대로 실리므로, 업데이트 창이 새 안내문 본문을 tarball을 받지 않고 읽음) 단위 테스트가 기준 파일과 같은지 확인합니다. 안내문 내용을 바꾸는 변경은 `version`을 1 올려야 합니다(테스트: 본문 sha256이 바뀌었는데 version이 같으면 실패).
  Must NOT do: 동의를 건너뛰는 플래그·환경 변수를 만들지 않습니다. 이 맥의 checkout·Docker 실행에 게이트를 적용하지 않습니다(Todo 36 전). 안내문에 확인하지 않은 권한을 쓰지 않습니다.
  Closes: GAP-18
  Parallelization: Wave 1 | Blocked by: 9, 10 | Blocks: 11, 23, 32
  References: 명령 3, senpi `permission-system/config.js:4-8,29-33`, `src/config.ts:59`, `src/main.ts:76,142`, `src/hub.ts:2153`, `src/work.ts:462`, `compose.yaml:18`, `host/omo-bridge/bridge.ts:44-67`.
  Acceptance criteria: `bun test test/unit/consent.test.ts` 통과: 거부(빈 입력, `네`, EOF) → 종료 코드 3, 홈 폴더·plist 없음; `동의` → 기록 생성과 권한 0600; 기록 없는 시작 → 포트 미개방과 로그 문구, 종료 코드 0; 안내문 버전 변경 → 시작 거부, `zigmini consent` 뒤 시작; checkout 방식은 게이트 없음; 본문 변경 + 같은 version → 테스트 실패. 감시 테스트 20% 이상, 뮤테이션 생존 0.
  QA scenarios: happy - 격리 홈에서 `printf '동의\n' | zigmini setup --non-interactive --accept-license --access lan` → `consent.json` 생성과 `jq .noticeVersion` = 1, health ready(doctor의 동의 표시는 Todo 11 QA). failure 1 - `printf '\n' | zigmini setup ...` → 종료 코드 3, `test ! -e <home>`(Bun 폴더는 홈 옆에 있으므로 홈은 생기지 않아야 함), `launchctl list | grep com.zigmini.qa-38` 0줄. failure 2 - 동의한 설치에서 기준 파일 version을 2로 올린 시험 tarball을 `bun add -g`로 덮어쓴 뒤 `zigmini start` → 거부 문구, 8700대 시험 포트 미개방, `printf '동의\n' | zigmini consent` 뒤 ready. Evidence `.omo/evidence/npm-distribution/task-38-npm-distribution.txt`(안내문 문장별 근거 포함).
  Commit: Y | feat(consent): mandatory full-access notice and consent gate
  Recommended task executor category: unspecified-high - 설치·시작·업데이트 세 경로와 안내문 근거 확인을 함께 다룹니다.

- [x] 39. Docker 이미지 회귀 검사 (IS-17)
  What to do: `scripts/docker-image-check.sh`를 만듭니다. (1) `docker build -t zigmini-gateway:qa-<시각> .`(운영 태그 `dev`·`previous`를 쓰지 않음). (2) `compose.yaml`과 같은 환경 변수로 `docker run -d --name zigmini-qa-<시각>`을 시험 포트(N=39: 웹 18780, 앱 18781)와 임시 데이터 폴더 볼륨으로 띄웁니다(운영 compose 프로젝트·컨테이너·볼륨을 쓰지 않음; OMO 주소는 쓰지 않는 시험 포트). (3) `/api/health`가 200이고 `ok` 필드가 있는지 확인합니다. 그리고 QA 컨테이너 안에서 `docker exec zigmini-qa-<시각> bun -e` 로 `/version` 채팅 답과 같은 함수(`src/version.ts:139`의 `createVersionReport`, `:104`의 `formatVersionReport`)를 불러, 결과에 `/app/package.json`의 버전과 OMO 고정 버전(지금 트리에서는 `test/contract/compat.json`, Todo 3 뒤에는 `src/engine/compat.json`; `src/version.ts`가 읽는 경로를 그대로 따름)이 들어 있는지 확인합니다. 새 API를 만들지 않습니다. (4) 컨테이너·이미지·임시 폴더를 지웁니다. 실행 시점: 통합 브랜치를 dev에 머지하기 전(Commit strategy), F3, 그리고 `Dockerfile`·`.dockerignore`·`src/runtime`·`src/engine`을 바꾼 todo의 통합 머지 전. 무거운 명령 슬롯 `test`를 씁니다.
  Must NOT do: 운영 컨테이너·이미지 태그·볼륨을 건드리지 않습니다. `docker compose`를 운영 프로젝트 이름으로 실행하지 않습니다.
  Closes: GAP-17
  Parallelization: Wave 0 | Blocked by: - | Blocks: 3, 7, F1-F4, dev 머지
  References: `Dockerfile:1-17`, `.dockerignore:64-67`, `compose.yaml:13-29`, `deploy.sh:20-92`.
  Acceptance criteria: 지금 트리(Todo 3 전)와 Todo 3 뒤 트리 모두에서 `bash scripts/docker-image-check.sh` 종료 코드 0, 결과에 패키지 버전과 OMO 고정 버전, 정리 뒤 `docker ps -a --filter name=zigmini-qa-`와 `docker images zigmini-gateway --filter reference='*:qa-*'`가 비어 있음.
  QA scenarios: happy - 통합 브랜치 끝에서 실행해 health ok. failure - 임시 사본에서 `Dockerfile`의 `COPY src` 줄을 지우고 실행하면 빌드 또는 health 실패와 종료 코드 1, 정리는 그래도 끝남. Evidence `.omo/evidence/npm-distribution/task-39-npm-distribution.txt`.
  Commit: Y | test: docker image regression check for the operator deploy path
  Recommended task executor category: unspecified-low - 스크립트 하나와 정리 확인입니다.

- [ ] 40. 운영 규칙 전환과 다음 beta를 업데이트 버튼으로 적용 (이 맥, Todo 36 뒤)
  What to do: (1) 단위 브랜치에서 운영 규칙을 npm 실행에 맞게 고칩니다: `AGENTS.md`와 `docs/operator.md`의 배포(업데이트 버튼 또는 `zigmini update`; `./deploy.sh` 금지), 재시작(`zigmini restart gateway|bridge`; `./start.sh`·`./stop.sh`·`host/omo-bridge/restart.sh` 금지), 점검(`zigmini doctor`; `./doctor.sh` 금지), 운영 DB 경로(`~/.zigmini/data/gateway.sqlite`, 게이트웨이 말고 다른 프로세스로 열지 않는 규칙은 그대로), OMO 교체(엔진 고정 버전 = zigmini 릴리스), "운영 배포의 버전 번호" 6단계(`./deploy.sh` → 이 맥에서 업데이트 버튼 또는 `zigmini update <버전>`). dev 머지·push(일반 흐름). (2) 다음 미사용 `0.7.0-beta.N`으로 릴리스합니다(Todo 35의 (1)~(5), (7)~(11)과 같은 절차, (6)의 `./deploy.sh`는 하지 않음). 사용자 운영 배포 허가는 ask_user_question(required)으로 받습니다. (3) 이 맥에서 웹 설정의 업데이트 버튼(또는 `zigmini update <버전>`)으로 적용합니다. (4) `zigmini doctor --json` 정상, `/api/health` `omo:"ready"`, `update.result` `ok:true, rolledBack:false`, 채팅 `/version`이 새 버전. Todo 36이 끝난 때부터 이 todo의 PR이 main에 들어갈 때까지는 임시 규칙을 씁니다: 이 맥은 npm 실행이며 `./deploy.sh`·`./start.sh`·`./stop.sh`·`./doctor.sh`·`restart.sh`를 쓰지 않습니다. Todo 36의 작업 보고가 이 임시 규칙을 main에 알립니다.
  Must NOT do: `./deploy.sh`, `docker compose`, `./start.sh`를 실행하지 않습니다. 이미 쓴 버전 번호를 다시 쓰지 않습니다.
  Closes: GAP-10, GAP-14, GAP-17
  Parallelization: Wave 7 | Blocked by: 36 | Blocks: 37
  References: `AGENTS.md`, `docs/operator.md`(Todo 31), `README.md:146-159`(옮기기 전 위치), Todo 23, Todo 35.
  Acceptance criteria: 규칙 문서에서 `grep -n 'deploy.sh\|start.sh\|doctor.sh\|restart.sh' AGENTS.md`가 "쓰지 않음"을 말하는 줄만 남음(`test/unit/doc-links.test.ts`에 허용 줄 목록). 업데이트 버튼 적용 뒤 위 (4)의 값. 같은 SHA의 main push CI 통과.
  QA scenarios: happy - 버튼 적용 결과 JSON과 doctor 출력. failure - 업데이트가 되돌아가면(`rolledBack:true`) 원인을 기록하고 다음 beta로 고친 뒤 다시 적용합니다. 그동안 이 맥은 이전 버전으로 계속 돕니다(되돌리기 결과 health로 확인). Evidence `.omo/evidence/npm-distribution/task-40-npm-distribution.json`.
  Commit: Y | docs(ops): operate the npm install; chore(release): <버전>
  Recommended task executor category: git - 규칙 문서 변경과 릴리스 절차입니다.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
> 실행 시점: F1~F4는 Wave 5 뒤, dev 머지 전에 도는 발행 전 관문입니다(Wave 6~7은 그 뒤). 발행 전 관문은 발행 전에 만들 수 있는 증거로 판정합니다: IS-9는 Todo 20·21(현재 debug 키 release 빌드의 서명 확인과 내려받기 sha256), IS-11은 Todo 26(새 설치 음성)과 Todo 30(넘겨받기 계획 픽스처), IS-13은 Todo 28(시험 태그 release-pack, 비밀 값 0), IS-14는 Todo 30(옛 홈 픽스처 이전), IS-17은 Todo 39와 Todo 2. 최종 확인(F4-final)은 Todo 37 뒤에 돌고 IS-9(Todo 34 새 지문 하나), IS-11(Todo 36 음성 에이전트 health 200), IS-13(Todo 35 발행과 레지스트리 설치), IS-14(Todo 36 이전과 옛 폴더 불변), IS-17(Todo 35 `./deploy.sh` 뒤 health)을 확인합니다. 최종 확인이 통과해야 이 계획이 끝납니다.
- [x] F1. Plan compliance audit
  계획의 Must have·Must NOT have와 결정 표를 통합 브랜치 변경과 1:1로 대조합니다. C 목록 항목 구현 0, 패치 예정 노트 새 항목 0, 운영 변경 0을 확인합니다.
  Recommended task executor category: unspecified-high
- [x] F2. Code quality review
  변경 파일 전체의 타입 검사, 빈 함수·TODO·skip 0, 비밀 값 검사 0, 경계 테스트 통과를 확인합니다.
  Recommended task executor category: unspecified-high
- [x] F3. Real manual QA
  Todo 32 스크립트와 Todo 39 이미지 검사를 새로 한 번씩 실행하고, Aside 브라우저로 웹 설정(등록, 업데이트, 음성, 정리) 화면을 데스크톱·모바일 폭으로 확인합니다. Android는 `./android/build.sh test`와 Todo 33 결과를 확인합니다.
  Recommended task executor category: unspecified-high
- [x] F4. Ideal-state fidelity
  IS-1~IS-18을 아래 Success criteria 표의 증거와 1:1로 대조합니다(발행 전 관문과 최종 확인의 증거 구분은 위 실행 시점 절). 모자란 행은 새 `- [ ] N.` todo로 만듭니다.
  Recommended task executor category: unspecified-high

## Commit strategy
- 각 todo는 자기 단위 브랜치에서 작은 커밋들로 나눕니다. 커밋마다 CHANGELOG `## Unreleased`에 한 줄을 같은 커밋에서 씁니다.
- 단위 브랜치 → `integrate/npm-distribution`: `--no-ff` 머지. 통합 브랜치는 origin에 push합니다(백업).
- 통합 브랜치 → `dev`: Wave 5와 F1~F4 통과 뒤 한 번만 `--no-ff` 머지하고 push합니다. 머지 전 같은 트리에서 `bun run test:all`, `./android/build.sh test`, `bun run test:mutation`, `bash scripts/docker-image-check.sh`(Todo 39)가 모두 통과해야 합니다.
- Todo 35의 릴리스 커밋은 dev의 릴리스 단위 브랜치에서 만들고 dev→main PR로만 main에 넣습니다.
- Todo 37은 이전 뒤 별도 단위 브랜치 → dev(일반 흐름)입니다.
- `main` 직접 커밋·push, 강제 push, 이력 재작성은 하지 않습니다. push 전마다 `bun scripts/secret-scan.ts`를 변경분에 돌립니다(Todo 5 이후).

## Success criteria
> One row per IS row. The plan is complete only when every IS row has a delivering todo and a proving QA scenario; F4 checks the delivered behavior against these rows 1:1, and a shortfall becomes new `- [ ] N.` rows, never a note.
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 4, 10, 28, 31, 32, 33 | Todo 32 전체 실행, Todo 33 report.json | task-32, task-33 |
| IS-2 | 9, 10, 11, 37 | Todo 9 KeepAlive 재시작, Todo 11 `--fix` | task-9, task-11 |
| IS-3 | 2, 3, 6 | Todo 2 compose 환경 비교, Todo 3 test 폴더 없는 사본 | task-2, task-3 |
| IS-4 | 4, 7, 8 | Todo 8 해시 30개 일치와 변조 중단, Todo 7 경계 실패 | task-7, task-8 |
| IS-5 | 12 | Todo 12 스키마 8 픽스처 거부 | task-12 |
| IS-6 | 14, 15, 16 | Todo 14 재사용 410·위장 UA 401, Todo 16 외부 http 거부 | task-14, task-16 |
| IS-7 | 16, 17, 19 | Todo 17 B 알림 클릭 전환, B 401이 A 유지 | task-17 |
| IS-8 | 18, 19 | Todo 18 "바리" 캡처, Todo 19 갱신 테스트 | task-18, task-19 |
| IS-9 | 20, 21, 34 | Todo 20 sha256 일치·만료 410, Todo 34 새 지문 하나 | task-20, task-34 |
| IS-10 | 22, 23 | Todo 23 N→N+1과 자동 되돌리기 | task-23, task-32 |
| IS-11 | 26, 30, 36 | Todo 26 설치·끄기·sha 불일치, Todo 30 음성 넘겨받기 계획, Todo 36 음성 에이전트 등록과 health 200 | task-26, task-30, task-36 |
| IS-12 | 27 | Todo 27 주소 일치·http 도메인 거부 | task-27 |
| IS-13 | 4, 5, 6, 28, 29, 35 | Todo 28 비밀 값 중단, Todo 35 레지스트리 설치 | task-28, task-35 |
| IS-14 | 30, 36, 40 | Todo 30 픽스처 이전·옛 폴더 불변, Todo 36 확인, Todo 40 이전된 맥의 업데이트 버튼 적용 | task-30, task-36, task-40 |
| IS-15 | 1, 12, 13, 23, 24, 25, 29 | 각 todo의 happy/failure | task-1, 12, 13, 23, 24, 25, 29 |
| IS-16 | 2, 9, 10, 11 | Todo 9·10·11 단위 테스트(라이브러리 함수 호출) | task-9, task-10, task-11 |
| IS-17 | 2, 3, 7, 39, 35 | Todo 39 이미지 검사(dev 머지 전), Todo 2 compose 비교, Todo 35 이 맥 `./deploy.sh` 뒤 health | task-39, task-2, task-35 |
| IS-18 | 38, 10, 23 | Todo 38 거부 시 미설치·미시작, 동의 뒤 정상, 버전 변경 뒤 재동의; Todo 23 버전을 올린 업데이트 성공과 실패 시 동의 복원 | task-38, task-23 |
