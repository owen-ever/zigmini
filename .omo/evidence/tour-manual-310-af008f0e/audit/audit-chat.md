# 매뉴얼 감사: 1장, 2.1-2.7 (3.1.0-beta)

기준: docs/tour-manual-310-af008f0e (61487eeb3). 코드 읽기만 했습니다. 순서는 처음 쓰는 사람에게 중요한 순입니다.

| 매뉴얼 위치 (ko 줄 / en 줄) | 매뉴얼이 말하는 것 | 실제 (파일:줄 근거) | 판정 | 고칠 문장 제안 (한국어 / English) |
|---|---|---|---|---|
| 26-45 / 26-45 (헤더 표) | 표에 확인함·이벤트·설정까지만 있음 | 헤더에 **에이전트** 버튼도 있음 (web/index.html:87, web/i18n/main.js:43) | 빠짐 | 에이전트 \| 에이전트를 만들고 관리하는 창을 엽니다. / Agents: opens the window where you create and manage agents. |
| — / 26, 38-45, 51, 60, 89, 126, 220, 266, 270, 274, 294, 300-307, 317 | 영어판: 화면 라벨은 한국어로 보인다. 라벨을 한국어로 씀(음성 켜짐, 전송, 중단, 확인함, 쪽지, 빈 칸 등) | 기본 화면 언어는 영어 (src/ui-language.ts:12). 영어 라벨: Voice on/off, Send, Stop, Inbox, Events/Clear, Settings, Switching session, Voice is off, Image, Reference, Memo, Keep an image, Copied, Send the answer, Send again, Check the current situation, Check the latest content, Delete, Keep, View original, Conversation context, Show more, Empty (web/i18n/main.js:85-364, voice.js, autocopy.js, workstatus.js) | 틀림 | 26줄 문장 삭제. 영어판은 위 영어 라벨만 씁니다. / Labels follow the screen language you choose in Settings (English by default). |
| 28-31 / 28-31 | 엔진 5.1.51-zgw.4부터 GPT-6.1 Terra를 고를 수 있다(업데이트 안내) | 현재 엔진은 5.1.79 (src/engine/compat.json:2). 지난 업데이트 안내이며, "헤더에는 아래 항목이 있습니다"(26줄)와 표 사이를 끊음 | 없어짐 | 문단 삭제 / Remove the paragraph. |
| 24 / 24 | 설정이 오른쪽 패널로 열린다 | 설정은 화면 가운데에 겹쳐 뜨는 창 (web/style.css:635, web/index.html:152-153) | 틀림 | 확인함과 이벤트는 오른쪽 패널로, 설정은 화면 가운데 창으로 열립니다. / The inbox and events open as right panels. Settings opens as a window in the middle. |
| 44 / 44 | 이벤트: 이벤트 패널을 연다 | 패널을 열어야 채팅의 생각·진행 줄도 보임. 처음에는 닫힘 (web/index.html:10, web/style.css:231). 폭 900px 이하에서는 패널이 안 보이고 640px 이하에서는 버튼도 없음 (web/style.css:396-407) | 빠짐 | 이벤트 패널을 열면 에이전트의 생각과 진행 줄도 채팅에 보입니다. 좁은 화면에서는 쓸 수 없습니다. / Opening the panel also shows the agent's thinking and progress lines. Not available on narrow screens. |
| 311-329 / 315-333 | 칸 설명만 있음 | 작업 칸은 6개. 넘치면 "+N 대기"가 보임 (web/workstatus.js:9, 854-855; web/i18n/workstatus.js:27) | 빠짐 | 칸은 6개입니다. 더 많으면 "+2 대기"처럼 기다리는 수가 보입니다. / There are six slots. Extra work shows as "+2 waiting". |
| 288-305 / 292-309 | 확인함·카드의 버튼 목록 | 도구 권한 카드는 **이 도구 허용**/**허용하지 않음** (web/i18n/decisions.js ko; web/app.js:4646-4647), 보안 카드는 **원본 전송하고 값 기억**/**이번 전송 취소** (web/i18n/main.js:390-391; web/app.js:3920-3921). 채팅의 질문 카드에는 **취소**도 있음 (web/app.js:4653) | 빠짐 | 도구 권한과 보안검사 카드에는 전용 버튼이 있습니다. 채팅 카드의 "취소"는 질문을 취소합니다. / Tool access and security cards have their own buttons (Allow this tool / Do not allow; Send the original and remember the values / Cancel this transfer). Cancel on a chat card cancels the question. |
| 57-74 / 57-74 | 전달 표시는 보내는 중 등 3개 | 저장되면 마지막 내 메시지에 **읽음**이 붙음. 모델이 읽었다는 뜻이 아니라 게이트웨이가 저장했다는 표시 (web/app.js:774-787, web/i18n/main.js:178) | 빠짐 | 저장된 내 최신 메시지에는 "읽음"이 붙습니다. 답을 쓰기 시작했다는 뜻은 아닙니다. / Your newest stored message shows "Read". It means the gateway has it, not that the agent has answered. |
| 266 / 270 | 영어판에만 폰 앱의 쪽지 화면 설명이 있음 | ko 266줄에 같은 내용 없음. 코드 차이가 아닌 두 판의 내용 차이 | 한영 다름 | 폰 앱에서는 쪽지를 열면 채팅 영역 전체를 덮고 입력창과 "새 앱 버전" 줄이 숨습니다. "닫기"나 뒤로 가기로 닫습니다. / (영어판 유지) |
| 264-266 / 268-270 | 쪽지 버튼으로 열고 닫는다 | 쪽지 바깥을 누르면 닫힘. 이미지는 붙여넣기·끌어 놓기도 됨 (web/memo.js:187, 170-186) | 빠짐 | 쪽지 바깥을 눌러도 닫힙니다. / Clicking outside the memo also closes it. |
| 128-130 / 128-130 | 메뉴의 게이트웨이 명령은 /compact | 메뉴에 /version(버전 보기), /usage도 있음 (src/hub.ts:4191, src/version.ts:7-8) | 빠짐 | /version은 게이트웨이와 엔진 버전을, /usage는 모델 계정 사용량을 보여 줍니다. 설치 안내서 언급은 빼도 됩니다. / /version shows gateway and engine versions; /usage shows model account usage. |
| 38-42 / 38-42 | 박수 감지, 호출어, 음성 답변 버튼 | 버튼 글자는 상태를 포함: 박수 감지 켜짐/꺼짐, 호출어 꺼짐/헤이 지그 대기/말씀하세요, 음성 답변 켜짐/꺼짐. 마이크를 쓸 수 없는 브라우저에서는 마이크·호출어·박수 감지가 숨음 (web/i18n/main.js:244-252, web/app.js:3555-3556, web/style.css:346) | 빠짐 | 마이크를 쓸 수 없는 접속에서는 마이크, 호출어, 박수 감지 버튼이 보이지 않습니다. / The mic, wake word and clap buttons are hidden where the browser can't use the microphone. |
| 214-220 / 218-224 | 이미지 4장, 형식 4종 | 장당 10 MiB 한도, 큰 사진은 긴 변 2048px로 줄여 올림(GIF 제외) (web/app.js:2565-2567, 2778-2782) | 빠짐 | 이미지는 한 장에 10 MiB까지입니다. 큰 사진은 줄여서 올립니다. / Each image can be up to 10 MiB. Large photos are shrunk before upload. |
| 311-329 / 315-333 | 작업 ID 복사 설명 없음(Android 절에만 있음) | 웹에서 작업 칸을 마우스 오른쪽으로 누르면 작업 ID가 복사됨 (web/workid.js:73-100, web/app.js:545) | 빠짐 | 작업 칸을 마우스 오른쪽 버튼으로 누르면 작업 ID를 복사합니다. / Right-click a work slot to copy its work ID. |
| 57-90 / 57-90 | 답변 표시 설명 없음 | 답변 아래에 속도·모델 처리 시간·캐시 적중 줄이 보일 수 있음 (web/turn-stats.js:7-13, web/i18n/turn-stats.js) | 빠짐 | 답변 아래 작은 글자는 응답 속도, 처리 시간, 캐시 적중률입니다. / The small line under a reply shows speed, model time and cache hits. |

## 맞음을 확인한 것

- 소개: 기본 이름 "지그"와 두 화면 구성 (코드와 어긋남을 찾지 못함).
- 헤더: 새 세션 버튼, 막힘 카드 제목·이유·"강제로 바꾸기" (web/i18n/main.js:87-169).
- 헤더 안내: "세션 교체 중", 강제 교체 두 줄 (main.js:85, 96-97).
- 전달 상태 3종과 "다시 보내기"/"지우기" (main.js:180-184, web/outbox.js).
- 울트라·스웜: main이 직접 실행하지 않고 새 작업을 띄움, 작업이 ultrawork/mass-ulw로 시작 (src/message-references.ts:108-114, src/work-envelope.ts:10, 36-38). 버튼 설명 문구 일치 (main.js:214-216).
- 울트라·스웜: 단축키, Esc 숨김, "/" 글·에이전트 대화에서 숨김, 좁은 웹의 쪽지 (web/sendmode.js, web/app.js:2540-2562, 2963, style.css:523).
- 슬래시 웹 지그 명령 표 (web/slash.js WEB_COMMANDS).
- 문서 첨부 형식, 4개, 파일당 10 MiB, 보관 16개·64 MiB (web/attachments.js:8, 12; src/attachments/store.ts:205).
- 참조 4개, 이미지 합계 4장, 오른쪽 버튼·"참조" 버튼, Delete/Backspace (web/reference.js:11-13, 196-199; web/app.js:2493-2502).
- 자동 복사 (web/autocopy.js), 마지막 보낸 줄 (web/lastsent.js, web/app.js:1621-1646).
- 2.5 화살표 불러오기 조건 (web/recall.js, web/app.js:3087-3098).
- 확인함 Ctrl+C (web/shortcuts.js), 배지, "더 보기", "원문 보기", 삭제 확인 (web/app.js:4657-4666).
- 작업 상태: 모델 두 줄, 완료·취소 칸만 눌러 비움, 좁은 화면의 뒤로 가기·Esc (web/workstatus.js:798-813, web/app.js:439-478).

## 확인하지 못한 것

- 새 설치에서 처음 보이는 버튼(음성 켜짐/음성 설치 조합): 서버의 음성 설치 상태에 달려 있고 실행하지 않았습니다. 웹 코드상 "음성 설치"는 npm 설치이며 음성이 없을 때만 보입니다 (web/voice.js voiceInstallView).
- 모델 목록에 Terra가 지금도 있는지: 엔진 목록을 실행해 보지 않았습니다.
- 대화 요약(91-103줄)의 엔진 동작, PDF 전달 방식 표: 엔진 내부라 대조하지 못했습니다. /compact 거절 문구만 src/hub.ts:156-162에서 확인했습니다.
- 흐름도 절(134-212줄): 한도 일부만 보았고 배치·상호작용은 대조하지 않았습니다.
- 화면을 실행해 눈으로 보지는 않았습니다.
