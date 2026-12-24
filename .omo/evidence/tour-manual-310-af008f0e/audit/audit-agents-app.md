# 매뉴얼 감사: 2.11, 2.13, 4장 (3.1.0-beta 코드 대조)

줄 번호는 `docs/manual.ko.md` / `docs/manual.md`. 표는 처음 쓰는 사람에게 중요한 순서. 경로의 `...`는 `android/app/src/main/kotlin/dev/zigmini/app`(ui) 또는 `android/core/src/main/kotlin/dev/zigmini/core`(strings).

| 매뉴얼 위치 (ko / en) | 매뉴얼이 말하는 것 | 실제 (파일:줄 근거) | 판정 | 고칠 문장 제안 (한국어 / English) |
| --- | --- | --- | --- | --- |
| 549 / 553 | 잠금 때 사이드바 묶음과 에이전트 창에는 "업데이트 예정"만 보인다 | 사이드바는 "에이전트 기능은 업데이트 뒤에 다시 열립니다." 한 줄, "업데이트 예정"은 창의 제목이고 아래에 설명이 있다. `web/app.js:6507`, `web/i18n/agents.js:150-151` | 틀림 | 사이드바에는 "에이전트 기능은 업데이트 뒤에 다시 열립니다."가, 에이전트 창에는 "업데이트 예정"과 안내가 보입니다. / The sidebar shows "Agents return in an update." The Agents dialog shows "Coming in an update" with a short note. |
| 588 / 591 | 투어가 **+ 에이전트**까지 안내한다 | 잠금 때 **+ 에이전트** 대상이 없어 그 단계는 건너뛰고, 에이전트 단계는 잠금 문구를 보인다. `web/tour.js:50`, `:265-268`, `:451-453`, `web/app.js:6453` | 틀림 | 이 버전에서는 + 에이전트 단계가 나오지 않고, 에이전트 단계에는 업데이트 뒤에 열린다는 안내가 나옵니다. / In this version the tour skips + Agent, and the Agents step says agents return in an update. |
| 622 / 626 | 2.13은 협업을 지금 쓸 수 있는 것처럼 설명한다 (2.11에만 기본 에이전트 요청 불가가 있다) | 새 협업 요청과 요청 파일 준비를 423으로 거절하고, 에이전트 대화 메시지도 거절한다. 잠금 전에 받은 요청은 끝까지 처리한다. `src/agent/lock.ts:32-34`, `src/agent/collaboration.ts:236`, `src/hub.ts:5047` | 빠짐 | **업데이트 예정:** 이 버전에서는 새 협업 요청을 보낼 수 없습니다. 이미 받은 요청은 끝까지 처리합니다. / **Coming in an update:** you can't start new collaboration requests in this version. Requests already accepted still finish. |
| 549, 604 / 553, 608 | 도구를 멈추려면 편집 화면에서 회수한다. 잠금 안내는 남은 카드와 회수 방법을 말하지 않는다 | 권한 API와 확인함 카드는 열려 있지만 웹 편집 화면은 잠겨 있다(웹 코드 검색상 회수 버튼은 편집 화면에만 있다). 앱의 허용한 카드에는 **권한 관리** > **권한 회수**가 있다. `src/main.ts:969-970`, `web/app.js:6692-6695`, `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:2329`, `:2430`, `:2456` | 빠짐 | 업데이트 전에는 웹 편집 화면에서 회수할 수 없습니다. 앱에 남은 허용 카드의 "권한 관리"에서 회수합니다. / Until the update you can't revoke in the web editor. Use Manage access on an allowed card in the app. |
| 679 / 683 | 4장에는 채팅 화면 조작 설명이 거의 없다 | 헤더 모델 선택(안에 **새 세션**), 쪽지, 📎 사진, **전송**, **중단**, **울트라 전송**·**스웜 전송**(길게 누르면 설명). `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:973-975`, `:1144-1150`, `:2642-2672`, `.../ui/SendModes.kt:280-305` | 빠짐 | 채팅에서는 위의 모델 이름으로 모델을 바꾸거나 새 세션을 열고, 쪽지·📎·전송·중단을 씁니다. 울트라·스웜 전송 버튼을 길게 누르면 설명이 보입니다. / In chat, tap the model name to switch models or start a new session. Use Memo, 📎, Send and Stop. Long press Ultra send or Swarm send to see what it does. |
| 758 / 762 | 마이크 버튼을 누르고 말한다 | 마이크 아이콘이 아니라 **눌러서 말하기**라고 쓴 넓은 버튼. 녹음 중에는 **녹음 중 · 눌러서 보내기**. `.../ui/Screens.kt:2664-2671`, `android/core/src/main/kotlin/dev/zigmini/core/strings/ScreensStrings.kt:410-412` | 틀림 | "눌러서 말하기"를 누르고 말한 뒤 다시 눌러 보냅니다. / Tap "Tap to talk", speak, and tap again to send. |
| 688 / 692 | 연결 화면에는 앱 버전, 게이트웨이 버전, 매뉴얼 버튼이 있다 | 음성 상태, 알림 수준, **모델 계정**, **보안과 검증** 설정, **보안 허용 값**, **닫기**도 있다. `.../ui/Screens.kt:573-594` | 빠짐 | 이 화면에는 버전, 음성 상태, 알림 선택, 매뉴얼, 모델 계정, 보안과 검증, 보안 허용 값이 있습니다. / This screen also has voice status, notification choices, Model accounts, Security and verification, and Security allowed values. |
| 707 / 711 | 확인함은 질문과 도구 카드를 설명한다 | **보안검사 결과** 카드도 맨 위에 나오고 **보내고 기억하기**, **이번 전송 취소**가 있다. `.../ui/Screens.kt:1759-1760`, `.../strings/SecurityHoldsStrings.kt:5`, `:25-26` | 빠짐 | 보안검사에 걸린 전송은 "보안검사 결과" 카드로 나옵니다. "보내고 기억하기"나 "이번 전송 취소"를 고릅니다. / A held send appears as a "Security check result" card. Choose "Send and remember" or "Cancel this send". |
| 687-707 / 691-711, 768 | (영어판) 앱 라벨을 "선택", "삭제 확인", "QR로 등록", "매뉴얼" 등 한국어로 적는다 | 영어 화면 라벨은 Reconnecting to the gateway / Engine disconnected / Engine connected / Checking the work state, In use, Select, Delete, Confirm delete, Enroll with a QR code, Enroll, Manual. `.../strings/ScreensStrings.kt:35-38`, `:45`, `:51`, `:61-64` | 틀림 | 영어판은 영어 라벨만 씁니다(4.1, 4.2, 4.9). / Use the English labels listed here. |
| 707-729 / 711-733 | (영어판) "확인 필요", "필수", "원문 보기", "ID 복사" 등 한국어 라벨, 상태 이름 running, unresponsive, completed | Need a check, Delivering, Required, Delete, Cancel the question and delete, Show the original, In progress, Not responding, Done, Waiting for sub-works, Copy ID. `.../strings/ScreensStrings.kt:163`, `:187`, `:313`, `:389`, `.../strings/WorkStatusUiStrings.kt:5-15`, `:26`. | 틀림 | (ko 유지) / Use: Need a check, Delivering, Required, Show the original, Copy ID, In progress, Not responding, Done. |
| 733-758 / 737-762 | (영어판) "업데이트", "내려받기", "확인함 알림만", "복사했습니다", "인증 거부…", "취소" 등 | Update, Open the inbox, Download, Inbox notifications only, All reply notifications, Copied, authentication refused, enroll again, Cancel. `.../strings/ScreensStrings.kt:443-449`, `.../strings/NotificationSettingsStrings.kt`의 `notif.*`, `.../strings/AppStrings.kt:116`, `.../strings/NotifyRoutingStrings.kt:8`. | 틀림 | (ko 유지) / Use the English labels listed here, without the Korean text. |
| 774 / 778 | 계정 화면에 **다시 읽기**와 **닫기**가 있다 | 머리줄에는 **닫기**만 있다. **다시 읽기**는 읽기에 실패했을 때만 나온다. `.../ui/AccountsSettings.kt:475-479`, `:533-540` | 틀림 | 위에는 "닫기"가 있습니다. 계정을 읽지 못하면 "다시 읽기"가 나옵니다. / There is a Close button. Read again appears only if reading fails. |
| 776 / 780 | 폰에서 할 수 있는 일에 API 키 입력이 없고, 버튼 이름도 없다 | **로그인**/**계정 추가**/**다시 로그인**, 접힌 **다른 제공자 (N)** > **API 키** > **키 입력**/**키 바꾸기** > **키 저장**. `.../ui/AccountsSettings.kt:502-512`, `:566-576`, `:719-731`, `:787`, `:817` | 빠짐 | API 키는 "다른 제공자"를 펼쳐 "키 입력"을 누르고 저장합니다(Tailscale이나 https 연결). / For an API key, open Other providers, tap Enter key and Save key (Tailscale or https only). |
| 715 / 719 | 기존 도구 카드는 항목마다 허용/허용 안 함을 고른다 | 모두 고른 뒤 **선택 보내기**를 눌러야 적용된다(웹은 **선택한 대로 적용**). `.../ui/Screens.kt:2369-2382`, `.../strings/ScreensStrings.kt:306` | 빠짐 | 모든 항목을 고른 뒤 "선택 보내기"를 누릅니다. / Choose for every item, then tap Send choices. |
| 719 / 723 | 작업 상태 화면에 작업 칸만 설명한다 | 게이트웨이가 둘 이상이면 위에 목록이 나와 눌러서 전환한다. `.../ui/StatusGateways.kt:33`, `:51-71`, `.../ui/Screens.kt:776` | 빠짐 | 게이트웨이가 둘 이상이면 이 화면 위의 목록에서 눌러 바꿉니다. / With two or more gateways, tap one in the list at the top to switch. |
| 739 / 743 | 상태 태그를 누르면 "기존 설정창"이 열린다 | 열리는 것은 4.1의 게이트웨이 연결 화면. `.../ui/Screens.kt:402-404`, `:581` | 틀림 | 상태 태그를 짧게 눌러 게이트웨이 연결 화면을 엽니다. / Short press the status tag to open the gateway connection screen. |

## 맞음을 확인한 것
- 잠금: 에이전트 API 423, 에이전트 대화 열기·메시지 거절, main만 열림 (`src/agent/lock.ts:28-43`, `web/agent-lock.js:21-24`). 2.11의 "만들기·열기·편집·메시지 불가"는 맞습니다.
- Android 앱에는 자체 투어·코치마크·온보딩 안내가 없습니다 (`android/app/src/main`, `android/core/src/main` 검색).
- 앱 매뉴얼은 내장이 아니라 게이트웨이의 `GET /api/manual`에서 받습니다. 화면에 언어 전환과 **닫기**가 있습니다 (`.../core/Gateway.kt:148-150`, `.../ui/Manual.kt:29-47`).
- 앱에 **울트라 전송**(위)·**스웜 전송**(아래) 버튼이 있습니다. 게이트웨이가 지원하고 대화에 해당 스킬이 있을 때만 나옵니다 (`.../ui/SendModes.kt:297-304`, `.../core/SendMode.kt:43-55`). 2.2의 ko 87줄 설명과 맞습니다.
- 앱 모델 계정 순서: 폰에서 로그인되는 카드(Claude, ChatGPT가 앞) → **다른 제공자 (N)** → **API 키** → **다른 로그인 방식** (`src/accounts/service.ts:141-148`, `src/accounts/engine-methods.ts:9`, `.../ui/AccountsSettings.kt:497-512`, `:719-734`). Claude는 코드, ChatGPT는 마지막 주소 붙여 넣기 (`.../strings/AccountsStrings.kt:61-70`). 채팅 머리줄에 로그인 안내 없음.
- 도구 7종 이름, **도구 사용 허가** 카드 버튼, **권한 관리**·**권한 회수**, 웹 전용 안내 문구 (`.../strings/ScreensStrings.kt:215-221`, `:281-287`).
- 협업 카드 제목·상태 라벨 (`web/i18n/agents.js:234-239`). 앱의 협업 시스템 줄 문구 (`src/hub.ts:479-483`).
- 앱은 main 대화만 씁니다 (`.../core/SendMode.kt:40-41` 주석). 4.6 알림 선택 2개와 매뉴얼 버튼 위 배치, 4.7 참조 4개.
- 2.11, 2.13, 4장의 한국어·영어 문단 내용 차이는 찾지 못했습니다(영어판의 한국어 라벨은 위 표).

## 확인하지 못한 것
- 화면 실행 확인: 브라우저·앱 실행이 범위 밖이라 코드로만 판정했습니다.
- 2.11·2.13의 "기능이 열렸을 때" 세부 동작(편집기, 파일, 권한 상태, 협업 재요청·파일 검토 등): 이 버전에서 잠겨 있어 한영 대조와 일부 라벨만 봤습니다.
- 4.4 고장 카드, 4.6 알림 전달 동작, 4.10 등록 취소 뒤 동작: 게이트웨이·서비스 코드까지 추적하지 않았습니다.
- 4.1의 게이트웨이 접속 실패 화면: 내용을 읽지 않았습니다.
