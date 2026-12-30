[English](README.md) | 한국어

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/hero-dark.svg">
    <img src="docs/images/hero-light.svg" alt="우주에 있는 zigmini 로고. 별이 모여 지그가 됩니다. 지그는 머리 위에 노란 번개가 뜬 작은 연보라 캐릭터이고, 이름의 첫 번째 i입니다." width="100%">
  </picture>
</p>

# zigmini: 내 컴퓨터에서 일하는 AI 에이전트

**사람에게 말하듯 지그에게 부탁하세요. 지그가 일을 하고, 내가 정해야 하는 것만 물어봅니다.**

zigmini는 내 맥이나 윈도우 PC에서 도는 개인 AI 에이전트입니다. 그 컴퓨터의 파일과 프로그램으로 일합니다. 대화는 브라우저나 Android 앱에서 합니다. AI는 이미 쓰고 있는 구독(예: Claude, ChatGPT)을 그대로 씁니다.

**[시작하기](#시작하기)** · [할 수 있는 일](#할-수-있는-일) · [사용자 매뉴얼](docs/manual.ko.md)

## 이렇게 씁니다

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/flow-dark.ko.svg">
    <img src="docs/images/flow-light.ko.svg" alt="세 단계 그림. 1: 부산 여행 계획과 옛날 사진 정리를 지그에게 부탁합니다. 2: 지그가 기차 시간, 묵을 곳, 사진 정리를 맡은 작은 미니 셋에게 번개를 던져 줍니다. 3: 어느 호텔을 적어 둘지 카드가 묻고, 하나를 고릅니다." width="100%">
  </picture>
</p>

1. **말로 부탁합니다.** 대화에서 지그에게 평소 말투로 씁니다.
2. **지그가 나눠 맡깁니다.** 오래 걸리는 일은 따로 도는 작업이 됩니다. 여러 작업이 함께 돌고, 한 화면에서 진행을 봅니다. 그림에서는 작업이 미니입니다. 지그가 번개를 던져 주면 미니가 깨어납니다.
3. **정할 것만 답합니다.** 내가 정해야 하는 것은 카드로 옵니다. 틈날 때 컴퓨터나 폰에서 답하면 됩니다.

> 내 기준을 한 번 정해 두면 동시에 도는 여러 작업이 모두 그 기준을 받아서 일하고, 내가 정해야 하는 것만 카드로 물어보기 때문에, 나는 방향을 정하는 데만 시간을 쓰면 됩니다.

## 시작하기

### 준비물

| 준비할 것 | 내용 |
| --- | --- |
| **컴퓨터** | Apple Silicon(M칩) 맥, 또는 윈도우 10 22H2나 윈도우 11이 깔린 x64 PC |
| **AI 계정** | 예: Claude, ChatGPT 구독. 설치하는 동안 로그인합니다 |
| **폰** (선택) | 앱을 쓸 Android 폰 |

Intel 맥, ARM PC, Linux는 지원하지 않습니다. 윈도우 11에서는 아직 해 보지 않았습니다. 윈도우에서는 음성, 파일 첨부, 스크립트 예약이 아직 되지 않습니다.

### AI에게 설치를 맡기기

설치 방법을 몰라도 됩니다. 내 컴퓨터에 맞는 글을 복사해서 AI에게 주세요. AI가 설치 안내서를 단계대로 따라 합니다. 마지막 단계는 직접 합니다. 동의를 받는 단계이기 때문입니다.

> **설치 전에 읽으세요.** 지그와 작업은 이 컴퓨터에서 내 계정으로 할 수 있는 일을 모두 할 수 있습니다. 내 파일을 읽고, 고치고, 지울 수 있고, 명령도 실행합니다. 일할 때마다 허락을 묻지 않습니다. 정해 둔 자리에 가두어 두는 장치도 없습니다. 등록한 폰에서 보낸 부탁도 똑같이 실행합니다. 설치 화면은 이 내용을 모두 보여 주고, 동의한 뒤에만 설치합니다. 정확한 내용은 [권한 안내](docs/setup.ko.md#권한-안내)에 있습니다(권한 프리셋 `full-access`, 샌드박스 없음).

**맥**에서는 그 맥의 Claude Code에 아래 글을 붙여 넣습니다.

```text
이 맥에 zigmini(npm 패키지 "zigmini")를 설치해 주세요.
이 설치 안내서를 단계대로 따르세요:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.ko.md
`zigmini setup`은 직접 실행하지 마세요. 권한 동의는 제가 직접 해야 합니다.
패키지를 설치하면 제가 터미널에서 `zigmini setup`을 실행하도록 안내해 주세요.
```

**윈도우 PC**에서는 쓰고 있는 AI에게 아래 글을 붙여 넣습니다. 명령을 실행하지 못하는 채팅 AI도 됩니다.

```text
이 윈도우 PC에 zigmini(npm 패키지 "zigmini", AI 에이전트 게이트웨이)를 설치해 주세요.
이 설치 안내서를 단계대로 따르세요:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.ko.md
이 PC에서 명령을 실행할 수 없으면 명령을 한 번에 하나씩 알려 주세요.
제가 Windows PowerShell에 붙여 넣고 결과를 보내겠습니다.
`zigmini setup`은 직접 실행하지 마세요. 권한 동의는 제가 직접 해야 합니다.
그 앞의 단계를 모두 마치면, 제가 새 PowerShell 창을 열어
`zigmini setup`을 실행하도록 안내해 주세요.
```

AI가 안내하면 `zigmini setup`을 실행합니다. 브라우저에 설치 화면이 열립니다. 이 화면에서 동의할 내용을 읽고, 엔진을 설치하고, AI 계정에 로그인합니다. 끝나면 **대화 시작**을 누릅니다.

### 직접 설치하기

설치 안내서에 모든 단계가 순서대로 있습니다.

- 맥: **[docs/setup.ko.md](docs/setup.ko.md)**([English](docs/setup.md))
- 윈도우: **[docs/setup-windows.ko.md](docs/setup-windows.ko.md)**([English](docs/setup-windows.md))

zigmini에는 [Bun](https://bun.sh) 1.4.0 이상이 필요하고, 윈도우에서는 [Git for Windows](https://git-scm.com/download/win)도 필요합니다. 설치 안내서가 둘 다 설치하는 방법을 알려 줍니다. Node.js, npm, Docker는 필요하지 않습니다.

## 할 수 있는 일

### 긴 일 맡기기

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-work-dark.ko.webp">
    <img src="docs/images/screen-work-light.ko.webp" alt="브라우저의 작업 현황 화면. 가운데에 별로 모인 지그가 있고, 둘레의 칸마다 미니와 작업의 제목, 상태, 모델이 있습니다." width="100%">
  </picture>
</p>

- 작업마다 **작업 현황** 화면에 칸이 생깁니다. 칸에는 제목, 상태, 쓰는 AI 모델이 보입니다.
- 칸을 누르면 그 작업의 대화가 열립니다. [작업에 직접 말할 수도 있습니다](docs/manual.ko.md#작업과-직접-대화하기).
- 작업이 고장 나면 "고장 작업 조치" 카드가 옵니다. **취소**, **새 지시 보내기**, **계속 기다리기** 가운데 하나를 고릅니다.

### 한곳에서 답하기

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-inbox-dark.ko.webp">
    <img src="docs/images/screen-inbox-light.ko.webp" alt="브라우저의 확인함. '부산에서 묵을 곳 찾기' 작업의 질문 카드가 어느 호텔을 적어 둘지 묻습니다. 고를 수 있는 답 두 가지와, 직접 쓰는 칸, 덧붙일 말을 쓰는 칸이 있습니다." width="100%">
  </picture>
</p>

- 질문은 대화와 **확인함**에 카드로 나오고, 폰에 알림이 갑니다. 어느 쪽에서 답해도 됩니다.
- 답은 물어본 작업에 전해집니다.

### 폰에서 이어서 쓰기

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-phone-dark.ko.webp">
    <img src="docs/images/screen-phone-light.ko.webp" alt="Android 앱 화면 세 장: 여행을 이야기하는 지그와의 대화, 확인함의 질문 카드, 지그와 작업 셋이 있는 작업 화면." width="100%">
  </picture>
</p>

- Android 앱에도 대화, 확인함, 작업 현황이 있습니다.
- 컴퓨터의 설정 화면에서 QR 하나를 찍어 앱을 받고, 다른 QR을 찍어 폰을 등록합니다.
- 집에서는 같은 Wi-Fi로 접속합니다. 밖에서도 쓰려면 Tailscale이나 자기 도메인(https)을 씁니다.
- **집 Wi-Fi만**을 고르면 연결을 암호화하고, 폰은 내 컴퓨터가 맞는지 확인합니다. 새 폰은 컴퓨터에서 허용해야 연결됩니다. 이때 앱은 GitHub에서 내려받습니다.
- 앱 하나에 컴퓨터 여러 대를 등록하고 모든 알림을 받을 수 있습니다. 알림은 진동만 씁니다.

### 개인 정보 지키기

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-security-dark.ko.webp">
    <img src="docs/images/screen-security-light.ko.webp" alt="확인함의 보안검사 카드. 지어낸 비밀번호와 이메일 주소가 든 메시지를 멈추고, 보낼지 묻습니다." width="100%">
  </picture>
</p>

- 보내려는 글에 비밀번호, 이메일 주소, 전화번호 같은 값이 있으면, AI에게 보내기 전에 멈추고 묻습니다.
- 보내지 않으면 그 값은 AI에게 가지 않고, 대화 기록에도 남지 않습니다. 이 검사는 내 컴퓨터 안에서만 합니다.
- 지그와 작업이 코드를 저장소에 올릴 때도, 비밀로 보이는 값을 찾으면 멈추고 묻습니다.

### 그 밖에

- **정해 둔 시각에 시작하기.** [예약 실행](docs/manual.ko.md#예약-실행)은 작업을 한 번만, 매일, 또는 고른 요일에 시작합니다.
- **파일 붙이기.** `@`를 입력하면 맥의 HTML, Markdown, 텍스트, PDF 파일을 첨부합니다. [이 Mac의 파일](docs/manual.ko.md#이-mac의-파일)을 보세요.
- **"헤이 지그"라고 부르기.** 맥에서는 글 대신 말로 시키고, 답을 소리로 들을 수 있습니다. 박수를 두 번 치면 "헤이 지그"를 듣기 시작하고, 다시 두 번 치면 멈춥니다. 앱에서는 **눌러서 말하기**를 누릅니다. 목소리를 글로, 글을 목소리로 바꾸는 일은 그 맥 안에서 합니다. 음성은 웹 화면의 버튼 하나로 따로 설치합니다(약 8GB).
- **컴퓨터를 함께 쓰기.** 컴퓨터를 많이 쓰는 일이 한꺼번에 돌지 않고 차례를 기다리게 할 수 있습니다.

## 지그의 모습으로 상태 알기

번개를 보면 지금 상태를 압니다. 작업 현황 화면의 지그는 이런 모습을 합니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/states-dark.ko.svg">
    <img src="docs/images/states-light.ko.svg" alt="지그의 여덟 가지 모습. 쉬는 중: 번개가 머리에 내려앉고 눈을 감습니다. 대기 중: 번개가 머리 위에 떠 있습니다. 진행 중: 번개가 지그재그로 뜁니다. 하위 작업 대기: 미니 둘이 번개를 가지고 있습니다. 입력 대기: 지그가 뒤집혀 느낌표가 되고 번개가 점이 됩니다. 완료: 웃는 눈입니다. 고장: 번개가 둘로 부러집니다. 연결 끊김: 지그의 색이 빠지고 번개가 바닥에 떨어집니다." width="100%">
  </picture>
</p>

## 작동 방식

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/works-dark.ko.svg">
    <img src="docs/images/works-light.ko.svg" alt="zigmini의 구성. 브라우저와 Android 앱은 내 컴퓨터의 게이트웨이에 접속합니다. 게이트웨이는 브리지에, 브리지는 엔진에 이어지고, 지그와 작업은 엔진 안에서 일합니다. 엔진은 컴퓨터 밖의 AI 회사에 접속합니다." width="100%">
  </picture>
</p>

- **게이트웨이**는 컴퓨터의 http://127.0.0.1:8700 에서 웹 화면을 제공하고, 앱 포트(기본 8701)로 폰의 접속을 받습니다. 집 Wi-Fi만 쓰면 폰은 암호화 포트(기본 8702)를 씁니다.
- **브리지**는 엔진을 띄우고 게이트웨이에 연결합니다.
- **엔진**은 omo-ai(oh-my-openagent)의 원본에서 몇 가지를 고친 것입니다. `zigmini setup`이 완성된 엔진을 내려받아 확인하고 설치합니다. 지그와의 대화와 각 작업은 서로 다른 엔진 세션으로 돕니다.
- macOS나 윈도우에 로그인하면 zigmini가 저절로 시작합니다. 맥에서는 launchd가 게이트웨이와 브리지를 띄웁니다.
- **내 데이터:** 대화와 작업 기록은 내 컴퓨터에 있습니다. 답을 만들 때는 엔진이 대화 내용을 내가 로그인한 AI 회사로 보냅니다. 중간에 이 프로젝트가 운영하는 서버는 없습니다.

## 개발자라면

- **보안검사가 찾는 값.** 비밀키, 토큰·API 키, 비밀번호, 쿠키, 홈 폴더 경로, 내부 주소·호스트 이름, 이메일 주소, 전화번호, 기기 식별값입니다. 게이트웨이는 메시지를 엔진에 넘기기 전에 메모리 안에서 검사합니다. 네트워크와 디스크는 쓰지 않습니다. 보내지 않은 값은 엔진, 엔진의 세션 파일, 대화 기록, 로그에 들어가지 않습니다.
- **Git 보안검사 가드.** [이 가드](docs/manual.ko.md#git-보안검사-가드)는 지그와 작업이 실행하는 모든 `git commit`과 `git push`를 검사합니다. 값이 나오면 git을 멈추고 확인함에 카드를 올립니다.
- **저장소 검사.** `zigmini scan`은 저장소에서 비밀값처럼 보이는 값과 보안 기준의 용어를 찾습니다.
- **헤비슬롯.** 에이전트는 전체 시험, 빌드 같은 무거운 명령을 `zigmini heavy`로 돌립니다. 설정에서 [헤비슬롯 자동 조절](docs/manual.ko.md#헤비슬롯)을 켜면 이 명령들이 차례를 기다립니다. 동시에 돌 수는 게이트웨이가 CPU, 메모리, 디스크를 보고 정합니다. 새 설치에서는 꺼져 있습니다.
- **예약 실행의 스크립트.** 맥에서는 스크립트가 작업의 지시를 쓸 수 있습니다. 스크립트가 아무것도 출력하지 않으면 작업을 시작하지 않습니다.
- **음성 모델.** Whisper large-v3-turbo와 Qwen3-TTS를 MLX로 돌립니다.

## 안내서와 문서

| 문서 | 내용 |
| --- | --- |
| 설치 안내서: [맥](docs/setup.ko.md)([English](docs/setup.md)), [윈도우](docs/setup-windows.ko.md)([English](docs/setup-windows.md)) | 설치, 폰, 업데이트, 문제 해결, 제거. 맥 안내서에는 음성, 보안검사, 명령도 있습니다 |
| [사용자 매뉴얼](docs/manual.ko.md)([English](docs/manual.md)) | 웹과 앱의 모든 화면. 웹 설정과 앱의 **매뉴얼** 버튼으로도 봅니다 |
| [보안검사](docs/security-check.md) | 보안검사가 찾는 값의 종류 |
| [Android 앱](android/README.ko.md)([English](android/README.md)) | 앱의 기능과 빌드 방법 |
| [운영 안내서](docs/operator.ko.md)([English](docs/operator.md)) | 이 저장소의 운영자와 개발자를 위한 글: 배포, 브리지, 브랜치·릴리스 규칙, 시험 |
| [CHANGELOG.md](CHANGELOG.md)와 [릴리스 노트](docs/releases/) | 버전별 변경 내용 |

## 프로젝트 상태

zigmini는 베타입니다. 버전 번호는 `-beta`로 끝납니다.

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
