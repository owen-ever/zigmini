# 내 글을 작게 보여 주는 다른 자리 (개선 963, 작업 69c7f26e)

운영자 지시에 따라 목록만 적었습니다. 이번에 바꾸지 않았습니다. 행 번호는 origin/dev 0ae61a9df 기준입니다.
모두 마크다운을 그리지 않고 친 글자를 그대로 보입니다. 확인 방법: 코드 읽기.

| 자리 | 웹 | 앱 | 보이는 모양 |
|---|---|---|---|
| 입력창 위의 참조 태그 | `web/reference.js` 185행 `ref-tag-text` | `Composer.kt` 375행 `ReferenceTag` | 한 줄, 넘치면 점으로 줄임 |
| 보낸 메시지 안의 참조 인용 | `web/reference.js` 229행 `msg-ref-text` | `ChatScreen.kt` 843행, 보내는 중은 `OutboxRows.kt` 41행 | 한 줄, 넘치면 점으로 줄임 |
| 확인함 질문의 대화 맥락 | `web/app.js` 5149행 `inbox-context-text` | `InboxScreen.kt` 417행 `SourceContext` | 전체 글, 줄바꿈 그대로 |
| 헤더 아래 "마지막 보냄" 줄 | `web/lastsent.js` 27행 `lastSentLabel` | 없음 | 한 줄, 누르면 전체 글 |
| 확인함의 내 답(확인되지 않은 답, 밀린 답) | `web/app.js` 5080행, 5084행 `inbox-reference` | `Cards.kt` 293행 `QuietLine(resolved)` | 문장 안에 답을 그대로 넣음 |

앱 파일의 위치는 `android/app/src/main/kotlin/dev/zigmini/app/ui/`입니다.
