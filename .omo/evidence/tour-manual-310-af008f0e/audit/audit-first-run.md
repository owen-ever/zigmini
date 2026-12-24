# 처음 설치한 사용자 기준 매뉴얼 감사 (3.1.0-beta)

대상: `docs/manual.ko.md`(ko), `docs/manual.md`(en). 코드 경로는 저장소 기준입니다. 정적 확인이며 실행하지 않았습니다.

## 차이 (중요한 순서)

| 매뉴얼 위치 (ko / en) | 매뉴얼이 말하는 것 | 실제 (파일:줄) | 판정 | 고칠 문장 제안 (한국어 / English) |
|---|---|---|---|---|
| 5-16, 835 / 5-16, 839 | 소개 다음이 바로 화면 설명입니다. 설치는 "`zigmini setup`: 설치합니다" 한 줄입니다. | `zigmini setup`은 브라우저 설치 화면을 열고, 이어 `/setup` 3단계를 거쳐 투어가 시작됩니다. `src/cli/setup.ts:319-357`, `web/onboarding.js:13-17`, `web/app.js:8710-8711` | 빠짐 | "처음 설치" 절을 넣고 아래 '실제 순서'를 씁니다. / Add a "First setup" section with the same steps. |
| 588 / 591 | 투어가 **에이전트**, **+ 에이전트**, 설정을 차례로 안내합니다. | 에이전트 기능이 잠겨 있습니다(`src/agent/lock.ts:12`). 에이전트 단계는 잠금 안내만 보여 줍니다(`web/app.js:6453`). **+ 에이전트** 대상이 없어 그 단계는 건너뜁니다(`web/tour.js:50,447-454`). | 틀림 | "이 버전에서는 + 에이전트 단계가 나오지 않습니다. 에이전트 단계는 업데이트 예정이라고 알려 줍니다." / "In this version the + Agent step is skipped, and the Agents step says agents return in an update." |
| 해당 문장 없음(33-45) / 26 | en: "Labels are shown in Korean on screen." | 화면은 영어 사전이 있고 HTML 기본 글도 영어입니다(`web/index.html:79-88`, `web/i18n/main.js:209,420`). 매뉴얼 ko 337 / en 341도 기본이 영어라고 씁니다. | 틀림 | (한국어 판은 변경 없음) / "Labels follow the screen language. The default is English." |
| 33-45, 60, 426-445, 693-705 / 33-45, 60, 430-449, 697-705 | en이 한국어 라벨만 씁니다(음성 켜짐, 전송, 새로 만들기, 등록된 기기, 등록 취소, 승인, 잠금 해제, 바꾸기, 선택, QR로 등록, 등록). | 영어 화면 라벨은 Voice on, Send, Make a new one, Registered devices, Revoke registration, Approve, Unlock, Change입니다(`web/i18n/voice.js:5`, `web/i18n/main.js:22,25,209,402,438-439`, `web/i18n/enroll.js:3`). 앱은 Select, Enroll with a QR code, Enroll입니다(`android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt:36-45`). | 한영 다름 | (한국어 판은 변경 없음) / Use the English labels, e.g. "click **Send**", "**Make a new one**", "tap **Enroll with a QR code**". |
| 701 / 705 | 게이트웨이 주소와 등록 토큰을 붙여 넣고 "등록"을 누릅니다. | 맥의 웹 화면은 QR과 안내만 보여 주고 토큰 글은 보여 주지 않습니다(`web/app.js:5359-5366`). 터미널도 토큰을 글로 쓰지 않습니다(`src/cli/pair.ts:7`). | 틀림 | "QR로 등록하세요. 토큰 붙여 넣기는 등록 QR에 담긴 `zigmini://enroll` 글을 이미 가진 경우에만 씁니다." / "Register with the QR code. Pasting works only if you already have the `zigmini://enroll` text from the QR." |
| 681-703 / 685-707 | 헤더와 상태 태그부터 설명합니다. 앱 설치와 첫 화면이 없습니다. | 등록 전 앱의 첫 화면 제목은 "이 기기를 등록해야 합니다"(Enroll this device)입니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:507`, `ScreensStrings.kt:33`). APK는 웹 설정 "앱 내려받기" QR로 받습니다(`web/index.html:222-227`). | 빠짐 | "웹 설정의 **앱 내려받기** QR로 앱을 설치합니다. 앱을 열면 **이 기기를 등록해야 합니다** 화면이 나옵니다." / "Install the app with the **Download the app** QR code. The app opens on **Enroll this device**." |
| 426-445 / 430-449 | 등록 QR, 그다음 외부 접속을 설명합니다. 먼저 골라야 한다는 말이 없습니다. | 접속 방식을 고르기 전에는 앱 포트를 설정하지 않습니다(`src/cli/setup.ts:404`). 화면은 "앱 포트가 꺼져 있습니다…"라고 알리고, 고르면 게이트웨이가 다시 시작합니다(`web/i18n/main.js:450,458`). | 빠짐 | "폰을 등록하기 전에 **외부 접속**을 먼저 고릅니다. 앱 포트가 꺼져 있었으면 게이트웨이가 몇 초 동안 다시 시작합니다." / "Choose **External access** first. If the app port was off, the gateway restarts for a few seconds." |
| 331-388, 588 / 335, 591 | 2.8 설정에 투어가 없습니다. 다시 보는 방법이 없습니다. | 설정에 "안내 투어"와 "안내 투어 다시 보기" 버튼이 있습니다(`web/index.html:168-171`, `web/i18n/main.js:552-554`). 투어는 `/setup`이 아닌 첫 일반 화면에서 브라우저마다 한 번 시작합니다(`web/app.js:8704-8711`). | 빠짐 | "처음 대화 화면을 열면 안내 투어가 시작합니다. 설정의 **안내 투어 다시 보기**로 다시 봅니다." / "The tour starts on your first chat screen. Replay it with **Show the tour again** in Settings." |
| 33-45 / 33-45 | 헤더 표에 **에이전트** 버튼이 없습니다. | 헤더에 에이전트 버튼이 있습니다(`web/index.html:87`). 지금은 잠금 안내를 보여 줍니다(`web/app.js:6449-6453`). | 빠짐 | "에이전트: 이 버전에서는 업데이트 예정 안내만 보입니다." / "Agents: in this version it only says agents return in an update." |
| 413-424 / 417-428 | 로그인을 건너뛸 때 일어나는 일이 없습니다. | `/setup` 1단계의 "지금은 건너뛰기"로 넘어갈 수 있고, 마지막 단계는 "아직 로그인한 모델 계정이 없어서 zigmini가 답하지 못합니다…"를 보여 줍니다(`web/onboarding.js:23-41`, `web/i18n/accounts.js:110,119-120`). | 빠짐 | "로그인을 건너뛸 수 있지만, 로그인하기 전에는 답하지 않습니다. 설정 > 모델 계정에서 로그인하세요." / "You can skip sign-in, but zigmini cannot answer until you sign in under Settings > Model accounts." |
| 331-528 / 335 이후 | 2.8 설정에 "메인 대화"의 "자동 계속(goal)" 스위치가 없습니다. | 설정에 있습니다(`web/index.html:288-295`, `web/i18n/main.js:522-523`). | 빠짐 | "**메인 대화**의 **자동 계속(goal)**을 켜면 main이 목표를 정해 입력 없이 이어서 일합니다." / "With **Automatic continuation (goal)** on, main can set a goal and keep working without your input." |

## 처음 설치한 사용자의 실제 순서

1. 터미널: `bun add -g zigmini`, `zigmini setup`(`docs/setup.ko.md:89-126`). 출력: "브라우저 설치 화면에서 설치를 마치세요: <주소>"(`src/cli/messages.ts:52`).
2. 설치 화면 "zigmini setup"(`web/onboarding-bootstrap/index.html:11`): "언어를 고르세요"/"Choose a language" → **English**, **한국어**(`app.js:7,28`, `index.html:17-18`).
3. "권한 안내"/"Permission notice": `동의` 입력 → **동의**/**Agree** (거절: **동의 안 함**/**Do not agree**)(`app.js:9-11,30-32`).
4. "엔진 라이선스"/"Engine license": **동의**/**Accept**(`app.js:12-14,33-35`).
5. "엔진 설치"/"Install the engine": **설치**/**Install**(`app.js:15-17,36-38`).
6. "게이트웨이 시작"/"Start the gateway": **시작**/**Start**(`app.js:19-21,40-42`).
7. `/setup` "zigmini 설정"/"Set up zigmini", "3단계 중 1단계": "모델 계정"/"Model accounts"에서 **로그인**/**Sign in** 또는 **API 키 입력**/**Enter API key** → **다음**/**Next**(`web/i18n/accounts.js:9,21,27,106-109`).
   - 건너뛰면: **지금은 건너뛰기**/**Skip for now** → 폰 단계 → 마지막에 "아직 로그인한 모델 계정이 없어서 zigmini가 답하지 못합니다. 설정 > 모델 계정에서 로그인하세요."/"No model account is signed in yet, so zigmini cannot answer. Sign in to one in Settings > Model accounts."(`accounts.js:110,119-120`).
8. 2단계(선택): "외부 접속"/"External access"(**바꾸기**/**Change**), "기기 등록"/"Device enrollment", "앱 내려받기"/"Download the app" → **다음**/**Next**, **이전**/**Back**(`web/onboarding.js:15,84`, `web/index.html:202-227`).
9. 3단계 "완료"/"Done": **대화 시작**/**Start chatting**(`accounts.js:111,117`).
10. 대화 화면에서 투어 시작: **다음**/**Next**, **건너뛰기**/**Skip**(`web/app.js:8711`, `web/i18n/tour.js:11-12,34-35`).
11. 입력창에 쓰고 **전송**/**Send** 또는 Enter → 첫 답(`web/i18n/main.js:209`).
12. 폰: **앱 내려받기** QR로 설치 → "이 기기를 등록해야 합니다"/"Enroll this device" → **QR로 등록**/**Enroll with a QR code**(`ScreensStrings.kt:33,38`) → 맥 웹의 요청 줄에서 30초 안에 번호를 확인하고 **승인**/**Approve**(`web/app.js:2895,2906`).

## 설치 화면과 투어의 말

설치 화면 수정안은 내지 않습니다.

- **틀린 문장:** "터미널에서 omo를 실행한 뒤 /login"(`web/i18n/accounts.js:24-25,101-102`). 설치는 전역 `omo`를 만들지 않습니다(`src/cli/setup.ts:30-31`). 매뉴얼 421은 설치 안내서의 고정 엔진 명령을 가리킵니다.
- **틀린 문장(앱):** "맥의 기기 등록 화면에 보이는 주소와 등록 토큰"(`ScreensStrings.kt:39-42`). 그 화면에 토큰이 없습니다.
- **순서 불일치:** 2단계 안내는 앱 설치 후 등록 QR을 찍으라고 하는데(`accounts.js:114-115`), 화면은 기기 등록 QR이 위, 앱 내려받기 QR이 아래입니다(`web/index.html:202,222`).
- **설정/설치:** 설치 흐름의 제목은 "zigmini 설정", 끝말은 "설정을 마쳤습니다"이고(`accounts.js:106,116`), 헤더 메뉴도 "설정"입니다. 앞 화면은 "설치"라고 합니다(`onboarding-bootstrap/app.js:36-38`).
- **번역 안 됨:** 설치 화면 제목 "zigmini setup"은 한국어에서도 영어입니다(`onboarding-bootstrap/index.html:11`).
- **개발자 말:** "launchd에 게이트웨이를 등록", "고정된 엔진"(`onboarding-bootstrap/app.js:37,41`), "엔진 에이전트 폴더"(`accounts.js:10`). "터미널과 같은 단어입니다"(`app.js:31`)는 터미널 질문을 본 적 없는 사용자에게 어색합니다.
- **설정 설명 불일치:** 투어는 "언어·업데이트·기기 등록"만 말하고(`web/i18n/tour.js:48`) 모델 계정이 빠졌습니다. 설정 버튼 도움말은 기기 등록만 말합니다(`web/i18n/main.js:108`).
- **투어 단계 수:** 설정은 "10단계"라고 하지만(`main.js:553`), 잠금 때문에 9단계만 보이고 번호가 하나 건너뜁니다(`tour.js:420,453`, `lock.ts:12`).
- **제품 이름:** "지그미니"(`web/i18n/enroll.js:14`, `ScreensStrings.kt:48`)와 "zigmini"(설치 화면)가 섞입니다.
- **QR 이름:** "폰 등록 QR"(`main.js:437`), "등록 QR"(`accounts.js:115`), "기기 등록 QR"(`AppStrings.kt:117`, 영어는 "device registration"으로 다른 곳의 "enrollment"와 다름).
- **계정 목록:** 웹 "기타 제공자"(`accounts.js:17`), 앱 "다른 제공자"(`AccountsStrings.kt:42`).
- **영어 터미널 안내:** 한국어 라벨 '설정', '앱 내려받기', '기기 등록'을 인용합니다(`src/cli/messages.ts:49`).
- **확인함, 대화 시작:** 설치 화면, 투어, 매뉴얼의 말이 같습니다.

## 맞음을 확인한 것

- ko 415 / en 419: `/setup` 첫 단계가 모델 계정이고 Claude·ChatGPT가 먼저 나옵니다.
- ko 422, 424 / en 426, 428: 원격 주소 제한과 다시 로그인 안내 문구가 사전과 같습니다.
- ko 428-430 / en 432-434: 등록 QR 10분 1회, "새로 만들기", "등록된 기기" 라벨(한국어)이 같습니다.
- ko 433 / en 437: 30초 자동 거절, 확인 번호, "잠금 해제"가 있습니다.
- ko 441-443 / en 445-447: 외부 접속 세 방식이 있습니다.
- ko 588 / en 591의 첫 사용 투어 시작과 입력창 단계 설명은 코드와 맞습니다(위 잠금 단계 제외).
- ko 693-694, 701의 앱 "선택", "삭제", "등록" 라벨이 있습니다.

## 확인하지 못한 것

- 실제 화면과 순서: 실행을 금지한 작업이라 코드로만 확인했습니다. 증거 스크린샷은 Notion 단계가 있던 옛 4단계 화면이라 판정 근거로 쓰지 않았습니다.
- 로그인 없이 보낸 첫 메시지의 정확한 오류 문구: 엔진 응답에 달려 있습니다.
- 제공자 로그인 방식 이름(Browser login 등): 엔진이 만드는 글이라 이 저장소에서 확인하지 않았습니다.
- 한영 문단 대조: 처음 사용 구간(1, 2.1-2.2, 2.8 앞부분, 계정·등록·접속, 4.1-4.3, 5-6)만 대조했고 매뉴얼 전체는 아닙니다.
