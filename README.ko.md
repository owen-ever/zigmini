[English](README.md) | 한국어

<p align="center"><img src="docs/images/zig-icon.png" alt="zigmini 에이전트 지그 아이콘" width="96"></p>

# zigmini

**내 맥의 AI 에이전트를 어디서나. 대화하고, 긴 일을 맡기고, 폰에서 질문에 답합니다.**

![맥 웹 화면과 Android 폰의 zigmini: 가운데 지그와 둘레의 작업 칸이 보이는 작업 상태 화면, 그 옆의 지그와의 대화](docs/images/hero.png)

zigmini는 내 맥에서 도는 개인 AI 에이전트 게이트웨이입니다. AI 에이전트 엔진을 맥의 웹 화면과 Android 앱에 연결합니다. 에이전트는 이미 쓰고 있는 모델 계정(예: Claude, ChatGPT 구독)으로 로그인하고, 그 맥의 파일과 도구로 일합니다. 게이트웨이는 macOS 로그인 때 launchd가 띄웁니다. Docker는 필요하지 않습니다. 윈도우 PC에서도 돕니다. 윈도우에서는 아직 음성, 파일 첨부, 스크립트 예약이 되지 않습니다. [윈도우 설치 안내서](docs/setup-windows.ko.md)를 보세요.

## 왜 zigmini인가

> 내 기준을 한 번 정해 두면 동시에 도는 여러 작업이 모두 그 기준을 받아서 일하고, 내가 정해야 하는 것만 카드로 물어보기 때문에, 나는 방향을 정하는 데만 시간을 쓰면 됩니다.

- **내 맥에서 돕니다.** 게이트웨이와 엔진은 내 맥에서 돌고, 데이터도 그 맥에 둡니다. 폰은 집 Wi-Fi, Tailscale, 자기 HTTPS 도메인으로 맥에 바로 접속합니다. 중간에 이 프로젝트가 운영하는 서버는 없습니다.
- **이미 쓰는 구독을 그대로 씁니다.** 게이트웨이 설정 화면에서 Claude나 ChatGPT에 로그인합니다. 엔진의 다른 제공자도 그 화면에 있습니다.
- **오래 걸리는 일에 맞췄습니다.** 에이전트는 긴 일을 백그라운드 작업 세션에 넘기고, 결정이 필요할 때 묻습니다. 틈날 때 맥이나 폰에서 답하면 됩니다.

## 주요 기능

### 1. 내 맥의 에이전트를 폰에서

![Android 앱 화면 3장: 답을 기다리는 확인함 질문 카드, 모델 목록을 연 대화 화면, 메시지 입력칸 위의 쪽지](docs/images/feature-phone.png)

- 맥의 웹 화면이나 Android 앱에서 대화합니다. 둘 다 지그와의 대화, 확인함, 작업 상태 화면이 있습니다.
- 앱은 게이트웨이가 직접 제공합니다. 웹 설정에서 QR 하나를 찍어 앱을 내려받고, 다른 QR로 폰을 등록합니다. 집 Wi-Fi만을 쓰면 연결을 암호화하고, 폰은 사용자의 컴퓨터가 맞는지 확인하며, 앱은 GitHub에서 내려받습니다. 새 폰은 컴퓨터에서 허용해야 연결됩니다.
- 앱 하나로 게이트웨이 여러 개를 등록할 수 있습니다. 모든 게이트웨이의 알림을 받고, 알림은 진동만 씁니다.
- `@`를 입력하면 맥의 파일(HTML, Markdown, 텍스트, PDF)을 첨부합니다. [이 Mac의 파일](docs/manual.ko.md#이-mac의-파일)을 보세요.

### 2. 긴 일은 맡기기

![맥 웹 화면: 가운데 지그와 작업 칸(제목, 상태, 모델)이 보이는 작업 상태 화면, 그 옆의 지그와의 대화](docs/images/feature-work.png)

- 기본 에이전트인 지그에게 할 일을 말합니다. 지그는 긴 일을 별도의 작업 세션에 맡깁니다. 작업마다 작업 상태 화면에 칸이 생기고, 제목, 상태, 모델이 보입니다.
- 지그나 작업이 결정을 기다리면 질문이 대화의 카드와 확인함에 나오고, 폰에 알림이 갑니다. 어느 쪽에서 답해도 됩니다.
- 작업이 고장 나면 확인함에 "고장 작업 조치" 카드가 옵니다. 취소, 새 지시 보내기, 계속 기다리기 중 하나를 고릅니다.
- [예약 실행](docs/manual.ko.md#예약-실행)은 정해 둔 시각에 작업을 시작합니다. 주기는 한 번만, 매일, 요일 지정 가운데 하나입니다. 스크립트가 지시를 쓸 수 있고, 스크립트 출력이 없으면 작업을 시작하지 않습니다.
- 에이전트는 전체 시험, 빌드, 뮤테이션 시험을 `zigmini heavy`로 돌립니다. 그래서 무거운 명령이 한꺼번에 컴퓨터를 누르지 않고 차례를 기다립니다. 설정에서 [헤비슬롯 자동 조절](docs/manual.ko.md#헤비슬롯)을 켜면, 게이트웨이가 컴퓨터의 CPU, 메모리, 디스크를 보고 동시에 돌 수를 정합니다. 맥과 윈도우 PC에서 됩니다.

### 3. 기본으로 들어 있는 보안검사

![지어낸 토큰과 홈 폴더 경로가 든 메시지를 보류한 보안 확인 카드와, Git 보안검사 가드가 올린 확인함 카드](docs/images/feature-security.png)

- 게이트웨이는 메시지를 엔진에 넘기기 전에 비밀키, 토큰·API 키, 비밀번호, 쿠키, 홈 폴더 경로, 내부 주소·호스트 이름, 이메일 주소, 전화번호, 기기 식별값이 있는지 검사합니다. 검사는 게이트웨이 메모리 안에서만 돌고 네트워크와 디스크를 쓰지 않습니다.
- 값이 나오면 게이트웨이가 메시지를 보류하고 "보안검사 결과" 카드를 보여 줍니다. 보낼지 말지는 직접 고릅니다. 보내지 않으면 그 값은 엔진, 엔진 세션 파일, 대화 기록, 로그에 들어가지 않습니다.
- [Git 보안검사 가드](docs/manual.ko.md#git-보안검사-가드)는 게이트웨이의 main·작업 세션이 실행하는 모든 `git commit`과 `git push`를 검사합니다. 값이 나오면 git을 멈추고 확인함에 카드를 올립니다.
- `zigmini scan`은 저장소에서 비밀값처럼 보이는 값과 보안 기준의 용어를 찾아, GitHub로 새어 나가지 않게 합니다.

### 4. 말로 부르기

<!-- IMAGE: feature-voice | 음성 버튼이 켜진 웹 헤더, "헤이 지그 대기" 상태, 말한 내용이 입력창에 채워지는 모습. 짧은 GIF도 됩니다. | 1200x750 PNG 또는 GIF -->

- "헤이 지그"라고 부르고 말합니다. 말한 내용이 입력창에 채워지고 몇 초 뒤 보내집니다. 박수를 두 번 치면 호출어 대기를 켜고 끕니다.
- 음성 답변을 켜면 답을 소리로 듣습니다. 폰에서는 마이크 버튼을 누르고 말합니다.
- 음성 인식과 음성 합성은 맥에서 로컬 모델(Whisper large-v3-turbo, Qwen3-TTS, MLX)로 돕니다. 음성은 맥 웹 화면의 버튼 하나로 설치하기 전까지 꺼져 있습니다(약 8GB).

## 작동 방식

![zigmini 작동 방식: 맥 안에서 launchd가 게이트웨이와 브리지를 띄웁니다. 브라우저와 Android 앱은 게이트웨이에, 게이트웨이는 브리지와 엔진에, 엔진은 맥 밖의 모델 제공사에 연결합니다](docs/images/architecture.svg)

- **게이트웨이**는 맥의 http://127.0.0.1:8700 에서 웹 화면을 제공하고, 앱 포트(기본 8701)로 폰의 접속을 받습니다. 집 Wi-Fi만을 쓰면 폰은 암호화 포트(기본 8702)를 씁니다.
- **브리지**는 엔진을 띄우고 게이트웨이에 연결합니다. 지그와의 main 대화와 각 작업은 서로 다른 엔진 세션으로 돕니다.
- **엔진**은 omo-ai(oh-my-openagent)입니다. zigmini는 엔진 원본에서 몇 가지를 고쳐 직접 묶습니다. `zigmini setup`이 그 엔진을 내려받아 확인하고 맥에 설치합니다.
- macOS 로그인 때 launchd가 게이트웨이와 브리지를 띄웁니다.

## 요구 사항

- Apple Silicon(M칩) 맥과 macOS, 또는 윈도우 10 22H2나 윈도우 11이 깔린 x64 PC(윈도우 11에서는 아직 해 보지 않았습니다). Intel 맥, ARM PC, Linux는 지원하지 않습니다.
- [Bun](https://bun.sh) 1.4.0 이상. Node.js와 npm은 필요하지 않습니다.
- 윈도우에서는 [Git for Windows](https://git-scm.com/download/win)도 필요합니다.
- 에이전트가 쓸 모델 계정(예: Claude, ChatGPT 구독).
- (선택) 앱을 쓸 Android 폰.

## 설치

> **설치 전에 읽으세요:** 게이트웨이는 에이전트를 권한 프리셋 `full-access`로 실행합니다. 에이전트는 도구를 쓸 때마다 승인을 받지 않습니다. 셸 명령은 샌드박스 없이 이 macOS 또는 윈도우 사용자 계정의 권한으로 실행됩니다. 등록한 폰 앱이 보낸 요청도 같은 권한으로 실행됩니다. `zigmini setup`은 권한 안내문 전체를 보여 주고, 동의한 뒤에만 설치합니다. 먼저 [권한 안내](docs/setup.ko.md#권한-안내)를 읽으세요.

설치 단계는 설치 안내서에 있습니다. 모든 단계를 순서대로 적었으므로 사람이나 Claude Code 같은 AI 에이전트가 그대로 따라 할 수 있습니다.

- 맥: **[docs/setup.ko.md](docs/setup.ko.md)**([English](docs/setup.md))
- 윈도우: **[docs/setup-windows.ko.md](docs/setup-windows.ko.md)**([English](docs/setup-windows.md))

맥의 Claude Code에게 설치 준비를 맡기려면 아래 요청을 붙여 넣습니다.

```text
이 맥에 zigmini(npm 패키지 "zigmini")를 설치해 주세요. 이 설치 안내서를 단계대로 따르세요: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.ko.md
`zigmini setup`은 직접 실행하지 마세요. 권한 동의는 제가 직접 해야 합니다. 패키지를 설치하면 제가 터미널에서 `zigmini setup`을 실행하도록 안내해 주세요.
```

윈도우 PC에서는 쓰고 있는 AI에게 아래 요청을 붙여 넣습니다. 명령을 실행하지 못하는 채팅 AI도 됩니다.

```text
이 윈도우 PC에 zigmini(npm 패키지 "zigmini", AI 에이전트 게이트웨이)를 설치해 주세요. 이 설치 안내서를 단계대로 따르세요: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.ko.md
이 PC에서 명령을 실행할 수 없으면 명령을 한 번에 하나씩 알려 주세요. 제가 Windows PowerShell에 붙여 넣고 결과를 보내겠습니다.
`zigmini setup`은 직접 실행하지 마세요. 권한 동의는 제가 직접 해야 합니다. 그 앞의 단계를 모두 마치면, 제가 새 PowerShell 창을 열어 `zigmini setup`을 실행하도록 안내해 주세요.
```

## 문서

- [설치 안내서](docs/setup.ko.md)([English](docs/setup.md)): 설치, 폰, 음성, 보안검사, 업데이트, 명령, 문제 해결, 제거.
- [윈도우 설치 안내서](docs/setup-windows.ko.md)([English](docs/setup-windows.md)): 윈도우 PC에 설치, 폰, 업데이트, 문제 해결, 제거.
- 사용자 매뉴얼([한국어](docs/manual.ko.md), [English](docs/manual.md)): 웹과 앱의 모든 화면을 설명합니다. 웹 설정 창 위쪽의 "매뉴얼" 버튼과, 앱 헤더의 상태 태그를 짧게 눌러 여는 연결 화면의 "매뉴얼" 버튼으로도 봅니다.
- [보안검사](docs/security-check.md): 보안검사가 찾는 값의 종류.
- [운영 안내서](docs/operator.ko.md)([English](docs/operator.md)): 이 저장소의 운영자와 개발자를 위한 배포, 브리지, 브랜치·릴리스 규칙, 시험.
- [Android 앱](android/README.ko.md)([English](android/README.md)): 앱 기능과 빌드 방법.
- [CHANGELOG.md](CHANGELOG.md)와 [릴리스 노트](docs/releases/): 버전별 변경 내용.

## 프로젝트 상태

이 프로젝트는 베타입니다. 버전 번호는 `-beta`로 끝납니다.

## 기여

- 버그 신고와 개선 제안은 [GitHub Issues](https://github.com/owen-ever/zigmini/issues)에 올립니다.
- 설치 문제를 신고할 때는 `zigmini doctor`의 출력을 붙입니다. 토큰, 홈 폴더 경로 같은 개인 값은 먼저 지웁니다.
- 코드를 바꾸려면 [운영 안내서](docs/operator.ko.md)의 브랜치, 시험, 릴리스 절차를 봅니다.

## 보안 문제 신고

보안 문제는 짧은 설명과 함께 [GitHub 이슈](https://github.com/owen-ever/zigmini/issues)로 신고합니다. 이슈는 공개되고, 이 저장소에는 비공개 신고 창구가 없습니다. 공격 방법의 세부 내용, 토큰 같은 비밀값은 빼고 씁니다.

## 라이선스

zigmini는 [Apache License 2.0](LICENSE)으로 배포합니다. 이 라이선스의 조건에 따라 상업적 용도를 포함해 쓰고, 고치고, 나눌 수 있습니다.

에이전트 엔진 omo-ai(oh-my-openagent)는 별도 라이선스인 Sustainable Use License 1.0을 따릅니다. 이 라이선스는 엔진을 무료로, 상업적이지 않은 용도로만 나눠 주도록 허용합니다. zigmini에는 엔진이 들어 있지 않습니다. `zigmini setup`이 엔진을 내려받고, 엔진 라이선스 동의를 묻습니다. 이 저장소의 엔진 수정(`host/omo-check/source/`와 `host/omo-check/patches/`)과 시험이 쓰는 엔진 원본 사본은 엔진 라이선스를 따릅니다. 해당 부분 전체 목록은 [NOTICE](NOTICE)에 있습니다.

엔진과 zigmini에 들어 있는 라이브러리의 라이선스는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 있습니다. 설치되는 엔진은 omo-ai의 수정본입니다.
