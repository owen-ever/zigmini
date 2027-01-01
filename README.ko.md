[English](README.md) | 한국어

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/hero-dark.svg">
    <img src="docs/images/hero-light.svg" alt="우주에서 별이 모여 zigmini 로고의 첫 번째 i, 지그가 됩니다." width="100%">
  </picture>
</p>

# zigmini: 내 컴퓨터에서 일하는 AI 에이전트

**사람에게 말하듯 지그에게 부탁하세요. 지그가 일을 하고, 내가 정해야 하는 것만 물어봅니다.**

zigmini는 내 맥이나 윈도우 PC의 파일과 프로그램으로 일합니다. 대화는 브라우저나 Android 앱에서 합니다. AI는 이미 쓰고 있는 구독(예: Claude, ChatGPT)을 그대로 씁니다.

> 내 기준을 한 번 정해 두면 동시에 도는 여러 작업이 모두 그 기준을 받아서 일하고, 내가 정해야 하는 것만 카드로 물어보기 때문에, 나는 방향을 정하는 데만 시간을 쓰면 됩니다.

## 이렇게 씁니다

<p align="center">
  <img src="docs/images/intro.gif" alt="21초로 보는 지그: 대화로 부산 여행 계획을 부탁하면, 지그가 미니 셋(기차, 호텔, 사진)에게 일을 나눠 맡깁니다. 폰에 어느 호텔인지 묻는 카드가 오고, 하나를 고르면 모두 끝납니다." width="100%">
</p>

## 시작하기

- **컴퓨터:** 윈도우 10(22H2)이나 윈도우 11이 깔린 인텔·AMD 프로세서 PC, 또는 애플 칩(M1 이상)이 있고 macOS가 13 이상인 맥. 빈 공간 3GB
- **AI 계정:** Claude나 ChatGPT 구독, 또는 API 키
- **폰(선택):** Android. [앱 설치하기](docs/phone-app.ko.md)에 나오는 창이 모두 있습니다

> **설치 전에 읽으세요.** 지그는 이 컴퓨터에서 내 계정으로 할 수 있는 일을 모두 할 수 있습니다. 내 파일을 고치거나 지울 수도 있습니다. 일할 때마다 허락을 묻지 않고, 가두어 두는 장치도 없습니다. 등록한 폰의 부탁도 똑같이 실행합니다. 동의한 뒤에만 켜집니다. [권한 안내](docs/setup.ko.md#권한-안내)

### 윈도우 PC

1. **[설치 파일 내려받기](https://github.com/owen-ever/zigmini/releases/download/setup/zigmini-setup.cmd)**를 누릅니다. 파일이 장치를 손상시킬 수 있다고 브라우저가 물으면 **유지**를 누릅니다.

   ![내려받은 파일을 두고 브라우저가 묻습니다. 누를 단추인 유지에 표시가 있습니다.](docs/images/setup-windows-download.ko.svg)

2. 파일을 열고 **실행**을 누릅니다. 파일에 유료 서명이 없어서 윈도우가 묻는 것입니다. **취소**가 미리 선택되어 있으니 Enter는 누르지 마세요.

   ![파일 열기 - 보안 경고 창. 누를 단추인 실행에 표시가 있고, 취소가 미리 선택되어 있습니다.](docs/images/setup-windows-warning.ko.svg)

3. 글자가 나오는 창이 열립니다. 브라우저가 열릴 때까지 기다렸다가 거기서 이어 갑니다.

윈도우 11에서는 아직 확인하지 않았습니다. 모든 단계는 [윈도우 안내서](docs/setup-windows.ko.md)에 있습니다.

### 맥

1. Command와 스페이스 바를 함께 누르고 `터미널`을 입력한 뒤 Return을 누릅니다.
2. 이 줄을 붙여 넣고 Return을 누릅니다.
   ```sh
   curl -fsSL https://raw.githubusercontent.com/owen-ever/zigmini/main/installer/mac/zigmini-setup.sh | bash
   ```

   붙여넣기를 막는 창이 나올 수 있습니다. 나오는 이유와 할 일은 [맥 안내서](docs/setup.ko.md#설치)에 있습니다.

3. 브라우저가 열릴 때까지 기다렸다가 거기서 이어 갑니다.

모든 단계는 [맥 안내서](docs/setup.ko.md)에 있습니다.

중간에 멈추면 파일을 다시 열거나 줄을 다시 붙여 넣으세요. 멈춘 곳부터 이어집니다.

### AI의 도움을 받아 설치하기

쓰고 있는 AI에게 붙여 넣습니다. 명령을 실행하지 못하는 채팅 AI도 됩니다.

```text
제 컴퓨터에 AI 에이전트 게이트웨이 zigmini를 설치하도록 도와주세요. 저는 개발자가 아닙니다.
제 컴퓨터에 맞는 안내서의 "AI가 지킬 규칙"을 따르세요.
윈도우: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup-windows.ko.md
맥: https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.ko.md
이 컴퓨터에서 명령을 실행할 수 있으면 거기 적힌 설치 명령을 직접 실행하세요.
실행할 수 없으면 무엇을 누를지 창 하나씩 알려 주세요.
윈도우에서는 저에게 PowerShell이나 다른 명령 창을 열라고 하지 마세요.
설치 화면의 권한 동의, 라이선스 동의, 로그인은 제가 합니다. 대신 하지 마세요.
```

## 할 수 있는 일

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/screen-dark.ko.webp">
    <img src="docs/images/screen-light.ko.webp" alt="왼쪽은 브라우저의 작업 현황 화면입니다. 별로 모인 지그 둘레에 작업 칸이 있습니다. 오른쪽은 폰의 확인함입니다. 카드가 어느 호텔을 적어 둘지 묻습니다." width="100%">
  </picture>
</p>

- **긴 일 맡기기:** 여러 작업이 함께 돕니다. 칸을 누르면 그 작업과 직접 이야기합니다.
- **카드로 답하기:** 정할 것이 생기면 폰에 알림이 옵니다. 컴퓨터나 폰에서 답합니다.
- **정해 둔 시각에 시작하기:** 한 번만, 매일, 또는 고른 요일에 작업을 시작합니다.
- **말과 파일로 시키기:** 맥에서는 "헤이 지그"라고 부르거나, `@`로 파일을 붙입니다.
- **개인 정보 지키기:** 대화 기록은 내 컴퓨터에 있고, 답을 만들 때만 AI 회사로 갑니다. 비밀번호 같은 값이 든 글은 보내기 전에 멈추고 묻습니다.

## 지그의 모습으로 상태 알기

작업 현황 화면에서 지그의 번개를 보면 지금 상태를 알 수 있습니다.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/states-dark.ko.svg">
    <img src="docs/images/states-light.ko.svg" alt="지그의 여덟 가지 모습. 쉬는 중: 번개가 머리에 내려앉고 눈을 감습니다. 대기 중: 번개가 머리 위에 떠 있습니다. 진행 중: 번개가 지그재그로 뜁니다. 하위 작업 대기: 미니 둘이 번개를 가지고 있습니다. 입력 대기: 지그가 뒤집혀 느낌표가 되고 번개가 점이 됩니다. 완료: 웃는 눈입니다. 고장: 번개가 둘로 부러집니다. 연결 끊김: 지그의 색이 빠지고 번개가 바닥에 떨어집니다." width="100%">
  </picture>
</p>

## 더 보기

[사용자 매뉴얼](docs/manual.ko.md) · [보안검사](docs/security-check.md) · [Android 앱](android/README.ko.md) · [운영 안내서](docs/operator.ko.md) · [문제 알리기와 기여](docs/operator.ko.md#문제-알리기와-기여) · [변경 기록](CHANGELOG.md)

zigmini의 라이선스는 [Apache License 2.0](LICENSE)입니다.<br>
에이전트 엔진 omo-ai는 라이선스가 따로 있고, 상업적이지 않은 용도로만 무료로 나눠 줄 수 있습니다([NOTICE](NOTICE)).
