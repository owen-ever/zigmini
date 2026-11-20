# F4 이상 상태 충실도 검토 (work 2db2011d command28)

## 판정

**APPROVE** (IS-1~IS-4 완료 판정, IS-5는 에이전트가 검증할 수 있는 범위만 완료)

- 버그 298의 실제 기기 확인(맥 Safari·Chrome 한글 IME, 폰 가상 키보드)은 아직 하지 않았습니다. 이것은 운영자의 사용자 수락 단계이고, 이 판정과 별개입니다. 298은 그 결과를 받기 전까지 완료가 아닙니다(`slash/task8-int-gate.json:90`, 계획 `## command24 decision`).
- 이 판정은 dev 머지, 게이트웨이 배포, OMO 교체, 앱 설치의 허가가 아닙니다.

## 검토 조건

- 검토자 실행 환경: `PI_PROVIDER=anthropic-subscription`, `PI_MODEL=claude-opus-5-5` (실제 프로세스 환경을 eval로 확인).
- 방식: 읽기 전용. 코드와 증거 파일만 읽었습니다. 통과한 검사는 다시 돌리지 않았습니다.
- 대상:
  - A: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-a-int`, 브랜치 `test/agent-model348-a-int`, HEAD `df106cdc` (부모 `6e30fae2` + origin/dev `88268720`).
  - B: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-b-int`, 브랜치 `test/slash-ime298-b-int`, HEAD `8092dd47` (수정 기준 `0c34eae6`, 머지 `1667c828`).
- 기준: 계획 `~/Developer/zigmini-gateway/.omo/plans/agent-model348-middlebug-20261114.md`의 IS-1~IS-5(33-37행)와 Success criteria(300-308행), F4 실패 조건(288행).
- 계획 문구보다 우선하는 운영자 결정:
  - q1~q4: 계획 `## 2026-11-19 command21 decisions`(312-323행), `models/command21-tdd.json:15-18`.
  - N5(command27 옵션 가): 대화별 선택, 전역 모델 따르기, 대화 삭제 시 선택 설정 삭제. Android에는 에이전트 화면이 없으므로 변경 없음. `models/command21-fix2-tdd.json:13-14`.
  - 298: "실제 기기에서 확인하겠음." 계획 325-330행.

아래 상대 경로는 별도 표시가 없으면 A의 `.omo/evidence/agent-model348-middlebug-20261114/` 아래이고, `slash/`로 시작하면 B의 같은 폴더 아래입니다.

## F4 실패 조건 점검

| 조건 | 결과 | 근거 |
| --- | --- | --- |
| 지정 표시는 있는데 잠금이 없음 | 해당 없음 | `web/app.js` renderModels: 표시 `modelDesignated.hidden = !designated`(2114행 부근), 잠금 `modelSelect.disabled = !changeable \|\| ...`(2177행 부근). `designated`는 `source === "dedicated"`일 때만 값이 있고, 그때 `changeable`은 거짓입니다. 그래서 표시와 잠금이 같은 조건에서 함께 켜집니다. 변경 처리기도 다시 막습니다(`web/app.js:2206-2209`). 서버도 409 `model_designated`로 거절합니다(`src/hub.ts` requireUndesignatedAgent, `src/main.ts:1073`). 실제 화면: `models/task5-int-ui/report.json:169` "designated agent header: locked, shows its model and (designated model)", 8개 조합 모두 `disabled: true`, `designatedShown: true`. |
| 잠금은 있는데 지정 표시가 없음 | 해당 없음 (unknown은 의도된 별도 상태) | 잠금만 있는 경우는 `source:"unknown"`뿐입니다. 이때 선택창은 "확인 불가"를 보여 주고 지정모델이라고 표시하지 않습니다. 고정 계약 8과 같습니다. 근거 `test/unit/agent-model-web.test.ts:157` (C21-I6). |
| 전역 변경이 전용 세션을 건드림 | 해당 없음 | `src/hub.ts:1293-1301` setModel: main이 아니고 출처가 global이 아니면 건너뜁니다. 열린 뒤 새로 지정된 세션도 출처를 dedicated로 바꾸고 건너뜁니다(N4). 시험: `test/contract/agent-session.contract.test.ts:52` (A01/A02/A03/A05: 자체·같은 값·해제 뒤·공통 지정 세션을 실제 하네스로 확인), `test/unit/agent-session.guards.ts:525`. q2의 대화별 선택(`conversation` 출처)도 전역 변경에서 빠집니다. 같은 조건이 `rt.modelOrigin.source !== "global"`입니다. |
| 일반 슬래시·파일 선택기 회귀 | 없음 | B는 `web/app.js`의 입력 연결부(2769-2816행)와 `web/slash.js`만 바꿨습니다. 파일 선택기 `documents.key(ev)`가 슬래시 보호보다 먼저 실행되는 순서를 그대로 유지합니다. 시험: `test/unit/slash-ime.guards.ts:258` (B04 일반 전송·붙여 넣은 슬래시·Tab·포인터·화살표·Escape), `:375` (B06 파일 선택기 소유·recall). 실제 화면: `slash/task-6-happy.json:35` 이후(click pick 1, recall send 1, attachment 회귀 없음). |
| 기존 앱 main 회귀 | 없음 | 무쿼리 main GET/PUT과 `model.changed` data를 수정 전 포착본과 깊게 비교합니다: `test/contract/agent-session.contract.test.ts:31` (A12, `models/main-contract-before.json`). 웹 소비자: `test/unit/agent-model-web.test.ts:167`. 실제 화면의 main 헤더는 기준과 같은 선택지이고 지정 표시와 전역 따르기 항목이 없습니다(`models/task5-int-ui/report.json:141`). Android 파일 변경 0건: `git diff --stat cec84975 6e30fae2 -- android` 출력 없음. |

## IS별 1:1 대조

### IS-1 편집기 모델 목록 선택과 제공자 자동 저장 - 충족

- 구현: `web/agents.js:68-70` `model` 행을 `model-select` 위젯으로 표시합니다. `:691`에서 선택 위젯을 그립니다.
- 시험: `test/unit/agent-web.test.ts:2654` (A06 단일 `#pe-field-model`, 제공자 그룹), `:2704` (A07 목록 실패·빈 목록·로딩에서 저장값 보존), `:2741` (A07 늦은 응답이 다른 편집기를 바꾸지 않음). `test/unit/agent-web.guards.ts:992,1031,1083` (반쪽 쌍 보존).
- 실제 화면: `models/task5-int-ui/report.json:225` 제공자 글 입력 0개, 선택 뒤 `fake/fake-1` 쌍 유지. 8개 조합(1280×900, 390×844 / en, ko / 밝음, 어두움).
- 문서: `models/task-4-doc-review.md`, `docs/manual.md:385`, `docs/manual.ko.md:385`.

### IS-2 `(지정모델)` 표시와 변경 불가, 실제 상태와 정의 구분 - 충족

- q4: 공통 기본값의 모델도 지정모델로 잠급니다. `docs/manual.md:386`, contract A01의 공통 지정 사례.
- 표시와 잠금이 같은 조건이라는 점은 위 표와 같습니다.
- 실제 상태 구분: 지정값과 실제 current가 다르거나 세션 시작 전이면 별도 안내를 보여 줍니다(`web/app.js` renderModels notices). 시험 `test/unit/agent-model-web.test.ts:9,25` (A08).
- 실제 화면: `models/task5-int-ui/report.json:169`, 안내 "Session not started" 표시.

### IS-3 전역 변경은 main과 전역 상속 세션에만, 전용 세션은 보호 - 충족

- 구현과 시험은 위 표의 세 번째 행과 같습니다.
- q1·q2: 지정이 없는 에이전트 대화의 상단 변경은 그 대화에만 적용합니다. `src/hub.ts:1311-1329` setConversationModel, `src/main.ts:1061-1076`. 시험 `test/contract/agent-session.contract.test.ts:150` (C21-q2: main 계약 불변).
- q3: 적용 기록이 없는 옛 세션이고 정의에 지정이 없으면 전역 상속으로 봅니다. 근거 `models/command21-tdd.json` audit_item_map I2, `test/unit/agent-model-web.test.ts:117`.
- N5: `src/hub.ts:1332-1350` clearConversationModel, `src/main.ts:1078-1091` DELETE(main·무쿼리 거절), 대화 삭제 시 선택 설정 삭제 `src/hub.ts:1455-1458`. 시험 `test/contract/agent-session.contract.test.ts:188` (C27), `test/unit/agent-session.guards.ts:1114,1134,1157,1196,1216`.
- 실제 엔진 계약: fix2·fix3 시점에는 실제 엔진 계약 파일이 연결되지 않았습니다(`models/command21-fix2-tdd.json:26`, `models/command21-fix3-tdd.json:92`). 그 뒤 통합 트리의 `test:all`에서 계약 단계가 끝까지 돌았습니다: 293 pass, 1 skip(기존), 0 fail, `omo_requester_unavailable` 0줄(`models/task5-int-rerun-gate.json:16,25,26`). 그래서 이 빈칸은 메워졌다고 판단합니다.

### IS-4 대화 이동·재연결·늦은 응답·실패에서 새지 않음, 기존 정의·main API·앱 보존 - 충족

- 늦은 응답과 대화 이동: `web/app.js:2181-2190` loadModels 세대·대화 비교, `:2205` 변경 처리기 비교. 시험 `test/unit/agent-model-web.test.ts:36,48,59` (A09), `:106` (A10 재연결), `:70,80` (A11 pending·조회 실패), `:145` (C21-I4 stale 재조회 1회), `test/contract/agent-session.contract.test.ts:105` (A11 HTTP 실패에서 대체값 없음), `:210` (A05 앱 포트에서 scoped API 없음).
- main API·앱: 위 표의 마지막 행과 같습니다. Android 변경이 필요 없는 근거는 `models/command21-fix2-tdd.json:14` (앱의 헤더 선택은 main 전용이고 무쿼리 API만 씀)입니다.
- 통합 gate: A 통합 트리 `test:all` 종료 0, 5617 pass / 0 fail / 1 skip(`models/task5-int-rerun-gate.json:16-18`). 같은 트리의 변이 9묶음 141/141 처치, 생존 0(`models/task5-int-gate.json:141-142`). 독립 검증 `models/task5-int-verify.json`이 숫자와 머지를 확인했습니다.

### IS-5 한글 조합 확정 Enter는 고르지도 보내지도 않음 - 에이전트 검증 범위 충족, 실제 기기 미확인

- 구현: `web/app.js:2769-2816` (B), `web/slash.js` slashComposition.
- 시험: `test/unit/slash-ime.guards.ts:195` (B01 Safari 순서), `:219` (B02 Chrome 229 순서), `:235` (B03), `:258` (B04 회귀), `:315` (B05 해제), `:375` (B06 소유권).
- 실제 화면: Aside(Chromium) 소유 탭에서 DOM 이벤트를 순서대로 재생했습니다. pick 0, send 0, 별도 Enter/Tab pick 1(`slash/task-6-happy.json:35`).
- B 통합 gate: `test:all` 종료 0(unit 5240/0, contract 304 pass 1 skip 0 fail), 변이 12/12, 생존 0(`slash/task8-int-gate.json:52,79,84`).
- **미검증(정직한 표시)**: 이벤트 재생은 실제 Safari나 OS 입력기 시험이 아닙니다(`slash/task-6-happy.json:67`). 맥 Safari·Chrome의 실제 한글 IME와 폰 가상 키보드는 아무 에이전트도 확인하지 않았습니다. 이것은 운영자가 할 298 실제 기기 확인으로 남아 있습니다(`~/Developer/zigmini-gateway/.omo/evidence/agent-model348-middlebug-20261114/execution-2db2011d/bug298-device-check.md`).

## 막지 않는 참고 사항

1. 계획이 이름을 정한 증거 파일 일부가 그 이름으로 없습니다: `models/task-1-happy.json`, `task-1-failure.json`, `task-2-happy.json`, `task-2-failure.json`, `task-3-failure.json`, `task-5-gate.json`, `manifest.md`, A의 `final/interfaces.md`, B의 `slash/task-8-gate.json`. 같은 내용은 `models/task-1-verify.json`, `task-2-verify.json`, `task-3-*`, `task5-int-gate.json`, `slash/task8-int-gate.json`, `slash/interfaces.md`와 command21 증거에 있습니다. 행동 입증에는 영향이 없습니다. 이름 대응은 F1(계획 준수)에서 볼 일입니다.
2. 대화를 삭제할 때 `omo.model.conversation:<id>`는 지우지만 `omo.model.followGlobal:<id>` 표지는 남을 수 있습니다(`src/hub.ts:1455-1458`, 표지 생성 `:1346`). 삭제한 대화는 숨겨져 다시 열리지 않으므로 사용자에게 보이는 영향은 없다고 추정합니다(확인 안 함). N5 결정의 대상은 대화의 선택 설정이며, 그 부분은 충족합니다.
3. A와 B를 합친 트리는 아직 검증하지 않았습니다. 두 브랜치는 각각 dev `88268720`과만 합쳤습니다. `web/app.js` 변경 구간은 겹치지 않습니다(A: 57, 1570-2240, 5559-6374, 7930행 부근 / B: 23, 2769-2816행). 이것은 계획 todo 8과 dev 통합 단계에서 확인할 항목입니다.
4. 같은 에이전트 대화를 연 두 번째 웹 탭은 대화별 변경을 다음 모델 재조회 때 반영합니다. `model.changed` 계약을 바꾸지 않으려고 이벤트를 보내지 않기 때문입니다(`models/command21-tdd.json:285` 이후 remaining_risk). 알려진 한계로 기록돼 있습니다.
5. 웹 색상은 어두운 테마만 있습니다. "밝음" 화면은 `prefers-color-scheme` 에뮬레이션이며 화면은 같습니다(`models/task5-int-gate.json` ui.note).
6. 브라우저 범위: 모델 화면과 슬래시 화면 모두 Aside(Chromium 계열)에서만 실제로 확인했습니다. Safari와 Firefox 화면은 확인하지 않았습니다. Android는 파일 변경이 없어 Android 시험을 돌리지 않았고, 계획(Must NOT have)과 N5 결정이 이를 허용합니다.

## 남은 일 (이 판정 밖)

- 298 실제 기기 확인: 운영자 수락 대기.
- F1~F3 결과, 운영자의 최종 실행 수락, dev 반영 허가는 각각 따로 남아 있습니다.
- 이 파일은 커밋하지 않았습니다.
