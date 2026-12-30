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
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/images/flow-dark.ko.svg">
    <img src="docs/images/flow-light.ko.svg" alt="1: 부산 여행 계획과 사진 정리를 지그에게 말로 부탁합니다. 2: 지그가 작은 미니 셋에게 일을 나눠 맡깁니다. 3: 어느 호텔을 적어 둘지 카드가 묻고, 내가 고릅니다." width="100%">
  </picture>
</p>

## 시작하기

- **컴퓨터:** Apple Silicon(M칩) 맥, 또는 윈도우 10 22H2나 윈도우 11이 깔린 x64 PC
- **AI 계정:** Claude나 ChatGPT 같은 구독
- **폰(선택):** Android

> **설치 전에 읽으세요.** 지그는 이 컴퓨터에서 내 계정으로 할 수 있는 일을 모두 할 수 있습니다. 내 파일을 고치거나 지울 수도 있습니다. 일할 때마다 허락을 묻지 않고, 가두어 두는 장치도 없습니다. 등록한 폰의 부탁도 똑같이 실행합니다. 동의한 뒤에만 설치합니다. [권한 안내](docs/setup.ko.md#권한-안내)

**맥:** 그 맥의 Claude Code에 붙여 넣습니다.

```text
이 맥에 zigmini(npm 패키지 "zigmini")를 설치해 주세요.
이 설치 안내서를 단계대로 따르세요:
https://raw.githubusercontent.com/owen-ever/zigmini/main/docs/setup.ko.md
`zigmini setup`은 직접 실행하지 마세요. 권한 동의는 제가 직접 해야 합니다.
패키지를 설치하면 제가 터미널에서 `zigmini setup`을 실행하도록 안내해 주세요.
```

**윈도우 PC:** 쓰고 있는 AI에게 붙여 넣습니다. 명령을 실행하지 못하는 채팅 AI도 됩니다.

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

직접 설치하려면 [맥 안내서](docs/setup.ko.md)나 [윈도우 안내서](docs/setup-windows.ko.md)를 따라 하세요.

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
