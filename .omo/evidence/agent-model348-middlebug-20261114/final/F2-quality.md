# F2 코드 품질 검토 (work 2db2011d command28)

- 판정: **APPROVE**
- 검토자: 읽기 전용 검토 세션. 실제 환경값 PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-5 (eval로 확인).
- 계획 기준: `.omo/plans/agent-model348-middlebug-20261114.md` 281–283행 F2.
- 검토 대상
  - A: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-a-int`, 브랜치 `test/agent-model348-a-int`, diff `88268720..df106cdc`. 제품 코드: `src/hub.ts`, `src/main.ts`, `src/store.ts`, `web/app.js`, `web/agents.js`, `web/agents.d.ts`, `web/i18n/*.js`, `web/index.html`, `web/style.css`. 시험: `test/contract/agent-session.contract.test.ts`, `test/fixtures/agent-session.ts`, `test/unit/agent-model-web.*`, `test/unit/agent-session.guards.ts`, `test/unit/agent-web.*`, `test/mutation/agent-*.test.ts`, `test/unit/settings-i18n-web.test.ts`.
  - `src/agent/*`는 이 diff에서 바뀌지 않았습니다(`git diff --name-only 88268720..df106cdc -- src/agent` 결과 없음). 지시문에 적힌 경로 중 실제 변경이 없는 항목입니다.
  - B: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-b-int`, 브랜치 `test/slash-ime298-b-int`, diff `88268720..8092dd47`. 제품 코드: `web/slash.js`, `web/app.js`. 시험: `test/unit/slash-ime.*`, `test/mutation/slash-ime.test.ts`.
- 줄 번호는 각 최종 SHA(`df106cdc`, `8092dd47`)의 파일 기준입니다.

## 진단

- 기존 증거: A `models/task5-int-gate.json:48` `"tsc": "pass"`는 어느 트리에서 실행했는지 연결되지 않았습니다. B `slash/task8-int-gate.json:53` `"tsc": "no error"`는 `0c34eae6` 기준이고, 그 뒤 dev 머지로 `src/hub.ts`, `web/app.js` 등 16개 파일이 바뀌었습니다. 그래서 최종 SHA에 대한 증거가 없다고 보고 직접 실행했습니다.
- 실행: 두 작업트리에서 `bunx tsc --noEmit`, 2026-11-19. 결과: A exit=0, 출력 없음. B exit=0, 출력 없음. (확인)
  - 첫 실행에서 제가 쓴 셸 인용이 틀려 종료 코드가 기록되지 않았습니다. 같은 명령을 한 번 더 실행해 종료 코드를 받았습니다. 소스 입력은 두 번 모두 같았습니다(작업트리 `src web test`에 커밋 안 된 변경 없음).

## 점검 항목별 결과

1. **적용 스냅샷 재사용** (확인, 통과)
   - 열린 세션의 출처는 새로 만든 파일이면 현재 정의에서, 다시 열거나 붙은 파일이면 그 open이 이미 만든 `agent.applied` 스냅샷(`snapshot ?? previous`)에서 정합니다(`src/hub.ts:3967`–3970, `recordedOrigin` `src/hub.ts:539`).
   - 아직 열리지 않은 대화는 마지막 회전 이후 마지막 `agent.applied` 이벤트를 다시 읽습니다(`persistedOrigin` `src/hub.ts:1389`). 세션의 현재 모델이 같은지로 추정하지 않습니다(`ConvRuntime.modelOrigin` 주석, `src/hub.ts` 382–383행 부근).
2. **레지스트리·정의 불변** (확인, 통과)
   - `src/agent/*` 변경이 없습니다. `definitionModel`(`src/hub.ts:1363`)은 merge 결과를 읽기만 합니다.
   - 웹에서는 `FIELD_PRESENTATION`(frozen) 안의 표시 정보만 바꿨습니다(`web/agents.js:70`의 `widget: "model-select"`, 하위 두 줄 `hidden`). 레지스트리 행과 저장 소스의 `model.provider`·`model.modelId`는 그대로입니다.
3. **편집기 모델 쌍의 원자적 상태** (확인, 통과)
   - 선택값은 목록의 정확한 option 하나로만 쌍이 됩니다(`modelSelectValue` `web/agents.js:770`). 키가 겹치거나 목록에 없으면 거절합니다.
   - `widgetValue`(`web/agents.js:691`)는 완전한 `{provider, modelId}`이거나 `undefined`만 씁니다. 반쪽 쌍은 쓰지 않습니다. 반쪽 쌍 검증은 사용자가 그 필드를 건드렸을 때만 합니다(`web/agents.js:859`). 그래서 옛 파일의 반쪽 쌍이 다른 편집 때 그대로 보존됩니다.
   - 표시값은 keys 병합으로 만듭니다(`web/agents.js:589`).
4. **늦은 응답의 대화·세대 검사** (확인, 통과)
   - 서버: `models()`는 응답 뒤 `generation`, `rt.sessionId`, `session.rotated` seq를 다시 비교하고, 다르면 `stale_model_state`를 냅니다(`src/hub.ts:1244`). open 경합은 `modelRevision`(`src/hub.ts:1211`, 3891)으로 한 번만 보정합니다.
   - 웹 머리줄: 모든 응답이 `load !== modelLoad || conv !== state.current`로 걸러집니다(`web/app.js:2181`, 2195, 2224, 2229). 응답의 `conv`가 다르면 `model_scope_mismatch`로 처리합니다. `stale_model_state`는 타이머 없이 한 번만 다시 읽습니다.
   - 편집기 모델 목록: `agentView.load`로 늦은 성공·실패를 버립니다(`web/app.js:6370`).
5. **IME 신호 경계, 타이머 없음** (확인, 통과)
   - `slashComposition`(`web/slash.js:71`)의 플래그는 compositionend에서만 올라갑니다. 내리는 경우는 다음 비조합 keydown(`consumes`, 84행), 글자가 아닌 keyup(77행), 입력란 클릭·blur(release), 새 composition입니다.
   - app 연결: `web/app.js:2771`, 2775(isComposing/229 조기 반환 뒤, 문서 선택기 다음, `slashMenuKey` 앞), 2798, 2812–2816.
   - 추가된 줄에 `setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`가 없습니다(A·B 소스 diff grep 결과 0건).
6. **필요 없는 추상화·폴백·타이머·유료 호출·무관한 수정** (통과, 아래 참고 사항 있음)
   - 새 타이머 없음. 유료·구독 모델 호출 없음. 모든 RPC는 기존 omo 명령(`get_state`, `get_available_models`, `extension_request zgw.set_model`)입니다. 시험 엔진은 `test/fixtures/agent-session.ts`의 wire 대역이고 provider를 부르지 않습니다.
   - `parseModelSetting`은 기존 `savedModel` 본문을 옮긴 것이고, 두 곳에서 씁니다. `Store.deleteSetting`(`src/store.ts`)은 4줄짜리 필요한 기본 동작입니다.
   - 폴백은 모두 계획·명령에 근거가 있습니다. N2 읽기 실패 시 살아 있는 출처 사용(`src/hub.ts:1223`), F1 전역 모델이 없을 때 main 현재 모델 사용(`globalModel` `src/hub.ts:1416`), I6 404는 잠금+확인 불가 표시. 실패를 성공으로 바꾸지는 않습니다.
   - 시험 파일의 수정 줄은 이 기능의 결과(모델 하위 두 행 숨김, `rerenderLanguage` 조건)에 맞춘 것입니다. `agent-web.guards.ts`의 `saver.settle`은 반환값까지 검사하도록 오히려 강화됐습니다.
7. **시험이 실제 app 연결을 실행하는지** (확인, 통과)
   - 머리줄: `wire()`가 `web/app.js`에서 모델 블록 원문과 실제 `selectConversation`·`onServerEvent`·`setOmo`·`rerenderLanguage`를 잘라 가짜 DOM 위에서 실행합니다(`test/unit/agent-model-web.guards.ts`, "Run the actual model block"). 별도 재구현이 아닙니다.
   - 편집기: `app.js`의 `renderEditorRow`를 가짜 DOM에서 실행합니다(`test/unit/agent-web.test.ts` improvement 348 절).
   - IME: 실제 slash 메뉴 연결과 실제 host-file composer를 함께 실행합니다(`test/unit/slash-ime.guards.ts`, "The real slash-menu wiring of app.js").
   - 서버 격리: 한 세션 모형이 아니라 대화마다 다른 `rpc-<conv>` 세션을 둡니다. main, 상속, 지정, 같은 값, 해제, 공통 기본값 세션의 `zgw.set_model` 수신자와 이후 상태를 같이 확인합니다(`agent-session.contract.test.ts` A01–A05, C21-q2, C27).
   - 뮤테이션 영역은 `web/app.js`의 실제 앵커(`MUTATION_REGIONS`, `COMMAND21_REGIONS`)와 `web/slash.js`·`web/app.js` 연결 줄을 대상으로 합니다.
8. **약화한 시험** (확인, 없음)
   - `.skip`, `.todo`, `.only`, `skipIf` 추가 0건. B 시험 diff에 삭제 줄 0건.
   - A의 삭제·수정 줄은 위 7번처럼 기능 결과에 맞춘 기대값 변경, 그리고 정리 방식 변경(`rmSync` 대신 `renameSync`)입니다. 판정 조건을 느슨하게 한 줄은 없습니다.

## 참고 사항 (반려 사유 아님)

- R1. 에이전트 대화에서 `turn.completed`마다 `loadModels()`를 부릅니다(`web/app.js:1709`). 비-main 읽기는 안에서 `this.models()`(main)도 부르므로(`src/hub.ts:1214` 이후) 턴마다 `get_available_models`와 `get_state`를 두세 번 더 호출합니다. 유료 호출은 아니고 로컬 RPC 부하만 늘어납니다. (확인: 코드 경로. 성능 영향은 측정하지 않았습니다.)
- R2. 비-main 대화의 모델 읽기가 main 목록을 얻으려고 `ensureSession(main)`으로 main 세션을 열 수 있습니다. 기존 main GET과 같은 동작이고 새 문제는 아닙니다. (추정: 운영에서는 main이 보통 이미 열려 있습니다.)
- R3. 계약 시험 정리가 임시 홈을 `tmpdir()/retired-*`로 옮깁니다(`agent-session.contract.test.ts` fixture finally). 영구 삭제 금지 규칙은 지키지만 macOS 휴지통이 아니라 TMPDIR에 쌓입니다. 시험 위생 후속 과제입니다.
- R4. `setModel`은 열린 세션의 정의에 새로 지정이 생기면 출처만 `dedicated`로 바꾸고 모델은 바꾸지 않습니다(N4, `src/hub.ts:1283` 이후). 지정 모델은 다음 세션부터 적용되고, 그동안 머리줄이 실제 모델과의 차이를 표시합니다. 계획대로이며 결함이 아닙니다.

## 결론

F2 점검 항목 8개를 모두 통과했습니다. 최종 SHA 두 트리 모두 `bunx tsc --noEmit` exit 0입니다. 반려할 결함은 없습니다. 참고 사항 R1–R3은 후속 판단용이며, 이 검토는 코드·커밋·dev를 바꾸지 않았습니다.
