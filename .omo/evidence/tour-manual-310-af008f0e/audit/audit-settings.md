# 감사: 설명서 2.8 설정 앞부분 (3.1.0-beta)

대상: `docs/manual.ko.md`, `docs/manual.md`의 2.8 시작부터 정리까지(모델 계정 제외). 코드는 이 체크아웃 기준입니다. 중요한 순서입니다.

| 매뉴얼 위치 (ko 줄 / en 줄) | 매뉴얼이 말하는 것 | 실제 (파일:줄 근거) | 판정 | 고칠 문장 제안 (한국어 / English) |
|---|---|---|---|---|
| 428 / 432 (기기 등록) | 폰 등록 QR이 보인다는 것만 말합니다. 무엇으로 찍는지, 앱을 먼저 깔아야 한다는 말이 없습니다. | 화면 안내는 "폰의 지그미니 앱에서 이 QR을 찍으세요."입니다. 설정 화면에서는 `기기 등록`이 `앱 내려받기`보다 위에 있습니다. `web/i18n/enroll.js:14`, `web/index.html:202`, `web/index.html:222` | 빠짐 | 순서는 "외부 접속" 방식 확인, "앱 내려받기" QR로 앱 설치, 앱에서 "기기 등록" QR 찍기, 맥에서 "승인"입니다. 등록 QR은 카메라가 아니라 지그미니 앱으로 찍습니다. / Order: check "External access", install the app with the "Download the app" QR, scan the "Device enrollment" QR in the app, then "Approve" on the Mac. Scan the enrollment QR with the Zigmini app, not the camera. |
| 435-445 / 439-449 | 방식을 고르고 "바꾸기"를 누른다고만 말합니다. | 앱 포트가 꺼져 있으면 방식을 골라야 켜지고 게이트웨이가 다시 시작합니다. 바꾸면 등록 QR을 다시 만듭니다. 지금 값은 "지금: {choice} · {url}"로 보입니다. `web/i18n/main.js:450`, `web/i18n/main.js:451`, `web/i18n/main.js:457`, `web/app.js:5612` | 빠짐 | 처음에 앱 연결이 꺼져 있으면 여기서 방식을 골라야 켜지며, 게이트웨이가 몇 초 동안 다시 시작합니다. 방식을 바꾸면 등록 QR이 새로 만들어집니다. / If the app port is off, choosing a method turns it on and the gateway restarts for a few seconds. Changing it remakes the enrollment QR. |
| 435-445 / 439-449 | 어디에서 바꿀 수 있는지 말하지 않습니다. | 바꾸기는 맥 자체의 웹 화면에서만 받습니다. `src/main.ts:1044`, `src/owner-guard.ts:17` | 빠짐 | 외부 접속 방식은 맥에서 연 웹 화면(http://127.0.0.1)에서만 바꿀 수 있습니다. / You can change external access only in the web page on the Mac itself (http://127.0.0.1). |
| 333, 391-449 / 337, 395-453 (보안 기준 386 / 390 포함) | 영어 판이 화면 버튼을 한국어 이름으로 적습니다(설정, 지금 확인, 변경 내용 보기, 업데이트, 확인함 열기, 새로 만들기, 등록된 기기, 등록 취소, 승인, 잠금 해제, 집 Wi-Fi만, 바꾸기). | 영어 화면의 이름은 Settings, Check now, See what changed, Update, Open the inbox, Make a new one, Registered devices, Revoke registration, Select again to revoke, Approve, Unlock, Home Wi-Fi only, Your own domain (https), Change입니다. `web/i18n/main.js:420`, `:427-431`, `:438-446`, `:22`, `:25`, `:402`, `web/i18n/enroll.js:3` | 틀림 | (한국어 판은 그대로) / Use the English labels: Settings, Check now, See what changed, Update, Open the inbox, Make a new one, Registered devices, Revoke registration, Select again to revoke, Approve, Unlock, Home Wi-Fi only, Your own domain (https), Change. |
| 403 / 407 | 작업 중이면 "게이트웨이가 바쁘다는 안내"가 보인다고만 합니다. | 안내는 "진행 중인 턴이 끊깁니다"이고 "그래도 업데이트" 버튼으로 진행할 수 있습니다. 끊김 없이 넘겨받는 버전이면 묻지 않습니다. `src/update/request.ts:17`, `:114`, `web/app.js:5507`, `web/i18n/main.js:435` | 틀림 | 일하는 중이면 "진행 중인 턴이 끊깁니다" 안내가 보일 수 있습니다. "그래도 업데이트"를 누르면 진행합니다. / While work is running you may see "Running turns will be cut off". Press "Update anyway" to go on. |
| 377, 384 / 381, 388 | "보내기를 선택하면", "전송·기억 선택"이라고 합니다. | 버튼은 "원본 전송하고 값 기억"과 "이번 전송 취소"입니다. `web/i18n/main.js:390`, `:391` | 틀림 | "원본 전송하고 값 기억"을 누르면 원래 메시지를 보내고 값을 기억합니다. 보내지 않으려면 "이번 전송 취소"를 누릅니다. / "Send the original and remember the values" sends your message and remembers the values. "Cancel this transfer" does not send it. |
| 388 (넣을 자리) / 392 | 설정의 알림 칸이 없습니다. 4.6(739-741)에만 설명이 있습니다. | 설정에 "알림" 칸이 있고 "확인함 알림만"(기본), "모든 답장 알림"을 고릅니다. `web/index.html:277-283`, `web/i18n/main.js:517-519` | 빠짐 | #### 알림: 폰 알림을 "확인함 알림만"(기본) 또는 "모든 답장 알림"으로 고릅니다. 연결된 모든 기기에 적용됩니다. / #### Notifications: choose "Inbox notifications only" (default) or "All reply notifications". It applies to every connected device. |
| 388 (넣을 자리) / 392 | "메인 대화" 칸 설명이 어디에도 없습니다. | "자동 계속(goal)" 스위치가 있고 기본은 켜짐입니다. `web/index.html:288-294`, `web/i18n/main.js:522-525`, `src/main-goal-setting.ts:6` | 빠짐 | #### 메인 대화: "자동 계속(goal)"을 켜면(기본) 지그가 목표를 정하고 입력 없이 이어서 일할 수 있습니다. 끄면 긴 일은 작업으로 넘깁니다. / #### Main conversation: with "Automatic continuation (goal)" on (default), main can keep working toward a goal without your input. When off, long work goes to works. |
| 339 앞(언어 다음에 넣을 자리) / 343 | 안내 투어를 다시 보는 방법이 없습니다. | 언어 바로 아래에 "안내 투어" 칸과 "안내 투어 다시 보기" 버튼이 있습니다. `web/index.html:168-171`, `web/i18n/main.js:552-554` | 빠짐 | #### 안내 투어: "안내 투어 다시 보기"를 누르면 주요 기능을 10단계로 다시 안내합니다. / #### Guided tour: "Show the tour again" walks you through the main parts in ten steps. |
| 433 / 437 | "승인"만 말하고, 거절이 "반복되면" 잠긴다고 합니다. | "거절" 버튼도 있습니다. 거절이나 시간 초과가 3번 쌓이면 잠깁니다. `web/app.js:2906`, `web/i18n/main.js:26`, `src/devices.ts:5`, `:13` | 빠짐 | 모르는 요청은 "거절"을 누릅니다. 거절이나 시간 초과가 3번이 되면 등록이 잠깁니다. / Press "Deny" for a request you don't know. After 3 denied or expired requests, enrollment locks. |
| 375 / 379 | 숨긴 "형식 검증"(TLA+)을 설명합니다. | 웹과 앱 모두에서 보이지 않습니다. `web/index.html:230`, `web/app.js:3729`, `android/app/src/main/kotlin/dev/zigmini/app/ui/SecuritySettings.kt:265` | 없어짐 | 이 항목을 삭제합니다. / Delete this bullet. |
| 374 / 378 | "다음 배포 뒤 브리지가 다시 뜨면 적용됩니다." | git 가드는 1.1.0-beta.6에 이미 나갔고 지금은 3.1.0-beta입니다. `CHANGELOG.md:727`, `package.json:3` | 틀림 | 이 문장을 삭제합니다. / Delete this sentence. |
| 449 / 453 | QR 만료만 말합니다. 유효 시간, 버전 표시, 앱이 없는 경우가 없습니다. | QR은 10분 유효하고 "지그미니 {version}"과 남은 시간이 보입니다. 앱이 없으면 "이 설치에서는 내려받을 앱(APK)이 없습니다."가 보입니다. `src/app-download.ts:18`, `web/i18n/app-download.js:23`, `:18` | 빠짐 | QR은 10분 동안 쓸 수 있고 아래에 앱 버전이 보입니다. / The QR works for 10 minutes and the app version shows with it. |
| 453 / 457 | 회수 후보를 DB 백업부터 Docker 이미지까지로 나열합니다. | "삭제한 에이전트 지식 파일", "에이전트 임시 저장", "쓰지 않는 첨부 파일" 종류도 나올 수 있습니다. `src/housekeeping/registry.ts:37`, `:63`, `web/i18n/gc.js:140`, `:141`, `:148` | 빠짐 | 후보 목록에 "삭제한 에이전트 지식 파일", "에이전트 임시 저장", "쓰지 않는 첨부 파일"을 더합니다. / Add "Deleted agent knowledge file", "Agent draft" and "Unused attachment". |
| 382-383, 386 / 386-387, 390 | "허용 목록"이라고만 부르고 화면의 칸 이름과 버튼이 없습니다. | 칸 이름은 "기억한 정확한 값", "보안 기준"이고 버튼은 "목록 확인 / 다시 시도", "전체 삭제", "추가"입니다. `web/index.html:248-265`, `web/i18n/main.js:489-500` | 빠짐 | 허용 값은 "기억한 정확한 값"에서 보고 지웁니다("전체 삭제"). "보안 기준"에는 "추가"로 용어를 넣습니다. / See and remove allowed values under "Remembered exact values" ("Delete all"). Add terms under "Security baseline" with "Add". |
| 390 / 394 | 한국어 판이 "지금 버전"이라고 적습니다. | 화면은 "현재 버전: {version}", "새 버전: {version}"입니다. `web/i18n/update.js:29`, `:30` | 틀림 | "현재 버전"이 보이고, 새 버전이 있으면 "새 버전"도 보입니다. / "Current version" shows, and "Latest version" when there is a newer one. |

참고: 설정 창의 실제 순서는 언어, 안내 투어, 업데이트, 모델 계정, 기기 등록(등록된 기기, 외부 접속), 앱 내려받기, 보안검사, 알림, 메인 대화, 헤비슬롯, 예약 실행, 정리입니다(`web/index.html:161-337`). 설명서 순서를 이에 맞추면 찾기 쉽습니다.

## 맞음을 확인한 것
- 설정 창은 바깥을 누르면 닫힙니다(`web/app.js:6011`).
- 언어: 게이트웨이 전체(웹과 앱)에 적용되고 매뉴얼도 그 언어로 엽니다.
- 프로필: 닉네임 20자, 기본 에이전트 이름 한글 10자·영문 20자, Enter 저장·Esc 취소·벗어나면 저장, 아이콘 형식과 1MB.
- 보안검사: 두 스위치의 이름, Android 설정의 같은 두 스위치.
- Git 가드: 대상(commit, push), 기억 저장소 예외 설명의 한영 내용, 카드 버튼 "고친 뒤 다시 시도"·"이번만 그대로 진행"·"허용하고 진행".
- 업데이트: npm 설치에서만 "업데이트" 버튼, 답을 기다리는 질문이 있으면 버튼 꺼짐과 "확인함 열기", 동의 입력과 맥 전용.
- 기기 등록: QR 10분·한 번, "새로 만들기", "등록 취소" 뒤 "다시 누르면 취소", 30초 자동 거절, "잠금 해제".
- 외부 접속: 선택지 세 개와 "바꾸기".
- 정리: 두 묶음 이름, "선택한 항목 정리", "전체 선택", "기록 보기", 자동 정리 주기(1·7(기본)·30일, 직접 입력 1~365)와 기본 꺼짐.
- 한영 대조: 문단 내용의 차이는 찾지 못했습니다(화면 이름 표기는 위 표).

## 확인하지 못한 것
- 기본 언어가 영어인지, 아이콘 자르기와 기본 아이콘 복원: 해당 코드를 열지 않았습니다.
- git 가드의 시간 한도, 카드 모양, 우회 차단, 보안 보류의 저장·재시작 동작, 업데이트의 저장 형식 거부: 구현 코드를 전부 대조하지 않았습니다.
- 자동 정리의 실행 시점 규칙, Tailscale 안내 문장: 실행하지 않았고 일부만 읽었습니다.
- 실제 화면은 띄우지 않았습니다(코드와 문구 사전 기준).
