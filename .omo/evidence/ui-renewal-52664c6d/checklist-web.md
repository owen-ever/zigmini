# 웹 기능 확인표

- 기준: `inventory-web.md`의 230행(옛 화면 f593c8164).
- 확인 방법: 옛 화면의 조작이 쓰던 id와 클래스가 새 코드에 모두 있는지 기계로 견주고, 새 `web/index.html`에서 그 자리를 뽑았습니다. 사라진 것은 네 개이고 모두 새 방법으로 바뀌었습니다(아래 표의 메모).
- 옛 화면의 id 중 없어진 것: `status-back`, `inbox-close`, `settings-close`, `setup-done-line`.
- 단축키(Ctrl+C, Ctrl+E, Esc), 이름 없는 단추 0개, 안내 투어 12단계는 실제 화면에서 확인했습니다(1440, 1024, 720).

## "확인" 칸 읽는 법 (2026-12-29 18:55 KST)

- `이름`: 그 단추나 글의 이름표를 다루는 시험 파일입니다. 하나의 기능에 두 개까지 적었습니다. `4646fc8f9`의 단위 시험 전체에서 통과했습니다. 그 뒤 스타일 한 줄(`fe6eb0890`)을 고치고는 웹 코드와 스타일을 읽는 55개 파일만 다시 돌려 통과했습니다.
- 시험 파일이 이름표를 다룬다는 것은 기계로 찾았습니다. 그 시험이 기능의 모든 경우를 본다는 뜻은 아닙니다.
- "실제 브라우저에서 누름"은 `real/features.ts`가 격리 게이트웨이에서 누른 것이고, 결과는 `real/features.json`에 있습니다. 38가지입니다.
- "잠긴 기능"은 등록 에이전트의 화면입니다. 지금은 열 수 없고("업데이트 예정"), 시험은 `test:parked`가 돌립니다.
- "다시 로그인"(W123)은 바깥 로그인 화면을 열어서 단추가 있는지만 봤습니다. 자동 정리 스위치(W170)는 파일을 옮기는 기능이라 보내는 요청만 봤습니다.

| id | 옛 자리 | 기능 | 새 자리 | 메모 | 확인 |
| --- | --- | --- | --- | --- | --- |
| W001 | header | 지그 얼굴: 작업 상태 열기/채팅 복귀 | 메뉴 | 지그 얼굴은 대화 머리글에 있고, 작업 현황은 메뉴에서 엽니다 | `pages-web`, `tour-web` |
| W002 | header | 에이전트 대화 머리: 아이콘, 이름 | 대화 머리글 |  | `agent-web` |
| W003 | header | 에이전트 정의 변경 안내 | 대화 머리글 |  | `agent-web` |
| W004 | header | 대화 thread 표시 | 대화 머리글의 … 메뉴 |  | 실제 브라우저에서 누름 |
| W005 | header | 세션 교체 중/강제 교체 예약/대기 시각 | 대화 머리글 아래 안내 |  | `force-session-web` |
| W006 | header | 엔진 데이터 스키마 안내 | 대화 머리글 아래 안내 |  | `accounts-web` |
| W007 | header | 새 버전 안내 | 대화 머리글 아래 안내 |  | `update-web` |
| W008 | header | 모델 선택(전역, 대화별, '전역 모델 따르기', 지정모델) | 대화 머리글 |  | `agent-web`, `agent-web` |
| W009 | header | (지정모델) 표시 | 대화 머리글 |  | `agent-model-web` |
| W010 | header | 대기 중인 모델 변경, 변경 실패 문구 | 대화 머리글 |  | `agent-model-web` |
| W011 | header | 새 세션 / '새 세션으로 적용' | 대화 머리글 |  | `agent-web`, `tour-web` |
| W012 | header | 음성 전체 켜기/끄기 | 설정 > 음성 |  | 실제 브라우저에서 누름 |
| W013 | header | 음성 불가 이유 설명 | 설정 > 음성 |  | `voice-web`, `voice-mic-web` |
| W014 | header | 음성 설치(진행, 다시 시도) | 설정 > 음성 |  | `tooltip-web`, `voice-install` |
| W015 | header | 박수 감지 | 설정 > 음성 |  | 실제 브라우저에서 누름 |
| W016 | header | 호출어 | 설정 > 음성 |  | 실제 브라우저에서 누름 |
| W017 | header | 음성 답변(TTS) | 설정 > 음성 |  | 실제 브라우저에서 누름 |
| W018 | header | 확인함 열기/닫기, 개수 배지 | 메뉴 |  | `tour-web`, `pages-web` |
| W019 | header | 이벤트 패널 켜기/끄기 | 대화 머리글의 … 메뉴 | 폰에서도 … 메뉴에서 열립니다(전에는 좁은 폭에서 쓸 수 없었습니다) | `tooltip-web`, `shortcuts-web` |
| W020 | header | 에이전트 관리 열기 | 대화 머리글의 … 메뉴 |  | `agent-web`, `tour-web` |
| W021 | header | 설정 열기/닫기 | 메뉴 |  | `tour-web`, `pages-web` |
| W022 | notice rows | 마지막으로 보낸 글 줄 | 대화 |  | `accounts-web`, `settings-i18n-web` |
| W023 | notice rows | 새 폰 연결 요청 줄: 번호, 허용, 거절 | 대화 |  | `enroll-page-web`, `enroll-page-web` |
| W024 | notice rows | 연결 요청 음성 알림 영역 | 대화 |  | `enroll-page-web` |
| W025 | notice rows | 연결 끊김 줄 | 창(그대로) |  | `conn-lost-web` |
| W026 | notice rows | 툴팁 | 설정 > 음성 |  | `tour-web`, `voice-web` |
| W027 | messages | 대화 목록 스크롤, 이전 기록 자동 로드 | 대화 |  | `rows-web`, `recall-web` |
| W028 | messages | 이전 내 메시지 | 대화 |  | 실제 브라우저에서 누름 |
| W029 | messages | 다음 내 메시지 / 맨 아래 | 대화 |  | 실제 브라우저에서 누름 |
| W030 | messages | 메시지 머리: 이름, 시각, 꼬리표, 읽음 | 대화 |  | `rows-web`, `outbox-web` |
| W031 | messages | 생각 과정 접기/펼치기 | 대화 |  | `agent-web`, `rows-web` |
| W032 | messages | 도구 진행 줄 | 대화 |  | `agent-web`, `rows-web` |
| W033 | messages | Markdown 링크(새 탭) | 매뉴얼 창 |  | `outbox-web`, `blockcopy-web` |
| W034 | messages | 코드 블록·인용문 복사 버튼 | 대화 |  | `blockcopy-web`, `blockcopy-web` |
| W035 | messages | 고른 글 자동 복사 + 알림 | 대화 |  | `rows-web`, `recall-web` |
| W036 | messages | 도식: 노드/선 강조, 선택 해제 | 대화 |  | 실제 브라우저에서 누름 |
| W037 | messages | 도식 원문 펼치기 | 대화 |  | 실제 브라우저에서 누름 |
| W038 | messages | 답변 통계(TPS 등) | 대화 |  | `turn-stats-web`, `turn-stats-web` |
| W039 | messages | 보낸 이미지 새 탭 열기 | 대화 |  | `rows-web`, `agent-web` |
| W040 | messages | 보낸 파일 내려받기/회수/사용 불가 | 대화 |  | `attachment-compose`(보낸 파일의 상태와 회수) |
| W041 | messages | 아직 확인 안 된 보낸 글(보내는 중/실패/알 수 없음) | 대화 |  | `rows-web`, `agent-web` |
| W042 | messages | 실패한 글 다시 보내기 / 지우기 | 대화 |  | `outbox-web` |
| W043 | messages | 메시지 참조 추가 | 대화 |  | `rows-web`, `agent-web` |
| W044 | messages | 보낸 메시지의 참조 인용 | 대화 |  | `outbox-web` |
| W045 | messages | 턴 시작·종료, 알림, 오류 줄 | 설정 > 폰과 외부 접속 |  | `gc-web`, `gc-web` |
| W046 | messages | 오류 줄의 '다시 로그인' | 설정 > 폰과 외부 접속 |  | `gc-web`, `gc-web` |
| W047 | messages | 승인/질문 카드: 선택지 | 대화 |  | `decisions-web`, `accounts-web` |
| W048 | messages | 승인/질문 카드: 직접 입력 | 대화 |  | `question-multiline-web`, `question-input-split-web` |
| W049 | messages | 승인/질문 카드: 덧붙일 말 | 대화 |  | `question-multiline-web`, `question-input-split-web` |
| W050 | messages | 구형 카드: 보내기/취소/예/아니오/허용 선택 | 대화 |  | `accounts-web`, `agent-tool-web` |
| W051 | messages | 카드 주 버튼(보내기/다시 보내기/현재 상황 확인/최신 내용 확인) | 대화 |  | `agent-tool-web`, `question-multiline-web` |
| W052 | messages | 카드 오류 시 다시 시도 | 대화 머리글 아래 안내 |  | `gc-web`, `tour-web` |
| W053 | messages | 카드 상태 문구(닫힘·만료·대체·Git 카드 종료 등) | 대화 |  | `decisions-web` |
| W054 | messages | 보안 보류 카드: 보내고 기억 / 취소 / 상태 확인 | 대화 |  | `security-web` |
| W055 | messages | 협업 카드: 요청 취소 / 다시 확인 | 대화 |  | `agent-collaboration-web` |
| W056 | messages | 협업 카드: 파일 내려받기 | 대화 |  | `agent-collaboration-web` |
| W057 | composer | 입력창 전체(form) | 입력창 |  | `tour-web`, `autocopy-web` |
| W058 | composer | 글 입력 | 입력창 |  | `gc-web`, `tour-web` |
| W059 | composer | 보내기 / 호출어 자동 전송 카운트다운 | 입력창 | 글이 있고 고를 스킬이 있으면 한 번 눌러 일반·스웜·울트라를 펼치고, 일반을 누르면 보냄(개선 924). Enter는 전처럼 바로 보냄 | `sendmode-web`, `agent-web` |
| W060 | composer | 중단 | 입력창 |  | `hub`, `work` |
| W061 | composer | 울트라 전송 | 보내기를 누르면 그 둘레에 펼쳐짐 | 글을 쓸 때 저절로 보이던 것이 바뀜(개선 924). 단축키는 그대로 | `sendmode-web`, `tooltip-web` |
| W062 | composer | 스웜 전송 | 보내기를 누르면 그 둘레에 펼쳐짐 | 위와 같음 | `sendmode-web`, `tooltip-web` |
| W063 | composer | 이미지 첨부 버튼 | 입력창의 클립 메뉴 |  | `outbox-web`, `security-web` |
| W064 | composer | 이미지 파일 선택(숨은 input) | 입력창 |  | 실제 브라우저에서 누름 |
| W065 | composer | 첨부 미리보기 삭제 × | 입력창 |  | `sendmode-web` |
| W066 | composer | @ 파일 선택 메뉴 | 입력창 |  | `slash-ime`, `attachment-compose.machine` |
| W067 | composer | 문서 칩: 다시 시도, 인코딩 선택, × | 입력창 |  | `sendmode-web`, `attachment-compose.machine` |
| W068 | composer | 문서 다시 제출 | 입력창 |  | `sendmode-web` |
| W069 | composer | 슬래시 명령 메뉴 | 입력창 |  | `slash-ime`, `slash-ime` |
| W070 | composer | 채팅 명령: tts/wake/clap/voice on·off, /옵션, /read, /기기, /기기 삭제 N | 입력창 |  | `gc-web`, `tour-web` |
| W071 | composer | 메시지 참조 태그: × / Delete / Backspace | 입력창 |  | `sendmode-web` |
| W072 | composer | 마이크: 녹음→다시 눌러 전송 | 입력창 |  | `voice-web`, `tooltip-web` |
| W073 | composer | 호출어 음성 명령과 3초 자동 전송, 취소 | 입력창 |  | `look-web`, `agent-web` |
| W074 | composer | 쪽지 열기/닫기 | 입력창 |  | 실제 브라우저에서 누름 |
| W075 | memo | 쪽지 본문(자동 저장) | 대화 |  | 실제 브라우저에서 누름 |
| W076 | memo | 쪽지 이미지 추가 | 대화 |  | 실제 브라우저에서 누름 |
| W077 | memo | 쪽지 이미지 선택(숨은 input), 붙여넣기, 끌어 놓기 | 대화 |  | 실제 브라우저에서 누름 |
| W078 | memo | 저장 이미지 열기 / 삭제 | 대화 |  | `memo-images` |
| W079 | memo | 쪽지 크기 조절 | 대화 |  | 실제 브라우저에서 누름 |
| W080 | memo | 쪽지 상태·개수 | 대화 |  | 실제 브라우저에서 누름 |
| W081 | sidebar | 엔진 배지(준비/확인 중/연결 중/끊김) | 메뉴 |  | 실제 브라우저에서 누름 |
| W082 | sidebar | main 대화 고르기(대기 점) | 메뉴 |  | `agent-web`, `tour-web` |
| W083 | sidebar | 에이전트 대화 고르기(답변 중, 정의 변경, 대기 점) | 에이전트 창 |  | `agent-web`, `tour-web` · 잠긴 기능(`test:parked`) |
| W084 | sidebar | 에이전트 관리 ⋯ | 에이전트 창 |  | `tour-web`, `agent-web` · 잠긴 기능(`test:parked`) |
| W085 | sidebar | 내 닉네임 바꾸기 | 메뉴 |  | `tour-web` |
| W086 | sidebar | 기본 에이전트 이름 바꾸기 / 에이전트 편집 열기 | 에이전트 창 |  | 실제 브라우저에서 누름 · 잠긴 기능(`test:parked`) |
| W087 | sidebar | 아이콘 편집 팝업: 고르기, 저장, 기본값, 취소 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W088 | sidebar | 게이트웨이 연결 상태 글 | 메뉴 |  | `conn-lost-web` |
| W089 | work status | 작업 상태 접기/펼치기 | 오른쪽 칸 |  | 실제 브라우저에서 누름 |
| W090 | work status | 채팅으로 돌아가기 | 작업 상태(오른쪽 칸, 크게는 작업 현황) | 돌아가기 단추 대신 메뉴, Esc, 브라우저의 뒤로 가기를 씁니다 | `pages-web`(메뉴, Esc, 뒤로 가기). 단추 대신 |
| W091 | work status | 작업 카드 자세히(모델, 헤비슬롯) | 오른쪽 칸 |  | `workpage-web`, `work-heavy-web` |
| W092 | work status | 끝난 작업 칸 비우기 | 작업 상태(오른쪽 칸, 크게는 작업 현황) |  | `workpage-web`, `work-heavy-web` |
| W093 | work status | 작업 ID 복사 + 알림 | 오른쪽 칸 |  | `work-id-copy-web` |
| W094 | work status | 상태 표시(진행, 입력 대기, 다음 지시 대기, 멈춤, 응답 없음 등) | 오른쪽 칸 |  | `work-heavy-web`, `work-state-line-web` |
| W095 | work status | 헤비슬롯 표시, 사용자·지그 허브 그림, 빈 칸 | 작업 상태(오른쪽 칸, 크게는 작업 현황) |  | `work-heavy-web` |
| W096 | work status | 요약 문구, +N 대기, 화면낭독용 목록 | 오른쪽 칸 |  | 실제 브라우저에서 누름 |
| W097 | inbox | 확인함 닫기 | 확인함 | × 대신 메뉴와 Esc로 나갑니다. 확인함이 창이 아니라 화면이라서 초점을 가두지 않습니다 | `pages-web`(메뉴, Esc). 단추 대신 |
| W098 | inbox | 목록 더 보기 | 확인함 |  | 실제 브라우저에서 누름 |
| W099 | inbox | 요약, 상태, 빈 목록, 오프라인·실패 다시 시도 | 확인함 |  | 실제 브라우저에서 누름 |
| W100 | inbox | 선택지·직접 입력·덧붙일 말로 답하기 | 확인함 |  | `agent-tool-web`, `question-card-markdown-web` |
| W101 | inbox | 예전 선택지·유실/미확인 답 참고 | 확인함 |  | `agent-tool-web` |
| W102 | inbox | 삭제 → 확인(삭제/그대로 두기) | 확인함 |  | 실제 브라우저에서 누름 |
| W103 | inbox | 원문 보기 | 확인함 |  | `agent-tool-web`, `agent-tool-names` |
| W104 | inbox | 대화 맥락 펼치기 | 확인함 |  | `inbox-chat-question-web` |
| W105 | inbox | 도구 사용 허가 선택 | 확인함 |  | `agent-tool-web`, `agent-collaboration-hold-web` |
| W106 | inbox | 기존 도구 권한 확인: 항목별 허용/거부, 적용, 취소 | 확인함 |  | `agent-tool-names` |
| W107 | inbox | 파일 읽기 검토 선택, 처리 뒤 지우기 | 확인함 |  | `agent-collaboration-hold-web` |
| W108 | inbox | 보안 보류 항목(채팅 카드와 같은 버튼 + 삭제) | 확인함 |  | `security-web` |
| W109 | events panel | 이벤트 지우기 | 이벤트 칸(오른쪽 칸 자리) |  | 실제 브라우저에서 누름 |
| W110 | events panel | 이벤트 행 펼쳐 JSON 보기 | 이벤트 칸(오른쪽 칸 자리) |  | 실제 브라우저에서 누름 |
| W111 | settings section | 설정 닫기 | 설정 |  | `gc-web`, `look-web` |
| W112 | settings section | 매뉴얼 열기 | 설정 |  | `tour-web`, `heavy-slots-web` |
| W113 | settings section | UI 언어 | 설정 > 화면과 언어 |  | `settings-i18n-web`, `ui-language` |
| W114 | settings section | 안내 투어 다시 보기 | 설정 > 화면과 언어 |  | `tour-web` |
| W115 | settings section | 업데이트 확인 | 설정 > 업데이트와 정리 |  | `update-web`, `update-check` |
| W116 | settings section | 업데이트 실행 | 설정 > 업데이트와 정리 |  | `update-web`, `accounts-web` |
| W117 | settings section | 업데이트 전 확인함 열기 | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W118 | settings section | 동의 입력 | 설정 > 업데이트와 정리 |  | `owner-guard` |
| W119 | settings section | 동의/계속/강제 업데이트 버튼 | 설정 > 업데이트와 정리 |  | `update-web`(단계마다의 단추) |
| W120 | settings section | 버전, 진행, 오류, 경고, 변경 내용 링크 | 설정 > 업데이트와 정리 |  | `update-web`, `owner-guard` |
| W121 | settings section | 모델 계정: 로그인 / 계정 추가 | 설정 > 모델 계정 |  | `tour-web`, `tour-web` |
| W122 | settings section | 모델 계정: API 키 입력/바꾸기, 저장, 닫기, 키 삭제 | 설정 |  | 실제 브라우저에서 누름 |
| W123 | settings section | 모델 계정: 다시 로그인, 시험, 고정, 순서 ↑↓, 제거 | 설정 |  | 실제 브라우저에서 누름 |
| W124 | settings section | 모델 계정: 제거 확인/유지 | 설정 > 보안검사 |  | `agent-web`, `fonts-web` |
| W125 | settings section | 모델 계정: 로그인 진행(링크, 선택지, 입력, 취소) | 설정 |  | `accounts-web` |
| W126 | settings section | 모델 계정: 터미널 전용 도움말 펼치기, 명령 복사, i | 설정 |  | `accounts-web` |
| W127 | settings section | 모델 계정: 다른 제공자 펼치기, 불러오기 다시 시도 | 설정 > 모델 계정 |  | `accounts-web` |
| W128 | settings section | 폰 등록 QR 만들기 | 설정 > 폰과 외부 접속 |  | `enroll-web`, `enroll-page-web` |
| W129 | settings section | 등록 글 복사 | 설정 > 폰과 외부 접속 |  | `enroll-web` |
| W130 | settings section | 등록 상태·안내 문구 | 설정 > 폰과 외부 접속 |  | `fonts-web`, `enroll-web` |
| W131 | settings section | 설정 안 폰 연결 요청 카드: 허용/거절 | 설정 > 폰과 외부 접속 |  | `enroll-page-web`, `enroll-page-web` |
| W132 | settings section | 등록된 기기: 등록 취소(두 번 눌러 확정) | 설정 > 폰과 외부 접속 |  | `enroll-web`, `enroll-page-web` |
| W133 | settings section | 재등록 필요 안내 | 설정 > 폰과 외부 접속 |  | `enroll-page-web`, `enroll-page-web` |
| W134 | settings section | 외부 접속 form | 설정 > 폰과 외부 접속 |  | `enroll-page-web`, `cli-access` |
| W135 | settings section | 접속 방식 선택 | 설정 > 폰과 외부 접속 |  | `enroll-page-web`, `cli-access` |
| W136 | settings section | 자기 도메인 입력 | 설정 > 폰과 외부 접속 |  | `cli-access` |
| W137 | settings section | 접속 방식 바꾸기 | 설정 > 폰과 외부 접속 |  | `cli-access` |
| W138 | settings section | 윈도우 방화벽 승인 다시 묻기 | 설정 > 폰과 외부 접속 |  | `enroll-page-web` |
| W139 | settings section | 현재 주소, 문제, Home Wi-Fi 설명, 결과 | 설정 > 폰과 외부 접속 |  | `enroll-page-web`, `cli-access` |
| W140 | settings section | 앱 내려받기 QR 만들기 | 설정 > 폰과 외부 접속 |  | `app-download-web` |
| W141 | settings section | 형식 검증 도구 설치/스위치 | 설정 > 보안검사 |  | `settings-i18n-web`, `settings-i18n-web` |
| W142 | settings section | 메시지 검사 스위치 | 설정 > 보안검사 |  | `settings-i18n-web`, `formal-verification` |
| W143 | settings section | 결과물 검사 스위치 | 설정 > 보안검사 |  | `heavy-slots-web`, `settings-i18n-web` |
| W144 | settings section | 'i' 설명 버튼 셋(메시지 검사, 결과물 검사, 헤비슬롯) | 설정 > 음성 |  | `voice-web`, `tooltip-web` |
| W145 | settings section | 기억한 값 목록 다시 읽기 | 설정 > 보안검사 |  | `security-web` |
| W146 | settings section | 기억한 값 전체 삭제 | 설정 > 보안검사 |  | `security-web` |
| W147 | settings section | 저장소 검사에도 허용 토글 / 개별 삭제 | 설정 |  | `security-web` |
| W148 | settings section | 삭제 확인 | 설정 > 보안검사 |  | `security-web` |
| W149 | settings section | 삭제 취소(유지) | 설정 > 보안검사 |  | `security-web` |
| W150 | settings section | 보안 기준 추가 form | 설정 > 보안검사 |  | 실제 브라우저에서 누름 |
| W151 | settings section | 보안 기준 입력 | 설정 > 보안검사 |  | `security-web` |
| W152 | settings section | 보안 기준 추가 | 설정 > 보안검사 |  | `security-web` |
| W153 | settings section | 보안 기준 다시 읽기 | 설정 > 보안검사 |  | `security-web` |
| W154 | settings section | 보안 기준 항목 삭제 → 확인 | 설정 > 보안검사 |  | `security-web` |
| W155 | settings section | 보안 기준 삭제 유지 | 설정 > 보안검사 |  | `security-web` |
| W156 | settings section | 알림 수준 | 설정 > 알림과 대화 |  | 실제 브라우저에서 누름 |
| W157 | settings section | main 자동 계속(goal) | 설정 > 알림과 대화 |  | `heavy-slots-web` |
| W158 | settings section | 헤비슬롯 자동 조절 | 설정 > 자동 실행 |  | `tooltip-web`, `heavy-slots-web` |
| W159 | settings section | 예약 추가 | 설정 > 자동 실행 |  | `scheduled-runs-web` |
| W160 | settings section | 예약 켜기/끄기 | 설정 |  | 실제 브라우저에서 누름 |
| W161 | settings section | 예약 편집/시험 실행/지금 실행/최근 기록/삭제 | 설정 > 업데이트와 정리 |  | `accounts-web`, `enroll-page-web` |
| W162 | settings section | 예약 삭제 확인/유지 | 설정 > 보안검사 |  | `agent-web`, `fonts-web` |
| W163 | settings section | 최근 기록의 작업 ID 복사 | 설정 |  | `scheduled-runs-web`(작업 ID 복사) |
| W164 | settings section | 예약 폼: 이름, 종류, 내용, 주기, 날짜·요일, 시각, 폴더, 시간 한도, 저장, 취소 | 설정 |  | 실제 브라우저에서 누름 |
| W165 | settings section | 예약 목록 읽기 실패 다시 시도 | 설정 > 자동 실행 |  | `scheduled-runs-web` |
| W166 | settings section | 정리: 전체 선택 | 설정 > 업데이트와 정리 |  | `gc-web`, `scheduled-runs-web` |
| W167 | settings section | 정리: 항목 선택 | 설정 > 업데이트와 정리 |  | `gc-web` |
| W168 | settings section | 정리 기록 보기/숨기기 | 설정 > 업데이트와 정리 |  | `gc-web` |
| W169 | settings section | 선택 항목 정리 | 설정 > 업데이트와 정리 |  | `gc-web` |
| W170 | settings section | 업데이트 남은 파일 자동 정리 스위치 | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W171 | settings section | 자동 정리 주기 | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W172 | settings section | 직접 주기 form | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W173 | settings section | 직접 주기 일수 | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W174 | settings section | 직접 주기 저장 | 설정 > 업데이트와 정리 |  | 실제 브라우저에서 누름 |
| W175 | agents | 보기 전환: 목록 | 에이전트 창 |  | `agent-web`, `tour-web` · 잠긴 기능(`test:parked`) |
| W176 | agents | 보기 전환: 공통 기본값 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W177 | agents | 보기 전환: 보관함 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W178 | agents | 에이전트 창 닫기 | 에이전트 창 |  | `agent-web`, `tour-web` · 잠긴 기능(`test:parked`) |
| W179 | agents | 지금 적용 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W180 | agents | 상태 문구 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W181 | agents | 잠김 안내 | 에이전트 창 |  | `agent-lock-web`, `agent-lock-web` · 잠긴 기능(`test:parked`) |
| W182 | agents | 새 에이전트 | 에이전트 창 |  | `tour-web`, `tour-web` · 잠긴 기능(`test:parked`) |
| W183 | agents | 임시 저장 펼치기, 불러오기, 버리기(확인/취소) | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W184 | agents | 목록 행: 대화 열기 / 편집 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W185 | agents | 편집 form 저장/만들기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W186 | agents | 편집 필드: 스위치/선택/입력/textarea, 재정의 지우기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W187 | agents | 모델 선택(다시 시도 포함) | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W188 | agents | 스킬 선택: 검색, 체크, 다시 시도 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W189 | agents | 협업 대상 선택 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W190 | agents | 할 수 없는 일(고정 꺼짐 스위치) | 설정 > 화면과 언어 |  | `gc-web`, `tour-web` |
| W191 | agents | 할 수 있는/없는 일 미리보기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W192 | agents | 역할 안내 펼치기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W193 | agents | 역할 지시문 / 원문 설정 textarea | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W194 | agents | 복제 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W195 | agents | 삭제: 열기, 이름 입력, 삭제, 유지 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W196 | agents | 지식 파일 올리기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W197 | agents | 올리기 다시 시도, 진행 막대 | 에이전트 창 |  | 잠긴 기능(`test:parked`) |
| W198 | agents | 파일 내려받기 / 삭제(확인·취소) | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W199 | agents | 삭제한 파일 펼치기, 되살리기 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W200 | agents | 마지막 일일 기록 i | 설정 > 음성 |  | `agent-web`, `voice-web` |
| W201 | agents | 도구 권한: 스위치(회수), 범위 편집, 회수 | 에이전트 창 |  | `agent-tool-web`, `agent-tool-blocked-web` · 잠긴 기능(`test:parked`) |
| W202 | agents | 도구 범위 편집 저장/취소 | 에이전트 창 |  | `agent-tool-web` · 잠긴 기능(`test:parked`) |
| W203 | agents | 도구 검색해 추가 | 에이전트 창 |  | `agent-tool-web`, `agent-tool-names` · 잠긴 기능(`test:parked`) |
| W204 | agents | 모두 회수(확인), 확인함 열기, 다시 시도, 검색으로 이동 | 에이전트 창 |  | `agent-tool-web`, `agent-tool-names` · 잠긴 기능(`test:parked`) |
| W205 | agents | 보관함 되살리기 / 새 ID로 / 취소 | 에이전트 창 |  | `agent-web` · 잠긴 기능(`test:parked`) |
| W206 | manual | 매뉴얼 언어 전환 | 매뉴얼 창 |  | `manual` |
| W207 | manual | 매뉴얼 닫기 | 매뉴얼 창 |  | `tour-web`, `manual` |
| W208 | manual | 매뉴얼 본문 링크: 절 이동·언어 링크 | 매뉴얼 창 |  | `manual` |
| W209 | manual | 다른 화면의 매뉴얼 절 링크 | 매뉴얼 창 |  | `tour-web`, 실제 브라우저의 안내 투어 마지막 단계 |
| W210 | manual | 읽기 상태·오류 | 매뉴얼 창 |  | 실제 브라우저에서 누름 |
| W211 | session dialog | 새 세션 카드(dialog): 이유, 옮길 것, 멈출 것 | 창(그대로) |  | `force-session-web` |
| W212 | session dialog | 그래도 바꾸기 | 창(그대로) |  | `force-session-web` |
| W213 | session dialog | 취소 | 창(그대로) |  | `force-session-web` |
| W214 | tour | 투어 말풍선(dialog) | 안내 투어 |  | `tour-web`, `tour-web` |
| W215 | tour | 다음 | 안내 투어 |  | `tour-web`, `tour-web` |
| W216 | tour | 건너뛰기 | 안내 투어 |  | `tour-web`, `tour-web` |
| W217 | tour | 매뉴얼 링크 / 외부 사이트 링크 | 안내 투어 |  | `tour-web`, `tour-web` |
| W218 | tour | 강조 영역 조작으로 넘어가기 | 안내 투어 |  | `tour-web`, `tour-web` |
| W219 | tour | 폰의 임시 서랍 | 창(그대로) | 폰에는 아래 메뉴가 늘 보여서 서랍이 필요 없습니다. 투어가 단계마다 화면을 엽니다 | `gc-web`, `gc-web` |
| W220 | setup | 첫 설정 3단계 화면(계정→폰→완료) | 설정 | 마지막 단계는 실제로 읽은 상태를 목록으로 보여 줍니다 | `gc-web`, `look-web` |
| W221 | setup | 이전 | 설정 |  | `onboarding-web`, `onboarding-web` |
| W222 | setup | 지금은 건너뛰기 | 설정 |  | `onboarding-web`, `onboarding-web` |
| W223 | setup | 다음/마치기 | 설정 |  | `onboarding-web`, `onboarding-web` |
| W224 | bootstrap page | 언어 선택 | 설치 화면 |  | `bootstrap-page-web`(언어 단계) |
| W225 | bootstrap page | 권한 동의 입력, 동의, 거절 | 설치 화면 |  | `bootstrap-page-web` |
| W226 | bootstrap page | 라이선스 전문, 동의, 거절 | 설치 화면 |  | `bootstrap-page-web` |
| W227 | bootstrap page | 엔진 설치/다시 시도, 단계·대기 문구·오류 | 설치 화면 |  | `bootstrap-page-web`, `work` |
| W228 | bootstrap page | 게이트웨이 시작 | 설치 화면 |  | `bootstrap-page-web`, `update-handoff` |
| W229 | bootstrap page | 단계 목록, 종료 화면 | 설치 화면 |  | `logo-web`, `tour-web` |
| W230 | enrollment wait | 폰 요청의 대기: 번호, 남은 시간, 결과, 허용/거절 | 기기 등록 화면 |  | `enroll-page-web`, `enroll-page-web` |

## 목록에 없던 새 기능 (2026-12-30, 묶음 브랜치 6d4bf0c66 기준)

| 기능 | 자리 | 그것을 다루는 시험 |
|---|---|---|
| 화면 테마 고르기(밝게, 어둡게, 기기 설정) | 설정 > 화면과 언어 (`theme-choice`) | `look-web` |
| 화면 효과 고르기(저사양, 기본, 고사양). 저사양 스위치가 바뀐 것이고, 전에 켜 둔 저사양은 그대로 남음 | 설정 > 화면과 언어 (`spec-choice`) | `look-web`, `settings-i18n-web` |
| 단계마다 다른 로고. 열린 메뉴에서 일어나는 일을 로고의 지그가 보여 줌 | 메뉴의 왼쪽 위 | `logo-web`, `logo-state-web` |
| 별 모양 지그와 미니가 상태를 자세로 보여 주는 작업 상태 그림(개선 934) | 작업 상태(오른쪽 칸, 크게는 작업 현황) | `zig-web` |
| 폰트 고르기 | 설정 > 화면과 언어 (`font-settings`) | `fonts-web` |
| AI 구독 사용량(사용, 남음 전환) | 오른쪽 칸 위, 접으면 좁은 줄 | `insight-web`, `usage-web` |
| 작업 현황 메뉴와 작업의 자세한 정보 | 메뉴 > 작업 현황 | `workpage-web` |
| 기다리는 작업의 까닭(버그 931) | 작업 상태의 카드와 작업의 자세한 정보 | `work-hold`, `workpage-web` |
