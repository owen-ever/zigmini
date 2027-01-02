# 버그 880: 답을 쓰는 중에 연 화면에 답의 앞부분이 없음 (게이트웨이와 웹)

- 작업: recorded-bugs-11429b50, 작업 브랜치 `fix/rb-880-11429b50`, 기준 커밋 `7f45a1c98`
- 결과: **통과(PASS)**
- 상태: 변경은 커밋하지 않았습니다. 앱(android/)은 다른 작업이 맡고 있어 건드리지 않았습니다.

## 원인 (확인됨: 코드와 재현)

1. 게이트웨이는 답의 글 조각(`message.delta`)을 저장하지 않습니다. 그때 연결된 화면에만 보냅니다(고친 뒤 `src/hub.ts:4926-4927`).
2. 화면이 새로 연결되면 `state.snapshot`과 `history`를 받습니다(`src/main.ts:893`, `src/main.ts:945-948`). 둘 다 쓰는 중인 답을 담지 않았습니다.
3. 웹은 처음 받은 조각부터 글을 이어 붙입니다(`web/app.js:1678`). 그래서 연결하기 전에 나간 글이 빠집니다.
4. 게이트웨이는 쓰는 중인 답 전체를 이미 메모리에 가지고 있었습니다(`rt.itemText`). 화면에 주지 않았을 뿐입니다.

## 바꾼 것과 이유

| 파일 | 바꾼 것 | 이유 |
|---|---|---|
| `src/hub.ts:89-90` | `HistoryPage`에 `live?: { itemId, text }`를 더했습니다. | 정해진 통신 약속입니다. |
| `src/hub.ts:1796-1807` | `history()`가 "latest"와 "after" 쪽에 `live`를 넣습니다. "before"에는 넣지 않습니다. 글이 없으면 필드도 없습니다. | 새 화면, 다시 연결, 대화 바꾸기가 모두 `history.get`을 부르므로 한 곳에서 세 경우를 해결합니다. |
| `web/app.js:1942-1978` | `applyHistoryPage()`가 `live`를 받으면 그 행의 글을 통째로 바꿉니다. 행을 맨 끝에 두고 쓰는 중으로 표시합니다. 글은 원래 있던 `message.delta` 처리로 그립니다. | 이어 붙이지 않고 바꾸므로 글이 두 번 나오지 않습니다. 다음 조각은 바로 뒤에 붙습니다. |
| `web/app.js:2093` | 프레임의 시각을 `applyHistoryPage()`에 넘깁니다. | 새로 만든 행에 시각이 있어야 날짜 줄 아래에 바로 놓입니다. |

- `src/main.ts`는 바꾸지 않았습니다. `history` 프레임이 `hub.history()`의 값을 그대로 펼쳐 보내기 때문입니다.
- `src/protocol.ts`도 바꾸지 않았습니다. 이 파일에는 서버가 보내는 `history`의 형식이 없고, 그 형식은 `src/hub.ts`의 `HistoryPage`입니다.
- 숨은 캐시 유지 턴은 따로 막지 않아도 됩니다. 숨은 턴의 답은 `rt.itemId`를 받지 않아 `live`가 생기지 않습니다. 시험으로 확인했습니다.
- 엔진 연결만 잠깐 끊긴 동안에는 `live`를 계속 줍니다. 같은 답이 이어지거나, 복구가 그 글을 `message.final`로 마무리하기 때문입니다.

## 재현과 확인

| 경우 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 답을 쓰는 중에 새로 연결. 연결, hello, history.get 사이마다 조각이 옴(실제 WebSocket) | `two three four` (앞의 `one`이 없음) | 먼저 연 화면과 같음 |
| 끊겼다가 일부 글을 가진 채 다시 연결(`after`) | 끊긴 동안의 글이 빠짐 | 먼저 연 화면과 같음 |
| 너무 많이 놓쳐 목록을 다시 시작(`reset`) | 쓰는 중인 답이 없음 | 한 번만, 처음부터 보임 |
| 쪽보다 조각이 먼저 옴 | `second`만 보이고 쓰는 중 표시가 사라짐 | `first second`, 쓰는 중 표시가 있고 맨 끝 |
| 다른 대화를 보고 돌아옴 | 돌아온 뒤의 조각만 보임 | 처음부터 보임 |
| 에이전트 대화(실제 WebSocket) | 시험이 앞 단계에서 멈춰 따로 재지 않음 | 먼저 연 화면과 같음 |
| `before` 쪽, `message.final` 뒤, 쉬는 대화, 숨은 턴 | `live` 없음 | `live` 없음 |
| `live`를 주지 않는 예전 게이트웨이 | 예전 동작 | 예전과 같음 |

### 실행한 명령

| 단계 | 명령 | 결과 | 종료 코드 |
|---|---|---|---|
| 고치기 전 | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test test/unit/live-answer.test.ts test/unit/live-answer-web.test.ts test/contract/live-answer.contract.test.ts` | 12개 중 9개 실패, 3개 통과 | 1 |
| 고치기 전 코드에서 마지막 시험 다시 확인 | 같은 세 파일을 기준 커밋의 사본에서 실행 | 12개 중 9개 실패, 3개 통과 | 1 |
| 고친 뒤 | 같은 세 파일과 관련 시험 32개 파일을 한 명령으로 실행 | 857개 모두 통과, 실패 0, 35개 파일(18.1초) | 0 |

- 고치기 전에 통과한 3개는 바뀌면 안 되는 동작입니다(끝난 답, 숨은 턴, 예전 게이트웨이).
- 첫 빨간 실행 뒤에 웹 시험 L01을 강하게 했습니다. 새 행이 제 날짜 줄 아래에 놓이는지도 보게 했습니다. 감시 영역도 한 줄 늘렸습니다. 그래서 마지막 시험을 고치기 전 코드의 사본에서 다시 돌려 실패를 확인했습니다.
- 처음 세운 빨간 실행은 줄에서 기다리다가 시작하지 못하고 끝났습니다(종료 코드 143, 돌린 시험 없음). 그래서 한 번 다시 세웠습니다. 제 실행 도구가 칸이 끝날 때 자식 프로세스를 끝낸 것으로 추정합니다.
- 출력: `bug-880-web-red.txt`, `bug-880-web-green.txt`

### 그림

폴더: `~/Documents/zigmini-output/recorded-bugs-11429b50/web/`

| 파일 | 보이는 것 |
|---|---|
| `before-desktop.png` (1280x800) | 답이 "3. 언덕 코스"부터 시작합니다. 소개 문장과 1번, 2번 코스가 없습니다. |
| `before-phone.png` (390x844) | 답에 마지막 문장 "도시가 한눈에 보입니다. 물을 꼭 챙기세요."만 있습니다. |
| `after-desktop.png` (1280x800) | 소개 문장부터 3번 코스의 쓰던 곳까지 모두 있습니다. 끝에 쓰는 중 표시가 있습니다. |
| `after-phone.png` (390x844) | 소개 문장부터 모두 있습니다. 화면은 대화의 끝에 있고 쓰는 중 표시가 있습니다. |
| `after-continued-desktop.png` (1280x800) | 답이 이어져 끝났습니다. 모든 문단이 한 번씩만 있고 쓰는 중 표시가 없습니다. |

- 방법: 1순위인 Aside CLI(`aside repl`)를 썼습니다. 아래 순위의 방법은 쓰지 않았습니다.
- 직접 연 배경 탭만 썼습니다. 화면 크기를 1440x900으로 되돌리고 탭을 닫았습니다. 남은 탭은 0개입니다. 클립보드는 쓰지 않았습니다.
- 고치기 전 그림은 기준 커밋을 임시 폴더에 푼 사본으로 찍었습니다. 그래서 그림을 기다리지 않고 수정을 넣을 수 있었습니다.
- 그림의 빨간 줄 "A collaboration input could not be passed on"은 흉내 낸 엔진이 답하지 않은 요청 때문에 나옵니다. 고치기 전과 뒤에 똑같이 나오며 이 버그와 관계가 없습니다.

## 새 시험

| 파일 | 개수 | 뮤테이션 감시 |
|---|---|---|
| `test/unit/live-answer.guards.ts` (`test/unit/live-answer.test.ts`, `test/mutation/live-answer.test.ts`가 실행) | 5 | 5 |
| `test/unit/live-answer-web.guards.ts` (`test/unit/live-answer-web.test.ts`, `test/mutation/live-answer-web.test.ts`가 실행) | 6 | 6 |
| `test/contract/live-answer.contract.test.ts` | 1 | 0 |
| 합계 | 12 | 11 (92%) |

아래의 두 번째 결함을 고치며 `live-answer-web.guards.ts`에 감시 시험 하나(L07)를 더했습니다. 마지막 수는 13개 가운데 12개(92%)입니다.

- 뮤테이션 시험은 지시대로 돌리지 않았습니다. 감시 영역은 `src/hub.ts`의 `history()`에서 바뀐 세 줄과 `web/app.js`의 `if (page.live)` 묶음, `applyHistoryPage()`를 부르는 줄입니다.

## 합친 뒤에 찾아 고친 두 번째 결함 (뮤테이션이 찾음)

첫 수정의 변이 7개 가운데 2개가 살아남았습니다(시드 1302498249). "줄을 맨 끝으로 옮김" 두 줄을 지워도 시험이 통과했습니다. 까닭을 따라가니 시험에 빠진 흔한 경우가 있었습니다.

- **경우:** 새 화면이 지난 대화를 받기 전에 조각이 먼저 오고, 그 지난 대화에 앞 차례의 끝(`turn.completed`)이 있습니다. 거의 모든 대화가 그렇습니다.
- **원인(확인됨, 코드와 재현):** 웹은 `turn.completed`를 그릴 때 쓰는 중인 줄을 모두 끝난 것으로 잊습니다(`web/app.js`의 `renderEvent`). 그다음 `live`를 새 줄로 그려서, 먼저 온 조각이 남고 글이 두 번 보였습니다.
- **고친 것:** `applyHistoryPage()`가 기록을 그리기 전에 먼저 온 줄을 기억하고, 그린 뒤 그 줄을 다시 쓰는 중으로 되돌려 글 전체로 바꿉니다. 그래서 그 줄에 있던 생각 글도 남습니다.
- **결과:** L07은 첫 수정에서 실패하고(종료 코드 1), 두 번째 수정에서 통과합니다. 관련 웹 시험 7개 파일 131개가 모두 통과했습니다. 기록은 `bug-880-web-second-red-green.txt`입니다.
- **앱:** 같은 결함이 없습니다(코드로 확인). 앱은 지난 대화로 목록을 새로 만든 뒤에 `live`의 줄을 하나만 둡니다.
- 위 표의 `web/app.js` 줄 번호는 첫 수정 기준입니다. 두 번째 수정 뒤에는 두 줄씩 뒤로 갔습니다. 그림은 첫 수정으로 찍었습니다. 그림의 경우에는 먼저 온 조각이 없어서 두 수정의 결과가 같습니다.

## 바꾼 기존 시험

- 기대값을 바꾼 기존 시험은 없습니다.
- `test/unit/day-lines-web.guards.ts`: 시험 도구만 넓혔습니다. `chat()`이 페이지의 다른 함수도 함께 돌릴 수 있고, 가짜 요소가 `innerHTML = ""`로 비워집니다. 기존 경우의 확인은 그대로입니다.

## 통합 때 돌릴 관련 시험

이번에 함께 돌린 파일:

- `test/unit/chat-steps-web.test.ts`
- `test/unit/heavy-slots-web.test.ts`
- `test/unit/report-retry.test.ts`
- `test/unit/workchat-web.test.ts`
- `test/unit/moved-turn.test.ts`
- `test/unit/chat-order-web.test.ts`
- `test/unit/history.test.ts`
- `test/unit/agent-collaboration-web.test.ts`
- `test/unit/new-session-recovery.test.ts`
- `test/unit/live-answer-web.test.ts`
- `test/unit/typed-web.test.ts`
- `test/unit/cache-warm.test.ts`
- `test/unit/devlog.test.ts`
- `test/unit/live-answer.test.ts`
- `test/unit/main-thinking.test.ts`
- `test/unit/voice-mic-web.test.ts`
- `test/unit/text-receipts-gateway.test.ts`
- `test/unit/bookmark.test.ts`
- `test/unit/agent-lock-web.test.ts`
- `test/unit/outbox-web.test.ts`
- `test/unit/engine-turn-stats.test.ts`
- `test/unit/message-reference-web.test.ts`
- `test/unit/agent-web.test.ts`
- `test/unit/agent-model-web.test.ts`
- `test/unit/head-avatar-web.test.ts`
- `test/unit/pending-main-users.test.ts`
- `test/unit/cut-answer.test.ts`
- `test/unit/turn-stats-web.test.ts`
- `test/unit/day-lines-web.test.ts`
- `test/unit/force-session-web.test.ts`
- `test/unit/client-topics.test.ts`
- `test/unit/work-chat.test.ts`
- `test/unit/hub.test.ts`
- `test/contract/app-stream-topics.contract.test.ts`
- `test/contract/live-answer.contract.test.ts`

이번에 돌리지 않은 파일(`history`나 글 조각을 쓰며, 실제 엔진이나 전체 실행이 필요함):

- `test/contract/`: agent-session, decision-routing, diagrams, message-references, notification-server, question-notifications, scheduled-runs, turn-stats, update-restart-continuity, work-notice, senpi-rpc, work-report-large-session, work-routing
- `test/runtime/compaction-gateway.test.ts`, `test/e2e/smoke.ts`, `test/e2e/work-watch-retest-a.test.ts`
- `test/engine-source/`: provider-port, agent-isolation-t03, owner-message-first
- `test/fixtures/attachments/` 아래: android/submission-echo-ws.test.ts, documents/read-ocr-guards.ts, runtime/world.ts, web/server.ts
- `test/fixtures/`의 agent-ux-qa.ts, inbox-ui-server.ts, diagram-delivery-guards.ts와 `test/preview/pages-server.ts`
- 뮤테이션: `test/mutation/live-answer.test.ts`, `test/mutation/live-answer-web.test.ts`, `test/mutation/day-lines-web.test.ts`, `test/mutation/outbox-web.test.ts`

## 읽어서 확인한 것

- **작업과 나누는 대화에는 같은 결함이 없습니다.** `src/work-chat.ts:200-208`의 `open()`이 `live`를 돌려주고, `web/workchat-state.js`의 `setPage()`가 그 글로 바꿉니다. 다음 조각은 `work.chat.delta` 처리에서 그 뒤에 붙습니다. 그래서 고치지 않았습니다.
- **생각 글에는 같은 결함이 있습니다(고치지 않음).** 아래 "새로 찾은 문제"에 적었습니다.

## 틀리게 된 문서 줄

- `docs/patch-notes-next.md:373`, `:3416-3424`: 880의 상태와 행 번호입니다. 웹과 게이트웨이는 고쳤고, 앱은 다른 작업의 결과를 봐야 합니다.
- `docs/releases/3.3.2-beta.ko.md:43`은 그 버전의 알려진 문제를 적은 기록이므로 그대로 두는 것이 맞습니다.

## 확인하지 못한 것

- 뮤테이션 시험, 타입 검사, 전체 시험은 지시대로 돌리지 않았습니다.
- 실제 모델과 실제 엔진으로는 확인하지 않았습니다. 정해진 글을 보내는 가짜 엔진으로 확인했습니다.
- 앱이 `live`를 쓰는 부분은 확인하지 않았습니다.

## 합칠 때 주의할 점

- `src/hub.ts`는 다른 작업도 고칩니다. 이 변경은 `HistoryPage`와 `history()`에만 있습니다.
- `test/unit/agent-collaboration-web.test.ts:118`과 `test/unit/outbox-web.guards.ts:705`는 `applyHistoryPage()` 안의 두 줄을 글자 그대로 찾습니다. 두 줄은 그대로 두었습니다.
- 앱 쪽도 같은 약속을 씁니다. `live.text`는 이어 붙이지 말고 바꿔야 합니다.

## 새로 찾은 문제 (고치지 않음)

1. **생각 글의 앞부분도 새 화면에 없습니다(코드로 확인, 실행하지 않음).** `thinking.delta`도 저장하지 않고 보내기만 합니다(`src/hub.ts:4929`). 웹은 받은 조각부터 이어 붙입니다(`web/app.js:1684`). 답과 달리 게이트웨이가 생각 글을 모아 두지도 않습니다. 생각이 끝나면 `thinking.final`이 전체 글로 바꿉니다(`web/app.js:1689`). 앱은 생각 글을 받지 않으므로 웹에만 해당합니다.
