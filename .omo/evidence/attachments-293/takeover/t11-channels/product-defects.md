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

## D3. 에이전트 대화의 권한 질문은 답해도 턴이 이어지지 않습니다 (CONFIRMED)

- 증상: 에이전트 대화에서 뜬 권한 질문(예: external_directory)에 Allow once나 Deny로 답하면 답변 API는 200을 돌려주지만, 도구가 재개되지 않아 턴이 끝나지 않습니다.
- 원인 (CONFIRMED, 코드와 실행 기록):
  1. `host/omo-bridge/task-control.ts:137-139`는 역할이 main 또는 work일 때만 계속하고, 그 외에는 돌아갑니다. 에이전트 세션의 역할은 `src/hub.ts:3074`의 `agent`입니다.
  2. 그래서 `task-control.ts:147-154`의 `permission_asked` 수신기가 등록되지 않고, `zgw.native_permission_asked` 이벤트가 나오지 않습니다. 같은 이름의 다른 송신 코드는 host/omo-bridge에 없습니다.
  3. `src/decisions.ts:347-348`은 이 증거가 없으면 `bindingState`를 `unknown`으로 저장합니다.
  4. 답변은 `needs_review`, 사유 `binding_unknown`이 되고, 엔진으로 `extension_ui_response`가 나가지 않습니다.
- 증거: `j01-probe/coverage.json`에서 답변 응답은 200, 결정 상태는 needs_review와 binding unknown이고, 답변 뒤 게이트웨이가 보낸 RPC 명령은 get_entries뿐이며, 이벤트 목록에 asked 이벤트가 없습니다. Deny와 Allow once 모두 60초 안에 이어지지 않았습니다 (j01-iter5부터 j01-iter7까지의 로그).
- 시험 도구 쪽 원인이 아닌 근거: 스크립트 모델에는 다음 응답이 준비되어 있지만, 답변 뒤 모델 요청 자체가 오지 않았습니다. 도구가 재개되지 않았기 때문입니다.
- 최소 재현: `bun scripts/check-attachments.ts`의 J01-isolation 흐름처럼 격리 게이트웨이에서 에이전트를 만들고, 스크립트 모델이 `read`로 knowledge 밖 절대 경로를 읽게 한 뒤, 뜬 결정에 `POST /api/decisions/<id>/answer` 본문 `{expectedRevision, submissionId, mode:"answer", response:{value:"Deny"}}`를 보내고 `GET /api/decisions/<id>`의 status를 봅니다.
- origin/dev: `task-control.ts`가 HEAD와 동일하고, 같은 역할 조건과 agent 역할이 있습니다. 동작은 코드로 같다고 판단했고, origin/dev를 직접 실행하지는 않았습니다 (CONFIRMED는 코드 동일성까지).
- 영향: 첨부와 무관하게 에이전트 대화의 모든 네이티브 권한 질문입니다.
- 수정: 제품 코드를 바꾸지 않았습니다.
