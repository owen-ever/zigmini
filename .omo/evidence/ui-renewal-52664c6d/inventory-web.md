# 웹 클라이언트 기능·조작 목록 (재디자인 누락 방지용)

- 기준: HEAD `f593c8164`. 이전 목록의 기준은 `b91e1e436`입니다.
- 근거는 코드를 읽어 확인했습니다. 게이트웨이를 띄우거나 화면을 눌러 보지 않았습니다.
- 마지막 열: **신규**=기준 이후 생김, **변경**=기준 이후 동작·모양이 바뀜, -=그대로.
- 폭 조건: ≤1280px 확인함을 열면 사이드바 312px, ≤900px 사이드바 200px·이벤트 패널/생각 과정 숨김, ≤640px 사이드바 숨김, ≤560px 확인함 전체 화면 (web/style.css:410-424, :826-835).

## 기능 표 (230행)

| id | 영역 | 이름 | 여는/조작 방법 | DOM id/selector | file:line | 보이는 조건 | b91e1e436 이후 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| W001 | header | 지그 얼굴: 작업 상태 열기/채팅 복귀 | 클릭, Enter/Space. 폰은 화면 전환, 넓은 화면은 작업 상태로 초점 | `#toggle-status` (`#head-avatar`) | web/app.js:462 | 항상 | - |
| W002 | header | 에이전트 대화 머리: 아이콘, 이름 | 자동 | `#agent-head` `#agent-head-icon` `#agent-head-name` | web/app.js:6749 | 에이전트 대화를 열었을 때 | - |
| W003 | header | 에이전트 정의 변경 안내 | 자동 | `#agent-stale` `#agent-stale-text` | web/index.html:63 | 정의가 바뀐 에이전트 대화 | - |
| W004 | header | 대화 thread 표시 | 자동 | `#conv-thread` | web/app.js:1598 | 640px 이하 숨김 | - |
| W005 | header | 세션 교체 중/강제 교체 예약/대기 시각 | 자동 | `#session-transition` | web/index.html:70 | 세션 교체 중. 교체 중에는 보내기가 막힘(app.js:2532) | - |
| W006 | header | 엔진 데이터 스키마 안내 | 자동 | `#schema-notice` | web/app.js:499 | health의 omo가 schema_too_new | - |
| W007 | header | 새 버전 안내 | 클릭하면 설정 열기 | `#update-notice` | web/app.js:5682 | 새 버전이 있을 때(app.js:5535) | - |
| W008 | header | 모델 선택(전역, 대화별, '전역 모델 따르기', 지정모델) | 선택 상자 | `#model-select` | web/app.js:2371 | 엔진 준비 전, 바꿀 수 없는 대화에서는 비활성(app.js:2330) | - |
| W009 | header | (지정모델) 표시 | 자동 | `#model-designated` | web/app.js:2280 | 전용 모델이 지정된 대화 | - |
| W010 | header | 대기 중인 모델 변경, 변경 실패 문구 | 자동, title | `#model-pending` | web/app.js:2322 | 대기 또는 실패가 있을 때 | - |
| W011 | header | 새 세션 / '새 세션으로 적용' | 클릭. 에이전트는 브라우저 confirm, main은 막혔을 때 카드 | `#rotate-session` | web/app.js:3252 | 항상. 정의 변경 시 강조(app.js:6749) | 변경 |
| W012 | header | 음성 전체 켜기/끄기 | 클릭, 채팅 명령 /voice on\|off | `#toggle-voice` | web/app.js:3769 | 음성 불가 게이트웨이(Windows)에서는 비활성 | 변경 |
| W013 | header | 음성 불가 이유 설명 | 클릭으로 열기, Esc나 바깥 클릭으로 닫기 | `#voice-why` `#voice-unsupported` | web/voice.js:104 | 게이트웨이가 음성 불가라고 답할 때만 | 신규 |
| W014 | header | 음성 설치(진행, 다시 시도) | 클릭 | `#voice-install` | web/app.js:4302 | 설치가 필요할 때만(app.js:4272) | - |
| W015 | header | 박수 감지 | 클릭, /clap on\|off. 박수 두 번은 호출어 켜고 끄기 | `#toggle-clap` | web/app.js:3647 | .voice-off, .no-mic이면 숨김 | - |
| W016 | header | 호출어 | 클릭, /wake on\|off, '귀 닫아'(끄기) | `#toggle-wake` | web/app.js:3567 | .voice-off, .no-mic이면 숨김 | - |
| W017 | header | 음성 답변(TTS) | 클릭, /tts on\|off | `#toggle-tts` | web/app.js:2224 | .voice-off이면 숨김 | - |
| W018 | header | 확인함 열기/닫기, 개수 배지 | 클릭, Ctrl+C(선택한 글이 없을 때) | `#toggle-inbox` `#inbox-badge` | web/app.js:5458 | 항상. 배지는 0이면 숨김(app.js:4520) | - |
| W019 | header | 이벤트 패널 켜기/끄기 | 클릭, Ctrl+E | `#toggle-dev` | web/app.js:3359 | 640px 이하 버튼 숨김. 900px 이하는 패널이 안 보임(style.css:418) | - |
| W020 | header | 에이전트 관리 열기 | 클릭 | `#toggle-agents` | web/app.js:8754 | 잠김이면 창에 안내만(agent-lock.js:41) | - |
| W021 | header | 설정 열기/닫기 | 클릭 | `#toggle-settings` | web/app.js:6225 | 항상 | - |
| W022 | notice rows | 마지막으로 보낸 글 줄 | 클릭, Enter, Space로 펼침 | `#last-sent` | web/app.js:1669 | 보낸 글이 있을 때 | - |
| W023 | notice rows | 새 폰 연결 요청 줄: 번호, 허용, 거절 | 버튼 클릭 | `#device-requests` `.device-request` `[data-action=approve\|deny]` | web/app.js:2984 | 폰이 요청할 때. Home Wi-Fi 암호화 연결(이 컴퓨터에서만 응답) | 신규 |
| W024 | notice rows | 연결 요청 음성 알림 영역 | 자동(화면에는 안 보임) | `#device-request-alert` | web/index.html:94 | 항상(sr-only) | 신규 |
| W025 | notice rows | 연결 끊김 줄 | 자동 | `#conn-lost` | web/app.js:2418 | 640px 이하, 확인함이 닫혀 있고 재연결 대기 중(style.css:323) | 신규 |
| W026 | notice rows | 툴팁 | 마우스 올리기(터치 제외), 키보드 초점, Esc로 닫기 | `.zgw-tip[role=tooltip]` | web/tooltip.js:64 | data-tip-keep 요소. 투어 중에는 숨김 | - |
| W027 | messages | 대화 목록 스크롤, 이전 기록 자동 로드 | 스크롤 | `#messages` | web/app.js:649 | 항상 | - |
| W028 | messages | 이전 내 메시지 | 클릭 | `#nav-prev` | web/app.js:727 | 항상 | - |
| W029 | messages | 다음 내 메시지 / 맨 아래 | 클릭, **더블클릭**은 맨 아래 고정 | `#nav-next` | web/app.js:739 | 항상 | - |
| W030 | messages | 메시지 머리: 이름, 시각, 꼬리표, 읽음 | 자동 | `.msg-head` `.msg-tag` `.msg-read` | web/app.js:745 | 메시지마다 | - |
| W031 | messages | 생각 과정 접기/펼치기 | summary 클릭 | `details.thinking` | web/app.js:884 | 이벤트 패널을 연 동안만. 900px 이하 숨김(style.css:416) | - |
| W032 | messages | 도구 진행 줄 | 자동 | `.progress` | web/app.js:903 | 위와 같음 | - |
| W033 | messages | Markdown 링크(새 탭) | 클릭 | `.msg-text a` | web/app.js:810 | 링크가 있을 때 | - |
| W034 | messages | 코드 블록·인용문 복사 버튼 | 클릭 | `button.block-copy` `.code-block` | web/blockcopy.js:49 | 코드/인용이 있는 채팅 메시지 | 신규 |
| W035 | messages | 고른 글 자동 복사 + 알림 | 마우스로 선택(mouseup) | `#messages`, `.copy-toast` | web/autocopy.js:53 | 메시지 안 선택 | - |
| W036 | messages | 도식: 노드/선 강조, 선택 해제 | 클릭, Enter, Space, Esc | `.chat-diagram` `[data-node]` `[data-edge]` | web/diagram.js:632 | 도식 블록이 있을 때 | - |
| W037 | messages | 도식 원문 펼치기 | summary 클릭 | `.diagram-source` | web/diagram.js:592 | 도식마다 | - |
| W038 | messages | 답변 통계(TPS 등) | 자동 | `.turn-stats[role=note]` | web/turn-stats.js:23 | 통계가 온 답변 | - |
| W039 | messages | 보낸 이미지 새 탭 열기 | 클릭 | `.msg a[href^=/api/media/]` | web/app.js:2740 | 이미지 메시지 | - |
| W040 | messages | 보낸 파일 내려받기/회수/사용 불가 | 클릭 | 첨부 행의 링크·회수 버튼 | web/attachments.js:151 | 파일을 보낸 메시지 | - |
| W041 | messages | 아직 확인 안 된 보낸 글(보내는 중/실패/알 수 없음) | 자동 | `.outbox` `.msg.sending` `.msg.undelivered` | web/app.js:683 | 게이트웨이 확인 전 | 신규 |
| W042 | messages | 실패한 글 다시 보내기 / 지우기 | 버튼 클릭 | `.outbox-actions button` | web/app.js:674 | 실패 또는 알 수 없음 상태 | 신규 |
| W043 | messages | 메시지 참조 추가 | '참조' 버튼 클릭 또는 메시지 **오른쪽 클릭** | `.msg-ref-btn`, `.msg[data-ref-seq]` | web/app.js:2519 | 최대 개수까지. 640px 이하/hover 없음에서 늘 보임 | - |
| W044 | messages | 보낸 메시지의 참조 인용 | 자동 | `.msg-refs` `.msg-ref` | web/reference.js:217 | 참조를 붙여 보낸 글 | - |
| W045 | messages | 턴 시작·종료, 알림, 오류 줄 | 자동 | `.system` `.system.error` | web/app.js:793 | 이벤트 발생 시 | - |
| W046 | messages | 오류 줄의 '다시 로그인' | 클릭하면 설정의 계정 구역 | `.system.error .text-btn` | web/app.js:801 | 로그인이 필요한 오류 | - |
| W047 | messages | 승인/질문 카드: 선택지 | 클릭(토글, 다중 선택) | `.approval .approval-options button` | web/app.js:4644 | 요청이 올 때(채팅과 확인함) | - |
| W048 | messages | 승인/질문 카드: 직접 입력 | textarea 입력 | `textarea.approval-input` | web/app.js:4672 | input/editor/question 형식. 선택과 직접 입력은 서로 잠금(app.js:4612) | 변경 |
| W049 | messages | 승인/질문 카드: 덧붙일 말 | textarea 입력 | `textarea.approval-input`(comment) | web/app.js:4725 | question 형식 | - |
| W050 | messages | 구형 카드: 보내기/취소/예/아니오/허용 선택 | 버튼 | `.approval-actions .btn` | web/app.js:1137 | 결정 기록이 없는 요청 | - |
| W051 | messages | 카드 주 버튼(보내기/다시 보내기/현재 상황 확인/최신 내용 확인) | 버튼 | `.approval-actions` `.inbox-actions` | web/app.js:4777 | 결정 상태에 따라 | - |
| W052 | messages | 카드 오류 시 다시 시도 | 버튼 | `.approval-state .text-btn` | web/app.js:1006 | 상세 읽기 실패 | - |
| W053 | messages | 카드 상태 문구(닫힘·만료·대체·Git 카드 종료 등) | 자동 | `.approval-state` | web/app.js:1047 | 해결·만료된 카드 | 변경 |
| W054 | messages | 보안 보류 카드: 보내고 기억 / 취소 / 상태 확인 | 버튼 | `.security-card` `.security-approve\|.security-cancel\|.security-refresh` | web/app.js:4037 | 비밀값이 잡힌 메시지·답변 | - |
| W055 | messages | 협업 카드: 요청 취소 / 다시 확인 | 버튼 | `.collaboration-card [data-action^=collaboration-]` | web/app.js:1359 | 협업 요청. 취소는 취소 가능할 때 | - |
| W056 | messages | 협업 카드: 파일 내려받기 | 버튼 | `[data-action=collaboration-download]` | web/app.js:1297 | 입력·결과 파일이 있을 때 | - |
| W057 | composer | 입력창 전체(form) | submit, 파일 끌어 놓기 | `#composer` | web/app.js:3057 | 항상 | - |
| W058 | composer | 글 입력 | 타이핑, Enter 보내기, Shift+Enter 줄바꿈, ↑/↓ 이전 글 | `#input` | web/app.js:3185 | 항상. 최대 높이 200px 자동 늘림 | - |
| W059 | composer | 보내기 / 호출어 자동 전송 카운트다운 | 클릭, Enter | `#send` | web/app.js:3490 | 항상 | - |
| W060 | composer | 중단 | 클릭, 말로 '헤이 헤이 헤이' | `#interrupt` | web/app.js:3237 | 일하는 중에만(app.js:202) | - |
| W061 | composer | 울트라 전송 | 클릭, Cmd/Ctrl+Enter, ↑로 초점 이동 | `#send-ultra` | web/sendmode.js:135 | 글이 있고 skill이 있을 때. 에이전트 대화 제외(app.js:2567) | 변경 |
| W062 | composer | 스웜 전송 | 클릭, Option/Alt+Enter, ↑/↓, Esc로 숨김 | `#send-swarm` | web/sendmode.js:144 | 위와 같음 | 변경 |
| W063 | composer | 이미지 첨부 버튼 | 클릭 | `#attach` | web/app.js:2869 | 항상(최대 4장, app.js:2591) | - |
| W064 | composer | 이미지 파일 선택(숨은 input) | 버튼이 엶. 붙여넣기, 끌어 놓기도 가능 | `#attach-input` | web/app.js:2870 | 숨김 | - |
| W065 | composer | 첨부 미리보기 삭제 × | 클릭 | `#attach-tray .attach-thumb button` | web/app.js:2755 | 첨부가 있을 때 | - |
| W066 | composer | @ 파일 선택 메뉴 | `@` 입력, ↑/↓, Enter/Tab, Esc, 클릭. 더 보기/다시 시도 | `#host-file-menu` `[role=option]` | web/attachments.js:328 | 게이트웨이가 지원할 때 | - |
| W067 | composer | 문서 칩: 다시 시도, 인코딩 선택, × | 버튼, select | `#document-tray .document-chip` `#document-note` | web/attachments.js:373 | 파일을 고른 뒤 | - |
| W068 | composer | 문서 다시 제출 | 버튼 | `#document-tray` 안 | web/attachments.js:390 | 제출이 실패·대기일 때 | - |
| W069 | composer | 슬래시 명령 메뉴 | `/` 입력, ↑/↓, Tab/Enter, Esc, 클릭 | `#slash-menu` | web/app.js:3113 | 입력이 `/단어` 하나일 때 | - |
| W070 | composer | 채팅 명령: tts/wake/clap/voice on·off, /옵션, /read, /기기, /기기 삭제 N | 입력 후 Enter(명령어 해석) | `#input` | web/commands.js:23 | 음성 관련은 음성 상태에 따름. /usage, /compact 등 엔진 명령은 슬래시 메뉴 | - |
| W071 | composer | 메시지 참조 태그: × / Delete / Backspace | 클릭, 키 | `#ref-tray` `#ref-list .ref-tag` `#ref-note` | web/reference.js:173 | 참조를 추가했을 때 | - |
| W072 | composer | 마이크: 녹음→다시 눌러 전송 | 클릭 | `#mic` | web/app.js:3378 | .voice-off, .no-mic이면 숨김 | - |
| W073 | composer | 호출어 음성 명령과 3초 자동 전송, 취소 | 말하기, Esc, 입력 수정 | `#send.counting` | web/app.js:3495 | 호출어가 켜졌을 때 | - |
| W074 | composer | 쪽지 열기/닫기 | 클릭. 바깥 누르면 닫힘 | `#toggle-memo` | web/memo.js:170 | 항상 | - |
| W075 | memo | 쪽지 본문(자동 저장) | 입력, blur 저장 | `#memo-text` | web/memo.js:189 | 쪽지가 열렸을 때 | - |
| W076 | memo | 쪽지 이미지 추가 | 클릭 | `#memo-add-image` | web/memo.js:171 | 2장이면 비활성 | - |
| W077 | memo | 쪽지 이미지 선택(숨은 input), 붙여넣기, 끌어 놓기 | 파일 선택, paste, drop | `#memo-image-input` | web/memo.js:172 | 숨김 | - |
| W078 | memo | 저장 이미지 열기 / 삭제 | 클릭 | `#memo-images a, button` | web/memo.js:29 | 이미지가 있을 때 | - |
| W079 | memo | 쪽지 크기 조절 | 끌기 | `#memo-resize` | web/memo.js:196 | 쪽지가 열렸을 때 | - |
| W080 | memo | 쪽지 상태·개수 | 자동 | `#memo-status` `#memo-image-count` | web/index.html:102 | 쪽지 | - |
| W081 | sidebar | 엔진 배지(준비/확인 중/연결 중/끊김) | 자동 | `#omo-status` | web/app.js:2248 | 640px 이하 숨김 | - |
| W082 | sidebar | main 대화 고르기(대기 점) | 클릭 | `#conv-list li` | web/app.js:1623 | 640px 이하 숨김(투어 서랍 제외) | - |
| W083 | sidebar | 에이전트 대화 고르기(답변 중, 정의 변경, 대기 점) | 클릭 | `#agent-list li[data-conv]` | web/app.js:6721 | 잠김이면 안내 한 줄만 | - |
| W084 | sidebar | 에이전트 관리 ⋯ | 클릭 | `#agent-manage` | web/app.js:8753 | 640px 이하 숨김 | - |
| W085 | sidebar | 내 닉네임 바꾸기 | **더블클릭**, Enter 저장, Esc 취소, blur 저장 | `#owner-profile` | web/app.js:331 | 640px 이하 숨김 | - |
| W086 | sidebar | 기본 에이전트 이름 바꾸기 / 에이전트 편집 열기 | **더블클릭** | `#agent-profile` | web/app.js:353 | 에이전트 대화에서는 편집 창 | - |
| W087 | sidebar | 아이콘 편집 팝업: 고르기, 저장, 기본값, 취소 | 아이콘 **더블클릭**, Esc·바깥 클릭 | `#agent-profile .agent-avatar`, `.icon-editor[role=dialog]` | web/agent-icon.js:61 | main 대화 | - |
| W088 | sidebar | 게이트웨이 연결 상태 글 | 자동 | `#conn-status` | web/app.js:2418 | 640px 이하 숨김 | - |
| W089 | work status | 작업 상태 접기/펼치기 | 클릭 | `#work-status-fold` | web/app.js:433 | 640px 이하의 전체 화면에서는 숨김 | - |
| W090 | work status | 채팅으로 돌아가기 | 클릭, Esc, 브라우저 뒤로 | `#status-back` | web/app.js:470 | 640px 이하 status-open | - |
| W091 | work status | 작업 카드 자세히(모델, 헤비슬롯) | 마우스 올리기, 키보드 초점 | `.ws-node` `#work-status-tip` | web/workstatus.js:686 | 작업이 있을 때 | - |
| W092 | work status | 끝난 작업 칸 비우기 | 클릭, Enter, Space | `.ws-node.ws-dismissable[role=button]` | web/workstatus.js:825 | 완료·취소 칸 | - |
| W093 | work status | 작업 ID 복사 + 알림 | 카드 **오른쪽 클릭** | `#work-status-graph`, `.ws-id-toast` | web/workid.js:93 | 작업 카드 위 | - |
| W094 | work status | 상태 표시(진행, 입력 대기, 다음 지시 대기, 멈춤, 응답 없음 등) | 자동 | `#work-status-graph` `.ws-node-state` | web/workstatus.js:805 | 작업마다 | 변경 |
| W095 | work status | 헤비슬롯 표시, 사용자·지그 허브 그림, 빈 칸 | 자동 | `.ws-heavy` `.ws-pub` `.ws-hub` `.ws-slot-empty` | web/workstatus.js:764 | 접히지 않았을 때 | - |
| W096 | work status | 요약 문구, +N 대기, 화면낭독용 목록 | 자동 | `#work-status-caption` `#work-status-more` `#work-status-list` | web/workstatus.js:870 | 항상 | - |
| W097 | inbox | 확인함 닫기 | ×, Esc. Tab 초점 가둠 | `#inbox-close` | web/app.js:5468 | 열렸을 때. 560px 이하 전체 화면(style.css:833) | - |
| W098 | inbox | 목록 더 보기 | 클릭 | `#inbox-more` | web/app.js:5469 | 다음 쪽이 있을 때 | - |
| W099 | inbox | 요약, 상태, 빈 목록, 오프라인·실패 다시 시도 | 자동, 버튼 | `#inbox-summary` `#inbox-status` `#inbox-list` | web/app.js:4530 | 열렸을 때 | - |
| W100 | inbox | 선택지·직접 입력·덧붙일 말로 답하기 | 버튼, textarea | `.inbox-item .approval-options, textarea` | web/app.js:4628 | 답할 수 있는 항목 | - |
| W101 | inbox | 예전 선택지·유실/미확인 답 참고 | 자동 | `.inbox-choices` `.inbox-reference` | web/app.js:4741 | 해당 항목 | - |
| W102 | inbox | 삭제 → 확인(삭제/그대로 두기) | 버튼 | `.inbox-dismiss-open` `-confirm` `-keep` | web/app.js:5150 | 삭제 가능한 항목 | - |
| W103 | inbox | 원문 보기 | 클릭(560px 이하는 확인함 닫음) | `.inbox-actions .link-btn` | web/app.js:4805 | 확인함 항목 | - |
| W104 | inbox | 대화 맥락 펼치기 | summary 클릭 | `details.inbox-context` | web/app.js:4828 | 맥락이 있을 때 | - |
| W105 | inbox | 도구 사용 허가 선택 | 버튼 | `.inbox-tool-choices [data-choice]` | web/app.js:4863 | 도구 허가 항목 | - |
| W106 | inbox | 기존 도구 권한 확인: 항목별 허용/거부, 적용, 취소 | 버튼 | `.inbox-tool-migration-choice` `[data-choice=apply\|cancel]` | web/app.js:4892 | 권한 이전 항목 | - |
| W107 | inbox | 파일 읽기 검토 선택, 처리 뒤 지우기 | 버튼 | `.kind-artifact-review` `.inbox-review-hide` | web/app.js:4973 | 협업 파일에서 값이 잡힘 | - |
| W108 | inbox | 보안 보류 항목(채팅 카드와 같은 버튼 + 삭제) | 버튼 | `.security-inbox-item` | web/app.js:4133 | 보류 항목 | - |
| W109 | events panel | 이벤트 지우기 | 클릭 | `#clear-dev` | web/app.js:3360 | 패널이 열렸을 때, 901px 이상 | - |
| W110 | events panel | 이벤트 행 펼쳐 JSON 보기 | summary 클릭 | `#dev-log details.ev` | web/app.js:573 | 패널 | - |
| W111 | settings section | 설정 닫기 | ×, Esc, 바깥 클릭. Tab 초점 가둠 | `#settings-close`, `#settings` | web/app.js:6226 | 열렸을 때. 640px 이하 전체 화면 | - |
| W112 | settings section | 매뉴얼 열기 | 클릭 | `#manual-open` | web/app.js:6316 | 설정 | - |
| W113 | settings section | UI 언어 | select | `#ui-language` | web/app.js:143 | 설정 > 언어 | - |
| W114 | settings section | 안내 투어 다시 보기 | 클릭 | `#tour-replay` | web/app.js:8922 | 설정 > 안내 투어 | - |
| W115 | settings section | 업데이트 확인 | 클릭 | `#update-check` | web/app.js:5674 | 설정 > 업데이트 | - |
| W116 | settings section | 업데이트 실행 | 클릭 | `#update-run` | web/app.js:5675 | 업데이트 가능할 때. 답할 질문이 있으면 비활성(app.js:5563) | - |
| W117 | settings section | 업데이트 전 확인함 열기 | 클릭 | `#update-questions-open` | web/app.js:5677 | 답할 질문이 있을 때 | - |
| W118 | settings section | 동의 입력 | 텍스트 입력 | `#update-ask-input` | web/index.html:194 | 동의가 필요할 때(app.js:5616) | - |
| W119 | settings section | 동의/계속/강제 업데이트 버튼 | 클릭 | `#update-ask-go` | web/app.js:5676 | 동의·스키마·작업 중 확인 | - |
| W120 | settings section | 버전, 진행, 오류, 경고, 변경 내용 링크 | 링크 클릭, 나머지 자동 | `#update-current` `#update-latest` `#update-changelog` `#update-progress` `#update-warning` | web/app.js:5544 | 설정 > 업데이트 | - |
| W121 | settings section | 모델 계정: 로그인 / 계정 추가 | 클릭 | `#accounts [data-provider] .account-head` | web/accounts.js:684 | 설정 > 계정. 원격 주소는 상태만(accounts.js:740) | - |
| W122 | settings section | 모델 계정: API 키 입력/바꾸기, 저장, 닫기, 키 삭제 | 버튼, form | `.account-key` | web/accounts.js:691 | 키를 지원하는 제공자 | - |
| W123 | settings section | 모델 계정: 다시 로그인, 시험, 고정, 순서 ↑↓, 제거 | 버튼 | `.account-row .account-actions` | web/accounts.js:632 | 저장 계정마다(읽기 전용 제외) | - |
| W124 | settings section | 모델 계정: 제거 확인/유지 | 버튼 | `.inbox-dismiss` | web/accounts.js:617 | 제거를 누른 뒤 | - |
| W125 | settings section | 모델 계정: 로그인 진행(링크, 선택지, 입력, 취소) | 링크, 버튼, form, details | `.account-prompt`류 | web/accounts.js:592 | 로그인 진행 중 | - |
| W126 | settings section | 모델 계정: 터미널 전용 도움말 펼치기, 명령 복사, i | 클릭 | `terminal-only`, `copy-command` 버튼 | web/accounts.js:680 | 터미널에서만 로그인 가능한 제공자 | 신규 |
| W127 | settings section | 모델 계정: 다른 제공자 펼치기, 불러오기 다시 시도 | summary, 버튼 | `#accounts-body` | web/accounts.js:727 | 계정 구역 | - |
| W128 | settings section | 폰 등록 QR 만들기 | 클릭 | `#enroll-renew` `#enroll-qr` `#enroll-left` | web/app.js:6227 | 접속 주소가 정해졌을 때. 10분 유효 | 변경 |
| W129 | settings section | 등록 글 복사 | 클릭 | `#enroll-copy` | web/app.js:6228 | QR이 보일 때 | 신규 |
| W130 | settings section | 등록 상태·안내 문구 | 자동 | `#enroll-message` `#enroll-note` | web/app.js:5506 | 설정 > 기기 등록 | 변경 |
| W131 | settings section | 설정 안 폰 연결 요청 카드: 허용/거절 | 버튼 | `#enroll-requests .enroll-request` | web/app.js:2955 | 폰이 요청할 때 | 신규 |
| W132 | settings section | 등록된 기기: 등록 취소(두 번 눌러 확정) | 버튼 | `#device-list .device-revoke` | web/app.js:5479 | 설정 > 기기 | - |
| W133 | settings section | 재등록 필요 안내 | 자동 | `#device-reenroll` `.device-reenroll` | web/app.js:5492 | 재등록이 필요한 기기 | 신규 |
| W134 | settings section | 외부 접속 form | submit | `#access-form` | web/app.js:5826 | 설정 > 외부 접속 | - |
| W135 | settings section | 접속 방식 선택 | select | `#access-choice` | web/app.js:5805 | 항상 | - |
| W136 | settings section | 자기 도메인 입력 | url 입력 | `#access-domain` | web/app.js:5716 | '자기 도메인'을 골랐을 때 | - |
| W137 | settings section | 접속 방식 바꾸기 | 클릭 | `#access-save` | web/app.js:5826 | 확인 중 비활성 | - |
| W138 | settings section | 윈도우 방화벽 승인 다시 묻기 | 클릭 | `#access-ask` | web/app.js:5830 | 방화벽이 막고 다시 물을 수 있을 때 | 신규 |
| W139 | settings section | 현재 주소, 문제, Home Wi-Fi 설명, 결과 | 자동 | `#access-current` `#access-problem` `#access-note` `#access-message` | web/app.js:5722 | 설정 | 변경 |
| W140 | settings section | 앱 내려받기 QR 만들기 | 클릭 | `#apk-renew` `#apk-qr` `#apk-left` `#apk-version` `#apk-message` | web/app.js:5881 | APK가 있고 주소가 정해졌을 때. Home Wi-Fi only는 GitHub 릴리스 링크 | 변경 |
| W141 | settings section | 형식 검증 도구 설치/스위치 | 버튼, switch | `#formal-verification` `#formal-tools` | web/app.js:3912 | 지금은 숨김(app.js:4004) | - |
| W142 | settings section | 메시지 검사 스위치 | switch | `#toggle-security` | web/app.js:4266 | 설정 > 보안검사 | - |
| W143 | settings section | 결과물 검사 스위치 | switch | `#toggle-repo-security` | web/app.js:3815 | 설정 > 보안검사 | - |
| W144 | settings section | 'i' 설명 버튼 셋(메시지 검사, 결과물 검사, 헤비슬롯) | hover·초점 | `.info-tip[data-i18n-tip]` | web/index.html:246 | 설정 | - |
| W145 | settings section | 기억한 값 목록 다시 읽기 | 클릭 | `#security-allowed-refresh` | web/app.js:4194 | 오프라인·작업 중 비활성 | - |
| W146 | settings section | 기억한 값 전체 삭제 | 클릭 | `#security-allowed-clear` | web/app.js:4195 | 값이 있을 때 | - |
| W147 | settings section | 저장소 검사에도 허용 토글 / 개별 삭제 | 버튼(aria-pressed) | `.security-scope`, 행의 삭제 | web/app.js:4177 | 값마다. 자동 항목은 켤 수 없음 | - |
| W148 | settings section | 삭제 확인 | 클릭 | `#security-allowed-remove` | web/app.js:4197 | 삭제를 고른 뒤 | - |
| W149 | settings section | 삭제 취소(유지) | 클릭 | `#security-allowed-keep` | web/app.js:4196 | 삭제를 고른 뒤 | - |
| W150 | settings section | 보안 기준 추가 form | submit(Enter) | `#security-baseline-form` | web/app.js:4261 | 설정 | - |
| W151 | settings section | 보안 기준 입력 | 텍스트 | `#security-baseline-input` | web/app.js:4249 | 설정 | - |
| W152 | settings section | 보안 기준 추가 | 클릭 | `#security-baseline-add` | web/index.html:273 | 읽기 전 비활성(app.js:4223) | - |
| W153 | settings section | 보안 기준 다시 읽기 | 클릭 | `#security-baseline-refresh` | web/app.js:4262 | 설정 | - |
| W154 | settings section | 보안 기준 항목 삭제 → 확인 | 버튼 | `#security-baseline-list` 행, `#security-baseline-remove` | web/app.js:4264 | 항목마다(자동 항목 제외) | - |
| W155 | settings section | 보안 기준 삭제 유지 | 클릭 | `#security-baseline-keep` | web/app.js:4263 | 삭제를 고른 뒤 | - |
| W156 | settings section | 알림 수준 | select | `#notification-mode` | web/notifications.js:121 | 연결·읽기 전 비활성 | - |
| W157 | settings section | main 자동 계속(goal) | switch | `#toggle-main-goal` | web/app.js:3816 | 설정 | - |
| W158 | settings section | 헤비슬롯 자동 조절 | switch | `#toggle-heavy-slots` | web/app.js:3818 | 설정 | - |
| W159 | settings section | 예약 추가 | 클릭 | `#scheduled-runs-body` add 버튼 | web/schedules.js:604 | 한도 도달·폼 열림이면 비활성 | - |
| W160 | settings section | 예약 켜기/끄기 | switch | `.schedule-item [role=switch]` | web/schedules.js:559 | 예약마다 | - |
| W161 | settings section | 예약 편집/시험 실행/지금 실행/최근 기록/삭제 | 버튼 | `.schedule-item .update-buttons` | web/schedules.js:579 | 예약마다 | - |
| W162 | settings section | 예약 삭제 확인/유지 | 버튼 | `.inbox-dismiss` | web/schedules.js:501 | 삭제를 누른 뒤 | - |
| W163 | settings section | 최근 기록의 작업 ID 복사 | 버튼 | `.schedule-record button` | web/schedules.js:539 | 작업이 있는 기록 | - |
| W164 | settings section | 예약 폼: 이름, 종류, 내용, 주기, 날짜·요일, 시각, 폴더, 시간 한도, 저장, 취소 | form | `form.schedule-form` | web/schedules.js:370 | 추가·편집 중. 스크립트 종류는 Windows에서 비활성(schedules.js:453) | 변경 |
| W165 | settings section | 예약 목록 읽기 실패 다시 시도 | 버튼 | `#scheduled-runs-body` retry | web/schedules.js:612 | 실패 시 | - |
| W166 | settings section | 정리: 전체 선택 | 체크박스 | `#gc-all` | web/app.js:5905 | 고를 항목이 있을 때 | - |
| W167 | settings section | 정리: 항목 선택 | 체크박스 | `#gc-list input[type=checkbox]` | web/app.js:5916 | 선택 가능 항목 | - |
| W168 | settings section | 정리 기록 보기/숨기기 | 클릭 | `#gc-audit` `#gc-audit-list` | web/app.js:6041 | 설정 > 정리 | - |
| W169 | settings section | 선택 항목 정리 | 클릭 | `#gc-clean` `#gc-message` `#gc-summary` | web/app.js:6047 | 선택이 있을 때 | - |
| W170 | settings section | 업데이트 남은 파일 자동 정리 스위치 | switch | `#toggle-gc-auto` | web/app.js:6144 | 읽기 전 비활성 | - |
| W171 | settings section | 자동 정리 주기 | select | `#gc-auto-days` | web/app.js:6146 | 위와 같음 | - |
| W172 | settings section | 직접 주기 form | submit | `#gc-auto-custom` | web/app.js:6156 | '직접' 선택 시 | - |
| W173 | settings section | 직접 주기 일수 | number | `#gc-auto-custom-days` | web/index.html:339 | '직접' 선택 시 | - |
| W174 | settings section | 직접 주기 저장 | 클릭 | `#gc-auto-save` `#gc-auto-status` | web/index.html:340 | '직접' 선택 시 | - |
| W175 | agents | 보기 전환: 목록 | 클릭 | `#agents-nav-list` | web/app.js:8757 | 잠겨 있지 않을 때 | - |
| W176 | agents | 보기 전환: 공통 기본값 | 클릭 | `#agents-nav-defaults` | web/app.js:8757 | 잠겨 있지 않을 때 | - |
| W177 | agents | 보기 전환: 보관함 | 클릭 | `#agents-nav-trash` | web/app.js:8757 | 잠겨 있지 않을 때 | - |
| W178 | agents | 에이전트 창 닫기 | ×, Esc, 바깥 클릭, Tab 가둠 | `#agents-close` | web/app.js:8755 | 열렸을 때 | - |
| W179 | agents | 지금 적용 | 클릭 → confirm | `#agents-apply-now` | web/app.js:8756 | 바뀐 정의를 적용할 대상이 있을 때 | - |
| W180 | agents | 상태 문구 | 자동 | `#agents-status` | web/index.html:372 | 창 | - |
| W181 | agents | 잠김 안내 | 자동 | `.agent-locked-panel`, `.agent-locked` | web/agent-lock.js:41 | 게이트웨이 잠금 | - |
| W182 | agents | 새 에이전트 | 클릭 | `#pe-new` | web/app.js:6975 | 잠겨 있지 않을 때 | - |
| W183 | agents | 임시 저장 펼치기, 불러오기, 버리기(확인/취소) | 버튼 | `#pe-drafts-open` `#pe-draft-list` | web/app.js:6981 | 임시 저장이 있을 때 | - |
| W184 | agents | 목록 행: 대화 열기 / 편집 | 버튼 | `[data-act=open\|edit]` | web/app.js:7015 | 잠겨 있지 않을 때 | - |
| W185 | agents | 편집 form 저장/만들기 | submit | `#pe-form` `#pe-save` | web/app.js:8482 | 잠겨 있지 않을 때 | - |
| W186 | agents | 편집 필드: 스위치/선택/입력/textarea, 재정의 지우기 | switch, select, input, 버튼 | `#pe-field-*` `.pe-clear` | web/app.js:7072 | 잠겨 있지 않을 때 | - |
| W187 | agents | 모델 선택(다시 시도 포함) | select, 버튼 | `.pe-model-select` | web/app.js:7137 | 잠겨 있지 않을 때 | - |
| W188 | agents | 스킬 선택: 검색, 체크, 다시 시도 | search, checkbox | `.pe-skills` | web/app.js:7333 | 검색은 10개 초과 시 | - |
| W189 | agents | 협업 대상 선택 | checkbox | `.pe-targets` | web/app.js:7268 | 잠겨 있지 않을 때 | - |
| W190 | agents | 할 수 없는 일(고정 꺼짐 스위치) | 비활성 | `.pe-forbidden .switch` | web/app.js:7415 | 잠겨 있지 않을 때 | - |
| W191 | agents | 할 수 있는/없는 일 미리보기 | 자동 | `#pe-capabilities` | web/app.js:6402 | 에이전트·새로 만들기 | - |
| W192 | agents | 역할 안내 펼치기 | summary | `#pe-role-guide` | web/app.js:7488 | 에이전트 편집 | - |
| W193 | agents | 역할 지시문 / 원문 설정 textarea | 입력 | `#pe-body` `#pe-unknown` | web/app.js:8453 | 잠겨 있지 않을 때 | - |
| W194 | agents | 복제 | 클릭 | `#pe-clone` | web/app.js:8489 | 기존 에이전트 | - |
| W195 | agents | 삭제: 열기, 이름 입력, 삭제, 유지 | 버튼, 입력 | `#pe-delete-open` `#pe-delete-name` `#pe-delete-confirm` `#pe-delete-keep` | web/app.js:8491 | 기존 에이전트 | - |
| W196 | agents | 지식 파일 올리기 | 버튼, 끌어 놓기 | `#pe-source-upload` `#pe-new-upload` `.pe-upload-pick` | web/app.js:7788 | 640px 이하 끌기 안내 숨김 | - |
| W197 | agents | 올리기 다시 시도, 진행 막대 | 버튼, 자동 | `.pe-upload-retry` `[role=progressbar]` | web/app.js:7858 | 실패·진행 중 | - |
| W198 | agents | 파일 내려받기 / 삭제(확인·취소) | 링크, 버튼 | `.pe-file-download` `.pe-file-delete` `.pe-file-confirm` | web/app.js:7660 | 파일마다 | - |
| W199 | agents | 삭제한 파일 펼치기, 되살리기 | summary, 버튼 | `.pe-file-trash` `[data-act=restore-file]` | web/app.js:7718 | 기존 에이전트 | - |
| W200 | agents | 마지막 일일 기록 i | hover·초점 | `#pe-last-daily .info-tip` | web/app.js:7522 | 기존 에이전트 | - |
| W201 | agents | 도구 권한: 스위치(회수), 범위 편집, 회수 | switch, 버튼 | `.pe-tool-row` | web/app.js:7997 | 권한마다 | - |
| W202 | agents | 도구 범위 편집 저장/취소 | textarea, 버튼 | `.pe-tool-edit` | web/app.js:8066 | 편집을 누른 뒤 | - |
| W203 | agents | 도구 검색해 추가 | search, 버튼 | `#pe-tool-search` `.pe-tool-add` | web/app.js:8109 | 기존 에이전트 | - |
| W204 | agents | 모두 회수(확인), 확인함 열기, 다시 시도, 검색으로 이동 | 버튼 | `#pe-tool-revoke-all` `.link-btn` | web/app.js:7933 | 상태에 따라 | - |
| W205 | agents | 보관함 되살리기 / 새 ID로 / 취소 | 버튼 | `#pe-trash-list [data-act=restore\|restore-new-id\|restore-cancel]` | web/app.js:8655 | 보관함. 충돌 시 새 ID | - |
| W206 | manual | 매뉴얼 언어 전환 | 클릭 | `#manual-lang` | web/app.js:6318 | 매뉴얼 | - |
| W207 | manual | 매뉴얼 닫기 | ×, Esc, 바깥 클릭 | `#manual-close` | web/app.js:6317 | 매뉴얼 | - |
| W208 | manual | 매뉴얼 본문 링크: 절 이동·언어 링크 | 클릭 | `#manual-body a` | web/app.js:6321 | 절 링크는 창 안에서 스크롤 | 변경 |
| W209 | manual | 다른 화면의 매뉴얼 절 링크 | 클릭 | `[data-manual-anchor]` | web/app.js:6302 | 투어의 매뉴얼 링크 | - |
| W210 | manual | 읽기 상태·오류 | 자동 | `#manual-status` | web/index.html:385 | 매뉴얼 | - |
| W211 | session dialog | 새 세션 카드(dialog): 이유, 옮길 것, 멈출 것 | 새 세션이 막혔을 때 자동 | `#force-dialog` `#force-body` `#force-note` | web/app.js:3301 | main 대화 | - |
| W212 | session dialog | 그래도 바꾸기 | 클릭 | `#force-confirm` | web/app.js:3342 | 바꿀 수 있을 때 | - |
| W213 | session dialog | 취소 | 클릭, Esc(dialog 기본), 바깥 클릭 | `#force-cancel` | web/app.js:3343 | 카드 | - |
| W214 | tour | 투어 말풍선(dialog) | 첫 접속 자동, 설정에서 다시 | `#zgw-tour` | web/tour.js:213 | localStorage zgw.tour.done 없을 때 | - |
| W215 | tour | 다음 | 클릭 | `.tour-next` | web/tour.js:508 | 단계 방식에 따라 | - |
| W216 | tour | 건너뛰기 | 클릭, Esc | `.tour-skip` | web/tour.js:511 | 투어 | - |
| W217 | tour | 매뉴얼 링크 / 외부 사이트 링크 | 클릭 | `.tour-link` | web/tour.js:241 | 해당 단계 | 변경 |
| W218 | tour | 강조 영역 조작으로 넘어가기 | 대상 클릭·입력·편집, Tab 순환 | `.tour-ring` `.tour-shade` `.tour-shield` | web/tour.js:516 | 단계별 | 변경 |
| W219 | tour | 폰의 임시 서랍 | 자동 | `.app.tour-drawer` | web/tour.js:311 | 640px 이하의 사이드바 단계 | - |
| W220 | setup | 첫 설정 3단계 화면(계정→폰→완료) | `/setup` 접속 | `#settings.onboarding` `#setup-intro` `#setup-foot` `#setup-count` `#setup-done-line` | web/onboarding.js:81 | pathname이 /setup | - |
| W221 | setup | 이전 | 클릭 | `#setup-back` | web/onboarding.js:90 | 2단계부터 | - |
| W222 | setup | 지금은 건너뛰기 | 클릭 | `#setup-skip` | web/onboarding.js:91 | 계정 준비 전 | - |
| W223 | setup | 다음/마치기 | 클릭 | `#setup-next` | web/onboarding.js:92 | 계정 단계는 준비돼야 활성 | - |
| W224 | bootstrap page | 언어 선택 | 버튼 | `[data-lang=en\|ko]` | web/onboarding-bootstrap/app.js:149 | `zigmini setup`의 설치 페이지 | - |
| W225 | bootstrap page | 권한 동의 입력, 동의, 거절 | 입력, 버튼 | `#consent-answer` `#consent-agree` `#consent-decline` | web/onboarding-bootstrap/app.js:150 | 동의 단계. '동의' 입력 전 비활성 | - |
| W226 | bootstrap page | 라이선스 전문, 동의, 거절 | 링크, 버튼 | `#license-accept` `#license-decline` | web/onboarding-bootstrap/app.js:153 | 라이선스 단계 | - |
| W227 | bootstrap page | 엔진 설치/다시 시도, 단계·대기 문구·오류 | 버튼 | `#install-go` `#phases` `#install-wait` `#install-error` | web/onboarding-bootstrap/app.js:155 | 설치 단계. 대기 문구는 Windows | 변경 |
| W228 | bootstrap page | 게이트웨이 시작 | 버튼 | `#start-go` `#start-wait` `#start-error` | web/onboarding-bootstrap/app.js:156 | 시작 단계 | - |
| W229 | bootstrap page | 단계 목록, 종료 화면 | 자동 | `#steps` `#step-end` | web/onboarding-bootstrap/app.js:78 | 설치 페이지 | - |
| W230 | enrollment wait | 폰 요청의 대기: 번호, 남은 시간, 결과, 허용/거절 | 버튼 | `.enroll-request-code` `.enroll-request-left`, `.device-request` | web/app.js:2971 | Mac/PC 화면에서 대기 중인 폰 요청. 브라우저 자체의 등록 대기 화면은 삭제됨 | 신규 |

## 기준 이후 사라진 것

- 브라우저 기기 등록 대기 화면(`boot.js`의 번호·요청 버튼)이 없어졌습니다. 이제 바로 앱을 엽니다(web/boot.js:19-21).
- '잠금 해제' 버튼이 있던 채팅 위 폰 등록 요청 줄은 허용/거절 방식으로 바뀌었습니다(web/app.js:2984).

## 1. 키보드 단축키

| 키 | 동작 | file:line |
| --- | --- | --- |
| Enter | 보내기 (Shift+Enter는 줄바꿈) | web/app.js:3207 |
| Cmd/Ctrl+Enter | 울트라 전송 | web/sendmode.js:35 |
| Option/Alt+Enter | 스웜 전송 | web/sendmode.js:36 |
| ↑ / ↓ (입력창) | 보낸 글 다시 불러오기. 첫 줄/마지막 줄에서만, 수식키 없이 | web/recall.js:14 |
| ↑ / ↓ (보내기·알약 초점) | 보내기와 울트라·스웜 사이 초점 이동 | web/sendmode.js:127 |
| Esc (입력창) | 호출어 자동 전송 취소, 알약 숨김 | web/app.js:3206 |
| Esc (알약) | 알약 숨기고 입력창으로 | web/sendmode.js:145 |
| ↑↓ Tab Enter Esc | 슬래시 메뉴 | web/app.js:3162 |
| ↑↓ Tab Enter Esc | @ 파일 메뉴 | web/attachments.js:416 |
| Esc | @ 메뉴(메뉴에 초점) | web/attachments.js:395 |
| (IME) 조합 확정 키 | 한글 조합 중 Enter/Tab은 메뉴 선택·전송으로 보지 않음 | web/slash.js:94 |
| Ctrl+E | 이벤트 패널 | web/shortcuts.js:3 |
| Ctrl+C (선택 글 없음) | 확인함 | web/shortcuts.js:9 |
| Esc | 작업 상태 전체 화면 닫기 | web/app.js:476 |
| Esc / Tab | 확인함 닫기 / 초점 가둠 | web/app.js:5438 |
| Esc / Tab | 설정 | web/app.js:6202 |
| Esc / Tab | 매뉴얼 | web/app.js:6333 |
| Esc / Tab | 에이전트 창 | web/app.js:8761 |
| Esc | 새 세션 dialog(브라우저 기본). 키 이벤트 전파 차단 | web/app.js:3354 |
| Enter / Space | 마지막 보냄 줄 | web/app.js:1670 |
| Delete / Backspace | 참조 태그 제거 | web/reference.js:196 |
| Enter / Space / Esc | 도식 선택 / 해제 | web/diagram.js:636 |
| Enter / Space | 끝난 작업 칸 비우기 | web/workstatus.js:827 |
| Enter / Esc | 이름 편집 저장 / 취소 | web/profile.js:165 |
| Esc | 아이콘 편집 닫기 | web/agent-icon.js:93 |
| Esc | 음성 불가 설명 닫기 | web/voice.js:120 |
| Esc | 툴팁 닫기 | web/tooltip.js:132 |
| Esc Tab Enter Space | 투어: 건너뛰기, 초점 순환, 행 활성화, 가려진 대상 차단 | web/tour.js:526 |

## 2. 투어와 첫 설정이 가리키는 선택자

### 투어 단계 (web/tour.js:51)
| 순서 | 단계 | 선택자 | file:line | 신규 |
| --- | --- | --- | --- | --- |
| 1 | input | #input | web/tour.js:52 | - |
| 2 | aside (Mac만) | #composer | web/tour.js:53 | 신규 |
| 3 | sendModes | `.send-modes.open .send-mode`, 없으면 `#composer` | web/tour.js:54 | 신규 |
| 4 | workStatus | `#work-status`, 없으면 `#toggle-status` | web/tour.js:55 | 신규 |
| 5 | sidebar | `#conv-list, #agent-group` (누를 곳 `#conv-list li, #agent-list li[data-conv]`) | web/tour.js:56 | - |
| 6 | profile | `#owner-profile` | web/tour.js:57 | - |
| 7 | newSession | `#rotate-session` | web/tour.js:58 | - |
| 8 | inbox | `#toggle-inbox` | web/tour.js:59 | - |
| 9 | agents | `#toggle-agents` (잠기면 생략) | web/tour.js:60 | - |
| 10 | agentCreate | `#pe-new` (안: `#agents-body`, 잠기면 생략) | web/tour.js:61 | - |
| 11 | settings | `#toggle-settings` | web/tour.js:62 | - |
| 12 | accounts | `#accounts` | web/tour.js:63 | 신규 |
| 13 | heavySlots | `#heavy-slots-settings` | web/tour.js:64 | - |
| 14 | scheduledRuns | `#scheduled-runs-settings` | web/tour.js:65 | - |
| 15 | manual | `#manual-open` | web/tour.js:66 | 신규 |

### 투어가 더 쓰는 선택자
- 덮개 닫기(web/tour.js:70-75): `#settings:not([hidden])`/`#settings-close`, `#manual:not([hidden])`/`#manual-close`, `#agents:not([hidden])`/`#agents-close`, `#toggle-inbox[aria-expanded="true"]`/`#inbox-close`, `.app.status-open`/`#status-back`
- `#toggle-agents:not([data-tour-text])` (web/tour.js:36), `.app` (:272), `.agent-name` (:274), `#agents:not([hidden])`, `#toggle-agents`, `#agents-nav-list` (:301-302), `#toggle-settings` (:305), `.settings`, `.settings:not([hidden]) .settings-title` (:465-467)
- 속성/클래스: `body[data-tour-step]` (:307, CSS web/style.css:35, :324), `data-tour-focus` (:334), `data-tour-inert`·`inert` (:341), `.tour-drawer` (:311)

### web/onboarding.js가 쓰는 선택자
onboarding.js는 선택자 문자열을 직접 갖지 않고 app.js:5844의 `mountSetup` 인자로 요소를 받습니다. 그 밖에는 아래와 같습니다.
- 단계 구역 id(web/onboarding.js:13-17): `accounts`, `app-download`, `enroll`, `setup-done`
- 클래스: `onboarding` (web/onboarding.js:84), `setup-current` (:63). CSS web/style.css:763
- 인자(web/app.js:5844): `#settings`, `#settings-title`, `#setup-intro`, `#setup-foot`, `#setup-count`, `#setup-back`, `#setup-skip`, `#setup-next`, `#setup-done-line`, `#access-title`의 부모, `#access-current`, `#access-problem`, `#access-form`, `#access-note`, `#access-message`, `#access-ask`
- 폰 단계에서 접속 요소들을 `#app-download` 앞에 옮기고 `#enroll`을 뒤에 둡니다(web/onboarding.js:85-87). DOM 이동이 되어야 합니다.

## 3. aria-label / data-i18n-attr / 라이브 영역

| file:line | 요소 | 지켜야 하는 속성 |
| --- | --- | --- |
| web/accounts.js:258 | (스크립트 생성) | `node.setAttribute("data-i18n-attr", "aria-label:accounts.details");` |
| web/accounts.js:259 | (스크립트 생성) | `node.setAttribute("aria-label", t("accounts.details"));` |
| web/accounts.js:475 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/accounts.js:482 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/accounts.js:561 | (스크립트 생성) | `input.setAttribute("aria-label", prompt.title);` |
| web/accounts.js:658 | (스크립트 생성) | `move.setAttribute("aria-label", t('accounts.${action}'));` |
| web/accounts.js:713 | (스크립트 생성) | `keyForm.input.setAttribute("aria-label", t("accounts.key.label", { name: row.name }));` |
| web/accounts.js:721 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/accounts.js:730 | (스크립트 생성) | `summary.setAttribute("role", "status");` |
| web/accounts.js:759 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/agent-icon.js:66 | (스크립트 생성) | `editor.setAttribute("aria-label", t("icon.editor.label"));` |
| web/agent-icon.js:69 | (스크립트 생성) | `<div class="icon-editor-error" role="alert" hidden></div>` |
| web/app.js:159 | (스크립트 생성) | `button.setAttribute("aria-label", t("common.details"));` |
| web/app.js:326 | (스크립트 생성) | `profile.dataset.i18nAttr = 'title:${view.agent ? "profile.editAgent.tip" : "profile.editAgentName.tip"}';` |
| web/app.js:327 | (스크립트 생성) | `avatar.dataset.i18nAttr = 'title:${view.agent ? "profile.editAgent.tip" : "profile.editAgentIcon.tip"}';` |
| web/app.js:421 | (스크립트 생성) | `button.setAttribute("aria-label", foldLabel(statusFolded));` |
| web/app.js:458 | (스크립트 생성) | `$("toggle-status").setAttribute("aria-label", label);` |
| web/app.js:1017 | (스크립트 생성) | `state.setAttribute("role", "status");` |
| web/app.js:1100 | (스크립트 생성) | `state.setAttribute("role", "status");` |
| web/app.js:1106 | (스크립트 생성) | `el.setAttribute("role", "status");` |
| web/app.js:1310 | (스크립트 생성) | `download.setAttribute("aria-label", t("collab.download.label", { name: file.name }));` |
| web/app.js:1321 | (스크립트 생성) | `el.setAttribute("aria-label", '${view.title} · ${view.stateLabel}');` |
| web/app.js:1352 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/app.js:1363 | (스크립트 생성) | `cancel.setAttribute("aria-label", t("collab.cancel.label", { id: card.requestId.slice(0, 8) }));` |
| web/app.js:2327 | (스크립트 생성) | `modelPending.setAttribute("role", "status");` |
| web/app.js:2328 | (스크립트 생성) | `modelSelect.setAttribute("aria-label", modelSelect.title);` |
| web/app.js:2963 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/app.js:3317 | (스크립트 생성) | `block.setAttribute("aria-labelledby", title.id);` |
| web/app.js:3937 | (스크립트 생성) | `button.setAttribute("aria-labelledby", label.id);` |
| web/app.js:4054 | (스크립트 생성) | `status.setAttribute("role", "status");` |
| web/app.js:4115 | (스크립트 생성) | `card.setAttribute("aria-label", t("security.cardLabel"));` |
| web/app.js:4525 | (스크립트 생성) | `inbox.toggle.setAttribute("aria-label", n ? t("inbox.toggle.label", { count: n }) : t("inbox.title"));` |
| web/app.js:4608 | (스크립트 생성) | `hint.setAttribute("aria-live", "polite");` |
| web/app.js:4677 | (스크립트 생성) | `box.setAttribute("aria-label", t("approval.answerInput"));` |
| web/app.js:4715 | (스크립트 생성) | `other.setAttribute("aria-label", t("approval.otherFor", { question: q.question }));` |
| web/app.js:4730 | (스크립트 생성) | `comment.setAttribute("aria-label", t("approval.comment"));` |
| web/app.js:4801 | (스크립트 생성) | `remove.setAttribute("aria-label", t("inbox.deleteLabel"));` |
| web/app.js:4921 | (스크립트 생성) | `choices.setAttribute("aria-label", item.label);` |
| web/app.js:4989 | (스크립트 생성) | `li.setAttribute("aria-labelledby", question.id);` |
| web/app.js:5012 | (스크립트 생성) | `noteEl.setAttribute("role", "status");` |
| web/app.js:5094 | (스크립트 생성) | `li.setAttribute("aria-labelledby", question.id);` |
| web/app.js:5123 | (스크립트 생성) | `noteEl.setAttribute("role", "status");` |
| web/app.js:5156 | (스크립트 생성) | `box.setAttribute("aria-label", t("inbox.dismiss.label"));` |
| web/app.js:5500 | (스크립트 생성) | `revoke.setAttribute("aria-label", '${row.name} ${REVOKE_LABEL}');` |
| web/app.js:5977 | (스크립트 생성) | `rows.setAttribute("aria-label", group.title);` |
| web/app.js:6408 | (스크립트 생성) | `box.setAttribute("aria-label", t("agents.cap.title"));` |
| web/app.js:6666 | (스크립트 생성) | `button.dataset.i18nAttr = 'title:${key}';` |
| web/app.js:6754 | (스크립트 생성) | `agentEls.rotate.setAttribute("aria-label", t(notice.labelKey));` |
| web/app.js:7165 | (스크립트 생성) | `status.setAttribute("role", "status");` |
| web/app.js:7176 | (스크립트 생성) | `input.setAttribute("aria-labelledby", label.id);` |
| web/app.js:7182 | (스크립트 생성) | `input.setAttribute("aria-labelledby", label.id);` |
| web/app.js:7278 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/app.js:7344 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/app.js:7361 | (스크립트 생성) | `search.setAttribute("aria-label", t("agents.skills.search"));` |
| web/app.js:7667 | (스크립트 생성) | `link.setAttribute("aria-label", t("agents.file.download.label", { name: file.name }));` |
| web/app.js:7681 | (스크립트 생성) | `remove.setAttribute("aria-label", t("agents.file.delete.label", { name: file.name }));` |
| web/app.js:7705 | (스크립트 생성) | `confirm.setAttribute("aria-label", t("agents.file.delete.label", { name: file.name }));` |
| web/app.js:7746 | (스크립트 생성) | `restore.setAttribute("aria-label", t("agents.file.restore.label", { name: row.name }));` |
| web/app.js:7797 | (스크립트 생성) | `input.setAttribute("aria-label", label);` |
| web/app.js:7844 | (스크립트 생성) | `list.setAttribute("aria-label", t("agents.upload.rows.label"));` |
| web/app.js:7855 | (스크립트 생성) | `state.setAttribute("role", "status");` |
| web/app.js:7860 | (스크립트 생성) | `retry.setAttribute("aria-label", t("agents.upload.retry.label", { name: row.name }));` |
| web/app.js:7866 | (스크립트 생성) | `bar.setAttribute("aria-label", t("agents.upload.progress.label", { name: row.name }));` |
| web/app.js:7939 | (스크립트 생성) | `status.setAttribute("role", "status");` |
| web/app.js:8017 | (스크립트 생성) | `toggle.setAttribute("aria-label", t("agents.tool.switch.label", { tool: row.tool }));` |
| web/app.js:8071 | (스크립트 생성) | `box.setAttribute("aria-label", t("agents.tool.edit"));` |
| web/app.js:8086 | (스크립트 생성) | `area.setAttribute("aria-label", key);` |
| web/app.js:8118 | (스크립트 생성) | `input.setAttribute("aria-label", t("agents.tool.search.label"));` |
| web/app.js:8123 | (스크립트 생성) | `results.setAttribute("aria-live", "polite");` |
| web/app.js:8142 | (스크립트 생성) | `status.setAttribute("role", "status");` |
| web/app.js:8172 | (스크립트 생성) | `add.setAttribute("aria-label", t("agents.tool.search.addLabel", { tool: row.tool }));` |
| web/app.js:8417 | (스크립트 생성) | `status.setAttribute("role", "status");` |
| web/app.js:8458 | (스크립트 생성) | `bodyArea.setAttribute("aria-label", t(instructionsKey));` |
| web/app.js:8467 | (스크립트 생성) | `rawArea.setAttribute("aria-label", t("agents.raw.label"));` |
| web/app.js:8511 | (스크립트 생성) | `deleteInput.setAttribute("aria-label", t("agents.deleteName.label"));` |
| web/attachments.js:151 | (스크립트 생성) | `revoke.setAttribute("aria-label", t("documents.revokeLabel", { name: d.name })); revoke.title = revoke.getAttr` |
| web/attachments.js:334 | (스크립트 생성) | `const rows = node("div"); rows.id = "host-file-list"; rows.setAttribute("role", "listbox"); rows.setAttribute(` |
| web/attachments.js:342 | (스크립트 생성) | `const status = node("div", p.loading ? t("documents.loading") : p.notice \|\| (p.entries.length ? "" : t("docume` |
| web/attachments.js:383 | (스크립트 생성) | `const encoding = node("select"); encoding.setAttribute("aria-label", t("documents.encoding", { name: item.name` |
| web/attachments.js:388 | (스크립트 생성) | `const remove = action("×", () => void discard(draft, item), !!draft.submission \|\| !!(item.removed && item.busy` |
| web/autocopy.js:56 | (스크립트 생성) | `toast.setAttribute("role", "status");` |
| web/blockcopy.js:62 | (스크립트 생성) | `button.setAttribute("aria-label", t(name));` |
| web/blockcopy.js:63 | (스크립트 생성) | `button.setAttribute("data-i18n-attr", 'aria-label:${name}');` |
| web/diagram.js:516 | (스크립트 생성) | `viewport.setAttribute("aria-label", t("diagram.region", { title }));` |
| web/diagram.js:565 | (스크립트 생성) | `label.setAttribute("aria-label", nodeName(diagram, node));` |
| web/diagram.js:591 | (스크립트 생성) | `live.setAttribute("aria-live", "polite");` |
| web/diagram.js:681 | (스크립트 생성) | `hit.setAttribute("aria-label", edgeName(diagram, index, back));` |
| web/index.html:14 | #omo-status | `data-i18n-attr=title:side.engine.tip` |
| web/index.html:21 | #agent-manage | `data-i18n-attr=title:side.agentManage.tip` |
| web/index.html:23 | #agent-list | `data-i18n-attr=aria-label:side.agentList.label` |
| web/index.html:26 | #work-status | `aria-labelledby=work-status-title` |
| web/index.html:28 | #status-back | `data-i18n-attr=aria-label:status.backToChat;title:status.backToChat` |
| web/index.html:30 | #work-status-fold | `data-i18n-attr=aria-label:status.fold;title:status.fold` |
| web/index.html:34 | #work-status-caption | `role=status, aria-live=polite` |
| web/index.html:40 | #owner-profile | `data-i18n-attr=title:profile.editNickname.tip` |
| web/index.html:47 | #agent-profile | `data-i18n-attr=title:profile.editAgentName.tip` |
| web/index.html:48 | <div> | `data-i18n-attr=title:profile.editAgentIcon.tip` |
| web/index.html:58 | #toggle-status | `data-i18n-attr=aria-label:status.open;title:status.open` |
| web/index.html:63 | #agent-stale | `role=status` |
| web/index.html:70 | #session-transition | `role=status, aria-live=polite` |
| web/index.html:71 | #schema-notice | `role=alert` |
| web/index.html:72 | #update-notice | `data-i18n-attr=title:head.updateNotice.tip` |
| web/index.html:75 | #model-select | `data-i18n-attr=title:model.select.tip` |
| web/index.html:81 | #voice-why | `data-i18n-attr=aria-label:common.details` |
| web/index.html:88 | #toggle-agents | `data-i18n-attr=title:head.agents.tip` |
| web/index.html:89 | #toggle-settings | `data-i18n-attr=title:head.settings.tip` |
| web/index.html:92 | #last-sent | `data-i18n-attr=aria-label:chat.lastSent.label` |
| web/index.html:94 | #device-request-alert | `role=alert` |
| web/index.html:96 | #messages | `aria-live=polite` |
| web/index.html:99 | #memo-text | `data-i18n-attr=placeholder:memo.placeholder` |
| web/index.html:100 | #memo-image-input | `data-i18n-attr=aria-label:memo.imageInput.label` |
| web/index.html:102 | #memo-status | `role=status, aria-live=polite` |
| web/index.html:103 | #memo-resize | `data-i18n-attr=title:memo.resize.tip` |
| web/index.html:106 | #nav-prev | `data-i18n-attr=title:chat.nav.prev;aria-label:chat.nav.prev` |
| web/index.html:107 | #nav-next | `data-i18n-attr=title:chat.nav.next;aria-label:chat.nav.next.label` |
| web/index.html:109 | #send-modes | `data-i18n-attr=aria-label:sendmode.group` |
| web/index.html:110 | #send-ultra | `data-i18n-attr=aria-label:sendmode.ultra` |
| web/index.html:115 | #send-swarm | `data-i18n-attr=aria-label:sendmode.swarm` |
| web/index.html:124 | #ref-list | `data-i18n-attr=aria-label:refs.label` |
| web/index.html:125 | #ref-note | `role=status, aria-live=polite` |
| web/index.html:128 | #document-tray | `aria-live=polite` |
| web/index.html:129 | #document-note | `role=status, aria-live=polite` |
| web/index.html:132 | #slash-menu | `data-i18n-attr=aria-label:slash.label` |
| web/index.html:133 | #toggle-memo | `data-i18n-attr=title:memo.toggle.tip` |
| web/index.html:134 | #attach | `data-i18n-attr=title:attach.tip` |
| web/index.html:137 | #input | `data-i18n-attr=placeholder:composer.placeholder;title:composer.input.tip` |
| web/index.html:139 | #interrupt | `data-i18n-attr=title:composer.stop.tip` |
| web/index.html:142 | #inbox | `aria-labelledby=inbox-title` |
| web/index.html:146 | #inbox-close | `data-i18n-attr=aria-label:inbox.close;title:common.closeEsc` |
| web/index.html:148 | #inbox-status | `role=status, aria-live=polite` |
| web/index.html:149 | #inbox-list | `data-i18n-attr=aria-label:inbox.list.label` |
| web/index.html:154 | #settings | `aria-labelledby=settings-title` |
| web/index.html:158 | #manual-open | `data-i18n-attr=title:manual.open.tip` |
| web/index.html:159 | #settings-close | `data-i18n-attr=aria-label:settings.close;title:common.closeEsc` |
| web/index.html:163 | #language-settings | `aria-labelledby=language-title` |
| web/index.html:170 | #tour-settings | `aria-labelledby=tour-title` |
| web/index.html:175 | #update | `aria-labelledby=update-title` |
| web/index.html:178 | #update-latest | `role=status, aria-live=polite` |
| web/index.html:179 | #update-error | `role=status` |
| web/index.html:184 | #update-questions-line | `role=status, aria-live=polite` |
| web/index.html:194 | #update-ask-input | `data-i18n-attr=aria-label:settings.update.consentInput.label` |
| web/index.html:197 | #update-progress | `role=status, aria-live=polite` |
| web/index.html:200 | #accounts | `aria-labelledby=accounts-title` |
| web/index.html:204 | #enroll | `aria-labelledby=enroll-title` |
| web/index.html:205 | #enroll-left | `role=timer, aria-live=off` |
| web/index.html:206 | #enroll-requests | `data-i18n-attr=aria-label:settings.enroll.requests` |
| web/index.html:207 | #enroll-qr | `data-i18n-attr=aria-label:settings.enroll.qrLabel` |
| web/index.html:209 | #enroll-message | `role=status, aria-live=polite` |
| web/index.html:213 | #device-list | `data-i18n-attr=aria-label:settings.devices.title` |
| web/index.html:217 | #access-form | `aria-labelledby=access-title` |
| web/index.html:218 | #access-choice | `data-i18n-attr=aria-label:settings.access.choice.label` |
| web/index.html:223 | #access-domain | `data-i18n-attr=placeholder:settings.access.domain.placeholder;aria-label:settings.access.domain.label` |
| web/index.html:227 | #access-message | `role=status, aria-live=polite` |
| web/index.html:230 | #app-download | `aria-labelledby=apk-title` |
| web/index.html:231 | #apk-left | `role=timer, aria-live=off` |
| web/index.html:232 | #apk-qr | `data-i18n-attr=aria-label:settings.apk.qrLabel` |
| web/index.html:235 | #apk-message | `role=status, aria-live=polite` |
| web/index.html:238 | #formal-verification | `aria-labelledby=formal-verification-title` |
| web/index.html:240 | #formal-tools | `data-i18n-attr=aria-label:settings.formal.tools.label` |
| web/index.html:242 | #security-check | `aria-labelledby=security-check-title` |
| web/index.html:246 | <button> | `data-i18n-attr=aria-label:common.details` |
| web/index.html:247 | #toggle-security | `aria-labelledby=toggle-security-label` |
| web/index.html:252 | <button> | `data-i18n-attr=aria-label:common.details` |
| web/index.html:253 | #toggle-repo-security | `aria-labelledby=toggle-repo-security-label` |
| web/index.html:262 | #security-allowed-status | `role=status, aria-live=polite` |
| web/index.html:263 | #security-allowed-list | `data-i18n-attr=aria-label:settings.security.allowed.title` |
| web/index.html:271 | #security-baseline-form | `aria-labelledby=security-baseline-title` |
| web/index.html:272 | #security-baseline-input | `data-i18n-attr=placeholder:settings.security.baseline.input;aria-label:settings.security.baseline.input` |
| web/index.html:276 | #security-baseline-status | `role=status, aria-live=polite` |
| web/index.html:278 | #security-baseline-list | `data-i18n-attr=aria-label:settings.security.baseline.list.label` |
| web/index.html:285 | #notification-settings | `aria-labelledby=notification-title` |
| web/index.html:294 | #notification-status | `role=status, aria-live=polite` |
| web/index.html:296 | #main-goal-settings | `aria-labelledby=main-goal-title` |
| web/index.html:300 | #toggle-main-goal | `aria-labelledby=toggle-main-goal-label` |
| web/index.html:304 | #heavy-slots-settings | `aria-labelledby=heavy-slots-title` |
| web/index.html:308 | <button> | `data-i18n-attr=aria-label:common.details` |
| web/index.html:309 | #toggle-heavy-slots | `aria-labelledby=toggle-heavy-slots-label` |
| web/index.html:312 | #scheduled-runs-settings | `aria-labelledby=scheduled-runs-title` |
| web/index.html:317 | #gc | `aria-labelledby=gc-title` |
| web/index.html:318 | #gc-summary | `role=status, aria-live=polite` |
| web/index.html:319 | #gc-list | `data-i18n-attr=aria-label:settings.gc.list.label` |
| web/index.html:320 | #gc-message | `role=status, aria-live=polite` |
| web/index.html:322 | #gc-audit-list | `data-i18n-attr=aria-label:settings.gc.audit.label` |
| web/index.html:324 | #gc-auto | `aria-labelledby=toggle-gc-auto-label` |
| web/index.html:327 | #toggle-gc-auto | `aria-labelledby=toggle-gc-auto-label` |
| web/index.html:339 | #gc-auto-custom-days | `data-i18n-attr=placeholder:settings.gc.auto.days;aria-label:settings.gc.auto.days` |
| web/index.html:343 | #gc-auto-status | `role=status, aria-live=polite` |
| web/index.html:346 | #setup-done | `aria-labelledby=setup-done-title` |
| web/index.html:353 | #setup-count | `role=status` |
| web/index.html:360 | #agents | `aria-labelledby=agents-title` |
| web/index.html:364 | <nav> | `data-i18n-attr=aria-label:agents.nav.label` |
| web/index.html:369 | #agents-close | `data-i18n-attr=aria-label:agents.close;title:common.closeEsc` |
| web/index.html:372 | #agents-status | `role=status, aria-live=polite` |
| web/index.html:378 | #manual | `aria-labelledby=manual-title` |
| web/index.html:383 | #manual-close | `data-i18n-attr=aria-label:manual.close;title:common.closeEsc` |
| web/index.html:385 | #manual-status | `role=status, aria-live=polite` |
| web/index.html:396 | #conn-lost | `role=status, aria-live=polite` |
| web/index.html:400 | #force-dialog | `aria-labelledby=force-title` |
| web/index.html:407 | #force-note | `role=status, aria-live=polite` |
| web/memo.js:49 | (스크립트 생성) | `remove.setAttribute("aria-label", t("memo.deleteImage", { index: index + 1 }));` |
| web/profile.js:149 | (스크립트 생성) | `input.setAttribute("aria-label", options.label ?? t("profile.nickname.label"));` |
| web/reference.js:193 | (스크립트 생성) | `remove.setAttribute("aria-label", t("reference.removeLabel", { label }));` |
| web/schedules.js:375 | (스크립트 생성) | `node.setAttribute("aria-label", title);` |
| web/schedules.js:437 | (스크립트 생성) | `days.setAttribute("aria-label", t("schedules.field.days"));` |
| web/schedules.js:440 | (스크립트 생성) | `error.setAttribute("role", "alert");` |
| web/schedules.js:519 | (스크립트 생성) | `box.setAttribute("role", "status");` |
| web/schedules.js:562 | (스크립트 생성) | `sw.setAttribute("aria-label", t("schedules.toggle", { name: schedule.name }));` |
| web/schedules.js:591 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/schedules.js:614 | (스크립트 생성) | `line.setAttribute("role", "status");` |
| web/tour.js:262 | (스크립트 생성) | `root.setAttribute("aria-labelledby", text.id);` |
| web/tour.js:448 | (스크립트 생성) | `root.setAttribute("aria-label", t("tour.label"));` |
| web/turn-stats.js:33 | (스크립트 생성) | `line.setAttribute("aria-label", label);` |
| web/workid.js:88 | (스크립트 생성) | `toast.setAttribute("role", "status");` |
| web/workstatus.js:786 | (스크립트 생성) | `const markG = heavyMarkNode(layout.hubMark, { tabindex: "0", role: "img", "aria-label": '${view.publisher.titl` |
| web/workstatus.js:809 | (스크립트 생성) | `tabindex: "0", role: node.clearable ? "button" : "img", "aria-label": label,` |

 `aria-live`가 있는 `#messages`와 `#document-tray`는 컨테이너를 바꾸거나 합치면 화면낭독 동작이 달라집니다.

## 4. localStorage 키

| 키 | 용도 | file:line |
| --- | --- | --- |
| `zgw.profile.nickname` | 내 닉네임 캐시 | web/profile.js:10 |
| `zgw.profile.agentName` | 기본 에이전트 이름 캐시 | web/profile.js:14 |
| `zgw.profile.agentIcon` | 기본 에이전트 아이콘 캐시 | web/agent-icon.js:11 |
| `zgw.tts.enabled` | 음성 답변 켜짐 | web/voice.js:27 |
| `zgw.clap.enabled` | 박수 감지 켜짐 | web/voice.js:28 |
| `zgw.memo` | 쪽지 열림 상태(옛 본문·크기 이관 읽기 포함) | web/memo.js:6 |
| `zgw.tour.done` | 투어를 마쳤는지 | web/tour.js:28 |
| `zgw.workStatus.folded` | 작업 상태 접힘 | web/workstatus.js:12 |
| `zgw.outbox.<id>` | 확인 안 된 보낸 글(접두사). 신규 | web/outbox.js:12 |

`sessionStorage`, `indexedDB` 사용은 검색에서 나오지 않았습니다(vendor, i18n 제외).

## 보이는 이름표가 없는 조작 (재디자인 때 이름을 잃기 쉬움)

- 그림·기호만 있는 버튼: `#toggle-status`(지그 얼굴), `#status-back`(그림), `#work-status-fold`(화살표), `#agent-manage`(⋯), `#inbox-close`·`#settings-close`·`#agents-close`·`#manual-close`(×), `#nav-prev`·`#nav-next`(▲▼), `#voice-why`와 `.info-tip`(i), 첨부·문서 칩·참조 태그의 ×, 계정 순서 ↑↓
- 글자 없는 스위치: `#toggle-security`, `#toggle-repo-security`, `#toggle-main-goal`, `#toggle-heavy-slots`, `#toggle-gc-auto`(옆의 이름표가 대신함), 예약 켜기 스위치(일정 이름 옆)
- 자리표시자나 aria-label만 있는 입력: `#input`, `#memo-text`, `#access-choice`, `#access-domain`, `#security-baseline-input`, `#gc-auto-custom-days`, `#update-ask-input`, `#pe-delete-name`
- 손잡이·숨은 조작(화면에 안내 없음): `#memo-resize` 끌기, 프로필·아이콘 더블클릭, `#nav-next` 더블클릭, 메시지 오른쪽 클릭(참조), 작업 카드 오른쪽 클릭(ID 복사), 박수 두 번, `@` 파일 첨부, 도식의 선 선택

## 대조 검사

`web/index.html`에서 HTML 주석을 지우고 아래 식으로 id를 뽑아, 각 id가 기능 표에 `#id`로 있는지 확인했습니다.

```js
const ids = [...html.matchAll(/<(button|input|select|textarea|dialog|form)\b[^>]*?\sid="([^"]+)"/g)].map(m => m[2]);
const missing = ids.filter(id => !table.includes("#" + id + "`") && !table.includes("#" + id + " "));
```

결과: id 88개, 누락 0개.
