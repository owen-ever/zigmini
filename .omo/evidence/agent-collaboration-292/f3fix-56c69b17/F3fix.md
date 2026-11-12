# F3 결함 수정 (agent-collaboration-292, gap/f3fix-56c69b17)

- 기준: worktree `~/Developer/zigmini-gateway-wt/gap-f3fix-56c69b17`, base `bb492407`. 범위는 F3 보고서의 D1, D3-D7, F1, F2와 1c 계약 시험, CHANGELOG 한 줄입니다. D2(도구 카탈로그)는 사용자 결정 대기라 손대지 않았습니다(`src/agent/tool-catalog.ts`, `src/attachments/**`, `docs/patch-notes-next.md` 미수정).
- 실행일 2026-11-12 12:30-13:30 KST. 무거운 명령은 전부 `env -i … perl -e 'alarm shift; exec @ARGV' … bun run heavy <test|mutation> -- …`로 돌렸습니다. 운영 홈·8700 포트·운영 DB는 건드리지 않았습니다.

## 1. 항목별 원인과 수정

| 항목 | 원인 (CONFIRMED) | 수정 (file:line) |
| --- | --- | --- |
| D1 열린 페이지가 카드의 뒤 상태·결과 본문을 못 받음 | Store는 상태 변화마다 `agent.collaboration.status`(요청자 대화)와 결과의 회신 `message.collaboration` 두 장을 기록하지만, Hub는 접수 때(`collaborationQueued`)만 `publishStored`하고 결과·최종 회신 경로는 `notice`만 보냈으며 웹은 그 notice를 버림 | Store: 상태·회신 이벤트를 `collaborationOutbox`에 넣고(`src/store.ts:1139`, `:1722-1723`), `onCollaborationEvents` 훅을 트랜잭션 뒤 마이크로태스크에 한 번 부름(`:1150-1166`); `close()`가 큐와 훅을 비움(`:4643`). Hub: 생성자에서 훅 등록(`src/hub.ts:578`), `publishCollaborationEvents()`가 저장 이벤트를 `publishStored`로 내보내고 받는 쪽 대화에는 비저장 상태 프레임을 보냄(`:687`), 접수·결과 확정·회신 wake 지점에서 동기 호출(`:675`, `:727`, `:749`). 웹은 변경 없음(`applyCollaborationEvent`가 이미 상태·회신을 카드에 접음) |
| D3 확인함 카드 머리글에 대화 id | `renderInboxItem`이 `decision.ownerConv`를 그대로 씀(검토 카드는 `conversationTitle`) | `web/app.js:4427` `conversationTitle(decision.ownerConv)` |
| D4 "협업 에이전트 의 의뢰" | main이 보낸 협업은 `originAgentId`가 없어 빈 이름이 들어감 | `web/decisions.js:750` 출처 분기(없음→소유자 문구, 있음→이름 또는 id), 사전 `decisions.tool.source.owner` en/ko (`web/i18n/decisions.js:13`, `:58`) |
| D5 보낸 카드의 받는 쪽이 항상 "다른 에이전트" | 목록 행에 대상 에이전트가 없고 저장 메시지에는 보낸 쪽만 있음 | 목록 행에 `targetAgent` 추가(`src/agent/collaboration.ts:396`); 카드 모델 `targetAgent`(`web/collaboration.js:34`, `:144`, `:148`)와 `cardView`의 받는 쪽(`:181`); `web/collaboration.d.ts` |
| D6 보류 문구가 질문만 가정 | `collab.note.waitingOwner` 한 문구를 질문·권한·검토 보류에 같이 씀 | 문구를 세 경우에 맞게 바꿈(`web/i18n/agents.js:81`, `:200`): ko "에이전트가 확인함에서 내 답을 기다립니다. 질문이나 허가 요청에 답하면 요청이 이어집니다." |
| D7 원시 도구 이름 `zgw_agent_result` | 웹 사전에 `zgw_agent_request`만 이름이 있음 | `zgw_agent_result/requests/cancel/files` 이름 en/ko 추가(`web/i18n/decisions.js:18`, `:63`) |
| F1 웹 시드 YAML에 id를 따옴표 없이 씀 | 블록 형식 `- 12345678`은 숫자, `12e45678`은 무한대 float로 읽혀 시드가 죽음 | `seedDefinition()` 헬퍼가 JSON 배열(인용된 flow sequence)로 씀(`test/fixtures/agent-collaboration-web-seed.ts:55-57`) |
| F2 가짜 provider에 부모·루트 id 자리표시자 없음 | reply 턴의 `$requestId`는 자식 id인데 `zgw_agent_result`는 실행 중인(부모) 요청 id를 요구 | `$rootId`(봉투의 rootId), `$parentId`(이 세션이 받은 마지막 request 봉투의 requestId) 추가(`test/fixtures/agent-collaboration-gaps-model.ts:77-84`) |

받는 쪽 대화의 상태 프레임은 저장하지 않습니다(그쪽 상태는 설계대로 목록 API가 담당하고, 새로고침은 목록으로 그립니다). 결과 회신의 C-4 notice 루프(`finalizeCollaboration`)와 접수 경로의 커서 스캔은 그대로이며, 드레인은 저장 프레임만 보냅니다.

## 2. 시험

| 시험 | 고치기 전 | 고친 뒤 | 증거 |
| --- | --- | --- | --- |
| `test/unit/agent-collaboration-f3.guards.ts` 12개 (D1 ×6, D3, D4, D5, D6, D7, F1) | base bb492407 내보내기 트리에서 11/12 실패(F1은 수정된 헬퍼를 쓰므로 통과), F1은 헬퍼가 옛 블록 형식일 때 `frontmatter: expected acyclic JSON-compatible YAML`로 실패 | 12/12 통과 | `verify/fail-before-unit.txt`, `verify/f3-unit-before-f1-fix.txt`, `verify/f3-unit-after.txt` |
| `test/unit/agent-tool-web.test.ts` "F3 D3" (FakeNode DOM, 머리글 = 대화 제목) | 수정 전 머리글은 `c1`(원시 id) | 통과 | 같은 파일의 하네스에 `conversationTitle`·`state.conversations` 추가 |
| `test/contract/agent-collaboration-f3.contract.test.ts` 2건 (실제 엔진) | base 트리에서 D1: main 상태 프레임에 `running` 없음으로 실패, 1c: 루트가 `interrupted`로 끝나 120초 대기 실패 | 2/2 통과 (4.1초, 5.8초). D1 프레임: request(12)→running(24)→result_preparing(33)→completed(38)→reply(39), 받는 쪽 live 상태 3개 + 회신(40) | `verify/fail-before-contract.txt`, `verify/f3-contract-own.txt` |
| 뮤테이션 감시 `test/mutation/agent-collaboration-f3.test.ts` (손으로 쓴 회귀 15개, 새 시드 샘플링) | 첫 실행(시드 2865961405) 생존 1(`closed-store-still-reads`): `close()`가 이미 큐를 비워 죽은 코드였음 → 그 줄을 지우고 `close-keeps-outbox` 변이로 바꿈 | 시드 1432370408: 15/15 사살, 생존 0 · 시드 2901249351: 15/15 사살, 생존 0 | `mutation/run0-*.txt`, `mutation/run1-*.txt`, `mutation/run2-*.txt` |
| 감시 비율 | | 감시 guard 7 / 새 사례 15 (guard 12 + D3 DOM 1 + 계약 2) = 47% (기준 20%) | `F3_MUTATION` 행 |
| EQUIVALENT | | 없음 | |

지정 검증: `bun x tsc --noEmit` 종료 0; `bun test test/unit/agent-collaboration- test/unit/agent-web test/unit/hub` 608/608 (31 파일); `bun test test/contract/agent-collaboration-` 39/39 (18 파일, 209초). `verify/`.

## 3. 브라우저 QA (Aside CLI REPL, 데스크톱 1440×900 다크)

- 엔진: 기본 설치 OMO(`omoUnderTest`, pin 일치, `live/checks.json` `omo`). 모델은 스크립트형 가짜 provider만 썼습니다. 격리 임시 홈·자유 포트의 실제 게이트웨이 프로세스(`test/fixtures/inbox-server.ts`).
- 절차: `aside guide repl`을 먼저 읽었고 `aside help`는 쓰지 않았습니다. 단계가 자기 탭을 `openTab`으로 열고 `finally`에서 `closeTab`으로 닫았습니다. 뷰포트·색상 모드는 탭 단위이고, 실행 전후 새 탭 측정이 같았습니다(`QA_VIEWPORT_RESET pass=true`, 1440×900).
- 장면: 작성기에 `Q1F3LIVE` 입력 → 카드 1장 `대기 중`(`live/F3fix-D1-desktop-dark-main-live-started.png`) → 페이지의 목록 경로(`GET /api/agent-collaboration/requests`)를 차단 → 같은 탭에서 카드가 `완료`로 바뀌고 결과 본문 "요약: 세 문장 요약을 마쳤습니다."가 표시됨(`live/F3fix-D1-desktop-dark-main-live-completed.png`). 네비게이션 항목 1개(`navigate`), 차단 뒤 목록 재요청 0건, 카드 1장, 취소 버튼 사라짐. 받는 쪽 표기 "받는 쪽 요약가"(D5). `live/checks.json`, `live/run.txt`.
- 정리: 게이트웨이 정지 성공, 임시 루트는 inbox-server가 스스로 제거(`live/cleanup.json`).

## 4. 남긴 것·참고

- D2는 미수정(사용자 결정 대기). D7은 웹 표시 이름만 고쳤고, 카드의 동작 "이 호출 그대로 실행"은 D2의 결과라 그대로입니다.
- 다른 레인 증거 `…/takeover-56c69b17/gaps/read/f3-receipts.jsonl`은 계약 시험이 다시 썼기에 HEAD 내용으로 복원했습니다.
- GUESS: 실제 모델도 reply 턴 봉투의 `requestId`(자식 id)를 `zgw_agent_result`에 넣으면 `binding_conflict`가 납니다. 봉투에 실행 중인 요청 id를 함께 주면 모델이 덜 헷갈릴 것입니다(이번 범위 밖, 패치 예정 노트 기록은 메인 몫).
