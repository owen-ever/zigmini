# 한국어 매뉴얼 변경 목록 (영어판으로 옮길 것)

근거 줄 번호는 커밋 61487eeb3 기준입니다. `S/`는 `android/core/src/main/kotlin/dev/zigmini/core/strings/`, `U/`는 `android/app/src/main/kotlin/dev/zigmini/app/ui/`입니다. 라벨은 영어판에서 영어 사전 글자로 씁니다.

## 2.1-2.7

1. 2.1: 확인함과 이벤트는 오른쪽 패널, 설정은 가운데 창. `web/style.css:635`
2. 2.1: Terra / 엔진 5.1.51 문단 삭제.
3. 2.1 표 이벤트: 열면 채팅에 생각과 진행 줄도 보임, 좁은 화면에서는 못 씀. `web/style.css:231,396-407`
4. 2.1 표: 에이전트 행 추가(업데이트 예정 안내만). `web/index.html:87`, `web/app.js:6692-6695`
5. 2.1 표 아래: 마이크를 못 쓰는 브라우저에서는 마이크, 호출어, 박수 감지 버튼이 숨음. `web/app.js:3555-3556`, `web/style.css:346`
6. 2.2 전달 표 아래: "읽음" 표시와 뜻. `web/app.js:774-787`, `web/i18n/main.js:178`
7. 2.2 "중단" 문단 아래: 답변 아래 작은 글자(속도, 모델 처리 시간, 캐시 적중률). `web/turn-stats.js:6-13`
8. 2.2 슬래시 메뉴: 설치 안내서 문장을 `/version`, `/usage` 설명으로 바꿈. `src/hub.ts:4191`, `src/version.ts:7-8`, `src/usage.ts:18-19`
9. 2.3 이미지: 큰 사진은 줄임, GIF는 그대로, 올리는 이미지는 한 장 10 MiB. `web/app.js:2566-2567,2778-2797`
10. 2.3 쪽지: 바깥을 누르면 닫힘. `web/memo.js:186-188`
11. 2.3 쪽지: 폰 앱 문단 추가(영어판에는 이미 있음). `U/Screens.kt:791-811`
12. 2.6: 도구 권한 카드와 보안검사 카드의 전용 버튼. `web/app.js:4646-4647,3920-3921`, `web/i18n/main.js:390-391`
13. 2.6: 채팅 카드의 "취소"는 질문을 취소. `web/app.js:4653`
14. 2.7: 칸 6개, "+2 대기". `web/workstatus.js:9,854-855`
15. 2.7: 오른쪽 버튼으로 작업 ID 복사. `web/workid.js:72-102`

## 2.8 설정

16. Git 가드: "허용 목록"을 "기억한 정확한 값"으로, "다음 배포 뒤..."와 "형식 검증"(TLA+) 항목 삭제. `web/i18n/main.js:490`, `web/app.js:3729`, `U/SecuritySettings.kt:265`
17. 보안 보류: "원본 전송하고 값 기억", "이번 전송 취소". 앱은 "보내고 기억하기". `web/i18n/main.js:390-391`, `S/SecurityHoldsStrings.kt:25`
18. 허용 값 목록은 "기억한 정확한 값"에서 봄, "보안 기준" 용어는 "추가"로 더함. `web/index.html:248,261-265`
19. 업데이트: "현재 버전", 새 버전이 있으면 "새 버전". `web/i18n/update.js:29-30`
20. 업데이트 표, 진행 중인 작업: "진행 중인 턴이 끊깁니다", "그래도 업데이트", 끊지 않고 넘어가는 버전은 묻지 않음. `src/update/request.ts:17,114`, `web/i18n/main.js:435`
21. 기기 등록: 순서 4단계(외부 접속, 앱 내려받기, 앱으로 등록 QR 찍기, 승인). `web/i18n/enroll.js:14`, `web/i18n/app-download.js:15`
22. 기기 등록: "거절", 거절이나 시간 초과 3번이면 잠김. `web/app.js:2906`, `src/devices.ts:5,12-13`
23. 외부 접속: 폰 등록 전에 고름, 맥의 웹 화면에서만 바꿈. `src/main.ts:1044`, `src/owner-guard.ts:17`
24. 외부 접속: 앱 포트가 꺼져 있었으면 켜지고 몇 초 재시작, 바꾸면 등록 QR을 새로 만듦. `web/i18n/main.js:450,457`, `web/app.js:5604-5612`
25. 앱 내려받기: QR 10분, 앱 버전 표시. `src/app-download.ts:18`, `web/i18n/app-download.js:23`
26. 새 부분 "#### 알림"(정리 앞). `web/index.html:277-287`, `web/i18n/main.js:517-521`
27. 새 부분 "#### 메인 대화"(정리 앞). `web/index.html:288-295`, `src/main-goal-setting.ts:3-8`
28. 정리: 후보 세 종류 추가. `web/i18n/gc.js:140-141,148`, `src/housekeeping/registry.ts:37,63`
29. 예약: "한 번만"은 실행하거나 놓치면 꺼짐. `src/schedule/runs.ts:216,263`
30. 예약: 실패, 중단, 처음 건너뜀, 시간 초과도 폰에 알림. `src/schedule/runs.ts:171,256-258,307,368`
31. 예약: 처음 값 60초와 120분, 상한이 지나면 작업에 멈춤 요청. `src/schedule/api.ts:24-25`, `src/schedule/runs.ts:357-368`
32. 예약: 바꾸기, 지우기, 켜기, 끄기도 main에게 부탁하고 카드로 허가. `src/schedule/proposals.ts:18-19`
33. 헤비슬롯: 종류별 시간 상한과 `--limit`. 슬롯에서 도는 명령에만 해당. `src/heavy-slots.ts:26-28`, `src/cli/heavy.ts:11-12`
34. 헤비슬롯: 최대 수는 코어와 메모리에 따름, 빌드·Android·OMO 검사는 종류마다 하나. `src/heavy-capacity.ts:68-72,142-147`
35. 헤비슬롯: 처음 도는 명령이 도는 동안 다른 첫 명령은 3분 뒤 시작. 영어판이 맞으므로 영어판은 그대로. `src/heavy-use.ts:36,115-116`

## 2.9-2.13

36. 2.9 호출어: "취소", "그만"으로 취소, "헤이 지그"만 부르면 "말씀하세요". `web/app.js:3433-3449`, `web/i18n/wake.js:14`
37. 2.9 "귀 닫아": "헤이 지그, 귀 닫아"라고 말하거나 써서 보냄. 영어 명령은 `/closeears`. `web/app.js:3437-3449`, `web/i18n/commands.js:12,27`
38. 2.9 박수 감지: 처음부터 켜짐, 마이크 허용, 끄는 법. `web/voice.js:58`, `web/app.js:3559-3569`
39. 2.10 웹과 앱: 언어 버튼은 다른 언어 판으로 바꿈. `web/app.js:6041`, `U/Manual.kt:31-35`
40. 2.11 첫 문단: 사이드바와 에이전트 창의 잠금 글을 나눠 적음. `web/i18n/agents.js:150-151`, `web/app.js:6505-6509`
41. 2.11: "투어." 항목 삭제(조정자가 새 절을 씀).
42. 2.11 도구 권한: 업데이트 전에는 웹에서 회수 못 함, 앱의 "권한 관리"로 회수. `web/app.js:6692-6695`, `U/Screens.kt:2329,2430,2456`
43. 2.12: `rules.md`는 새 세션부터, main은 "새 세션"으로 바로. `src/agent-rules.ts:9-10`
44. 2.13 시작: 업데이트 예정 안내. `src/agent/lock.ts:41-44`, `src/agent/collaboration.ts:236`

## 3장, 4장

45. 3장: @ 파일 메뉴 3행. `web/attachments.js:416-423`
46. 3장: 전송 버튼과 두 전송 방식 버튼의 화살표. `web/sendmode.js:124-131,159`
47. 3장: 도식 Enter/Space, Esc. `web/diagram.js:636-647`
48. 3장: 안내 투어 Esc(닉네임 입력란은 예외). `web/tour.js:141`
49. 4.1: 연결 화면의 전체 항목, "닫기". `U/Screens.kt:573-594`, `U/SecuritySettings.kt:221-241`
50. 4.2: 외부 접속, 앱 설치, 첫 화면 "이 기기를 등록해야 합니다", "QR로 등록", 승인 순서로 다시 씀. `U/Screens.kt:507,535`, `S/ScreensStrings.kt:33,38`
51. 4.2: 붙여 넣기는 `zigmini://enroll` 글이 이미 있을 때만, 칸 이름은 "등록 토큰 붙여 넣기". `U/Screens.kt:548-562`
52. 4.3: "보안검사 결과" 카드와 두 버튼. `U/Screens.kt:1758-1763`, `S/SecurityHoldsStrings.kt:5,25-26`
53. 4.3: 기존 도구 권한 카드는 "선택 보내기". `U/Screens.kt:2366-2372`, `S/ScreensStrings.kt:306`
54. 4.4: 게이트웨이가 둘 이상이면 맨 위 목록에서 바꿈. `U/StatusGateways.kt:33,51-58`
55. 4.6: "기존 설정창"을 "게이트웨이 연결 화면"으로. `U/Screens.kt:402-404,581`
56. 4.8: "눌러서 말하기". `U/Screens.kt:2664-2669`, `S/ScreensStrings.kt:412`
57. 새 절 "### 4.12 채팅 화면"(4장 끝). `U/Screens.kt:973-975,1144-1150,2642-2672`, `U/SendModes.kt:279-305`

## 5장, 6장

58. 5.1: 취소된 칸도 눌러 비움. `web/workstatus.js:48`
59. 6장: `setup --access`(tailscale, lan, domain), `stop --uninstall`, `update --force`. `src/cli/messages.ts:11`
60. 6장: `scan` 종료 코드 4, `merge-check` 종료 코드 4. `src/repo-security-setting.ts:11`, `src/merge/classify.ts:87`
61. 6장: `heavy`, `rules [check]` 추가. `src/cli/main.ts:110,117`, `src/cli/messages.ts:11,123`
62. 6장 끝: 더 많은 명령은 `zigmini --help`. `src/cli/messages.ts:11,123`

## 건너뛴 행

- 에이전트 창 단축키 행: 지시에서 제외.
- 모델 계정(2.8, 4.11)과 `audit-login.md` 전체: 다른 작성자가 맡음. 두 부분은 그대로임.
- 처음 설치 절, 안내 투어 절, 투어의 잠금 단계 설명: 조정자가 씀.
- 영어판 라벨 행: 한국어판은 해당 없음. 영어판 작성자가 감사 보고서를 보고 고침.
- 2.8 순서를 화면 순서로 바꾸는 제안: 지시에 없음.
