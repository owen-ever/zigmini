# 작업 카드에서 작업의 대화에 직접 채팅하기 (작업 5417268e)

- 기준: origin/dev `f593c8164`, 엔진 `0.0.4-beta`. 엔진 코드는 바꾸지 않습니다.
- 등급: HEAVY. 새 모듈, DB 변경, 세션과 권한 처리, 동시성이 들어갑니다.
- 바탕: 작업 9dafff32의 조사 보고서(저장소에 커밋하지 않음).

## 1. 끝났을 때의 모습

웹에서 작업 카드를 누르면 상세가 열립니다. 상세 안에 그 작업의 실제 대화가 있습니다. 사용자는 거기서 글과 사진을 보내고, 질문에 답하고, 답이나 작업을 멈춥니다. main은 깨지 않고 다음 차례에 그 글을 읽습니다. 일이 달라지면 작업이 main에 바로 보고합니다.

**잠금(2026-12-29 운영자 결정):** 기능은 끝까지 만들고 시험하지만, 배포된 화면에는 나오지 않습니다. 여는 자리는 `src/work-chat-lock.ts`의 `WORK_CHAT_FEATURE_LOCKED` 하나입니다. 잠긴 때에는 다음과 같습니다.

- 웹의 작업 카드는 지금과 똑같이 동작합니다. 완료 카드를 누르면 칸이 비워집니다. 버튼, 메뉴, 안내가 없습니다. 지금 페이지는 이 화면의 파일을 싣지 않습니다.
- 리뉴얼 작업 52664c6d와의 경계: `GET /api/works/<id>`(시작 시각, 마지막 활동, 최근 보고)와 `web/workstatus.js`, `web/index.html`, `web/style.css`는 리뉴얼이 만듭니다. 이 작업은 `/api/works/<id>/chat`과 그 아래, `web/workchat*`만 만듭니다. 나중에 새 화면 "작업 현황"의 상세 칸에 연결합니다. 연결하는 방법은 시험용 화면 `test/fixtures/work-chat-page/connect.js`가 보여 줍니다.
- 아래 3절의 경로와 소켓 메시지는 없는 주소, 모르는 메시지와 똑같이 답합니다.
- main과 작업의 프롬프트, 도구 설명에 이 기능의 말이 없습니다.
- 버그 879의 수정은 잠그지 않습니다.

## 2. 규칙

| 번호 | 규칙 | 지키는 곳 |
|---|---|---|
| R1 | 사용자 글은 `instruct` 명령으로 저장한다. payload는 `{ instructions, author: "user", report: "none" }`이고 사진이 있으면 `images`(미디어 이름)를 더한다. `author`는 게이트웨이만 쓴다 | `src/work.ts`, `src/work-user.ts` |
| R2 | 끝난 작업에 보낸 글은 `ended: <상태>`를 더한다. 작업의 상태, 까닭, 바뀐 시각은 그대로 둔다. 답이 끝나면 세션을 다시 붙잡는다(버그 768의 규칙) | `src/store.ts`, `src/work.ts` |
| R3 | "다시 열기"로 보낸 글은 `report`와 `ended`가 없다. 작업은 `submitted`로 열리고 보통 지시처럼 보고한다 | 같음 |
| R4 | 사용자 글의 봉투는 다른 `report_rule`을 쓴다. 사용자가 직접 썼다는 것, main의 지시보다 앞선다는 것, 일이 달라지면 이 번호로 바로 보고하라는 것, 질문과 답이면 보고하지 말라는 것을 적는다 | `src/work-user.ts` |
| R5 | main이 읽지 않은 사용자의 일(글, 다시 열기, 답 멈추기, 작업 멈추기)은 표 `work_user_notes`에 남는다. main의 다음 입력에 붙고, 그 입력을 main이 읽은 기록(`main.input.consumed`)과 같은 트랜잭션에서 읽음이 된다. main을 깨우지 않는다 | `src/store.ts`, `src/hub.ts` |
| R6 | 읽지 않은 일이 있는 작업에 main이 지시, 닫기, 취소를 하면 거절하고 그 글을 돌려준다. main이 그 번호(`read_user_note`)를 넣어 다시 부르면 읽음이 되고 통과한다. 그 사이에 새 글이 오면 다시 거절한다 | `src/work.ts`, `host/omo-bridge/task-control.ts` |
| R7 | "지금 답만 멈추기"는 도는 차례만 끝낸다. 작업은 "대기 중"이고 다음 글이나 지시를 기다린다. 고장이나 멈춤으로 알리지 않는다 | `src/work.ts`, `src/work-watch.ts` |
| R8 | "작업 전체 멈추기"는 `cancel`(mode `interrupt`, `author: "user"`)이다. 작업은 "취소"가 된다 | `src/work.ts` |
| R9 | 닫지 못한 완료, 실패, 취소 보고를 main에 보낼 때 `not_closed`와 까닭, 최신 번호를 함께 보낸다(버그 879) | `src/hub.ts` |
| R10 | 작업 폴더가 없고 세션도 닫혔으면 보기만 된다. 서버가 까닭(`folder_missing`)을 준다 | `src/work-user.ts` |
| R11 | 사용자 글도 보안검사(`MessageGuard`)를 지난다. 걸리면 지금의 보류 카드로 간다 | `src/work-chat-api.ts` |
| R12 | 작업의 글은 "지그미니(작업 ID 앞 8자)"라는 이름과 제품의 기본 그림으로 보인다. 그 그림은 main의 그림을 바꿔도 따라 바뀌지 않는다(운영자, 2026-12-29 오후). main의 글은 main의 이름과 "main의 지시" 표시를 쓴다(운영자, 2026-12-29 오후) | `web/workchat.js` |
| R13 | 할 일 목록은 작업 세션에 엔진이 남긴 가장 새 `senpi.todo-state`다. 단계, 할 일, 상태를 원래 글과 순서로 보여 주고 고치지 않는다. 할 일이 하나도 없으면 없다고 말한다 | `src/work-todo.ts` |
| R14 | 할 일 목록은 화면에 연 작업만 읽는다. 처음에는 기록의 끝에서부터 찾고, 그 뒤에는 늘어난 부분만 읽는다. 바뀌면 보고 있는 화면에 보낸다 | `src/work-todo.ts` |
| R15 | 대화와 할 일 목록은 잠금이 따로 있다. 하나만 열 수 있다 | `src/work-chat-lock.ts` |

R2를 "상태를 바꿨다가 되돌리기"로 하지 않은 까닭: 답하는 도중에 게이트웨이가 다시 시작하면 되돌리는 단계가 빠질 수 있습니다. 처음부터 바꾸지 않으면 빠질 단계가 없습니다.

## 3. 약속(서버와 웹이 함께 씀)

웹 소켓은 지금의 `/ws`를 씁니다. 앱 포트도 같은 처리기와 같은 인증을 지납니다. 다른 사이트의 접속은 작업 9ceff6bb의 `hostGuard.refusal`이 `handle()`보다 먼저 막습니다.

- 클라이언트 → 서버: `{ type: "work.chat.open", data: { workId } }`, `{ type: "work.chat.close", data: { workId } }`
- 서버 → 구독한 소켓만(`conv`는 `work:<id>`, 토픽도 같음):
  - `work.chat.page` `{ workId, rows, before, live, work }`
  - `work.chat.row` `{ row }`
  - `work.chat.delta` `{ itemId, delta }`
  - `work.chat.work` `{ work }`
- 할 일 목록: 클라이언트 → 서버 `{ type: "work.todo.open" | "work.todo.close", data: { workId } }`, 서버 → 연 소켓만 `{ type: "work.todo", conv: "work:<id>", data: { workId, list } }`. `list`는 `{ phases: [{ name, tasks: [{ text, status }] }] }` 또는 `null`이고 늘 전체다. `status`는 `pending`, `in_progress`, `completed`, `abandoned`다. 열려 있으면 `state.snapshot`에 `workTodo: true`가 있다
- `GET /api/works/:id/chat?before=<cursor>` → `{ rows, before }` (오래된 쪽)
- `POST /api/works/:id/chat/messages` `{ id, text, images?, reopen? }` → 200 `{ commandSeq, delivery }`, 409 `{ error: "folder_missing" }`, 422 보류
- `POST /api/works/:id/chat/stop` `{ id, what: "answer" | "work" }` → 200 `{ stopped: true }`, 409 `{ error: "not_running" | "work_ended" }`

```ts
type WorkChatRow =
  | { id: string; at: string; type: "user"; seq: number; text: string; images?: string[]; delivery: "waiting" | "sent" | "refused" | "unknown" }
  | { id: string; at: string; type: "instruction"; seq: number; text: string }
  | { id: string; at: string; type: "answer"; itemId: string; text: string }
  | { id: string; at: string; type: "tool"; itemId: string; name: string; summary: string; status: "inProgress" | "completed" | "failed"; output?: string }
  | { id: string; at: string; type: "note"; note: "stopped" | "error" | "compacted"; text?: string };
type WorkChatLive = { itemId: string; text: string } | null;
type WorkChatWork = {
  id: string; title: string; state: string; stateNote: string | null; ended: boolean; answering: boolean;
  canWrite: boolean; refusal: "folder_missing" | null; clearable: boolean;
  model: { provider: string; id: string; thinkingLevel: string | null } | null;
  updatedAt: string;
};
```

- 사용자 글과 main 지시의 `id`는 명령 ID입니다. 도구 줄의 `id`는 도구 호출 ID입니다. 나머지는 세션 항목 ID입니다. 같은 `id`가 다시 오면 바꿔 그립니다.
- 보내지 않는 것: 봉투 원문, 확장이 넣은 숨은 글(custom), 요약 전문, 시스템 지시문, 질문의 답 명령, 감시와 머지 알림, 생각.
- 도구 인자는 300자, 결과는 2,000자입니다. main 채팅과 같습니다. 비밀 값은 자르기 전에 가립니다.
- 쓰는 중인 글은 확정된 부분만 보냅니다. 끝의 띄어쓰기 없는 조각은 비밀 값의 앞부분일 수 있으므로 다음 조각까지 붙잡습니다.
- 질문 카드는 웹이 이미 가진 확인함 목록에서 `workId`로 골라 같은 카드로 그립니다. 새 경로가 없습니다.

## 4. 나누기

| 줄기 | 맡는 곳 | 파일 | 앞 단계 |
|---|---|---|---|
| A 상태 규칙(R1~R10) | 이 세션 | `src/store.ts`, `src/work.ts`, `src/work-watch.ts`, `src/hub.ts`, `src/main.ts`, `host/omo-bridge/task-control.ts`, 새 `src/work-user.ts`, `src/work-user-api.ts` | 없음 |
| B 대화 읽기와 실시간 | 하위 작업 | 새 `src/work-chat.ts`, `src/redact.ts`와 그 시험 | 없음 |
| C 웹의 상태 계산 | 하위 작업 | 새 `web/workchat-state.js`와 그 시험 | 없음 |
| D 시안 | 하위 작업(시작함) | 저장소 밖 | 없음 |
| E 웹 화면 | 하위 작업 | 새 `web/workchat.js`, `web/workchat.css`, `web/i18n/workchat.js`, 시험용 화면 `test/fixtures/work-chat-page/` | C |
| F 실제 엔진 시험과 재기 | 이 세션 | 새 `test/contract/work-chat.contract.test.ts` | A, B |

A의 파일들은 상태 규칙으로 서로 얽혀서 나누지 않습니다. 같은 파일을 고치는 줄기는 함께 돌리지 않습니다.

## 5. 필요한 테스트

| 번호 | 무엇을 | 어디서 | 통과 기준 |
|---|---|---|---|
| T1 | 다섯 상태(도는 중, 쉬는 중, 질문 대기, 완료, 취소)에 보낸 사용자 글 | 실제 엔진 계약 시험 | 세션 파일의 봉투가 정확히 1개, 상태가 표와 같음, main이 깬 횟수 0 |
| T2 | main의 다음 차례 | 계약 시험, 단위 | 글이 한 번만 들어가고 그 뒤 차례에는 없음 |
| T3 | main의 지시, 닫기, 취소 | 단위 | 읽지 않은 글이 있으면 거절과 글, 번호를 넣으면 통과, 그 사이 새 글이면 다시 거절 |
| T4 | 완료 바로 뒤, 재시작, 엔진 교체를 넘긴 글 | 계약 시험, 단위 | 전달 1번, 상태 그대로 |
| T5 | 옛 번호의 완료 보고 | 단위 | 작업이 닫히지 않고 main의 알림에 `not_closed` |
| T6 | 답만 멈추기, 작업 멈추기 | 계약 시험, 감시기 단위 | main이 깬 횟수 0. 답만 멈추면 대기 중, 작업을 멈추면 취소 |
| T7 | 폴더가 없는 작업 | 단위 | 409와 까닭, 명령이 저장되지 않음 |
| T8 | 대화 변환 | 단위 | 봉투, 숨은 글, 요약, 비밀 값이 응답에 없음 |
| T9 | 구독 | 단위 또는 계약 시험 | 구독하지 않은 소켓은 0바이트 |
| T10 | 200MB 세션 | 재기 | 첫 화면이 파일 끝만 읽음. 시간과 메모리를 기록 |
| T11 | 웹 화면 | 실제 브라우저 | 카드, 보내기, 멈추기, 다시 열기, 사진, 질문 답하기. 넓은 폭과 좁은 폭, 밝은 화면과 어두운 화면 |
| T13 | 잠긴 때 | 단위와 계약 시험, `test:all` | 경로와 소켓은 모르는 주소와 같은 답, 도구 설명과 프롬프트와 화면에 흔적 없음, 완료 카드는 지금처럼 비워짐 |
| T12 | 실제 모델 | 짧은 시험 몇 번 | 사용자 글을 main 지시보다 앞세움, 일이 달라질 때 스스로 보고, 질문에는 보고 없음 |

- 잠금을 연 게이트웨이가 있어야 하는 시험은 `test/parked.json`에 넣어 `test:parked`로 돌립니다. 규칙만 보는 단위 시험과 잠긴 때의 시험은 `test:all`에 둡니다.
- 새 테스트의 20% 이상은 뮤테이션 감시입니다. 대상은 `src/work-user.ts`, `src/work.ts`와 `src/store.ts`의 바뀐 자리, `src/work-chat.ts`, `src/redact.ts`입니다.
- 마지막 확인: 최신 dev를 합친 트리에서 `test:all`, 바뀐 줄의 `test:mutation`, `test:parked`, `zigmini scan` 0건. Android 코드는 바꾸지 않으므로 Android 시험은 하지 않습니다.
- 무거운 명령은 main이 알린 뒤에만 시작합니다. dev 머지는 v3.3.2-beta 태그 뒤에 머지 차례를 받아서 합니다.

## 6. 넣지 않는 것

문서 붙이기(다음 단계 후보), 앱 화면, 안내 투어, 리뉴얼 전체, 버그 880(main 채팅에서 새 화면에 답의 앞부분이 없음). 작업 대화에는 같은 문제가 생기지 않게 `live`를 처음 쪽에 함께 보냅니다.

## 7. 완료 기준

T1~T13이 증거와 함께 통과하고, origin/dev의 머지 SHA를 확인하고, CHANGELOG와 패치 예정 노트를 적고, 작업 폴더와 프로세스를 정리하고, 완료를 보고하면 끝입니다.

문서: CHANGELOG의 Unreleased에는 무엇을 하는 기능이고 왜 만들었는지, 아직 화면에 나오지 않고 나중에 연다는 것을 적습니다. 패치 예정 노트에는 잠긴 상태와 여는 자리를 적습니다. `docs/manual.md`와 `.ko.md`, 앱과 웹의 도움말, 안내 투어, 리드미에는 적지 않습니다.
