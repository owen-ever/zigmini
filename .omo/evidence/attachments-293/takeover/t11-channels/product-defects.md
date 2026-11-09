# 293 런타임 검증에서 발견한 제품 결함

## D1. 웹 전송이 끝나도 첨부 트레이가 비워지지 않습니다 (CONFIRMED)

- 증상: 문서를 보내면 서버는 메시지를 받아 처리하고 답변까지 끝나지만, 입력창 위 첨부 칩이 그대로 남고 `Retry submission` 버튼이 보입니다. 다시 불러오기 전에는 새 전송을 시작할 수 없습니다.
- 재현: 격리 게이트웨이의 웹에서 `@보고서`를 입력해 파일을 고르고, Ready가 되면 Enter를 누릅니다. 메시지 목록에는 문서 링크가 생기지만 `#document-tray`는 비워지지 않습니다.
- 증거: browser/results.json의 네 화면 모두 `trayClearedAfterSend`가 false입니다. 같은 파일의 `messageUserKeys`에서 실제 `message.user` 데이터 키는 text, src, trust, documentFallback, attachments, origin이고 submissionId가 없습니다.
- 원인 (CONFIRMED): web/app.js:2105의 finishDocumentSubmission은 `event.data.submissionId`가 현재 전송 id와 같을 때만 완료 처리합니다. src/attachments/service.ts의 plan이 만드는 data에는 submissionId가 없습니다.
- 클라이언트 전용 웹 픽스처(test/fixtures/attachments/web/server.ts:165)는 응답에 submissionId를 넣기 때문에 기존 웹 시험에서는 드러나지 않았습니다 (GUESS).
- 영향: 웹 문서 전송 흐름 전체입니다. Android의 영향은 이 작업에서 확인하지 않았습니다.
- 수정: 이 작업의 쓰기 범위 밖이라 고치지 않았습니다.

## D2. 스냅샷에 hostFileAttachments가 없던 문제

상위 작업이 알려 준 결함이며 t6-impl이 src/main.ts 등에서 수정 중입니다. 브라우저 검증은 그 미커밋 수정이 있는 상태에서 실행했고, 커밋된 18eaaecd 단독으로는 웹 첨부가 꺼진 상태로 보입니다 (GUESS, 수정 전 상태는 직접 실행하지 않았습니다).

## 2026-11-09 재확인

D1은 src/hub.ts 수정으로 해결된 것을 확인했습니다 (CONFIRMED). 네 화면 모두에서 전송 뒤 트레이가 비워지고 `Retry submission` 버튼이 남지 않았습니다. 근거는 browser/results-rerun-20261109.json입니다.
