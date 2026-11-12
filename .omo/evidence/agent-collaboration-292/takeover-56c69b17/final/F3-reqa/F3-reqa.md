# F3 재검증 (agent-collaboration-292, takeover 56c69b17) - 실제 웹 UI

- 판정: **PASS** (D1, D2, D3, D4, D5, D6, D7, 1c 모두 실제 화면에서 확인). 새 발견 1건(N1, 낮음, D1~D7 범위 밖): 390 폭에서 확인함 질문 카드의 선택지 버튼 높이가 29px입니다.
- 기준: 분리 worktree `~/Developer/zigmini-gateway-wt/f3-reqa-56c69b17`, HEAD `e4ad4730`(exec 트리 `feat/agent-collaboration-292-5b22e7fc`의 HEAD, D1~D7·F1·F2 수정 `2b02897f`·`31cd11f8` 병합본). `node_modules`는 exec 트리의 링크를 다시 링크했습니다. 소스·시험·문서 수정 없음, 커밋 없음(`git status`: 증거 폴더와 node_modules 링크만 untracked).
- 실행일: 2026-11-12 15:08~15:16 KST. 네 번의 격리 실행(`live`, `live-l3`, `q07`, `live-l3b`)이며 각 실행은 자기 임시 홈과 자유 포트의 실제 게이트웨이 프로세스(`test/fixtures/inbox-server.ts`), 실제 브리지, OMO, 저장소의 스크립트형 가짜 provider(`test/fixtures/agent-collaboration-gaps-model.ts`)로 돌았습니다. 운영 홈·8700 포트·`~/.zigmini/data`는 건드리지 않았습니다. 유료·구독 모델 호출 없음.
- 엔진: `live`·`live-l3`·`live-l3b`는 기본 설치 엔진(`omoUnderTest`, omo 5.1.51 / senpi 2026.10.27-1, pin 일치). `q07`은 `test/fixtures/agent-tool-engine.ts buildEngineClone`이 만든 `~/.zigmini/omo/5.1.51-zgw.4`의 APFS 클론(agent-tool-authority 이후 패치 적용, 설치 엔진은 읽기만). 끝난 뒤 클론은 드라이버가 휴지통으로 옮겼습니다(`q07/cleanup.json` `engineClone.exit 0`).
- 브라우저: Aside CLI REPL(순위 1). `aside guide repl`을 먼저 읽었고 `aside help`는 쓰지 않았습니다. 모든 단계가 자기 탭을 `openTab`으로 열고 `finally`에서 `closeTab`으로 닫았습니다(L5는 관찰 탭·조작 탭 두 개, 둘 다 닫음). 뷰포트·색상 모드 오버라이드는 탭 단위로 탭과 함께 끝납니다. 네 실행 모두 처음과 끝에 새 탭을 재어 같았습니다(1440×900, `QA_VIEWPORT_RESET pass=true`). 끝난 뒤 우리 포트(localhost:50481/50681/50771/50861)의 탭은 0개, 사용자 탭 14개는 건드리지 않았습니다.
- 크기·모드: 데스크톱 1440×900, 모바일 390×844, 라이트·다크(`prefers-color-scheme` 에뮬레이션).
- 무거운 명령: 전부 `env -i HOME=$HOME PATH=$PATH USER=$USER LOGNAME=$LOGNAME SHELL=$SHELL TMPDIR=$TMPDIR LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 5400 bun run heavy test -- bun driver/f3-reqa.ts <증거 폴더> <live|q07> [L0,L3]`로 돌렸습니다(`ZGW_TEST_EVIDENCE_DIR`만 더해 원시 아카이브를 받음).
- D1 "라이브" 확인 방법: 요청을 보낸 main 페이지(같은 탭)에서 카드가 생긴 뒤 페이지의 목록 경로(`GET /api/agent-collaboration/requests`)를 차단하고 카드의 `data-state` 변화를 MutationObserver로 기록했습니다. 그 상태에서 카드가 다음 상태와 결과 본문에 닿으면 저장 프레임만으로 된 것입니다. 모든 라이브 확인에서 `performance.getEntriesByType('navigation')`은 `["navigate"]` 1개(새로고침 없음), 차단된 목록 재요청은 0건이었습니다(페이지가 목록을 다시 부르려 한 적도 없음).

## 1. 항목별 결과

| 항목 | 결과 | 무엇을 봤나 (CONFIRMED) | 증거 |
| --- | --- | --- | --- |
| D1 요청을 보낸 페이지가 카드를 실시간으로 갱신 (running → completed) | PASS | L1(데스크톱 다크): `Q1F3TASK` 입력 → 카드 1장 → 같은 탭에서 `queued → running → result_preparing → completed`, 결과 본문 "요약: 세 문장 요약을 outputs/answer.txt에 남겼습니다.", 봉인 파일 1개(sha256 = 쓴 bytes), 취소 버튼 사라짐, 카드 1장. L2(데스크톱 라이트, 1c): `queued → running → waiting_peer → running → result_preparing → completed`. Q7(모바일 다크, 294 엔진): 허용 뒤 `waiting_owner → running → result_preparing → completed` | `live/L1-desktop-dark-main-live-completed.png`, `live/L2-desktop-light-main-root-completed-live.png`, `q07/Q7-mobile-dark-main-completed-live.png`; `live/checks.json` `L1-live-desktop-dark`·`L2-live-desktop-light`, `q07/checks.json` `Q7-allow-live-mobile-dark` |
| D1 waiting for owner | PASS | L3(데스크톱 다크): `queued → running → waiting_owner`를 같은 탭에서 받음. Q7(데스크톱 다크): 같은 전이. 받은 뒤 확인함에서 답하면(L3, 모바일 다크) 같은 탭에서 `waiting_owner → running → result_preparing → completed`, 결과 본문 + `detail.txt`(sha256 = 고른 선택지 bytes) | `live-l3b/L3-desktop-dark-main-waiting-owner.png`, `live-l3b/L3-mobile-dark-main-waiting-owner.png`, `live-l3b/L3-mobile-dark-main-answered-live.png`, `q07/Q7-desktop-dark-main-waiting-owner.png`; `live-l3b/checks.json` `L3-hold-desktop-dark`·`L3-answer-live-mobile-dark` |
| D1 cancelled | PASS | L5(데스크톱 라이트, 자기 탭 2개): 관찰 탭은 main(목록 차단), 조작 탭은 장기작업자 대화에서 정지 버튼 클릭 → 관찰 탭의 카드가 `running → cancel_requested → cancelled`, 결과 없음, 취소 버튼 없음, 카드 1장, 목록 일치. 조작 탭을 새로고침하면 받은 카드도 `취소됨`, 정지 버튼 없음 | `live/L5-desktop-light-main-running.png`, `live/L5-desktop-light-agent-running.png`, `live/L5-desktop-light-main-cancelled-live.png`, `live/L5-desktop-light-agent-stopped.png`; `live/checks.json` `L5-stop-two-tabs-desktop-light` |
| D1 interrupted | PASS | L6(모바일 라이트): 재시작자 실행 중(provider park) → 열린 페이지 아래에서 게이트웨이 재시작(130ms) → 연결 `[true,false,true]`로 복구, 카드 1장 → 목록 차단 → park 해제 → 같은 탭에서 `running → interrupted`, 결과 없음, 목록 일치, 새로고침 뒤 같은 상태 1장 | `live/L6-mobile-light-main-after-restart.png`, `live/L6-mobile-light-main-interrupted-live.png`, `live/L6-mobile-light-main-reloaded.png`; `live/checks.json` `L6-restart-live-mobile-light` |
| D2 294 패치 엔진: 관리 대상 에이전트의 `zgw_agent_result`에 도구 카드 없음, 요청은 한 번 완료 | PASS | `Q7F3OTHER` → 기록자(관리 대상, 무허가)가 `zgw_agent_result`로 바로 회신 → main 카드 `완료` 1장, 결과 본문 1개, 확인함에 도구 카드 0장. 가짜 provider 관측: `permission_pending`은 브라우저작업자(H)의 `zgw_aside` 1건뿐, 기록자(C) 0건 | `q07/Q7-other-desktop-dark-main-completed.png`, `q07/Q7-other-desktop-dark-inbox-no-tool-card.png`; `q07/checks.json` `Q7-other-assert-no-card`, `permissionPending` |
| D2 비협업 도구는 여전히 도구 카드 | PASS | `Q7F3PERM` → 브라우저작업자의 `zgw_aside open_owned` → 확인함에 `도구 사용 허가` 카드 1장(허용·불허 활성), main 카드 `내 답 대기` | `q07/Q7-desktop-dark-inbox-tool-card.png`, `q07/Q7-mobile-light-inbox-tool-card.png` |
| Q-07 권한 보류 끝까지 (허용 → 이어감 → 완료) | PASS | 모바일 다크에서 `이 범위 허용` 1회 → 답 1건 수락(200) → 카드 보류 해제 → 브라우저작업자가 이어서 `zgw_agent_result`를 보냄(두 번째 카드 없음) → 같은 탭에서 main 카드 `완료`, 결과 "권한 결과를 받고 마무리했습니다.", 확인함에 보류 중 도구 카드 0장. 그동안 기록자 요청은 그대로 `완료` | `q07/Q7-mobile-dark-inbox-before-allow.png`, `q07/Q7-mobile-dark-inbox-after-allow.png`, `q07/Q7-mobile-dark-main-completed-live.png`, `q07/Q7-mobile-dark-inbox-after-complete.png`, `q07/Q7-desktop-light-main.png` |
| D3 확인함 카드 머리글에 대화/에이전트 이름 | PASS | 질문 카드 머리글 `질문자`(데스크톱 다크, 모바일 다크), 도구 카드 머리글 `브라우저작업자`(데스크톱 다크, 모바일 라이트, 모바일 다크). 대화 id는 어디에도 없음 | `live-l3b/L3-desktop-dark-inbox-question.png`, `live-l3b/L3-mobile-dark-inbox-question.png`, `q07/Q7-desktop-dark-inbox-tool-card.png`, `q07/Q7-mobile-light-inbox-tool-card.png` |
| D4 출처 표기 | PASS | 도구 카드 `요청 경로` 행 = "내가 보낸 협업 요청의 의뢰"(세 크기·모드 모두) | 위 Q7 확인함 스크린샷; `q07/checks.json` `Q7 tool item` `rows` |
| D5 보낸 카드의 받는 쪽 이름 | PASS | main의 보낸 카드 전부 `보낸 쪽 Zig → 받는 쪽 <에이전트 이름>`(요약가·분석가·질문자·기록자·장기작업자·재시작자·브라우저작업자), 분석가의 보낸 질문 카드 `보낸 쪽 분석가 → 받는 쪽 검토자`. "다른 에이전트" 표기 없음. 4가지 크기·모드 | `live/L1-*-main*.png`, `live/L2-desktop-light-agent-a.png`, `live/ALL-{desktop,mobile}-{dark,light}-main.png` |
| D6 보류 문구 | PASS | 질문 보류(L3)와 도구 권한 보류(Q7) 모두 카드 메모 "에이전트가 확인함에서 내 답을 기다립니다. 질문이나 허가 요청에 답하면 요청이 이어집니다."(정확히 일치), 데스크톱·모바일 | `live-l3b/L3-desktop-dark-main-waiting-owner.png`, `live-l3b/L3-mobile-dark-main-waiting-owner.png`, `q07/Q7-desktop-dark-main-waiting-owner.png`, `q07/Q7-mobile-light-main-waiting-owner.png` |
| D7 친숙한 도구 이름 | PASS | 도구 카드 `도구` 행 = "Aside - 작업 탭 열기", `동작` = "자기 작업용 새 탭 열기". 네 실행의 어떤 확인함 카드에도 원시 `zgw_` 이름 없음(DOM 텍스트 검사). 협업 도구 표시 이름은 사전에 있고(`web/i18n/decisions.js:17-18` en, `:62-63` ko), D2 수정으로 협업 도구 카드 자체가 더는 생기지 않아 화면에 뜰 일이 없습니다 | `q07/Q7-desktop-dark-inbox-tool-card.png`; `q07/checks.json` `rawToolNames` |
| 1c A가 B의 회신을 받은 뒤 main의 요청을 완료, main이 결과 하나 | PASS (이번에 구동) | `Q2F3CHAIN` → main→분석가(task) → 분석가→검토자(question) → 검토자가 `outputs/criteria.txt` 봉인 후 result → 분석가 reply 턴이 `zgw_agent_files read`로 읽고 `zgw_agent_result(requestId: $parentId)`로 main의 루트를 완료 → main 카드 `완료` 1장, 결과 "검토자의 기준을 반영해 분석을 마쳤습니다." 1개(같은 탭, 라이브). 분석가 대화: 받은 루트 `완료·회신 보냄` + 보낸 질문 `완료`(봉인 파일 1개, sha256 = 검토자가 쓴 bytes, 받는 쪽 검토자). 검토자 대화: 받은 질문 1장만. main 새로고침 뒤 루트 1장·결과 1개 | `live/L2-desktop-light-main-root-completed-live.png`, `live/L2-desktop-light-agent-a.png`, `live/L2-desktop-light-agent-b.png`, `live/L2-desktop-light-main-reloaded.png`; `live/checks.json` `L2-live-desktop-light`·`L2-assert-three-level`, `model.observations` |

보조: `live/L1-desktop-dark-agent.png`(요약가 대화의 받은 카드, 완료·회신 보냄), `live/L1-{desktop-light,mobile-dark,mobile-light}-main.png`, `live-l3b/L3-{mobile-light,desktop-light}-main.png`, `live-l3b/L3-mobile-dark-inbox-answered.png`, `live-l3b/ALL-*.png`.

## 2. 실행 목록

| 실행 | 명령·범위 | 결과 | 폴더 |
| --- | --- | --- | --- |
| live | `driver/f3-reqa.ts <폴더> live` (L0 워밍업, L1, L2, L3, L5, L6, ALL 뷰 4종) | 22단계 중 21 통과. L3-hold만 실패: 제 드라이버가 목록 경로를 막아 둔 채 두 번째 토큰(`Q3F3OTHER`)을 보내 새 카드의 종류 표기(`collab-kind`, 목록에서 옴)를 기다리다 시간 초과. 제품 결함 아님(시험 순서). 보류 상태 자체(`waiting_owner` 라이브, D6)는 이 실행에서도 통과 | `live/`, `live.log`, `live/raw/`(게이트웨이 로그·RPC 와이어·세션 로그) |
| live-l3 | 같은 드라이버에 "새 카드가 만들어지는 동안만 차단 해제"를 넣고 `live L0,L3` | 12단계 중 11 통과. L3-answer(모바일 다크)의 D1·D3·답변 확인은 통과, 실패는 N1(버튼 높이)이 D3 확인과 한 묶음이었기 때문 | `live-l3/`, `live-l3.log` |
| q07 | `driver/f3-reqa.ts <폴더> q07` (엔진 클론) | 9단계 전부 통과, `F3_LIVE_RESULT pass=true`, `F3_REQA_D2 clean=true` | `q07/`, `q07.log`, `q07/raw/` |
| live-l3b | N1을 별도 확인으로 분리하고 모바일 장면에서 대상 카드를 화면 가운데로 스크롤한 뒤 `live L0,L3` | 12단계 중 11 통과. 실패한 확인은 N1 하나뿐(아래). D1·D3·D6 전부 통과 | `live-l3b/`, `live-l3b.log`, `live-l3b/raw/` |

각 실행의 `checks.json`에 단계별 확인(이름·pass·detail: 상태 전이 순서, 내비게이션 수, 차단된 목록 요청 수, 카드 사실, 목록 행), 가짜 모델 관측, 끝난 뒤 목록이 있습니다. 상위 `checks.json`은 항목별 판정과 증거 포인터, 네 실행 요약입니다.

## 3. 새 발견과 관찰

### N1 [product][defect][낮음] 확인함 질문 카드의 선택지 버튼이 390 폭에서 29px — CONFIRMED
- 관찰: `live-l3b/L3-mobile-dark-inbox-question.png`, `live-l3b/checks.json` `L3-answer-live-mobile-dark` N1 확인 `options[].height = 29`. 같은 폭에서 도구 카드의 허용·불허 버튼은 44px(`q07/checks.json` `Q7-view-mobile-light-pending`).
- 원인(소스): `web/style.css:212-215`와 `:441`의 `.approval-options .btn`에는 모바일 최소 높이가 없고, `:1058`은 `.inbox-tool-choices .btn`에만 `min-height: 44px`를 줍니다.
- 영향: 폰에서 질문 선택지를 누르기 어렵습니다(터치 기준 44px 미달). F3 수정 범위 밖이며 이번 수정으로 생긴 것이 아닙니다(기존 CSS). 패치 예정 노트 기록은 메인 몫입니다.

### O1 [observation][범위 밖] 에이전트 대화에 "알림: 에이전트 요청이 제한되었습니다: knowledge_listing_failed"
- 관찰: `live/L2-desktop-light-agent-a.png`(분석가 대화 두 줄), `live/raw/zgw-contract-YDgsbp/sessions/*.jsonl`의 `zgw.agent_warning` 이벤트(분석가·검토자·질문자).
- 위치(CONFIRMED): `host/omo-bridge/agent-control.ts:122`(`lstatSync(top).isDirectory()` 실패 시 `knowledge_listing_failed`)와 `:553`(`filesBlock` 실패 시 `warn("knowledge_listing_failed")`).
- 원인(GUESS): API로 만든 픽스처 에이전트에 knowledge 폴더가 없어 브리지가 목록을 못 읽고 경고를 냅니다. 협업 동작에는 영향이 없었습니다(모든 단계 통과). 실제 에이전트에서도 뜨는지는 이번 범위 밖입니다.

### O2 [design note] 받는 쪽(에이전트) 대화의 카드는 라이브 프레임을 받지 않음
- L5 조작 탭의 받은 카드는 정지 직후 새로고침 없이는 `running`으로 남았고(`live/checks.json` `L5 actor tab ... (recorded, not asserted)`), 새로고침 뒤 `취소됨`이었습니다. F3fix 보고서가 적은 설계("받는 쪽 대화의 상태 프레임은 저장하지 않음, 목록이 담당")와 같습니다. D1의 대상은 요청을 보낸 페이지이므로 판정에 넣지 않았습니다.

### 구동 메모
- 엔진이 이미 따뜻해(앞선 레인의 실행) 첫 세션 생성 지연이 없었습니다(`L0-wait-1` 1.8초). 모든 단계가 2~5초였습니다.
- L3의 독립 요청(`Q3F3OTHER`)은 카드가 그려진 시점에 이미 `completed`였습니다(관측 `firstState: completed`). 그 카드의 "라이브" 전이는 따로 주장하지 않으며, completed 전이는 L1·L2·Q7이 증명합니다.

## 4. 드라이버 (`driver/f3-reqa.ts`, 증거 전용)

이전 F3 드라이버 `f3-live.ts`를 복사해 다음을 더했습니다. 저장소 소스·시험·문서는 손대지 않았습니다.
- 헬퍼에 페이지 인자(두 탭 단계용), 목록 경로 차단/해제, 카드 `data-state` 감시(`watchStates`/`statesOf`), 내비게이션·차단 수 기록(`liveFacts`/`liveOk`), 원시 `zgw_` 이름 검사, 카드 스크롤.
- 단계: `d1Live`(L1·L2), `agentSide`, `l2Agents`(1c, `$parentId`), `l3Hold`·`l3AnswerLive`(D1 waiting_owner, D3, D6, N1), `l5StopTwoTabs`(관찰 탭 + 조작 탭), `l6RestartLive`, `q7OtherAssert`(D2), `q7Live`·`q7ViewPending`·`q7AllowLive`(D1·D2·D3·D4·D6·D7).
- 스크립트: `main:Q0F3WARM`(워밍업), `A:reply`가 `zgw_agent_files read` 뒤 `zgw_agent_result(requestId: $parentId)`로 루트를 완료(1c), q07의 `C:permission` 제거(카드가 생기면 그대로 드러나게).
- 보고: `checks.json`에 `permissionPending`(가짜 모델 관측에서 `permission_pending` 결과를 받은 actor/phase/ordinal)과 `d2Clean`.

## 5. ~/.zigmini 전후, 정리, 영수증

- `~/.zigmini`(data/ 제외, data/는 열지 않음): 전 59844 파일, 후 59844 파일, 차이 없음(`zigmini-before.txt`, `zigmini-after.txt`, `zigmini-diff.txt` 빈 파일).
- 게이트웨이·브리지·OMO·가짜 모델: 네 실행 모두 드라이버의 `finally`가 멈췄습니다(`*/cleanup.json` `gatewayStopped true`, pid 61645·61722·61977·62321). 임시 루트는 inbox-server가 스스로 지웠고 제 실행의 루트 이름 8개는 TMPDIR에 남아 있지 않습니다. TMPDIR의 다른 `zgw-*` 폴더는 다른 작업의 것이라 손대지 않았습니다. 남은 프로세스 없음(`pgrep`). heavy 슬롯 비어 있음.
- 엔진 클론: `q07`의 `f3-q07-engine-*` 폴더는 드라이버가 `/usr/bin/trash`로 옮겼습니다(exit 0). 제 드라이버 조각 임시 폴더 `/private/tmp/f3-reqa-frags`도 `/usr/bin/trash`로 옮겼습니다.
- 브라우저: 우리 탭 0개 남음, 사용자 탭 미접촉, 기준 탭 크기 전후 동일(네 실행).
- 브라우저 저장 파일: 이번 드라이버는 내려받기를 누르지 않아 `~/Downloads`에 새 파일 없음(`QA_BROWSER_SAVED pass=true`, files 0).
- 디스크: 시작·종료 모두 여유 30GiB. 증거 폴더 30MB.
- 개인정보: 증거의 텍스트 파일에서 홈 절대경로 5368곳을 `~`로 바꾸고 원시 아카이브의 64자 hex(바인딩 비밀값 포함) 1420곳을 `<redacted>`로 가렸습니다. 사용자 이름 잔여 0. 비밀값 없음.
- worktree: 남겨 두었습니다(`~/Developer/zigmini-gateway-wt/f3-reqa-56c69b17`, detached, 커밋 없음).

## 6. 참고 파일

- 상위 집계: `checks.json`(항목별 판정·증거), `cleanup.json`(정리 영수증).
- 실행별: `live/`, `live-l3/`, `q07/`, `live-l3b/` 각각 `checks.json`, `cleanup.json`, 스크린샷, `raw/`(게이트웨이 로그, RPC 와이어, 세션 로그; 홈 경로 `~`, 64자 hex 가림); 로그 `live.log`, `live-l3.log`, `q07.log`, `live-l3b.log`.
- 이전 보고서: `~/Developer/zigmini-gateway-wt/f3-qa-56c69b17/.omo/evidence/agent-collaboration-292/takeover-56c69b17/final/F3/F3.md`(기준 `bb492407`, D1·D2 FAIL), exec 트리 `final/F3.md`(수정 요약).
