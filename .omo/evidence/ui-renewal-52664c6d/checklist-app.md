# 앱 기능 점검표: 기능 번호 → 새 자리 (작업 52664c6d, 앱 틀)

`inventory-app.md`의 254개 기능이 새 틀에서 어디에 있는지 한 줄씩 적었습니다. 이름과 태그는 2026-12-29 14:40 KST에 코드와 맞춰 봤습니다. 시험 결과는 `app/`에 있습니다.

- 경로 줄임: `U/` = `android/app/src/main/kotlin/dev/zigmini/app/ui/`, `A/` = `android/app/src/main/kotlin/dev/zigmini/app/`, `M/` = `android/app/src/main/`.
- 페이지 넷: 딸깍(채팅), 확인함, 작업, 더보기. 폭 600dp 미만은 페이지 아래 하단 바, 600dp부터 왼쪽 레일(76dp), 800dp부터 딸깍·확인함 옆에 옆 칸(364dp: 위에 사용량 자리, 아래에 작업 상태 그림). 규칙 함수는 `A/Pages.kt`, 틀은 `U/Frame.kt`입니다.
- 더보기의 하위 화면: 게이트웨이, 모델 계정, 언어와 알림, 보안과 검증, 매뉴얼, 앱 버전. 하위 화면 머리의 뒤로 화살표와 시스템 뒤로는 더보기 목록으로 갑니다. 다른 페이지의 뒤로는 딸깍 페이지로 갑니다.
- "달라진 점" 칸: `자리` = 사용자가 가는 길이 바뀜, `파일` = 코드 파일만 바뀜(`U/Screens.kt`를 나눔), `그대로` = 손대지 않음.

## "확인" 칸 읽는 법 (2026-12-29 18:55 KST)

- `이름`: 그 단추나 글의 이름표를 다루는 시험 파일입니다. 하나의 기능에 두 개까지 적었습니다. `4646fc8f9`의 전체 시험에서 통과했습니다. `ChangedControlsScreenTest`는 그 뒤에 써서 따로 돌렸고, 9개가 통과했습니다.
- 시험 파일이 이름표를 다룬다는 것은 기계로 찾았습니다. 그 시험이 기능의 모든 경우를 본다는 뜻은 아닙니다.
- "가상 폰"은 `app/phone-check.ts`가 안드로이드 13, 15, 8에서 누른 것입니다.
- "3.3.2-beta와 같음"은 파일이나 함수의 본문을 끝까지 견준 결과입니다.

| ID | 기능 | 새 자리 | 달라진 점 | 확인 |
|---|---|---|---|---|
| A001 | 화면 전환 뼈대(배경, 안전 여백, 언어·프로필 전달) | `ZigApp`, U/Frame.kt | 파일 | `ScreensTest`, `MoreScreenTest` |
| A002 | 앱 테마 | `ZigTheme`, U/Theme.kt | 그대로 | `ScreensTest`, `MoreScreenTest` |
| A003 | "게이트웨이 확인 중…" 문구 | `ZigApp`, U/Frame.kt (screen==Loading) | 파일 | `ScreensTest`, `MoreScreenTest` |
| A004 | 화면 갈아 끼우기, 상태 보존, 확인함 닫으면 초점 복귀 | `PagesFrame`, U/Frame.kt: 네 페이지를 갈아 끼우고 페이지마다 상태를 보존. 확인함을 떠나면 바·레일의 확인함 항목에 초점 | 자리 | 가상 폰: 쓰던 글이 메뉴와 펼침을 오가도 남음 |
| A005 | 등록 결과 안내 문구(맨 위) | 첫 화면 `PairingScreen`과 더보기 › 게이트웨이 `GatewayPage`의 맨 위, U/Pairing.kt | 자리 | `ScreensTest`(글이 보임) |
| A006 | "Z" 로고와 제목 | 제목은 첫 화면의 머리(`TitleHead`)와 더보기 › 게이트웨이의 머리. 보라색 "Z"는 뺐음(첫 설치 화면의 아이콘을 없애기로 한 결정과 같게) | 자리 | `ScreensTest`, `MoreScreenTest`(제목), 가상 폰: 처음 등록 |
| A007 | 게이트웨이 목록 행 | 첫 화면과 더보기 › 게이트웨이, `GatewayEnrollment`, U/Pairing.kt | 자리 | `MoreScreenTest`, `NotificationSettingsScreenTest` |
| A008 | 게이트웨이 "선택" | 첫 화면과 더보기 › 게이트웨이 | 자리 | `MoreScreenTest`, `NotificationSettingsScreenTest` |
| A009 | 게이트웨이 "삭제" | 첫 화면과 더보기 › 게이트웨이 | 자리 | `MoreScreenTest` |
| A010 | 게이트웨이 "삭제 확인" | 첫 화면과 더보기 › 게이트웨이 | 자리 | `MoreScreenTest` |
| A011 | "QR로 등록" | 첫 화면과 더보기 › 게이트웨이 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A012 | QR 스캔 화면 | A/MainActivity.kt | 그대로 | 코드가 바뀌지 않음(외부 라이브러리 화면). 눌러 보지 않음 |
| A013 | 게이트웨이 주소 입력 | 첫 화면과 더보기 › 게이트웨이 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A014 | 등록 글 붙여넣기 | 첫 화면과 더보기 › 게이트웨이 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A015 | "등록" | 첫 화면과 더보기 › 게이트웨이 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A016 | 승인 대기(번호, 남은 시간, 상태 문구) | `EnrollWaitScreen`, U/Pairing.kt. 전체 화면을 덮음(`frameScreenOf`) | 파일 | `ScreensTest`, `MoreScreenTest` |
| A017 | 승인 대기 "취소" | `EnrollWaitScreen`, U/Pairing.kt. 뒤로도 같음 | 파일 | `ScreensTest` |
| A018 | 앱 버전·게이트웨이 버전 카드 | 더보기 › 게이트웨이, `GatewayVersions`(`gateways-version`), U/Pairing.kt. 업데이트 버튼(`gateway-update`)이 더해짐 | 자리 | `MoreScreenTest`, `AppVersionTest` |
| A019 | 음성 설치·켜짐 상태 카드 | 더보기 › 게이트웨이, `VoiceStatusGroup`(`voice-status`), U/Pairing.kt. 언어와 알림 화면에도 상태 한 줄 | 자리 | `MoreScreenTest`, `VoiceInstallStatusTest` |
| A020 | 알림 수준 고르기 | 더보기 › 언어와 알림, `LanguagePage`(U/More.kt) 안의 `NotificationSettingsControl` | 자리 | `NotificationSettingsScreenTest`, `NotificationSettingsMutationTest` |
| A021 | 알림 수준 저장·불러오기 문구, "다시 시도" | 더보기 › 언어와 알림 | 자리 | `NotificationSettingsScreenTest` |
| A022 | "매뉴얼" 열기 | 더보기 목록의 "매뉴얼" 행(`gateways-manual`), U/More.kt | 자리 | `MoreScreenTest`, `ManualScreenTest` |
| A023 | "모델 계정" 입구 | 더보기 목록의 "모델 계정" 행(`settings-accounts`). 둘째 줄에 계정 수, 그 아래에 로그인 안내 | 자리 | `MoreScreenTest`, `AccountsScreenTest` |
| A024 | "보안 허용 값" 열기 | 더보기 목록의 "보안과 검증" 행(`gateways-security-allowed`) | 자리 | `MoreScreenTest`, `AccountsScreenTest` |
| A025 | 연결 화면 "닫기" | 더보기 › 게이트웨이 머리의 뒤로 화살표(`close-gateways`). 더보기 목록으로 감 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A026 | 오류 알림 줄(설정·등록 화면 아래) | 첫 화면 아래(U/Pairing.kt)와 더보기 페이지 아래(`MoreScreen`, 목록과 하위 화면 공통) | 자리 | `ScreensTest`, `MoreScreenTest` |
| A027 | 보안과 검증 섹션 카드 | 더보기 › 보안과 검증, `SecurityPage`(U/More.kt) 안의 `SecuritySettingsSection` | 자리 | `SecuritySettingsScreenTest`, `SecuritySettingsCaptureTest` |
| A028 | 언어 선택 | 더보기 › 언어와 알림 맨 위. `LanguageChoice`(U/SecuritySettings.kt)의 호출 자리만 옮김 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A029 | "엔진으로 가는 메시지 검사" 스위치 | 더보기 › 보안과 검증 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A030 | "결과물 검사" 스위치 | 더보기 › 보안과 검증 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A031 | 항목 제목·요약 줄 | 더보기 › 보안과 검증(언어 선택의 것은 언어와 알림) | 자리 | `UsageScreenTest`, `AppModelTest` |
| A032 | 설명 (i) 버튼과 설명 대화상자 | 더보기 › 보안과 검증(언어 선택의 것은 언어와 알림) | 자리 | `ScreensTest`, `WorkDetailScreenTest` |
| A033 | 저장 중 문구, 오류 문구와 "다시 시도" | 더보기 › 보안과 검증 | 자리 | `ChangedControlsScreenTest` |
| A034 | 형식 검증 묶음(지금은 숨김) | 더보기 › 보안과 검증. 숨김 그대로 | 자리 | `SecuritySettingsScreenTest`, `SecuritySettingsCaptureTest` |
| A035 | 앱 버전 카드 | 더보기 › 앱 버전, `VersionPage`, U/More.kt. 제목은 하위 화면 머리 | 자리 | `MoreScreenTest`, `AppVersionTest` |
| A036 | 앱 버전 "닫기" | 더보기 › 앱 버전 머리의 뒤로 화살표(`app-version-close`). 더보기 목록으로 감 | 자리 | `MoreScreenTest`, `AppVersionTest` |
| A037 | 연결 실패 화면(제목과 이유) | `UnreachableGateway`, 전체 화면(`frameScreenOf`) | 그대로 | `ChangedControlsScreenTest` |
| A038 | 연결 실패 화면의 게이트웨이 전환 목록 | `StatusGatewayList`, U/StatusGateways.kt | 그대로 | `StatusGatewaysScreenTest`, `ProfileLanguageScreenTest` |
| A039 | 연결 실패 "다시 시도" | `UnreachableGateway` | 그대로 | `GatewayUnreachableScreenTest` |
| A040 | "이 기기 다시 등록하기" | `UnreachableGateway`. 더보기 › 게이트웨이를 엶 | 자리 | `ChangedControlsScreenTest` |
| A041 | 헤더 배치(한 줄) | 딸깍 페이지 머리: 모델, 가는 선, 새 세션, 오른쪽 끝에 연결. `HeaderLayout`, U/ChatScreen.kt | 자리 | `HeaderLayoutGuardTest` |
| A042 | 지그 얼굴로 작업 상태 전환 | 하단 바·레일의 "작업" 항목(`status-toggle`, 아이콘에 `head-avatar`). 얼굴 그림은 시안대로 없음 | 자리 | `ScreensTest`, `FrameScreenTest` |
| A043 | 연결·엔진 상태 표시 | 머리 오른쪽 끝의 점과 글자(`connection-status`). 상자 없음 | 자리 | `ScreensTest`, `AccountsScreenTest` |
| A044 | 상태를 눌러 연결 화면 열기 | 연결 글자를 누르면 더보기 › 게이트웨이 | 자리 | `ScreensTest`, `AccountsScreenTest` |
| A045 | 상태를 길게 눌러 앱 버전 열기 | 연결 글자를 길게 누르면 더보기 › 앱 버전 | 자리 | `ScreensTest`, `AccountsScreenTest` |
| A046 | 확인함 아이콘과 개수 배지 | 하단 바·레일의 "확인함" 항목(`inbox-open`, `inbox-badge`) | 자리 | `ScreensTest`, `FrameScreenTest` |
| A047 | 모델 버튼 | 머리 왼쪽: 점, 모델 이름, 화살표(`model-picker`) | 자리 | `ScreensTest`, `ForceSessionScreenTest` |
| A048 | 모델 펼침 메뉴 | 모델 버튼의 메뉴(`model-option`) | 파일 | `ForceSessionScreenTest` |
| A049 | "새 세션" | 머리의 "새 세션" 버튼(`new-session`). 모델 메뉴에서는 뺌 | 자리 | `ScreensTest`, `ForceSessionScreenTest` |
| A050 | 음성 답변 읽기 토글 | 더보기 목록의 "음성 답변" 스위치(`tts`) | 자리 | `ScreensTest`, `MoreScreenTest` |
| A051 | 메시지 목록 | 딸깍 페이지, `MessageList`, U/ChatScreen.kt | 파일 | `ScreensTest`, `OutboxScreenTest` |
| A052 | 이전 대화 자동 불러오기 | 딸깍 페이지, `MessageList` | 파일 | `ChangedControlsScreenTest` |
| A053 | ▲ 이전 내 메시지로 | 딸깍 페이지, `NavButton` | 파일 | `SendModeScreenTest` |
| A054 | ▼ 다음 내 메시지로 / 바닥으로 | 딸깍 페이지, `NavButton` | 파일 | `SendModeScreenTest`, `ChatDiagramTest` |
| A055 | ▲▼가 전송 방식 알약 위로 올라감 | 딸깍 페이지, `MessageList` | 파일 | `SendModeScreenTest`(단추가 알약 위로 올라감) |
| A056 | 내 메시지 행 | 딸깍 페이지, `MineRow`(오른쪽 말풍선) | 파일 | `ScreensTest`, `UsageScreenTest` |
| A057 | 에이전트 답변 행 | 딸깍 페이지, `ReplyRow`(왼쪽 세로줄) | 파일 | `ScreensTest` |
| A058 | 중간 안내 메시지 | 딸깍 페이지, `MessageList` | 파일 | `ScreensTest`, `AppModelTest` |
| A059 | 시스템 줄 | 딸깍 페이지, `MessageList` | 파일 | `AppModelTest` |
| A060 | 메시지 참조 추가(밀기) | 딸깍 페이지, `MineRow`와 `ReplyRow`. 클립 메뉴(`attach-ref`)가 미는 방법을 알려 줌 | 파일 | `MessageReferenceScreenTest` |
| A061 | 참조 추가 대체 조작 | 딸깍 페이지, 화면 읽기 프로그램의 동작(`reference-action-<seq>`) | 파일 | `MessageReferenceScreenTest` |
| A062 | 보낸 메시지의 참조 칩 | 딸깍 페이지, `ReferenceTag` | 파일 | `MessageReferenceScreenTest` |
| A063 | 답변 통계 줄 | 딸깍 페이지, `AnswerStats` | 파일 | `AppModelTest` |
| A064 | 글 선택하면 자동 복사 | U/AutoCopy.kt | 그대로 | `ChatDiagramTest` |
| A065 | 웹 주소·링크 열기 | U/LinkedText.kt | 그대로 | `LinkMutationTest` |
| A066 | 답변 Markdown | U/Markdown.kt, U/Tables.kt | 그대로 | `AnswerCopyTest`, `ChatDiagramTest` |
| A067 | 코드 블록과 "복사" | U/CopyButton.kt | 그대로 | `AnswerCopyTest` |
| A068 | 인용 블록과 "복사" | U/CopyButton.kt | 그대로 | `AnswerCopyTest` |
| A069 | 표 | U/Tables.kt | 그대로 | `ManualScreenTest`, `ChatTableTest` |
| A070 | 다이어그램 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A071 | 다이어그램 노드 선택 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A072 | 다이어그램 선 선택 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A073 | 다이어그램 선택 해제 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A074 | 다이어그램 좌우 이동 버튼 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A075 | 다이어그램 "원문 보기/숨기기" | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A076 | 그릴 수 없는 다이어그램 안내 | U/Diagrams.kt | 그대로 | `ChatDiagramTest` |
| A077 | 답변 속 이미지 | U/Images.kt | 그대로 | `ScreensTest`, `SendModeScreenTest` |
| A078 | 이미지 눌러 원본 열기 | U/Images.kt | 그대로 | `ScreensTest`, `SendModeScreenTest` |
| A079 | 이미지 저장 | U/Images.kt | 그대로 | `ScreensTest` |
| A080 | 내가 보낸 사진 | U/Images.kt | 그대로 | `ScreensTest`, `SendModeScreenTest` |
| A081 | 확인 안 된 내 메시지 행 | U/OutboxRows.kt | 그대로 | `OutboxScreenTest`, `OutboxTest` |
| A082 | "다시 보내기" | U/OutboxRows.kt | 그대로 | `OutboxScreenTest` |
| A083 | "지우기" | U/OutboxRows.kt | 그대로 | `OutboxScreenTest` |
| A084 | 보낸 Mac 문서 카드 | U/HostDocuments.kt | 그대로 | `HostRevokeScreenTest`, `HostGrantRevokedTest` |
| A085 | "원본 저장" | U/HostDocuments.kt | 그대로 | `HostRevokeScreenTest`, `HostGrantRevokedTest` |
| A086 | "회수" | U/HostDocuments.kt | 그대로 | `HostRevokeScreenTest`, `HostGrantRevokedTest` |
| A087 | "읽기 권한 회수" / "유지" 확인 | U/HostDocuments.kt | 그대로 | `HostRevokeScreenTest` |
| A088 | 회수의 한계 안내문 | U/HostDocuments.kt | 그대로 | `HostRevokeScreenTest`, `HostGrantRevokedTest` |
| A089 | 질문·권한 카드 | 딸깍 페이지의 메시지 목록 안, `ActionCard`, U/Cards.kt | 파일 | `ScreensTest`, `ReminderNotifierTest` |
| A090 | 카드 상태 줄 | `CardState`, U/Cards.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A091 | "새 질문 보기" | `ActionCard`, U/Cards.kt | 파일 | `ScreensTest` |
| A092 | 결정 불러오기 실패 "다시 시도" | `ActionCard`, U/Cards.kt | 파일 | `ScreensTest`, `MainActivityTest` |
| A093 | 구식 카드 select 버튼·취소 | `LegacyControls`, U/Cards.kt | 파일 | `ChangedControlsScreenTest` |
| A094 | 구식 카드 confirm 예/아니오 | `LegacyControls`, U/Cards.kt | 파일 | `ChangedControlsScreenTest` |
| A095 | 구식 카드 input/editor 입력 | `LegacyControls`, U/Cards.kt | 파일 | `ChangedControlsScreenTest` |
| A096 | 구식 카드 question 양식 | `QuestionForm`, U/Cards.kt | 파일 | `QuestionInputSplitGuardTest` |
| A097 | 전송 중 안내(조작 잠금) | `LegacyControls`, U/Cards.kt | 파일 | `ChangedControlsScreenTest` |
| A098 | 질문 글 | `QuestionPrompt`, U/Cards.kt (딸깍·확인함 공용) | 파일 | `QuestionMarkdownMutationTest` |
| A099 | 선택지 버튼 | `QuestionFields`, U/Cards.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A100 | 직접 입력 | `QuestionFields`, U/Cards.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A101 | 잠금 안내 | `QuestionFields`, U/Cards.kt | 파일 | `QuestionInputSplitGuardTest` |
| A102 | 덧붙일 말 입력 | `QuestionFields`, U/Cards.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A103 | 보안검사 결과(구식 카드) | `HeldCard`, U/Cards.kt | 파일 | `HeldCardTest` |
| A104 | 보안 보류 카드 | `SecurityHoldCard`, U/SecurityHolds.kt (딸깍·확인함 공용) | 그대로 | `SecurityHoldScreenTest` |
| A105 | "보내고 기억하기" | `SecurityHoldCard` | 그대로 | `SecurityHoldScreenTest` |
| A106 | "이번 전송 취소" | `SecurityHoldCard` | 그대로 | `SecurityHoldScreenTest` |
| A107 | "상태 새로 읽기" | `SecurityHoldCard` | 그대로 | `SecurityHoldScreenTest` |
| A108 | "숨기기" | `SecurityHoldCard` | 그대로 | `SecurityHoldScreenTest` |
| A109 | 허용 값 제목·설명·"닫기" | 더보기 › 보안과 검증의 두 검사 아래, `SecurityAllowedPanel`. "닫기"는 머리의 뒤로 화살표(`security-allowed-close`) | 자리 | `MoreScreenTest`, `SecurityHoldScreenTest` |
| A110 | 허용 값 상태 문구, "새로 고침" | 더보기 › 보안과 검증 | 자리 | `ScreensTest`, `UsageScreenTest` |
| A111 | 허용 값 항목과 "삭제" | 더보기 › 보안과 검증 | 자리 | `SecurityHoldScreenTest` |
| A112 | 허용 값 "전체 삭제" | 더보기 › 보안과 검증 | 자리 | `SecurityHoldScreenTest` |
| A113 | 허용 값 삭제 확인 / 유지 | 더보기 › 보안과 검증 | 자리 | `SecurityHoldScreenTest` |
| A114 | 보안 기준 목록·설명·"새로 고침" | 더보기 › 보안과 검증 맨 아래, `SecurityBaselinePanel` | 자리 | `ScreensTest`, `UsageScreenTest` |
| A115 | 보안 기준 항목 "삭제" | 더보기 › 보안과 검증 맨 아래 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A116 | 보안 기준 삭제 확인 / 유지 | 더보기 › 보안과 검증 맨 아래 | 자리 | `ScreensTest`, `WorkStatusScreenTest` |
| A117 | 글 입력 | 딸깍 페이지 아래, `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `FrameScreenTest` |
| A118 | 입력창을 누르면 열린 쪽지가 닫힘 | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `FrameScreenTest` |
| A119 | "전송" | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `AccountsScreenTest` |
| A120 | 첨부가 있을 때 "전송"/"올리는 중" | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `SendModeScreenTest` |
| A121 | "쪽지" 열기/닫기 | `Composer`, U/Composer.kt | 파일 | `QuestionMarkdownMutationTest` |
| A122 | 사진 첨부 | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `HostDocumentScreenTest` |
| A123 | 첨부 사진 썸네일과 제거 | `Composer`, `PhotoTile`, U/Composer.kt | 파일 | `ScreensTest`, `SendModeScreenTest` |
| A124 | 참조 개수와 참조 칩 목록 | `Composer`, U/Composer.kt | 파일 | `SendModeScreenTest`, `MessageReferenceScreenTest` |
| A125 | 참조 칩 "삭제" | `ReferenceTag`, U/ChatScreen.kt | 파일 | `MessageReferenceScreenTest` |
| A126 | "눌러서 말하기" | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `MessageReferenceScreenTest` |
| A127 | 녹음 "취소" | `Composer`, U/Composer.kt | 파일 | `ScreensTest` |
| A128 | "중단" | `Composer`, U/Composer.kt | 파일 | `ScreensTest`, `ChatStateTest` |
| A129 | "Mac 문서 첨부 미지원" 안내 | `Composer`, U/Composer.kt | 파일 | `HostDocumentScreenTest` |
| A130 | 하드웨어 키 처리 | `ChatScreen`, U/ChatScreen.kt | 파일 | `ScreensTest`, `FrameScreenTest` |
| A131 | @파일 목록 열기 | `ChatScreen`(U/ChatScreen.kt)과 `HostFileSheet`(U/HostDocuments.kt) | 파일 | `SendModeScreenTest`, `HostPickerStyleTest` |
| A132 | @파일 메뉴 제목·"닫기" | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A133 | @파일 항목 선택 | U/HostDocuments.kt. 행 부품 `MenuRow`는 U/Common.kt | 파일 | `ChangedControlsScreenTest` |
| A134 | @파일 "더 보기" | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A135 | @파일 불러오는 중/오류/없음 | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A136 | 첨부 문서 칩 | U/HostDocuments.kt | 그대로 | `SendModeScreenTest` |
| A137 | 문서 "제거" | U/HostDocuments.kt | 그대로 | `HostDocumentScreenTest` |
| A138 | "문자 인코딩" 선택 | U/HostDocuments.kt | 그대로 | `HostDocumentScreenTest` |
| A139 | "같은 선택 다시 시도" | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A140 | "같은 전송 다시 시도" | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A141 | 문서 오류와 "상태 다시 확인" | U/HostDocuments.kt | 그대로 | `ChangedControlsScreenTest` |
| A142 | 슬래시 명령·스킬 목록 | `SlashMenu`, U/Composer.kt. 행 부품 `MenuRow`는 U/Common.kt | 파일 | `ScreensTest`, `SendModeScreenTest` |
| A143 | 슬래시 명령 선택 | `SlashRow`, U/Composer.kt | 파일 | `ScreensTest`, `HostPickerStyleTest` |
| A144 | 슬래시 불러오는 중/없음/실패 | `SlashMenu`, U/Composer.kt | 파일 | `ScreensTest` |
| A145 | 슬래시 메뉴 닫기 | `ChatScreen`, U/ChatScreen.kt | 파일 | `ChatRowsGuardTest`, `ChatRowsMutationTest` |
| A146 | "울트라 전송" | U/SendModes.kt | 보내기를 누르면 그 둘레에 펼쳐짐(개선 924) | `SendModeScreenTest` |
| A147 | "스웜 전송" | U/SendModes.kt | 보내기를 누르면 그 둘레에 펼쳐짐(개선 924) | `SendModeScreenTest` |
| A148 | 알약 설명 말풍선 열기 | U/SendModes.kt | 그대로 | `SendModeScreenTest` |
| A149 | 설명 말풍선 닫기 | U/SendModes.kt | 그대로 | `SendModeScreenTest` |
| A150 | 알약 등장·퇴장과 눌림 반응 | U/SendModes.kt | 그대로 | `SendModeScreenTest` |
| A151 | 물결, 무지개 고리, 붉은 빛 | U/SendModeWaves.kt | 그대로 | `SendModeScreenTest` |
| A152 | 유리 뒤 메시지 렌즈 | U/SendModeGlass.kt | 그대로 | `SendModeScreenTest` |
| A153 | 보낸 메시지의 Ultra/Swarm 태그 | U/SendModes.kt | 그대로 | `SendModeScreenTest` |
| A154 | 쪽지 덮개, 제목, "자동 저장" | 딸깍 페이지의 메시지 영역 위, `MemoPanel`, U/Composer.kt | 파일 | `MemoLayoutMutationTest` |
| A155 | 쪽지 "닫기" | `MemoPanel`, U/Composer.kt. 뒤로도 같음 | 파일 | `ScreensTest` |
| A156 | 쪽지 사진 추가 | `MemoPanel`, U/Composer.kt | 파일 | `ScreensTest` |
| A157 | 쪽지 "복사" | `MemoPanel`, U/Composer.kt | 파일 | `ChangedControlsScreenTest` |
| A158 | 쪽지 사진 썸네일·제거·가득 참 안내 | `MemoPhoto`, `PhotoTile`, U/Composer.kt | 파일 | `ScreensTest` |
| A159 | 쪽지 본문 입력 | `MemoPanel`, U/Composer.kt | 파일 | `ScreensTest`, `AppModelTest` |
| A160 | 재등록 안내와 "다시 등록" | 딸깍 페이지의 메시지 위 알림 상자, `ChatNotices`(`reenroll`), U/ChatScreen.kt. "다시 등록"은 더보기 › 게이트웨이를 엶 | 자리 | `ScreensTest`, `PinnedGatewayTest` |
| A161 | 게이트웨이 새 버전 줄 | 딸깍 페이지의 메시지 위 알림 상자, `VersionNoticeBar`, U/ChatScreen.kt | 자리 | `ScreensTest`, `GatewayUpdateTest` |
| A162 | 새 버전 줄 "✕" | `VersionNoticeBar`, U/ChatScreen.kt | 파일 | `ScreensTest` |
| A163 | "업데이트" | `VersionNoticeBar`, U/ChatScreen.kt | 파일 | `ScreensTest`, `GatewayUpdateTest` |
| A164 | 업데이트 확인 대화상자 | `VersionNoticeBar`, U/ChatScreen.kt | 파일 | `GatewayUpdateTest` |
| A165 | 대기 질문 안내와 "확인함 열기" | `VersionNoticeBar`. "확인함 열기"는 확인함 페이지를 엶 | 자리 | `GatewayUpdateTest` |
| A166 | 업데이트 진행·결과 줄 | 딸깍 페이지의 메시지 위 알림 상자, `ChatNotices`(`update-line`), U/ChatScreen.kt | 자리 | `ScreensTest` |
| A167 | 세션 강제 변경 진행 줄 | 딸깍 페이지의 메시지 위 알림 상자, `ChatNotices`(`force-session-status`), U/ChatScreen.kt | 자리 | `ForceSessionScreenTest` |
| A168 | "새 앱 버전" 줄과 "내려받기" | 딸깍 페이지의 메시지 위 알림 상자, `ChatNotices`(`app-update`), U/ChatScreen.kt | 파일 | `ScreensTest`, `AppUpdateTest` |
| A169 | 오류·안내 줄 | `NoticeBar`, U/Common.kt. 딸깍, 확인함, 더보기 페이지와 첫 화면의 아래 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A170 | 새 세션/강제 변경 대화상자 | `NewSessionDialog`, U/ChatScreen.kt | 파일 | `ForceSessionScreenTest` |
| A171 | 새 세션 확인 / 취소 | `NewSessionDialog`, U/ChatScreen.kt | 파일 | `ForceSessionScreenTest` |
| A172 | 확인함 화면, 제목, 개수 | 확인함 페이지, `InboxPanel`, U/InboxScreen.kt. 800dp부터 옆 칸이 곁에 섬 | 자리 | `ScreensTest`, `MoreScreenTest` |
| A173 | 확인함 뒤로 화살표 | 확인함이 네 페이지의 하나가 되어 화살표는 없음. 하단 바·레일의 딸깍, 시스템 뒤로, Esc가 딸깍 페이지로 감 | 자리 | `InboxLookScreenTest` |
| A174 | 확인함 연결·불러오기·오류 문구 | `InboxStatus`, U/InboxScreen.kt | 파일 | `ScreensTest`, `InboxNotificationTest` |
| A175 | 확인함 보안 상태 문구와 "상태 확인" | `InboxPanel`, U/InboxScreen.kt | 파일 | `SecurityHoldScreenTest` |
| A176 | 확인함 목록, 알림에서 온 항목으로 스크롤 | `InboxPanel`, U/InboxScreen.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A177 | 확인함 빈 목록 안내 | `InboxEmpty`, U/InboxScreen.kt | 파일 | `ChangedControlsScreenTest` |
| A178 | 확인함 "더 보기" | `InboxPanel`, U/InboxScreen.kt | 파일 | `ScreensTest` |
| A179 | 항목 상태 태그 | `StateChip`(`decision-status`)과 `DecisionMeta`(`decision-meta`), U/InboxScreen.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A180 | 항목 머리(작업 이름, 제목, 시각, 이유) | `DecisionItem`, U/InboxScreen.kt | 파일 | `ScreensTest` |
| A181 | 대화 맥락 펼치기/접기 | `SourceContext`, U/InboxScreen.kt | 파일 | `SourceContextGuardTest` |
| A182 | 긴 상세 "전체 보기"/"접기" | `DetailText`, U/InboxScreen.kt | 파일 | `ScreensTest` |
| A183 | 답 양식 | `AnswerFields`, U/Cards.kt | 파일 | `ScreensTest`, `InboxLookScreenTest` |
| A184 | 지원하지 않는 방식 안내 | `Unsupported`, U/Cards.kt | 파일 | `ChangedControlsScreenTest` |
| A185 | 원래 선택지(읽기 전용) | `OriginalChoices`, `ChoiceTag`, U/Cards.kt | 파일 | `ScreensTest` |
| A186 | "내 답" 표시 | `DecisionBody`, U/Cards.kt | 파일 | `InboxLookScreenTest` |
| A187 | 충돌 안내와 "최신 확인" | `ConflictReference`, `DecisionBody`, U/Cards.kt | 파일 | `ScreensTest` |
| A188 | 실패 이유 줄 | `FailureLine`, U/Cards.kt | 파일 | `ScreensTest` |
| A189 | 답 보내기 | `DecisionActions`, U/Cards.kt | 파일 | `ScreensTest`, `ChatLinkTest` |
| A190 | "다시 확인" | `DecisionActions`, U/Cards.kt | 파일 | `ScreensTest` |
| A191 | "원문 보기" | `DecisionActions`, U/Cards.kt. 딸깍 페이지의 카드 자리로 감 | 자리 | `ScreensTest` |
| A192 | 답 힌트 | `DecisionActions`, U/Cards.kt | 파일 | `ScreensTest` |
| A193 | 항목 "삭제" | `DismissControl`, U/InboxScreen.kt | 파일 | `ScreensTest` |
| A194 | 항목 삭제 확인 / "유지" | `DismissControl`, U/InboxScreen.kt | 파일 | `ScreensTest` |
| A195 | 도구 권한 제안 내용 | `ToolGrantBody`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A196 | "이 도구 허용" / "허용 안 함" | `ToolGrantBody`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A197 | "웹에서 확인" 안내 | `ToolGrantBody`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A198 | 권한 관리 열기 | `ToolGrantManage`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest`, `ToolGrantPagesLiveTest` |
| A199 | 권한 관리 시트 | `ToolGrantManage`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest`, `ToolGrantPagesLiveTest` |
| A200 | 기존 권한 이전 안내와 항목 카드 | `ToolMigrationBody`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A201 | 이전 항목별 "허용"/"허용 안 함" | `MigrationItemCard`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A202 | 이전 보내기, 미완료 안내 | `ToolMigrationBody`, U/Cards.kt | 파일 | `AgentToolMigrationScreenTest` |
| A203 | 모델 계정 화면 제목·"닫기" | 더보기 › 모델 계정, `AccountsPanel`. 자기 제목과 "닫기"(`accounts-close`)를 그대로 씀. 닫으면 더보기 목록 | 자리 | `MoreScreenTest`, `AccountsScreenTest` |
| A204 | 계정 관리·고정 안내문 | 더보기 › 모델 계정, U/AccountsSettings.kt | 자리 | `AccountsScreenTest` |
| A205 | 계정 상태·오류 문구 | 더보기 › 모델 계정 | 자리 | `ScreensTest`, `UsageScreenTest` |
| A206 | 제공자 카드 | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A207 | 계정 행 | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest` |
| A208 | "고정"/"고정 해제" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest` |
| A209 | "다시 로그인" | 더보기 › 모델 계정 | 자리 | `AccountsFlowTest` |
| A210 | "로그인"/"계정 추가" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A211 | 로그인 패널 상태 문구 | 더보기 › 모델 계정 | 자리 | `ScreensTest`, `ManualScreenTest` |
| A212 | "로그인 페이지 열기" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A213 | 코드/주소 붙여넣기와 "제출" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A214 | 로그인 "취소" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest` |
| A215 | "다른 제공자" 펼치기 | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A216 | API 키 묶음 제목과 안내 | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest` |
| A217 | 키 상태 행과 "키 입력/바꾸기" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A218 | 키 입력·"키 저장"·"취소" | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest`, `AccountsFlowTest` |
| A219 | Mac 로그인 필요 제공자 행 | 더보기 › 모델 계정 | 자리 | `AccountsScreenTest` |
| A220 | 매뉴얼 제목, 언어 전환 | 더보기 › 매뉴얼. 제목은 하위 화면 머리, 언어 전환(`manual-lang`)은 머리 오른쪽 `ManualLanguageButton`, U/Manual.kt | 자리 | `MoreScreenTest`, `ManualScreenTest` |
| A221 | 매뉴얼 "닫기" | 더보기 › 매뉴얼 머리의 뒤로 화살표(`manual-close`). 더보기 목록으로 감 | 자리 | `MoreScreenTest`, `ManualScreenTest` |
| A222 | 매뉴얼 본문·문구 | 더보기 › 매뉴얼, `ManualPanel`, U/Manual.kt | 자리 | `ManualScreenTest` |
| A223 | 게이트웨이 전환 목록(위) | 작업 페이지 맨 위, `StatusGatewayList`. `PageBody`, U/Frame.kt | 자리 | `StatusGatewaysScreenTest`, `ProfileLanguageScreenTest` |
| A224 | 작업 상태 화면 | 작업 페이지, `WorkStatusPanel`. 800dp부터는 딸깍·확인함 옆 칸에도 섬(한 번에 한 곳) | 자리 | `FrameScreenTest`, `WorkDetailScreenTest` |
| A225 | 채팅으로 돌아가기 | 바·레일의 "딸깍" 항목(`page-chat`) 또는 뒤로 | 자리 | `ScreensTest`, `FrameScreenTest` |
| A226 | 허브 그림 | U/ParticleHub.kt, U/ZigCrew.kt | 별 모양 지그가 상태를 자세로 보여 줌(개선 934) | `ZigCrewTest`, `WorkStatusScreenTest` |
| A227 | 연결선·궤도 위성 | U/WorkStatus.kt, U/ZigFigure.kt | 연결선과 위성은 그대로. 별 모양 지그 둘레에서는 위성이 돌지 않고 제자리에 있음. 카드마다 상태를 보여 주는 미니가 생김(개선 934) | `WorkStatusFiguresTest`, `WorkStatusLayoutGuardTest` |
| A228 | 패킷·보고·사용자 신호 애니메이션 | U/WorkStatus.kt | 그대로 | `AccountsGuardTest`, `SecurityHoldGuardTest` |
| A229 | 사용자 상자(닉네임) | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest`, `AgentProfileScreenTest` |
| A230 | 빈 칸(점선) | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest` |
| A231 | 작업 카드 | U/WorkStatus.kt | 그대로 | `WorkDetailScreenTest`, `WorkStatusScreenTest` |
| A232 | 완료·취소 카드 눌러 비우기 | U/WorkStatus.kt | 그대로 | `WorkDetailScreenTest`, `WorkStatusScreenTest` |
| A233 | 카드 상세 말풍선 열기 | U/WorkStatus.kt | 그대로 | `WorkDetailScreenTest`, `WorkStatusScreenTest` |
| A234 | 말풍선 닫기 | U/WorkStatus.kt | 그대로 | `WorkDetailScreenTest`, `WorkStatusScreenTest` |
| A235 | 작업 "ID 복사" | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest` |
| A236 | 헤비슬롯 표시 | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest` |
| A237 | main 허브 아래 헤비 표시 상세 | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest` |
| A238 | 헤비슬롯 상세 줄과 용량 줄 | U/WorkStatus.kt | 그대로 | `ScreensTest`, `MoreScreenTest` |
| A239 | 최근 변화 한 줄 | U/WorkStatus.kt | 그대로 | `FrameScreenTest`, `WorkStatusScreenTest` |
| A240 | "+N 대기" | U/WorkStatus.kt | 그대로 | `WorkStatusScreenTest` |
| A241 | 알림 권한 요청 | A/MainActivity.kt | 그대로 | 코드가 바뀌지 않음(`askNotificationsOnce`). 눌러 보지 않음 |
| A242 | 배터리 최적화 제외 요청 | A/MainActivity.kt | 그대로 | 가상 폰: 안드로이드가 허용을 물음 |
| A243 | 마이크 권한 요청 | A/MainActivity.kt | 그대로 | 코드가 바뀌지 않음. 눌러 보지 않음 |
| A244 | 사진 선택기, 문서 저장 창 | A/MainActivity.kt | 그대로 | `HostDocumentScreenTest`, `ScreensTest`(고르기를 엶) |
| A245 | 질문 알림 | A/ReminderNotifier.kt | 그대로 | `QuestionNotificationsTest` |
| A246 | 예약 알림 | A/ReminderNotifier.kt | 그대로 | `ReminderNotifierTest` |
| A247 | 답장 알림 | A/ReminderNotifier.kt | 그대로 | `ReminderNotifierTest` |
| A248 | 연결 유지 상시 알림 | A/ReminderNotifier.kt | 그대로 | `ReminderNotifierTest` |
| A249 | 알림 탭으로 열기 | `AppModel.openNotification`: 게이트웨이를 바꾸고, 질문이면 확인함 페이지, 아니면 딸깍 페이지를 엶 | 자리 | `InboxNotificationTest` |
| A250 | 게이트웨이별 알림 소켓 서비스 | A/ConnectionService.kt | 그대로 | `ConnectionService.kt`가 3.3.2-beta와 같음, 가상 폰: 연결 유지 |
| A251 | 부팅·앱 업데이트 뒤 서비스 재시작 | A/BootReceiver.kt | 그대로 | `BootReceiver.kt`가 3.3.2-beta와 같음 |
| A252 | 앱 아이콘과 이름 | M/AndroidManifest.xml | 아이콘은 새 BI의 지그(개선 933), 이름은 그대로 | `ZigPictureResourcesTest` |
| A253 | 채운 버튼(PillButton) | U/Buttons.kt (버튼 작업에서 옮김) | 파일 | `ButtonsScreenTest` |
| A254 | 입력란 색 | `fieldColors`, U/Common.kt | 초점 테두리의 색이 `accent`에서 `focus`로 바뀜. 나머지 색 이름은 그대로 | `fieldColors`를 3.3.2-beta와 견줌 |

## 목록에 없던 새 기능

| 기능 | 자리 |
|---|---|
| 하단 바(폭 600dp 미만, 키보드가 열리면 숨김) | `PageBar`, U/Frame.kt (`page-bar`, 항목 `page-chat`·`inbox-open`·`status-toggle`·`page-more`) |
| 레일(폭 600dp부터, 76dp) | `PageRail`, U/Frame.kt (`page-rail`) |
| 옆 칸(폭 800dp부터 딸깍·확인함 옆, 364dp) | `SideColumn`, U/Frame.kt (`side-column`). 위에 `UsagePanel`(U/Usage.kt), 아래에 작업 상태 그림. 접으면 숫자 두 개의 좁은 줄 |
| 더보기 목록 | `MoreList`, U/More.kt (`more`). 행: 게이트웨이, 모델 계정, 언어와 알림, 보안과 검증, 음성 답변, 저사양 모드, 매뉴얼, 앱 버전 |
| 화면 테마 고르기(기기 설정, 밝게, 어둡게) | 더보기 › 언어와 알림 맨 아래, `ThemeChoiceControl`, U/More.kt (`theme-settings`, `theme-system`·`theme-light`·`theme-dark`) |
| 저사양 모드 스위치 | 더보기 목록(`more-low-spec`) |
| 아이콘(Lucide 1.96.0) | `ZigIcons`, U/Icons.kt |

## 확인하지 못한 것

- QR 카메라, 마이크 허용, 알림 허용은 눌러 보지 않았습니다. 코드는 바뀌지 않았습니다.
- 실제 폰과 삼성 키보드에서는 아직 눌러 보지 않았습니다. 가상 폰의 결과는 `app/phone.md`에 있습니다.
- "이전 내 메시지" 단추의 버그 894(웹)가 앱에도 있는지는 재현해 보지 않았습니다. 앱은 움직임 없이 바로 옮깁니다.
