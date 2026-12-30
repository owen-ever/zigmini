# zigmini Android 앱 화면·기능 전수 목록 (UI 개편용)

- 기준: HEAD `f593c8164`(워크트리 `ui-renewal-52664c6d`). 옛 목록 기준은 b91e1e436입니다.
- 방법: 소스를 읽어 만들었습니다. 빌드·실행·기기 확인은 하지 않았습니다. 실행해야 알 수 있는 내용에는 '추정'을 붙였습니다.
- 약어: `U/` = `android/app/src/main/kotlin/dev/zigmini/app/ui/`, `A/` = 그 상위 `app/`, `M/` = `android/app/src/main/`, `T/` = `android/app/src/test/kotlin/dev/zigmini/app/`
- '신규' 열: b91e1e436 뒤에 생긴 것은 `신규`, 있었지만 모양·조건이 달라진 것은 `변경`, 빈칸은 그대로입니다.
- testTag의 `{...}`는 실행 때 값이 들어갑니다. `-`는 testTag가 없습니다.
- 조작 열의 'TalkBack'은 화면 낭독기 전용 동작입니다.

## 0. 목록 (254행)


### 골격·시작

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A001 | 앱 골격 | 화면 전환 뼈대: 배경, 시스템 바·키보드 안전 여백, 언어·프로필 전달 | 자동 | - | ZigApp | U/Screens.kt:344 | 항상 |  |
| A002 | 앱 골격 | 앱 테마: 어두운 Material 색, 한국어 어절 줄바꿈 글꼴 | 자동 | - | ZigTheme | U/Theme.kt:108 | 항상 |  |
| A003 | 불러오는 중 | "게이트웨이 확인 중…" 문구 | 자동 | - | ZigApp | U/Screens.kt:346 | screen==Loading |  |
| A004 | 앱 골격 | 채팅·확인함·설정 화면 갈아 끼우기와 채팅 상태 보존, 확인함 닫으면 버튼에 초점 복귀 | 자동 | - | ChatSurface | U/Screens.kt:360 | screen==Chat/Unreachable |  |

### 등록·연결(설정) 화면

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A005 | 등록/연결 | 등록 결과 안내 문구(맨 위) | 자동 | pairing-message | PairingScreen | U/Screens.kt:527 | pairingMessage 있음 | 신규(위치·태그) |
| A006 | 등록/연결 | "Z" 로고와 제목("이 기기를 등록해야 합니다"/"게이트웨이") | 표시 | - | PairingScreen | U/Screens.kt:534 | 항상 |  |
| A007 | 등록/연결 | 게이트웨이 목록 행(아바타, 이름, 주소, "사용 중") | 표시 | gateway-{id}, gateway-avatar-{id} | PairingScreen | U/Screens.kt:540 | 등록 1개 이상 |  |
| A008 | 등록/연결 | 게이트웨이 "선택" | 탭 | select-{id} | PairingScreen | U/Screens.kt:552 | 비활성 게이트웨이, busy면 비활성 |  |
| A009 | 등록/연결 | 게이트웨이 "삭제" | 탭(1단계) | remove-{id} | PairingScreen | U/Screens.kt:558 | 항상(행마다) |  |
| A010 | 등록/연결 | 게이트웨이 "삭제 확인" | 탭(2단계) | confirm-remove-{id} | PairingScreen | U/Screens.kt:554 | 삭제를 누른 뒤 |  |
| A011 | 등록/연결 | "QR로 등록"(카메라 스캔) | 탭 | scan | PairingScreen | U/Screens.kt:562 | busy 아니면 활성 |  |
| A012 | 등록/연결 | QR 스캔 화면(외부 라이브러리, 안내 문구) | QR 버튼 | - | - | A/MainActivity.kt:75 | 스캔 중 |  |
| A013 | 등록/연결 | 게이트웨이 주소 입력 | 글자 입력 | server | PairingScreen | U/Screens.kt:572 | 항상 |  |
| A014 | 등록/연결 | 등록 글(토큰 또는 zigmini://enroll) 붙여넣기 | 글자 입력 | token | PairingScreen | U/Screens.kt:581 | 항상 |  |
| A015 | 등록/연결 | "등록" | 탭 | enroll | PairingScreen | U/Screens.kt:588 | 토큰 있고 주소 있거나 zigmini://, busy 아님 |  |
| A016 | 승인 대기 | 승인 안내, 승인 번호(44sp), 남은 시간(분), 상태 문구 | 자동 | enroll-wait, code, enroll-wait-message | EnrollWaitScreen | U/Screens.kt:497 | enrollWait 있음(어느 화면이든 덮음) | 신규(별도 화면) |
| A017 | 승인 대기 | "취소"(스캔 전 화면으로) | 탭 / 뒤로 | enroll-cancel | EnrollWaitScreen | U/Screens.kt:510 | enrollWait 있음 | 신규 |
| A018 | 연결(설정) | 앱 버전·게이트웨이 버전 카드 | 표시 | gateways-version, gateways-app-version, gateways-gateway-version | VersionCard | U/Screens.kt:479 | gatewaysOpen |  |
| A019 | 연결(설정) | 음성 설치·켜짐 상태 카드(읽기 전용, 진행 막대·실패 원인) | 자동 | voice-status, voice-status-state, voice-install-progress, voice-status-stage, voice-status-failure, voice-status-hint | VoiceStatusCard | U/Screens.kt:2664 | gatewaysOpen이고 상태를 앎 |  |
| A020 | 연결(설정) | 알림 수준: "확인함 알림만" / "모든 답장 알림" | 탭(선택) | notification-settings, notification-{mode} | NotificationSettingsControl | U/NotificationSettings.kt:33 | gatewaysOpen, 연결·값 있을 때 활성 |  |
| A021 | 연결(설정) | 알림 수준 저장 중/불러오는 중 문구, "다시 시도" | 탭 | notification-retry | NotificationSettingsControl | U/NotificationSettings.kt:43 | 오류일 때 |  |
| A022 | 연결(설정) | "매뉴얼" 열기 | 탭 | gateways-manual | PairingScreen | U/Screens.kt:600 | gatewaysOpen |  |
| A023 | 연결(설정) | "모델 계정" 입구(로그인/재로그인 안내 설명 포함) | 탭 | settings-accounts | AccountsEntry | U/AccountsSettings.kt:455 | 게이트웨이가 계정 API 지원 |  |
| A024 | 연결(설정) | "보안 허용 값" 열기 | 탭 | gateways-security-allowed | PairingScreen | U/Screens.kt:609 | gatewaysOpen |  |
| A025 | 연결(설정) | "닫기"(채팅으로) | 탭 / 뒤로 | close-gateways | PairingScreen | U/Screens.kt:611 | gatewaysOpen |  |
| A026 | 연결(설정) | 오류 알림 줄(설정/등록 화면 아래) | 줄 탭=닫기 | notice | PairingScreen | U/Screens.kt:615 | notice 있음 |  |

### 연결 설정: 보안과 검증

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A027 | 설정>보안과 검증 | 섹션 카드 | 표시 | security-settings | SecuritySettingsSection | U/SecuritySettings.kt:218 | gatewaysOpen |  |
| A028 | 설정>보안과 검증 | 언어 선택 English / 한국어(게이트웨이 전체 설정) | 탭 | setting-language, language-{wire} | LanguageChoice | U/SecuritySettings.kt:326 | 연결됨 |  |
| A029 | 설정>보안과 검증 | "엔진으로 가는 메시지 검사" 스위치 | 탭 | setting-engine-check(-switch) | SecuritySettingsSection, SettingSwitch | U/SecuritySettings.kt:232 | 값을 읽었고 저장 중 아님 |  |
| A030 | 설정>보안과 검증 | "결과물 검사" 스위치 | 탭 | setting-output-check(-switch) | SecuritySettingsSection, SettingSwitch | U/SecuritySettings.kt:240 | 위와 같음 |  |
| A031 | 설정>보안과 검증 | 항목 제목·요약 줄 | 표시 | {tag}-summary | SettingHeader | U/SecuritySettings.kt:338 | 항상 |  |
| A032 | 설정>보안과 검증 | 설명 (i) 버튼 → 설명 대화상자 → "닫기" | 탭 / 바깥·뒤로 | {tag}-info, {tag}-detail, {tag}-detail-close | InfoButton | U/SecuritySettings.kt:372 | 항목마다 |  |
| A033 | 설정>보안과 검증 | 저장 중 문구 / 오류 문구 + "다시 시도" | 탭 | security-settings-error, security-settings-retry | SecuritySettingsSection | U/SecuritySettings.kt:252 | 저장 중 또는 오류 |  |
| A034 | 설정>보안과 검증 | 형식 검증 묶음: 도구별 스위치, "설치", 설치 중 | 탭 | setting-formal-group, setting-formal-tool-{id}, setting-formal-install-{id}, setting-formal-installing-{id} | FormalSwitches | U/SecuritySettings.kt:273 | FORMAL_SETTINGS_SHOWN=false라 지금은 숨김(코드만) |  |

### 앱 버전 화면

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A035 | 앱 버전 | 제목, 버전 이름·버전 코드 카드 | 채팅 상태 알약 길게 누름 | app-version, app-version-name, app-version-code | ChatSurface | U/Screens.kt:372 | versionOpen |  |
| A036 | 앱 버전 | "닫기" | 탭 / 뒤로 | app-version-close | ChatSurface | U/Screens.kt:379 | versionOpen |  |

### 연결 실패 화면

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A037 | 연결 실패 | 제목과 실패 이유(주소/시간 초과/거부/다른 컴퓨터 등) | 자동 | - | UnreachableGateway | U/UnreachableGateway.kt:41 | gatewayFailure 있고 gatewaysOpen 아님 | 변경(이유 "다른 컴퓨터" 추가) |
| A038 | 연결 실패 | 게이트웨이 목록에서 전환 | 탭 | status-gateways, status-gateway-{id} | StatusGatewayList | U/StatusGateways.kt:61 | 게이트웨이 2개 이상 |  |
| A039 | 연결 실패 | "다시 시도" | 탭 | gateway-unreachable-retry | UnreachableGateway | U/UnreachableGateway.kt:49 | 항상 |  |
| A040 | 연결 실패 | "이 기기 다시 등록하기"(연결 화면 열기) | 탭 | - | UnreachableGateway | U/UnreachableGateway.kt:52 | 인증 거부 또는 다른 컴퓨터(TLS 고정 불일치) | 변경(조건 추가) |

### 채팅 헤더

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A041 | 채팅 헤더 | 헤더 배치(항상 한 줄: 상태 / 확인함 / 모델 / 음성) | 자동 | - | HeaderLayout | U/Screens.kt:1020 | 항상 |  |
| A042 | 채팅 헤더 | 지그 얼굴 → 작업 상태 ↔ 채팅 전환 | 탭 | status-toggle, head-avatar | ChatHeader, HeadAvatar | U/Screens.kt:1184 | 채팅·작업 상태 | 변경(튀던 아바타가 정지) |
| A043 | 채팅 헤더 | 연결·엔진 상태 알약(초록/빨강, 4가지 문구) | 표시 | connection-status | ChatHeader | U/Screens.kt:980 | 항상 |  |
| A044 | 채팅 헤더 | 상태 알약 → 연결(설정) 화면 | 탭 | connection-status | ChatHeader | U/Screens.kt:975 | 항상 |  |
| A045 | 채팅 헤더 | 상태 알약 → 앱 버전 화면 | 길게 누름 | connection-status | ChatHeader | U/Screens.kt:975 | 항상 |  |
| A046 | 채팅 헤더 | 확인함 아이콘(40dp)과 개수 배지(99+) | 탭 | inbox-open, inbox-badge | InboxButton, HeaderIconButton, CountBadge | U/Screens.kt:1083 | 항상, 배지는 1건 이상 |  |
| A047 | 채팅 헤더 | 모델 버튼(현재 모델, 바꾸는 중, 압축 뒤 대기 표시) | 탭 | model-picker | ModelPicker | U/Screens.kt:1137 | 모델 목록 있음 |  |
| A048 | 채팅 헤더 | 모델 펼침 메뉴: 제공자 제목(Claude/GPT)과 모델 선택(✓) | 탭 / 바깥·뒤로 닫기 | model-option | ModelPicker | U/Screens.kt:1151 | 메뉴 열림 |  |
| A049 | 채팅 헤더 | 모델 메뉴 맨 아래 "새 세션" | 탭 | new-session | ModelPicker | U/Screens.kt:1162 | 메뉴 열림 |  |
| A050 | 채팅 헤더 | 음성 답변 읽기 토글(스피커/음소거) | 탭 | tts | VoiceToggle, HeaderIconButton | U/Screens.kt:1070 | 게이트웨이 음성 켜짐 |  |

### 메시지 목록

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A051 | 채팅 | 메시지 목록(스크롤, 새 글 오면 바닥 근처일 때 따라감, 위치 보존) | 스크롤 | messages | MessageList | U/Screens.kt:1243 | 항상 |  |
| A052 | 채팅 | 이전 대화 자동 불러오기 | 위 끝으로 스크롤(자동) | - | MessageList | U/Screens.kt:1234 | hasOlder |  |
| A053 | 채팅 | ▲ 이전 내 메시지로 이동 | 탭 | nav-up | MessageList, NavButton | U/Screens.kt:1284 | 위로 더 갈 수 있을 때 활성 |  |
| A054 | 채팅 | ▼ 다음 내 메시지로 이동 / 바닥으로 | 탭, 두 번 탭=바닥 | nav-down | MessageList, NavButton | U/Screens.kt:1292 | 아래로 갈 수 있을 때 활성 |  |
| A055 | 채팅 | ▲▼가 전송 방식 알약 위로 올라감 | 자동(애니메이션) | - | MessageList | U/Screens.kt:1282 | 알약 표시 중 |  |
| A056 | 채팅 | 내 메시지 행(글자 아바타, 이름, 시각, "음성" 태그, "읽음") | 표시 | read-{key} | MessageList, MessageRow, LetterAvatar | U/Screens.kt:1356 | 사용자 메시지(읽음은 마지막 것) |  |
| A057 | 채팅 | 에이전트 답변 행(에이전트 아바타·이름·시각) | 표시 | bot-avatar | MessageList, MessageRow, AgentAvatar | U/Screens.kt:1241 | 답변 |  |
| A058 | 채팅 | 중간 안내 메시지("안내" 태그, 작은 글) | 표시 | precomment-{key} | MessageList | U/Screens.kt:1255 | precomment |  |
| A059 | 채팅 | 시스템 줄(회색/오류색) | 표시 | - | MessageList | U/Screens.kt:1262 | 시스템 항목 |  |
| A060 | 채팅 | 메시지 참조 추가(최대 4) | 메시지 행을 왼쪽으로 밀기(40.8dp, 최대 64dp 따라옴) | reference-message-{key} | MessageRow | U/Screens.kt:1341 | 사용자·답변 메시지, 첨부 전송 중 아님 |  |
| A061 | 채팅 | 참조 추가 대체 조작 | TalkBack 사용자 동작 "참조" | reference-action-{seq} | MessageRow | U/Screens.kt:1349 | 위와 같음 |  |
| A062 | 채팅 | 보낸 메시지에 붙은 참조 칩 | 표시 | sent-reference-{seq} | ReferenceTag | U/Screens.kt:1247 | 참조 있는 메시지 |  |
| A063 | 채팅 | 답변 통계 줄(토큰·시간 등) | 표시 | answer-stats-{key} | AnswerStats | U/Screens.kt:1311 | 완료된 답변이고 값 있음 |  |
| A064 | 채팅 | 글 선택하면 자동 복사(+토스트) | 길게 눌러 선택·끌기 | - | CopyOnSelect | U/AutoCopy.kt:34 | 메시지 본문(토스트는 Android 12 이하) |  |
| A065 | 채팅 | 웹 주소·링크 열기(폰 브라우저) | 링크 글자 탭 | - | LinkedText | U/LinkedText.kt:58 | 본문에 주소·링크 있음(채팅·표·매뉴얼·질문 글) | 신규 |
| A066 | 채팅 | 답변 Markdown(제목, 목록, 인용, 굵게, 코드, 스트리밍 커서 ▍) | 표시 | - | AnswerMarkdown, AnswerLines, AnswerParagraph, AnswerDiagramText, AnswerText | U/Tables.kt:41 | 답변 |  |
| A067 | 채팅 | 코드 블록과 "복사" 버튼 | 탭 | md-code, md-copy-code | AnswerCode, CopyableBlock, CopyButton | U/CopyButton.kt:84 | 채팅 답변의 코드 블록, 스트리밍 중인 블록은 자리만 | 신규 |
| A068 | 채팅 | 인용 블록과 "복사" 버튼 | 탭 | md-copy-quote | AnswerQuote, CopyableBlock | U/CopyButton.kt:97 | 채팅 답변의 인용 | 신규 |
| A069 | 채팅 | 표(가로 스크롤, 열 최대 220dp, 셀 선택 복사) | 가로 밀기 / 길게 선택 | md-table, md-table-grid, md-table-header, md-table-cell | MarkdownTable, TableGrid, TableCell | U/Tables.kt:109 | 답변에 표 |  |
| A070 | 채팅 | 다이어그램(제목, 세로·가로 스크롤, 최대 360dp 높이) | 밀기 / 방향키 | md-diagram, md-diagram-grid, md-diagram-group, md-diagram-edge-label, md-diagram-status | MarkdownDiagram, DiagramGrid, DiagramGroupLabel, DiagramEdgeLabel | U/Diagrams.kt:227 | zigmini-diagram 블록 |  |
| A071 | 채팅 | 다이어그램 노드 선택(연결 강조, 나머지 흐림) | 탭 / Enter·Space, 다시 누르면 해제 | md-diagram-node | DiagramNodeItem | U/Diagrams.kt:445 | 다이어그램 |  |
| A072 | 채팅 | 다이어그램 선(화살촉) 선택 | 탭 / Enter·Space | md-diagram-edge | DiagramEdgeHandle | U/Diagrams.kt:491 | 다이어그램 |  |
| A073 | 채팅 | 다이어그램 빈 곳 탭 / Esc로 선택 해제 | 탭 / Esc | md-diagram | MarkdownDiagram | U/Diagrams.kt:235 | 선택 있음 |  |
| A074 | 채팅 | 다이어그램 좌우 이동 버튼과 위치 안내 | 탭 | md-diagram-left, md-diagram-right | MarkdownDiagram | U/Diagrams.kt:263 | 가로로 넘칠 때 |  |
| A075 | 채팅 | 다이어그램 "원문 보기/숨기기" | 탭 | md-diagram-source-toggle, md-diagram-source | DiagramSource | U/Diagrams.kt:299 | 다이어그램 항상 |  |
| A076 | 채팅 | 그릴 수 없는 다이어그램 안내(이유)+원문 | 표시 | md-diagram-invalid, md-diagram-invalid-title, md-diagram-invalid-reason | MarkdownDiagramInvalid | U/Diagrams.kt:283 | 형식 오류 |  |
| A077 | 채팅 | 답변 속 이미지(불러오는 중/실패 문구) | 표시 | chat-image, chat-image-loading, chat-image-failed | ChatImage | U/Images.kt:219 | 답변에 이미지 |  |
| A078 | 채팅 | 이미지 눌러 원본 열기 | 탭 | chat-image | ChatImage | U/Images.kt:218 | 답변 이미지(내가 보낸 사진은 안 열림) |  |
| A079 | 채팅 | 이미지 저장 ⬇(갤러리, 토스트) | 탭 | chat-image-save | SaveButton | U/Images.kt:191 | 이미지 불러온 뒤 |  |
| A080 | 채팅 | 내가 보낸 사진(220dp) | 표시 | chat-image | UserImages | U/Images.kt:169 | 사진 있는 메시지 |  |

### 전송 대기(게이트웨이 확인 전)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A081 | 채팅 | 확인 안 된 내 메시지 행("보내는 중/전해지지 않음/전해졌는지 모름") | 자동 | outbox-{id} | OutboxRow | U/OutboxRows.kt:32 | outbox에 항목 있음(앱 재시작 뒤 유지) | 신규 |
| A082 | 채팅 | "다시 보내기" | 탭 | outbox-resend-{id} | OutboxRow | U/OutboxRows.kt:38 | 보내는 중이 아닐 때 | 신규 |
| A083 | 채팅 | "지우기" | 탭 | outbox-discard-{id} | OutboxRow | U/OutboxRows.kt:39 | 보내는 중이 아닐 때 | 신규 |

### Mac 문서(보낸 것)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A084 | 채팅 | 보낸 Mac 문서 카드(이름·형식·크기·읽기 방식·페이지·상태) | 표시 | sent-host-{id}, host-sent-status-{id}, host-revoke-delivery-{id}, host-revoke-error-{id} | SentHostDocument, hostStateLabel, hostRevokeDelivery, hostRevokeError, hostLabel | U/HostDocuments.kt:203 | 문서 있는 메시지 |  |
| A085 | 채팅 | "원본 저장"(시스템 파일 저장 창) | 탭 | host-download-{id} | SentHostDocument | U/HostDocuments.kt:221 | 회수·사용 불가가 아닐 때 |  |
| A086 | 채팅 | "회수" | 탭 | host-revoke-{id} | SentHostDocument | U/HostDocuments.kt:224 | 활성이고 게이트웨이 지원 |  |
| A087 | 채팅 | "읽기 권한 회수" / "유지" 확인 | 탭 | host-revoke-confirm-{id}, host-revoke-yes-{id}, host-revoke-keep-{id} | SentHostDocument | U/HostDocuments.kt:233 | 회수를 누른 뒤 |  |
| A088 | 채팅 | 회수의 한계 안내문 | 표시 | host-revoke-caveat-{id} | HostRevokeCaveat | U/HostDocuments.kt:248 | 회수 확인 중·회수됨·권한 끝 |  |

### 채팅 속 카드

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A089 | 채팅 카드 | 질문·권한 카드(왼쪽 색 띠, 제목, 상세 Markdown/명령 글, 기한·종류) | 표시 | action-{actionId} | ActionCard, MessageRow | U/Screens.kt:1442 | 에이전트가 물을 때 |  |
| A090 | 채팅 카드 | 카드 상태 줄(답변 전달함/새 질문으로 대체/종료 이유/확인 중) | 자동 | card-state, resolved | CardState | U/Screens.kt:1490 | 결정에 묶인 카드 |  |
| A091 | 채팅 카드 | "새 질문 보기"(대체 카드로 이동) | 탭 | card-replacement | ActionCard | U/Screens.kt:1461 | 닫혔고 대체 질문 있음 |  |
| A092 | 채팅 카드 | 결정 불러오기 실패 "다시 시도" + 원래 선택지(읽기 전용) | 탭 | card-retry | ActionCard | U/Screens.kt:1471 | 상세를 못 읽음 |  |
| A093 | 채팅 카드 | 구식 카드 select 버튼(Allow once/Deny 등)·취소 | 탭(즉시 전송) | - | LegacyControls | U/Screens.kt:1513 | 결정에 묶이지 않은 카드 |  |
| A094 | 채팅 카드 | 구식 카드 confirm 예/아니오 | 탭 | - | LegacyControls | U/Screens.kt:1523 | 위와 같음 |  |
| A095 | 채팅 카드 | 구식 카드 input/editor 입력+보내기·취소 | 글자 입력, 탭 | - | LegacyControls | U/Screens.kt:1528 | 위와 같음 |  |
| A096 | 채팅 카드 | 구식 카드 question 양식 보내기·취소 | 탭 | - | QuestionForm | U/Screens.kt:1589 | 위와 같음 |  |
| A097 | 채팅 카드 | 전송 중 안내(조작 잠금) | 자동 | card-gate | LegacyControls | U/Screens.kt:1536 | 답 전송 중 |  |
| A098 | 질문 양식 | 질문 글(머리표, Markdown, 여러 개/선택 안내) | 표시 | - | QuestionPrompt, QuestionMarkdown, OutlineTag | U/Screens.kt:2095 | question 방식 |  |
| A099 | 질문 양식 | 선택지 버튼(단일/복수, 설명 포함) | 탭(다시 누르면 해제) | answer-choice | QuestionFields, OptionMarkdown | U/Screens.kt:1615 | 직접 입력이 비었을 때 활성 | 변경(설명 속 링크) |
| A100 | 질문 양식 | 직접 입력(여러 줄, 8줄까지) | 글자 입력, Enter=줄바꿈 | question-text | QuestionFields | U/Screens.kt:1631 | 선택을 고르지 않았을 때 활성 |  |
| A101 | 질문 양식 | 잠금 안내(선택/직접 입력 중 하나) | 자동 | question-lock-hint | QuestionFields | U/Screens.kt:1637 | 한쪽을 쓰면 |  |
| A102 | 질문 양식 | 덧붙일 말 입력 | 글자 입력 | answer-comment | QuestionFields | U/Screens.kt:1648 | question 방식 |  |
| A103 | 채팅 카드 | 보안검사 결과(구식 카드: 값·위치, "상태 확인") | 탭 | - | HeldCard | U/Screens.kt:1415 | 보류됐고 상세 없음 |  |

### 보안 보류 카드(채팅·확인함 공용)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A104 | 보안 보류 | 제목, 대화·번호, 걸린 값(길게 선택 가능), 상태·사유·기억 여부 | 표시/길게 선택 | security-hold-{id}, security-value-{i}, security-status-{s}, security-remembered-{v} | SecurityHoldCard | U/SecurityHolds.kt:41 | 검사에 걸림 |  |
| A105 | 보안 보류 | "보내고 기억하기" | 탭 | security-approve, security-update-required | SecurityHoldCard | U/SecurityHolds.kt:92 | 선택 가능, 온라인, 게이트웨이 지원 |  |
| A106 | 보안 보류 | "이번 전송 취소" | 탭 | security-cancel | SecurityHoldCard | U/SecurityHolds.kt:94 | 선택 가능, 온라인 |  |
| A107 | 보안 보류 | "상태 새로 읽기" | 탭 | security-refresh | SecurityHoldCard | U/SecurityHolds.kt:98 | 처리 중이 아님 |  |
| A108 | 보안 보류 | "숨기기" | 탭 | security-hide | SecurityHoldCard | U/SecurityHolds.kt:100 | 끝난 항목 |  |

### 허용한 값·보안 기준

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A109 | 허용 값 | 제목·설명·"닫기" | 탭 / 뒤로 | security-allowed-panel, security-allowed-close | SecurityAllowedPanel | U/SecurityHolds.kt:114 | 연결 화면에서 연 뒤 |  |
| A110 | 허용 값 | 오프라인/불러오는 중/처리 중/오류 문구, "새로 고침" | 탭 | security-allowed-offline, -loading, -busy, -error, -refresh | SecurityAllowedPanel | U/SecurityHolds.kt:121 | 상태에 따라 |  |
| A111 | 허용 값 | 항목(값 선택 복사 가능, 라벨, 승인 시각·기기)과 "삭제" | 탭, 길게 선택 | security-allowed-{id}, security-allowed-remove-{id} | SecurityAllowedPanel | U/SecurityHolds.kt:135 | 항목 있음(없으면 security-allowed-empty) |  |
| A112 | 허용 값 | "전체 삭제" | 탭 | security-allowed-clear | SecurityAllowedPanel | U/SecurityHolds.kt:139 | 항목 있음 |  |
| A113 | 허용 값 | 삭제 확인 / 유지 | 탭 | security-allowed-consequence, security-allowed-confirm, security-allowed-keep | SecurityAllowedPanel | U/SecurityHolds.kt:144 | 삭제를 누른 뒤 |  |
| A114 | 보안 기준 | 기준 목록·설명·"새로 고침"·상태 문구 | 탭 | security-baseline-panel, -loading, -busy, -error, -refresh, -empty | SecurityBaselinePanel | U/SecurityHolds.kt:168 | 허용 값 화면 아래 |  |
| A115 | 보안 기준 | 항목(값 선택 가능) "삭제" | 탭 | security-baseline-{id}, -value-{id}, -remove-{id} | SecurityBaselinePanel | U/SecurityHolds.kt:179 | 항목 있음 |  |
| A116 | 보안 기준 | 삭제 확인 / 유지 | 탭 | security-baseline-consequence, -confirm, -keep | SecurityBaselinePanel | U/SecurityHolds.kt:185 | 삭제를 누른 뒤 |  |

### 입력창

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A117 | 입력창 | 글 입력(5줄까지, 대화별 초안 보존) | 글자 입력 | input | Composer, ChatScreen | U/Screens.kt:2619 | 쪽지 닫힘 |  |
| A118 | 입력창 | 입력창 누르면 열린 쪽지가 닫힘 | 탭 | input | Composer | U/Screens.kt:2622 | 쪽지 열림 |  |
| A119 | 입력창 | "전송" | 탭 | send | Composer | U/Screens.kt:2626 | 첨부 없음 |  |
| A120 | 입력창 | 첨부가 있을 때 "전송"/"올리는 중" | 탭 | send-images | Composer | U/Screens.kt:2627 | 첨부 있음, 준비 끝·조합 중 아님일 때 활성 |  |
| A121 | 입력창 | "쪽지" 열기/닫기(열리면 초록) | 탭 | - | Composer | U/Screens.kt:2612 | 항상 |  |
| A122 | 입력창 | 사진 첨부 📎(시스템 사진 선택기, 여러 장, 합계 4개) | 탭 | attach | Composer | U/Screens.kt:2632 | 여유 있고 올리는 중 아님(준비 중 "…") |  |
| A123 | 입력창 | 첨부 사진 썸네일과 ✕ 제거 | 탭 | attachment, attachment-remove | Composer, PhotoTile | U/Screens.kt:2607 | 사진 첨부 있음 |  |
| A124 | 입력창 | 참조 개수와 참조 칩 목록(스크롤, 144dp) | 스크롤 | reference-count, reference-list, composer-reference-{seq} | Composer, ReferenceTag | U/Screens.kt:2596 | 참조 있음 |  |
| A125 | 입력창 | 참조 칩 "삭제" | 탭 | reference-remove-{seq} | ReferenceTag | U/Screens.kt:1402 | 전송 중 아님 |  |
| A126 | 입력창 | "눌러서 말하기" / 녹음 중 누르면 보내기 / "인식 중" | 탭(누를 때마다 시작·끝) | ptt | Composer | U/Screens.kt:2637 | 음성 켜짐, 인식 중 비활성 |  |
| A127 | 입력창 | 녹음 "취소" | 탭 | ptt-cancel | Composer | U/Screens.kt:2641 | 녹음 중 |  |
| A128 | 입력창 | "중단"(실행 중 작업 멈춤) | 탭 | interrupt | Composer | U/Screens.kt:2642 | chat.running |  |
| A129 | 입력창 | "Mac 문서 첨부 미지원" 안내 | 표시 | host-unsupported | Composer | U/Screens.kt:2646 | 게이트웨이 미지원 |  |
| A130 | 입력창 | 하드웨어 키: Enter/Tab 선택, 방향키, Esc(슬래시·파일 메뉴), Shift+Enter 줄바꿈 | 키보드 | input | ChatScreen | U/Screens.kt:699 | 메뉴 열림 또는 조합 중 |  |

### Mac 파일 첨부

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A131 | @파일 메뉴 | 파일 목록 열기 | 입력에 @ 입력(자동) | host-sheet | ChatScreen, HostFileSheet | U/Screens.kt:688 | @ 구간에 커서, 슬래시 메뉴 아님 |  |
| A132 | @파일 메뉴 | 제목·"닫기" | 탭 / 뒤로 / Esc / 입력 영역 벗어남 | host-close | HostFileSheet | U/HostDocuments.kt:100 | 열림 |  |
| A133 | @파일 메뉴 | 항목(파일/폴더) 선택: 폴더는 들어가고 파일은 첨부 | 탭 / Enter·Tab | host-entry-{token}, host-list | HostFileSheet, MenuRow, MenuRowLabels | U/HostDocuments.kt:114 | 선택 가능 항목 |  |
| A134 | @파일 메뉴 | "더 보기" | 탭 | host-more | HostFileSheet | U/HostDocuments.kt:122 | 다음 페이지 있음 |  |
| A135 | @파일 메뉴 | 불러오는 중/오류+"다시 시도"/항목 없음 | 탭 | host-loading, host-error, host-empty | HostFileSheet | U/HostDocuments.kt:105 | 상태에 따라 |  |
| A136 | 입력창 문서 | 첨부 문서 칩(이름·형식·크기·상태, 192dp 스크롤) | 표시 | host-chips, host-chip-{id}, host-status-{id} | HostDocumentChips | U/HostDocuments.kt:134 | 문서 첨부 중 |  |
| A137 | 입력창 문서 | 문서 "제거" | 탭 | host-remove-{id} | HostDocumentChips | U/HostDocuments.kt:147 | 잠김 아님 |  |
| A138 | 입력창 문서 | "문자 인코딩" 펼치기와 인코딩 선택(utf-8/utf-16le/be/euc-kr/cp949) | 탭 | host-encoding-{id}, host-encoding-{id}-{enc} | HostDocumentChips | U/HostDocuments.kt:152 | 인코딩 필요하거나 펼침 |  |
| A139 | 입력창 문서 | "같은 선택 다시 시도" | 탭 | host-selection-pending, host-retry-selection-{op} | HostDocumentChips | U/HostDocuments.kt:176 | 선택 결과 미확인 |  |
| A140 | 입력창 문서 | "같은 전송 다시 시도" | 탭 | host-retry-submission | HostDocumentChips | U/HostDocuments.kt:183 | 전송 결과 미확인 |  |
| A141 | 입력창 문서 | 문서 오류 + "상태 다시 확인" | 탭 | host-draft-error, host-refresh-status | HostDocumentChips | U/HostDocuments.kt:188 | 오류 |  |

### 슬래시 명령 메뉴

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A142 | 슬래시 메뉴 | 명령·스킬 목록(이름·설명·출처) | 입력이 /단어 하나일 때 자동 | slash-menu, slash-item | SlashMenu, SlashRow, MenuRow, MenuRowLabels | U/Screens.kt:867 | 참조 없음 |  |
| A143 | 슬래시 메뉴 | 명령 선택(입력창에 넣기, 전송 안 함) | 탭 / Enter·Tab / 방향키 | slash-item | SlashRow | U/Screens.kt:893 | 목록 있음 |  |
| A144 | 슬래시 메뉴 | 불러오는 중/없음/실패+"다시 시도" | 탭 | slash-note, slash-retry | SlashMenu | U/Screens.kt:886 | 상태에 따라 |  |
| A145 | 슬래시 메뉴 | 닫기(글 바꾸기 전까지) | Esc(하드웨어), 글 지우기 | - | ChatScreen | U/Screens.kt:727 | 뒤로 버튼 처리 없음 |  |

### 전송 방식(Ultra/Swarm)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A146 | 전송 방식 | "울트라 전송" 알약(무지개 테두리, 보라 유리) | 탭 | send-mode-ultra, send-modes | SendModePills, SendModePill | U/SendModes.kt:363 | 글 있고 게이트웨이 지원, 전송 가능, 쪽지 닫힘, 메시지 영역 높이 충분 | 변경(움직이는 유리) |
| A147 | 전송 방식 | "스웜 전송" 알약(빨강 유리) | 탭 | send-mode-swarm | SendModePill | U/SendModes.kt:304 | 위와 같음 | 변경 |
| A148 | 전송 방식 | 알약 설명 말풍선 열기 | 길게 누름 / TalkBack "설명 보기" | send-mode-help | SendModePill, SendModeHelp | U/SendModes.kt:357 | 알약 표시 중 |  |
| A149 | 전송 방식 | 설명 말풍선 닫기 | 말풍선 탭 / 같은 알약 다시 길게 / 전송 | send-mode-help | SendModeHelp | U/SendModes.kt:413 | 열림 |  |
| A150 | 전송 방식 | 알약 등장·퇴장 애니메이션과 눌림 반응(물 올라옴·넷째 층) | 자동 / 누르는 동안 | send-mode-shade-{code} | SendModePill, sendModeWater, rememberWaveClock | U/SendModes.kt:367 | 애니메이션 배율 0이면 정지 | 신규(물결 시작점 무작위) |
| A151 | 전송 방식 | 물결(세 층+눌림 층), Ultra 도는 무지개 고리, Swarm 붉은 빛 | 자동 | - | sendModeWater, rememberWaveClock | U/SendModeWaves.kt:341 | 알약 표시 중 | 신규/변경 |
| A152 | 전송 방식 | 유리 뒤 메시지가 흐리고 휘어 보임(렌즈) | 자동 | - | rememberSendModeBackdrop, SendModeLens | U/SendModeGlass.kt:95 | Android 13 이상 | 신규 |
| A153 | 전송 방식 | 보낸 메시지의 Ultra/Swarm 태그 | 표시 | send-mode-tag-{code} | SendModeTag | U/SendModes.kt:424 | 모드로 보낸 메시지 |  |

### 쪽지

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A154 | 쪽지 | 덮개, 제목, "자동 저장" 표시 | "쪽지" 버튼 | - | MemoPanel | U/Screens.kt:2468 | memoOpen |  |
| A155 | 쪽지 | "닫기" | 탭 / 뒤로 | memo-close | MemoPanel | U/Screens.kt:2470 | memoOpen |  |
| A156 | 쪽지 | 사진 추가 📎 n/2 | 탭 | memo-attach | MemoPanel | U/Screens.kt:2477 | 2장 미만 |  |
| A157 | 쪽지 | "복사"(1.5초 "복사됨") | 탭 | memo-copy | MemoPanel | U/Screens.kt:2489 | 글 있음 |  |
| A158 | 쪽지 | 사진 썸네일·올리는 중·✕ 제거·가득 참 안내 | 탭 | memo-image, memo-image-remove, memo-upload, memo-full | MemoPhoto, PhotoTile | U/Screens.kt:2528 | 사진 있음 |  |
| A159 | 쪽지 | 본문 입력(입력 즉시 저장) | 글자 입력 | memo | MemoPanel | U/Screens.kt:2517 | memoOpen |  |

### 채팅 아래 알림 줄

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A160 | 알림 줄 | 재등록 안내(암호화 안 된 Wi-Fi 포트) + "다시 등록"(닫기 없음) | 탭 | reenroll, reenroll-open | ReenrollBar | U/Screens.kt:2744 | state.reenroll | 신규 |
| A161 | 알림 줄 | 게이트웨이 새 버전 줄 | 표시 | version-notice | VersionNoticeBar | U/Screens.kt:2721 | 새 버전 |  |
| A162 | 알림 줄 | "✕" 다음 연결까지 숨김 | 탭 | - | VersionNoticeBar | U/Screens.kt:2728 | 새 버전 |  |
| A163 | 알림 줄 | "업데이트" | 탭 | version-update | VersionNoticeBar | U/Screens.kt:2724 | npm 설치, 대기 질문 없음 |  |
| A164 | 알림 줄 | 업데이트 확인 대화상자(확인/취소) | 탭 / 바깥·뒤로 | version-update-confirm-text, version-update-confirm, version-update-cancel | VersionNoticeBar | U/Screens.kt:2713 | 업데이트를 누른 뒤 |  |
| A165 | 알림 줄 | 대기 질문 때문에 잠김 안내 + "확인함 열기" | 탭 | version-update-questions, version-update-open-inbox | VersionNoticeBar | U/Screens.kt:2733 | 대기 질문 있음 |  |
| A166 | 알림 줄 | 업데이트 진행·결과 줄 | 자동 | update-line | ChatScreen | U/Screens.kt:822 | 진행 중 |  |
| A167 | 알림 줄 | 세션 강제 변경 진행 줄 | 자동 | force-session-status | ChatScreen | U/Screens.kt:824 | 진행 중 |  |
| A168 | 알림 줄 | "새 앱 버전" 줄 + "내려받기"(브라우저, 출처 허용 안내) | 탭 | app-update, app-update-version, app-update-download | AppUpdateBar | U/Screens.kt:2810 | 새 APK, 쪽지 닫힘 |  |
| A169 | 알림 줄 | 오류·안내 줄(시각, 반복 횟수) 닫기 | 줄 아무 곳 탭 | notice | NoticeBar | U/Screens.kt:2822 | notice 있음(채팅·확인함·연결) |  |
| A170 | 대화상자 | 새 세션/강제 변경 대화상자(이유, 옮기고 멈추는 목록, 스크롤 경계선) | 모델 메뉴 | new-session-text | NewSessionDialog, ScrollEdge | U/Screens.kt:2777 | newSessionRequest |  |
| A171 | 대화상자 | 새 세션 확인(강제면 오류색) / 취소 | 탭 / 바깥·뒤로 | new-session-confirm, new-session-cancel | NewSessionDialog | U/Screens.kt:2793 | 거절·대기 중엔 취소만 |  |

### 확인함

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A172 | 확인함 | 전체 화면, 제목, 개수("확인 필요·전달 중") | 확인함 아이콘 / 알림 탭 | inbox | InboxPanel | U/Screens.kt:1683 | inboxOpen |  |
| A173 | 확인함 | 뒤로 화살표 | 탭 / 시스템 뒤로 / Esc | inbox-back | InboxPanel | U/Screens.kt:1698 | 항상 |  |
| A174 | 확인함 | 연결 중/오프라인/불러오는 중/오류+"다시 시도" | 탭 | inbox-connecting, inbox-offline, inbox-loading, inbox-error, inbox-retry | InboxStatus | U/Screens.kt:1775 | 상태에 따라 |  |
| A175 | 확인함 | 보안 상태 불러오는 중, 오류+"상태 확인" | 탭 | security-inbox-retry | InboxPanel | U/Screens.kt:1711 | 보안 오류 |  |
| A176 | 확인함 | 목록(보안 보류 먼저, 결정 항목), 알림에서 온 항목으로 스크롤 | 스크롤 | inbox-list | InboxPanel | U/Screens.kt:1723 | 항상 |  |
| A177 | 확인함 | 빈 목록 안내 | 표시 | inbox-empty | InboxEmpty | U/Screens.kt:1782 | 항목 0 |  |
| A178 | 확인함 | "더 보기" | 탭 | inbox-more | InboxPanel | U/Screens.kt:1740 | 다음 쪽 있음 |  |
| A179 | 확인함 항목 | 상태 태그(보내는 중/전달 중/확인 필요)·종류·연결 상태·"필수" | 표시 | decision-status | DecisionTags, OutlineTag | U/Screens.kt:1878 | 항목마다 |  |
| A180 | 확인함 항목 | 작업 이름, 제목, 만든 시각·기한, 기다리는 이유 | 표시 | decision-{id} | DecisionItem | U/Screens.kt:1797 | 항목마다 |  |
| A181 | 확인함 항목 | 대화 맥락 N개 펼치기/접기 | 탭 | decision-context-toggle, decision-context-{seq} | SourceContext | U/Screens.kt:1961 | 맥락 있음 |  |
| A182 | 확인함 항목 | 긴 상세 "전체 보기"/"접기"(6줄) | 탭 | decision-detail-toggle | DetailText | U/Screens.kt:1996 | 넘칠 때 |  |
| A183 | 확인함 항목 | 답 양식(select, 예/아니오, question, input/editor) | 탭·입력(선택 후 보내기) | answer-choice, answer-text | AnswerFields | U/Screens.kt:2057 | 답할 수 있는 항목 |  |
| A184 | 확인함 항목 | 지원하지 않는 방식 안내 | 표시 | - | Unsupported | U/Screens.kt:2064 | 알 수 없는 방식 |  |
| A185 | 확인함 항목 | 원래 선택지(읽기 전용) | 표시 | decision-choice | OriginalChoices, ChoiceTag | U/Screens.kt:2088 | 답할 수 없는 항목 |  |
| A186 | 확인함 항목 | "내 답" 표시 | 표시 | - | DecisionBody | U/Screens.kt:2178 | 답한 항목 |  |
| A187 | 확인함 항목 | 충돌(409) 안내와 잃은 답, "최신 확인" | 탭 | decision-reference, decision-reconfirm | ConflictReference, DecisionBody | U/Screens.kt:2006 | 충돌 또는 답 도착 미확인 |  |
| A188 | 확인함 항목 | 실패 이유 줄 | 표시 | decision-failure | FailureLine | U/Screens.kt:2121 | 요청 실패 |  |
| A189 | 확인함 항목 | 답 보내기(답변/이어서/새 승인) | 탭 | decision-submit | DecisionActions | U/Screens.kt:2208 | allowedActions, 온라인, 답 완성 |  |
| A190 | 확인함 항목 | "다시 확인"(recheck) | 탭 | decision-recheck | DecisionActions | U/Screens.kt:2212 | 허용될 때 |  |
| A191 | 확인함 항목 | "원문 보기"(채팅의 카드 위치로) | 탭 | decision-original | DecisionActions | U/Screens.kt:2215 | 확인함에서만 |  |
| A192 | 확인함 항목 | 답 힌트(필수 질문/같은 답만 재전송) | 자동 | decision-hint | DecisionActions | U/Screens.kt:2228 | 해당 시 |  |
| A193 | 확인함 항목 | "삭제" | 탭 | decision-dismiss | DismissControl | U/Screens.kt:1830 | canDismiss, 온라인 |  |
| A194 | 확인함 항목 | 삭제 확인(대기 질문이면 취소하고 삭제, 빨강) / "유지" | 탭 | decision-dismiss-confirm, decision-dismiss-yes, decision-dismiss-no | DismissControl | U/Screens.kt:1852 | 삭제를 누른 뒤 |  |

### 도구 권한 카드(채팅·확인함 공용)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A195 | 도구 권한 | 제안 내용(에이전트·출처·도구·대상·기간·주의) | 표시 | tool-proposal | ToolGrantBody, ToolRow | U/Screens.kt:2262 | 도구 권한 결정 |  |
| A196 | 도구 권한 | "이 도구 허용" / "허용 안 함" | 탭 | tool-allow, tool-deny, tool-answer | ToolGrantBody | U/Screens.kt:2290 | 살아 있는 결정 |  |
| A197 | 도구 권한 | "웹에서 확인" 안내(앱이 못 읽는 제안) | 표시 | tool-web-only | ToolGrantBody, ToolMigrationBody | U/Screens.kt:2257 | 해석 실패 |  |
| A198 | 도구 권한 | 권한 관리 열기 | 탭 | tool-manage | ToolGrantManage | U/Screens.kt:2399 | 허용한 답, 온라인 |  |
| A199 | 도구 권한 | 관리 시트: 현재 권한, "회수", 결과 문구·없음·실패 | 탭 | tool-manage-sheet, tool-message, tool-load-failed, tool-no-grant, tool-revoke | ToolGrantManage | U/Screens.kt:2427 | 관리 열림 |  |
| A200 | 권한 이전 | 기존 권한 이전 안내와 항목 카드 | 표시 | tool-migration, tool-migration-{id} | ToolMigrationBody, MigrationItemCard | U/Screens.kt:2322 | 이전 결정 |  |
| A201 | 권한 이전 | 항목별 "허용"/"허용 안 함" | 탭 | tool-migration-choice | MigrationItemCard | U/Screens.kt:2371 | 살아 있고 잠김 아님 |  |
| A202 | 권한 이전 | 모두 고른 뒤 보내기, 미완료 안내 | 탭 | tool-migration-send, tool-migration-incomplete | ToolMigrationBody | U/Screens.kt:2342 | 전 항목 선택 |  |

### 모델 계정

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A203 | 모델 계정 | 화면 제목·"닫기" | 탭 / 뒤로 | accounts-screen, accounts-close | AccountsPanel | U/AccountsSettings.kt:479 | accounts.open |  |
| A204 | 모델 계정 | 관리·고정 안내문 | 표시 | accounts-help-manage, accounts-help-pin | AccountsPanel | U/AccountsSettings.kt:488 | 항상 |  |
| A205 | 모델 계정 | 오프라인/읽는 중/미지원/읽기 오류+"다시 읽기"/오류 | 탭 | accounts-offline, -loading, -unsupported, -read-error, -refresh, -error | AccountsStatusLines | U/AccountsSettings.kt:539 | 상태에 따라 |  |
| A206 | 모델 계정 | 제공자 카드(이름, 상태 칩) | 표시 | account-provider-{id}, account-state-{id} | SignInCard, ProviderStateChip, StatusChip | U/AccountsSettings.kt:554 | 폰 로그인 가능 제공자 |  |
| A207 | 모델 계정 | 계정 행(이름, 상태, "고정됨" 칩) | 표시 | account-row-{p}-{n}, account-pinned-{p}-{n} | AccountRow | U/AccountsSettings.kt:588 | 계정마다 |  |
| A208 | 모델 계정 | "고정"/"고정 해제" | 탭 | account-pin-{p}-{n} | AccountRow | U/AccountsSettings.kt:603 | canPin |  |
| A209 | 모델 계정 | "다시 로그인" | 탭 | account-again-{p}-{n} | SignInCard | U/AccountsSettings.kt:568 | 로그인 진행 중 아님 |  |
| A210 | 모델 계정 | "로그인"/"계정 추가" | 탭 | account-sign-in-{id} | SignInCard | U/AccountsSettings.kt:575 | 위와 같음 |  |
| A211 | 로그인 패널 | 준비 중/완료/Mac 필요/실패 문구 | 자동 | account-login, account-login-starting, -done, -mac-only, -error | LoginPanel | U/AccountsSettings.kt:632 | 로그인 중·끝 |  |
| A212 | 로그인 패널 | 안내문, "로그인 페이지 열기"(브라우저), 진행 문구 | 탭 | account-login-help, account-login-open, account-login-progress | LoginPanel | U/AccountsSettings.kt:649 | url 있음 |  |
| A213 | 로그인 패널 | 코드/주소 붙여넣기(가림)와 "제출" | 글자 입력, 탭 | account-login-title, account-login-field, account-login-submit | PasteForm | U/AccountsSettings.kt:694 | PASTE 단계 |  |
| A214 | 로그인 패널 | 로그인 "취소" | 탭 | account-login-cancel | CancelLoginButton | U/AccountsSettings.kt:675 | 진행 중 |  |
| A215 | 모델 계정 | "다른 제공자 (n)" 펼치기 ▲▼ | 탭 | accounts-other-toggle | AccountsPanel, OtherProviders | U/AccountsSettings.kt:505 | 해당 제공자 있음 |  |
| A216 | 모델 계정 | API 키 묶음 제목과 보안 연결 필요 안내 | 표시 | accounts-help-key-link | OtherProviders, GroupHeader | U/AccountsSettings.kt:726 | 펼침 |  |
| A217 | 모델 계정 | 키 상태 행 + "키 입력/바꾸기", 저장 완료 문구 | 탭 | account-key-{id}, account-key-state-{id}, account-key-open-{id}, account-key-saved | KeyRow | U/AccountsSettings.kt:788 | keyAllowed |  |
| A218 | 모델 계정 | 키 입력(가림)·"키 저장"·"취소" | 글자 입력, 탭 | account-key-field, account-key-save, account-key-cancel | KeyForm | U/AccountsSettings.kt:814 | 폼 열림 |  |
| A219 | 모델 계정 | Mac 로그인 필요 제공자 행(그 계정의 고정은 가능) | 표시/탭 | account-other-{id}, account-help-{id} | OtherProviders, AccountRow | U/AccountsSettings.kt:739 | 펼침 |  |

### 매뉴얼

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A220 | 매뉴얼 | 제목, 언어 전환(영/한) | 탭 | manual, manual-lang | ManualPanel | U/Manual.kt:35 | manual != null |  |
| A221 | 매뉴얼 | "닫기" | 탭 / 뒤로 | manual-close | ManualPanel | U/Manual.kt:36 | manual != null |  |
| A222 | 매뉴얼 | 본문(Markdown, 스크롤)·불러오는 중/오류 문구 | 스크롤 | manual-body, manual-message | ManualPanel, AnswerMarkdown | U/Manual.kt:44 | 본문 읽음 |  |

### 작업 상태

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A223 | 작업 상태 | 게이트웨이 전환 목록(위) | 탭 | status-gateways, status-gateway-{id} | StatusGatewayList | U/Screens.kt:793 | statusOpen, 2개 이상 |  |
| A224 | 작업 상태 | 화면·제목(세로 스크롤) | 헤더 지그 얼굴 | work-status | WorkStatusPanel | U/WorkStatus.kt:363 | statusOpen |  |
| A225 | 작업 상태 | 채팅으로 돌아가기 | 뒤로 / 지그 얼굴 | status-toggle | ChatScreen | U/Screens.kt:792 | statusOpen |  |
| A226 | 작업 상태 | 허브 그림: 입자 아바타(맞춤 아이콘 반영), 상태에 따른 움직임 | 자동 | work-status-diagram, work-status-hub | ParticleHub, screenStarted | U/ParticleHub.kt:221 | statusOpen(연결 전이면 흐림) |  |
| A227 | 작업 상태 | 연결선·궤도 위성 | 표시 | - | Links | U/WorkStatus.kt:473 | 작업 있음 |  |
| A228 | 작업 상태 | 진행 패킷·보고 마름모·사용자 메시지 신호 애니메이션 | 자동 | work-status-links, -incoming, -report-flash, -user-signal, -user-signal-flash | Diagram | U/WorkStatus.kt:499 | 변화 있을 때 |  |
| A229 | 작업 상태 | 사용자 상자(닉네임) | 표시 | work-status-publisher | Publisher | U/WorkStatus.kt:593 | 항상 |  |
| A230 | 작업 상태 | 빈 칸(점선) | 표시 | work-status-empty | WorkStatusPanel | U/WorkStatus.kt:417 | 빈 슬롯 |  |
| A231 | 작업 상태 | 작업 카드(제목, 상태, 경과, 모델·추론 단계, 지금/하위 모델, 상태 색 점) | 표시 | work-status-item, work-status-chip, work-status-model, work-status-model-extra | Chip, modelExtras, rememberNow | U/WorkStatus.kt:622 | 슬롯에 작업 | 변경("멈춤"·"다음 지시 대기" 구분) |
| A232 | 작업 상태 | 완료·취소 카드 눌러 비우기 | 탭 | work-status-item | WorkStatusPanel | U/WorkStatus.kt:422 | 완료/취소만 |  |
| A233 | 작업 상태 | 카드 상세 말풍선 열기 | 길게 누름 / TalkBack "이름 보기" | work-status-name, work-status-note, work-status-model-detail | NameBubble, WorkModelDetail | U/WorkStatus.kt:423 | 카드마다 |  |
| A234 | 작업 상태 | 말풍선 닫기 | 말풍선·바깥 탭, 다시 길게 | work-status-name | NameBubble | U/WorkStatus.kt:716 | 열림 |  |
| A235 | 작업 상태 | 작업 "ID 복사" | 탭 | work-status-copy-id | CopyIdButton, CopyButton | U/WorkStatus.kt:691 | 작업 말풍선 |  |
| A236 | 작업 상태 | 헤비슬롯 표시(사용 중/대기, +n) | 표시 | work-status-heavy-holding, work-status-heavy-waiting | HeavySlotBadge | U/WorkStatus.kt:752 | 무거운 명령 있음 |  |
| A237 | 작업 상태 | main 허브 아래 헤비 표시 길게 → 상세 | 길게 누름(탭은 닫기) | work-status-heavy-* | WorkStatusPanel, HeavySlotBadge | U/WorkStatus.kt:435 | main에 헤비 작업 |  |
| A238 | 작업 상태 | 헤비슬롯 상세 줄과 용량 줄 | 표시 | work-status-heavy-heading, -use, -capacity | HeavySlotDetail | U/WorkStatus.kt:824 | 말풍선 |  |
| A239 | 작업 상태 | 최근 변화 한 줄 / "작업 상태 확인 중" / "작업 없음" | 자동 | work-status-caption | WorkStatusPanel | U/WorkStatus.kt:456 | 항상 |  |
| A240 | 작업 상태 | "+N 대기" | 표시 | work-status-more | WorkStatusPanel | U/WorkStatus.kt:465 | queued>0 |  |

### 시스템(알림·권한·백그라운드)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A241 | 권한 | 알림 권한 요청(처음 1회) | 첫 실행 자동 | - | - | A/MainActivity.kt:48 | Android 13+ |  |
| A242 | 권한 | 배터리 최적화 제외 요청(처음 1회) | 알림 요청 뒤 자동 | - | - | A/MainActivity.kt:60 | 미제외 상태 |  |
| A243 | 권한 | 마이크 권한 요청 | 말하기 첫 탭 | - | - | A/MainActivity.kt:125 | 미허용 |  |
| A244 | 시스템 창 | 사진 선택기(채팅 4장 / 쪽지 2장), 문서 저장 창 | 버튼에서 열림 | - | - | A/MainActivity.kt:34 | 해당 버튼 |  |
| A245 | 알림 | 질문 알림(제목·본문), 게이트웨이별 채널 | 탭=그 게이트웨이 확인함의 항목 | - | - | A/ReminderNotifier.kt:174 | 백그라운드 연결 |  |
| A246 | 알림 | 예약 알림(일정/루틴) | 탭=그 게이트웨이 채팅 | - | - | A/ReminderNotifier.kt:154 | 위와 같음 |  |
| A247 | 알림 | 답장 알림(한 번만 울림) | 탭=그 게이트웨이 채팅 | - | - | A/ReminderNotifier.kt:134 | 모든 답장 알림 선택 |  |
| A248 | 알림 | 연결 유지 상시 알림(게이트웨이별 연결 상태 줄) | 탭=앱 열기 | - | - | A/ReminderNotifier.kt:203 | 등록 게이트웨이 있음 |  |
| A249 | 알림 | 알림 탭으로 열 때 게이트웨이 전환, 설정·작업 상태·계정 닫기 | 알림 탭 | - | - | A/AppModel.kt:798 | 알림 진입 |  |
| A250 | 백그라운드 | 게이트웨이별 알림 소켓 서비스 | 자동 | - | - | A/ConnectionService.kt:27 | 등록·자격 있음 |  |
| A251 | 백그라운드 | 부팅·앱 업데이트 뒤 서비스 재시작 | 자동 | - | - | A/BootReceiver.kt:7 | 등록 있음 |  |
| A252 | 홈 화면 | 앱 아이콘과 이름("지그미니", 언어와 무관) | 런처 탭 | - | - | M/AndroidManifest.xml:15 | 항상 |  |

### 공용 부품(여러 행에서 사용)

| ID | 화면 | 이름 | 여는 법·조작 | testTag | composable | file:line | 보이는 조건 | 신규 |
|---|---|---|---|---|---|---|---|---|
| A253 | 공용 | 채운 버튼(PillButton, Material Button) | 탭 | (호출부) | PillButton | U/Screens.kt:414 | 여러 화면 |  |
| A254 | 공용 | 입력란 색 | - | - | fieldColors | U/Screens.kt:461 | 모든 입력란 |  |

### b91e1e436 이후 달라진 것 요약

- 신규: 승인 대기 전용 화면과 취소, 전송 대기 메시지(다시 보내기·지우기), 코드·인용 복사 버튼, 본문 링크 열기, 재등록 안내 줄, 전송 알약 뒤 렌즈 효과(Android 13+)와 물결 시작점 무작위.
- 변경: 헤더 지그 얼굴이 더는 튀지 않음(`BouncingAvatar` 삭제, `HeadAvatar`), 전송 알약이 움직이는 유리로 바뀜, 작업 카드가 '멈춤'·'다음 지시를 기다립니다'를 구분, 연결 실패에 '다른 컴퓨터' 이유 추가, 등록 결과 문구가 맨 위로 이동, 남은 시간이 초에서 분으로 바뀜.
- 화면에 보이지 않는 변화: 집 Wi-Fi 암호화 접속(인증서 고정), 이미지도 같은 클라이언트로 받음, outbox 저장 키 추가.
- 삭제된 testTag는 없습니다.

## 1. 내비게이션 상태와 뒤로 가기

Navigation 라이브러리, 탭, 서랍, 하단 메뉴는 없습니다. 상태 값으로 화면을 바꿔 끼웁니다.

### 상태 값

| 값 | 선언 | 뜻 |
|---|---|---|
| `screen` (Loading/Pairing/Chat/Unreachable) | A/AppModel.kt:210, 223 | 최상위 화면. 분기 U/Screens.kt:345-348 |
| `enrollWait` | A/AppModel.kt:227 | 있으면 승인 대기 화면이 덮음 |
| `gatewayFailure` | A/AppModel.kt:224 | 연결 실패 화면 |
| `versionOpen` (ChatSurface 지역, `rememberSaveable`) | U/Screens.kt:362 | 앱 버전 화면 |
| `accounts.open` | A/AppModel.kt:346 | 모델 계정 화면 |
| `gatewaysOpen` | A/AppModel.kt:337 | 연결(설정) 화면 |
| `allowedValues.open` | A/AppModel.kt:301 | 허용 값·보안 기준(연결 화면 아래 단계) |
| `manual` | A/AppModel.kt:344 | 매뉴얼(연결 화면 아래 단계) |
| `inboxOpen`, `inboxFocus`, `focusAction` | A/AppModel.kt:303, 309, 307 | 확인함, 알림에서 온 항목, 원문 카드 |
| `statusOpen` | A/AppModel.kt:318 | 작업 상태(헤더는 남음) |
| `memoOpen` | A/AppModel.kt:253 | 쪽지 덮개 |
| `hostDraft.open` | A/AppModel.kt:349 | @ 파일 메뉴 |
| `newSessionRequest` | A/AppModel.kt:279 | 새 세션 대화상자 |
| 지역 상태 | U/Screens.kt:640, 1126, 2706; U/SendModes.kt:288; U/WorkStatus.kt:301; U/SecuritySettings.kt:370 | 슬래시 메뉴, 모델 메뉴, 업데이트 확인, 알약 설명, 작업 말풍선, 설명 대화상자 |

### `ChatSurface`가 화면을 고르는 순서 (U/Screens.kt:366-406, 위가 우선)

`enrollWait` → 연결 실패(`gatewaysOpen` 아님) → 앱 버전(실패 없을 때) → 모델 계정 → 허용 값 → 매뉴얼 → 연결(설정) → 확인함 → 채팅

### 화면별 뒤로 가기

| 화면 | 뒤로 가기 | 근거 |
|---|---|---|
| 불러오는 중 | 처리 없음(시스템 기본) | U/Screens.kt:346 |
| 등록(첫 화면) | 처리 없음(앱을 벗어남, 추정) | U/Screens.kt:347, 515 |
| 승인 대기 | 등록 취소, 스캔 전 화면으로 | U/Screens.kt:495 |
| 연결 실패 | 처리 없음 | U/UnreachableGateway.kt:29 |
| 앱 버전 | 닫기 | U/Screens.kt:371 |
| 모델 계정 | 닫기(아래 화면으로) | U/Screens.kt:394 |
| 허용 값·보안 기준 | 연결 화면으로 | U/Screens.kt:397 |
| 매뉴얼 | 연결 화면으로 | U/Screens.kt:400 |
| 연결(설정) | 채팅으로(연결 실패 중이면 실패 화면으로) | U/Screens.kt:403 |
| 확인함 | 채팅으로, 확인함 버튼에 초점 복귀. Esc도 같음 | U/Screens.kt:1681, 1683-1687, 407-409 |
| 작업 상태 | 채팅으로 | U/Screens.kt:792 |
| 쪽지 | 쪽지 닫기 | U/Screens.kt:809 |
| @ 파일 메뉴 | 메뉴 닫기 | U/HostDocuments.kt:94 |
| 슬래시 메뉴 | 뒤로 처리 없음. 하드웨어 Esc만 | U/Screens.kt:725-729 |
| 채팅(기본) | 처리 없음(앱을 벗어남, 추정) | U/Screens.kt:632 |
| 대화상자·모델 메뉴 | 뒤로·바깥 누르기로 닫힘(Material 기본, 추정) | U/Screens.kt:1140, 2708, 2769; U/SecuritySettings.kt:378 |

다른 진입 경로: 알림 탭은 `openNotification`(A/AppModel.kt:798-807)이 게이트웨이를 바꾸고 연결 화면·작업 상태·계정을 닫은 뒤, 질문 알림이면 확인함을 엽니다. 쪽지와 앱 버전 상태는 이 함수가 닫지 않습니다. "원문 보기"는 확인함을 닫고 카드로 스크롤합니다(A/AppModel.kt:1605-1610).


## 2. 테마를 거치지 않는 색 (U/Theme.kt 밖)

대상: `Color(0x..)`, `Color.White/Black`, 실수·정수 `Color(`. 9개 파일 36줄. `Color.Transparent/Unspecified`는 색이 아니라서 뺐습니다(U/Screens.kt:438, 924, 2754, 2794, U/SendModes.kt:423).

| 파일 | 줄 | 내용 |
|---|---|---|
| A/Attachments.kt | 80 | 투명 사진을 JPEG로 바꿀 때 흰 바탕(화면 색 아님) |
| U/AccountsSettings.kt | 623 | 상태 칩의 흰 글씨 |
| U/Images.kt | 182, 193 | 이미지 저장 버튼의 검은 반투명 원과 흰 화살표 |
| U/ParticleHub.kt | 95, 96, 97, 235, 236, 237, 238, 239, 241 | 입자·고리·먼지·신호 색(실수 `Color(`) |
| U/Profile.kt | 55 | 글자 아바타의 흰 글씨 |
| U/Screens.kt | 430, 438, 531, 969, 1058, 1092, 1114, 1653, 1863, 1864, 2551, 2552, 2556, 2559, 2639 | 채운 버튼·배지·태그·아이콘의 흰색, 사진 위 검은 덮개 |
| U/SendModeWaves.kt | 210, 287, 353 | 물결 색(정수 `Color(r,g,b)`)과 가장자리 마스크 |
| U/SendModes.kt | 486, 491 | 알약 유리 픽셀 계산 |
| U/WorkStatus.kt | 103, 104 | 보고·사용자 신호 색 |

물결 층의 색 값 자체는 U/SendModeWaves.kt:213-221의 `tint(r, g, b, alpha)` 표에 있습니다(만드는 함수는 210). 위 검색식에는 그 표의 줄이 잡히지 않습니다.

## 3. `object Zig`를 읽는 방식

`Zig`는 고정 객체(U/Theme.kt:29)이고 호출부가 `Zig.text`처럼 직접 읽습니다. 참조 547곳(주석 줄 제외, Theme.kt 자신 포함).

| 파일 | 참조 수 |
|---|---|
| U/Screens.kt | 257 |
| U/AccountsSettings.kt | 53 |
| U/WorkStatus.kt | 50 |
| U/SecurityHolds.kt | 47 |
| U/HostDocuments.kt | 31 |
| U/Diagrams.kt | 30 |
| U/SecuritySettings.kt | 20 |
| U/Theme.kt | 17 |
| U/Tables.kt | 7 |
| U/NotificationSettings.kt | 6 |
| U/StatusGateways.kt | 5 |
| U/CopyButton.kt | 4 |
| U/Manual.kt | 4 |
| U/OutboxRows.kt | 4 |
| U/UnreachableGateway.kt | 4 |
| U/Images.kt | 3 |
| U/SendModes.kt | 3 |
| U/QuestionMarkdown.kt | 1 |
| U/SendModeGlass.kt | 1 |

### 밝음/어두움을 따르게 하려면 바꿀 것

1. `object Zig`(U/Theme.kt:29-45)를 색 묶음 클래스(예: `ZigColors`)와 `CompositionLocal`로 바꿉니다. `val Zig: ZigColors @Composable @ReadOnlyComposable get() = LocalZig.current`처럼 이름을 유지하면 composable 안의 호출부는 그대로 둘 수 있습니다.
2. `ZigTheme`(U/Theme.kt:104-120)가 `darkColorScheme` 고정입니다. 밝음/어두움 팔레트를 고르고 Material 색도 함께 바꿔야 합니다. Material 대화상자·펼침 메뉴·기본 버튼 색은 여기서 나옵니다.
3. composable이 아닌 곳은 1의 getter를 읽을 수 없습니다. 색을 인자로 받거나 바깥에서 지역 변수로 잡아야 합니다.
   - 파일 수준 상수: `CODE_STYLE`(U/Theme.kt:132), `HUES`(U/WorkStatus.kt:121), `AnswerTextStyle.Body`의 링크 색 기본값(U/Tables.kt:85-87)
   - Markdown 변환: `markdownLite`(U/Theme.kt:138), `typedLite`(144), `liteLine`(157-176), `MarkdownLiteCache`(183), `inlineLite`(210)
   - 일반 함수·Modifier: `zigMenuSurface`(U/Screens.kt:899), `stateColor`(U/WorkStatus.kt:129), `hueOf`(123), `sendModeBackdrop`(U/SendModeGlass.kt:74)
   - 그리기 람다: U/WorkStatus.kt의 `Links`(473)·`Diagram`(499)·`Publisher`(590)·`Chip`(613), U/Tables.kt:130-143, U/Diagrams.kt:355-377·460·503
4. 색이 `remember`에 굳는 곳은 키에 팔레트를 넣어야 전환이 반영됩니다: U/Screens.kt:1252, 1255, U/OutboxRows.kt:36, U/Tables.kt:77, 173.
5. 2번 절의 고정 색을 하나씩 판단합니다. 채운 버튼 위의 흰 글씨는 유지할 수 있습니다. 입자 허브의 파랑·흰색과 `REPORT_HUE`·`USER_HUE`는 어두운 바탕(`deep`)을 전제로 합니다.
6. `ZigSend`(U/Theme.kt:53-86)는 U/SendModes.kt에서만 26번 읽습니다. 물결 색(U/SendModeWaves.kt:213-221)까지 어두운 유리를 전제로 합니다. 밝은 바탕에서 4.5:1 대비를 다시 확인해야 합니다(T/SendModeLookTest.kt).
7. 창 쪽: 매니페스트가 `Theme.Material.NoActionBar`(어두운 테마) 고정이고 `res/values`의 테마 파일, `isSystemInDarkTheme`, 상태 막대 아이콘 색 처리가 없습니다. 시작 화면 배경과 상태·탐색 막대 아이콘이 밝은 테마와 맞지 않을 수 있습니다(추정, 실행하지 않음).
8. 색을 확인하는 테스트(SendModeLookTest, WorkStatusScreenTest)와 `android/DESIGN.md`의 색 표를 함께 고칩니다.

## 4. 기기에 저장하는 값

| 저장 위치 | 키 | 내용 | 근거 |
|---|---|---|---|
| `zigmini` (SharedPreferences) | `gateways`, `gateways_migrated` | 게이트웨이 목록·활성 ID | A/GatewayStore.kt:23-33, 84-85; 이름 A/AppModel.kt:193 |
| `zigmini` | `server` | 옛 단일 게이트웨이 주소(이전용) | A/GatewayStore.kt:71-80, 86 |
| `zigmini` | `asked_notifications`, `asked_battery` | 권한을 이미 물었는지 | A/MainActivity.kt:45-65, 194-195 |
| `zigmini` | `tts` | 게이트웨이가 없을 때의 음성 답변 값 | A/AppModel.kt:3229 |
| `zigmini.gw.<id>` | `tts`, `ui_language`, `outbox` | 게이트웨이별 음성 답변, 화면 언어 캐시, 미확인 메시지 | A/GatewayStore.kt:40-46, 87-89; A/AppModel.kt:589-590, 2613, 3229 |
| `zigmini.secret.<id>` | `device` | Keystore로 암호화한 기기 자격 | A/SecretStore.kt:25-55 |
| `reply-receipts-<id>` | 알림 ID | 답장 알림 중복 방지 | A/ReminderNotifier.kt:131-132 |
| 캐시 `profile-icons/` | 파일 | 에이전트 아이콘 캐시 | A/GatewayStore.kt:38 |

화면 상태 중 `rememberSaveable`(입력 초안 U/Screens.kt:639, 앱 버전 화면 362 등)은 화면 재생성에만 남고 설정 저장이 아닙니다. 쪽지·언어·알림 수준·보안 설정의 원본은 게이트웨이에 있습니다.

### 기기별 설정(예: 테마)을 지금 방식으로 더하는 순서

게이트웨이와 무관한 값이므로 `zigmini` 파일에 둡니다.

1. `A/GatewayStore.kt`의 `companion object`(83-90)에 `KEY_THEME` 같은 상수를 더합니다.
2. `UiState`(A/AppModel.kt:221 이후)에 필드를 더합니다.
3. `gatewayState()`(A/AppModel.kt:584-594)에서 `prefs.getString(...)`으로 읽습니다. 게이트웨이를 바꾸면 `UiState`를 이 함수로 새로 만들기 때문에(825) 여기서 읽어야 값이 남습니다.
4. `setTts`(A/AppModel.kt:3228-3229)처럼 `prefs.edit().putString(...).apply()` 하고 `_ui.update` 하는 setter를 만듭니다.
5. `AppActions`(U/Screens.kt:213 이후)에 콜백을 더하고 `A/MainActivity.kt:71-173`에서 연결합니다.
6. 선택 UI는 설정 화면(U/Screens.kt:590-611, 또는 U/SecuritySettings.kt의 `LanguageChoice` 310 모양)에 두고, 문구는 `android/core/.../strings/`에 영/한 쌍으로 넣습니다.
7. 테마라면 `ZigApp`/`ZigTheme`에 값을 넘겨 1절의 `CompositionLocal`로 내립니다. `ZigTheme`는 `ZigApp` 바깥(A/MainActivity.kt:175-177)이라 `state`를 읽는 위치를 그 안으로 옮기거나 인자로 넘겨야 합니다.

게이트웨이별 값이면 `gateways.settings(id)`를 쓰고 `rename()`(A/GatewayStore.kt:50-62)의 복사 목록에도 더해야 합니다.

## 5. 44dp 미만 터치 대상

"보이는 크기"는 코드 값(또는 글자 크기와 여백에서 계산한 값)입니다. Compose는 작은 `clickable`과 Material 부품의 터치 영역을 48dp까지 넓힐 수 있으므로, **실제 눌리는 영역은 확인하지 않았습니다(추정)**. 이웃 대상과 겹치면 넓어지지 않습니다.

| 대상 | 보이는 크기 | 근거 |
|---|---|---|
| 채운 버튼 `PillButton` 전부(Material `Button`, 최소 높이 40dp) | 높이 40dp | U/Screens.kt:424-431 |
| `TextButton` 전부(카드·확인함·알림 줄·매뉴얼·대화상자) | 높이 40dp | U/Screens.kt:1461, 1961, 1996, 2215, 2294, 2345, 2399, 2713, 2716, 2724, 2733, 2744, 2793, 2798, 2810; U/Manual.kt:35-36; U/SecuritySettings.kt:383 |
| 헤더 확인함·음성 버튼 | 40x40dp | U/Screens.kt:1053 |
| 지그 얼굴(작업 상태 전환) | 너비 36dp, 높이 약 30dp | U/Screens.kt:1172-1184 |
| 상태 알약(설정·앱 버전 입구) | 높이 약 20dp(11sp + 위아래 2dp) | U/Screens.kt:967-980 |
| ▲▼ 이동 버튼 | 40dp | U/Screens.kt:1325 |
| 확인함 뒤로 화살표 | 40dp | U/Screens.kt:1696 |
| 첨부·쪽지 사진 ✕ | 22dp | U/Screens.kt:2556-2557 |
| 이미지 저장 ⬇ | 34dp | U/Images.kt:182-183 |
| 설정 설명 (i) | 버튼 40dp, 그림 22dp | U/SecuritySettings.kt:372-373 |
| 버전 알림 ✕ | 글자 하나(15sp, 약 20dp) | U/Screens.kt:2728 |
| 오류 알림 줄(줄 전체가 닫기) | 한 줄이면 약 18-20dp | U/Screens.kt:2822 |
| 말하기 버튼 | 높이 약 40dp(14sp + 위아래 10dp) | U/Screens.kt:2635-2637 |
| 슬래시 메뉴 행 | 높이 약 32dp(최소 높이 없음) | U/Screens.kt:924-925, U/HostDocuments.kt:72 |
| 게이트웨이 전환 행 | 높이 약 36dp(아이콘 24 + 위아래 6) | U/StatusGateways.kt:56-61 |
| 복사 버튼(코드·인용·작업 ID) | 높이 약 20dp(16sp 줄 + 위아래 2dp) | U/CopyButton.kt:61-76 |
| 작업 상태 main 헤비 표시(길게 누름) | 높이 약 12-16dp | U/WorkStatus.kt:429-437, 759-764 |
| 다이어그램 선 선택점 | 24dp | U/Diagrams.kt:83, 491 |
| 다이어그램 노드 | 한 줄이면 약 38dp | U/Diagrams.kt:444-461 |
| 본문 속 링크 | 글자 높이(약 22dp), 글자 위만 인정 | U/LinkedText.kt:49-59, 76-79 |
| 스위치 `Switch` | 높이 32dp(Material이 터치 48dp 확보) | U/SecuritySettings.kt:358 |

참고: 전송 방식 알약은 그림 44dp, 터치 48dp입니다(U/SendModes.kt:100-101). @ 파일 행은 48dp입니다(U/HostDocuments.kt:72). 작업 카드는 96dp입니다.

## 6. 검사: main 소스의 @Composable 전수 대조

스크립트로 `android/app/src/main/**/*.kt`에서 `@Composable`이 붙은 선언(함수와 getter)을 뽑았습니다. 선언 157개, 이름 156개입니다(`AnswerParagraph`는 2개). 아래 표의 행이 하나도 없는 이름은 3개이고 이유를 적었습니다. 설명 없는 이름은 0개입니다.

```sh
python3 -I - <<'E'
import re,glob
for f in sorted(glob.glob('android/app/src/main/**/*.kt',recursive=True)):
    pend=False
    for i,l in enumerate(open(f),1):
        s=l.strip(); m=re.match(r'^((?:@[\w.]+(?:\([^)]*\))?\s+)*)(?:(?:private|internal|public|inline)\s+)*(?:val|fun)\s+(?:<[^>]+>\s*)?(?:[\w.<>]+\.)?(\w+)',s)
        if s.startswith('@Composable') and not m: pend=True; continue
        if m:
            if pend or '@Composable' in m[1]: print(f,i,m[2])
            pend=False
        elif s and not s.startswith(('@','//','*','/*')): pend=False
E
```

### 행이 없는 이름

| 이름 | 선언 | 이유 |
|---|---|---|
| tr | U/I18nUi.kt:13 | 번역 문구를 돌려주는 함수. 화면을 그리지 않음 |
| sx | U/Screens.kt:332 | `tr`의 짧은 이름. 화면을 그리지 않음 |
| rememberAnswering | U/Screens.kt:2152 | 답 초안 상태 객체를 만드는 함수. 화면은 DecisionBody·DecisionActions 행(확인함)이 그림 |

### 행이 있는 이름

| 이름 | 선언 | 행 ID |
|---|---|---|
| AccountsEntry | U/AccountsSettings.kt:451 | A023 |
| AccountsPanel | U/AccountsSettings.kt:462 | A203, A204, A215 |
| AccountsStatusLines | U/AccountsSettings.kt:520 | A205 |
| SignInCard | U/AccountsSettings.kt:551 | A206, A209, A210 |
| AccountRow | U/AccountsSettings.kt:587 | A207, A208, A219 |
| ProviderStateChip | U/AccountsSettings.kt:612 | A206 |
| StatusChip | U/AccountsSettings.kt:621 | A206 |
| LoginPanel | U/AccountsSettings.kt:629 | A211, A212 |
| CancelLoginButton | U/AccountsSettings.kt:674 | A214 |
| PasteForm | U/AccountsSettings.kt:680 | A213 |
| OtherProviders | U/AccountsSettings.kt:710 | A215, A216, A219 |
| GroupHeader | U/AccountsSettings.kt:755 | A216 |
| KeyRow | U/AccountsSettings.kt:760 | A217 |
| KeyForm | U/AccountsSettings.kt:803 | A218 |
| CopyOnSelect | U/AutoCopy.kt:34 | A064 |
| CopyButton | U/CopyButton.kt:47 | A067, A235 |
| AnswerCode | U/CopyButton.kt:82 | A067 |
| AnswerQuote | U/CopyButton.kt:95 | A068 |
| CopyableBlock | U/CopyButton.kt:107 | A067, A068 |
| AnswerDiagramText | U/Diagrams.kt:159 | A066 |
| MarkdownDiagram | U/Diagrams.kt:203 | A070, A073, A074 |
| MarkdownDiagramInvalid | U/Diagrams.kt:279 | A076 |
| DiagramSource | U/Diagrams.kt:297 | A075 |
| DiagramGrid | U/Diagrams.kt:314 | A070 |
| DiagramNodeItem | U/Diagrams.kt:435 | A071 |
| DiagramEdgeLabel | U/Diagrams.kt:466 | A070 |
| DiagramGroupLabel | U/Diagrams.kt:480 | A070 |
| DiagramEdgeHandle | U/Diagrams.kt:488 | A072 |
| hostLabel | U/HostDocuments.kt:49 | A084 |
| hostStateLabel | U/HostDocuments.kt:52 | A084 |
| HostFileSheet | U/HostDocuments.kt:84 | A131, A132, A133, A134, A135 |
| HostDocumentChips | U/HostDocuments.kt:130 | A136, A137, A138, A139, A140, A141 |
| SentHostDocument | U/HostDocuments.kt:194 | A084, A085, A086, A087 |
| HostRevokeCaveat | U/HostDocuments.kt:244 | A088 |
| hostRevokeDelivery | U/HostDocuments.kt:252 | A084 |
| hostRevokeError | U/HostDocuments.kt:260 | A084 |
| AnswerText | U/Images.kt:150 | A066 |
| UserImages | U/Images.kt:169 | A080 |
| SaveButton | U/Images.kt:176 | A079 |
| ChatImage | U/Images.kt:203 | A077, A078 |
| LinkedText | U/LinkedText.kt:33 | A065 |
| ManualPanel | U/Manual.kt:30 | A220, A221, A222 |
| NotificationSettingsControl | U/NotificationSettings.kt:25 | A020, A021 |
| OutboxRow | U/OutboxRows.kt:25 | A081, A082, A083 |
| screenStarted | U/ParticleHub.kt:78 | A226 |
| ParticleHub | U/ParticleHub.kt:170 | A226 |
| AgentAvatar | U/Profile.kt:42 | A057 |
| LetterAvatar | U/Profile.kt:53 | A056 |
| QuestionMarkdown | U/QuestionMarkdown.kt:10 | A098 |
| OptionMarkdown | U/QuestionMarkdown.kt:16 | A099 |
| ZigApp | U/Screens.kt:342 | A001, A003 |
| ChatSurface | U/Screens.kt:359 | A004, A035, A036 |
| PillButton | U/Screens.kt:414 | A253 |
| OutlineTag | U/Screens.kt:447 | A098, A179 |
| ChoiceTag | U/Screens.kt:453 | A185 |
| fieldColors | U/Screens.kt:461 | A254 |
| VersionCard | U/Screens.kt:477 | A018 |
| EnrollWaitScreen | U/Screens.kt:494 | A016, A017 |
| PairingScreen | U/Screens.kt:515 | A005, A006, A007, A008, A009, A010, A011, A013, A014, A015, A022, A024, A025, A026 |
| ChatScreen | U/Screens.kt:633 | A117, A130, A131, A145, A166, A167, A225 |
| SlashMenu | U/Screens.kt:848 | A142, A144 |
| SlashRow | U/Screens.kt:892 | A142, A143 |
| MenuRow | U/Screens.kt:922 | A133, A142 |
| MenuRowLabels | U/Screens.kt:933 | A133, A142 |
| ChatHeader | U/Screens.kt:948 | A042, A043, A044, A045 |
| HeaderLayout | U/Screens.kt:999 | A041 |
| HeaderIconButton | U/Screens.kt:1044 | A046, A050 |
| VoiceToggle | U/Screens.kt:1065 | A050 |
| InboxButton | U/Screens.kt:1077 | A046 |
| CountBadge | U/Screens.kt:1108 | A046 |
| ModelPicker | U/Screens.kt:1125 | A047, A048, A049 |
| HeadAvatar | U/Screens.kt:1170 | A042 |
| MessageList | U/Screens.kt:1194 | A051, A052, A053, A054, A055, A056, A057, A058, A059 |
| AnswerStats | U/Screens.kt:1305 | A063 |
| NavButton | U/Screens.kt:1323 | A053, A054 |
| MessageRow | U/Screens.kt:1332 | A056, A057, A060, A061, A089 |
| ReferenceTag | U/Screens.kt:1394 | A062, A124, A125 |
| HeldCard | U/Screens.kt:1415 | A103 |
| ActionCard | U/Screens.kt:1432 | A089, A091, A092 |
| CardState | U/Screens.kt:1483 | A090 |
| LegacyControls | U/Screens.kt:1508 | A093, A094, A095, A097 |
| QuestionForm | U/Screens.kt:1589 | A096 |
| QuestionFields | U/Screens.kt:1607 | A099, A100, A101, A102 |
| InboxPanel | U/Screens.kt:1676 | A172, A173, A175, A176, A178 |
| InboxStatus | U/Screens.kt:1753 | A174 |
| InboxEmpty | U/Screens.kt:1780 | A177 |
| DecisionItem | U/Screens.kt:1792 | A180 |
| DismissControl | U/Screens.kt:1821 | A193, A194 |
| DecisionTags | U/Screens.kt:1861 | A179 |
| SourceContext | U/Screens.kt:1958 | A181 |
| DetailText | U/Screens.kt:1977 | A182 |
| ConflictReference | U/Screens.kt:2004 | A187 |
| AnswerFields | U/Screens.kt:2030 | A183 |
| Unsupported | U/Screens.kt:2064 | A184 |
| OriginalChoices | U/Screens.kt:2075 | A185 |
| QuestionPrompt | U/Screens.kt:2095 | A098 |
| FailureLine | U/Screens.kt:2107 | A188 |
| DecisionBody | U/Screens.kt:2167 | A186, A187 |
| DecisionActions | U/Screens.kt:2195 | A189, A190, A191, A192 |
| ToolRow | U/Screens.kt:2233 | A195 |
| ToolGrantBody | U/Screens.kt:2254 | A195, A196, A197 |
| ToolMigrationBody | U/Screens.kt:2309 | A197, A200, A202 |
| MigrationItemCard | U/Screens.kt:2357 | A200, A201 |
| ToolGrantManage | U/Screens.kt:2385 | A198, A199 |
| MemoPanel | U/Screens.kt:2457 | A154, A155, A156, A157, A159 |
| MemoPhoto | U/Screens.kt:2524 | A158 |
| PhotoTile | U/Screens.kt:2536 | A123, A158 |
| Composer | U/Screens.kt:2577 | A117, A118, A119, A120, A121, A122, A123, A124, A126, A127, A128, A129 |
| VoiceStatusCard | U/Screens.kt:2662 | A019 |
| VersionNoticeBar | U/Screens.kt:2694 | A161, A162, A163, A164, A165 |
| ReenrollBar | U/Screens.kt:2741 | A160 |
| ScrollEdge | U/Screens.kt:2753 | A170 |
| NewSessionDialog | U/Screens.kt:2765 | A170, A171 |
| AppUpdateBar | U/Screens.kt:2804 | A168 |
| NoticeBar | U/Screens.kt:2816 | A169 |
| SecurityHoldCard | U/SecurityHolds.kt:38 | A104, A105, A106, A107, A108 |
| SecurityAllowedPanel | U/SecurityHolds.kt:108 | A109, A110, A111, A112, A113 |
| SecurityBaselinePanel | U/SecurityHolds.kt:155 | A114, A115, A116 |
| SecuritySettingsSection | U/SecuritySettings.kt:214 | A027, A029, A030, A033 |
| FormalSwitches | U/SecuritySettings.kt:269 | A034 |
| LanguageChoice | U/SecuritySettings.kt:310 | A028 |
| SettingHeader | U/SecuritySettings.kt:334 | A031 |
| SettingSwitch | U/SecuritySettings.kt:345 | A029, A030 |
| InfoButton | U/SecuritySettings.kt:369 | A032 |
| rememberSendModeBackdrop | U/SendModeGlass.kt:62 | A152 |
| SendModeLens | U/SendModeGlass.kt:95 | A152 |
| rememberWaveClock | U/SendModeWaves.kt:152 | A150, A151 |
| sendModeWater | U/SendModeWaves.kt:341 | A150, A151 |
| SendModePills | U/SendModes.kt:287 | A146 |
| SendModePill | U/SendModes.kt:319 | A146, A147, A148, A150 |
| SendModeHelp | U/SendModes.kt:408 | A148, A149 |
| SendModeTag | U/SendModes.kt:419 | A153 |
| StatusGatewayList | U/StatusGateways.kt:51 | A038, A223 |
| AnswerMarkdown | U/Tables.kt:41 | A066, A222 |
| AnswerLines | U/Tables.kt:76 | A066 |
| AnswerParagraph | U/Tables.kt:82, U/Tables.kt:92 | A066 |
| MarkdownTable | U/Tables.kt:108 | A069 |
| TableGrid | U/Tables.kt:123 | A069 |
| TableCell | U/Tables.kt:171 | A069 |
| ZigTheme | U/Theme.kt:105 | A002 |
| UnreachableGateway | U/UnreachableGateway.kt:29 | A037, A039, A040 |
| rememberNow | U/WorkStatus.kt:268 | A231 |
| WorkStatusPanel | U/WorkStatus.kt:286 | A224, A230, A232, A237, A239, A240 |
| Links | U/WorkStatus.kt:473 | A227 |
| Diagram | U/WorkStatus.kt:499 | A228 |
| Publisher | U/WorkStatus.kt:590 | A229 |
| Chip | U/WorkStatus.kt:613 | A231 |
| CopyIdButton | U/WorkStatus.kt:687 | A235 |
| NameBubble | U/WorkStatus.kt:696 | A233, A234 |
| HeavySlotBadge | U/WorkStatus.kt:752 | A236, A237 |
| HeavySlotDetail | U/WorkStatus.kt:819 | A238 |
| modelExtras | U/WorkStatus.kt:836 | A231 |
| WorkModelDetail | U/WorkStatus.kt:846 | A233 |
