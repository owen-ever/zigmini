# 구현 접점표 (현재판, work 2db2011d command28)

- 이 파일은 F1 반려 사유 R1에 대한 현재판입니다. 판정 원문은 같은 폴더의 `F1-compliance.md`에 있습니다.
- 대체 대상: `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-models/.omo/evidence/agent-model348-middlebug-20261114/final/interfaces.md` (2026-11-15, untracked). 옛 파일은 지우거나 고치지 않았습니다. 옛 파일의 "Scoped change rejection … Return 400" 행과 "Implementation SHA … pending" 행은 이 파일로 대체됩니다.
- 증거만 바꿨습니다. 제품 코드와 시험은 바꾸지 않았고, 검사도 다시 돌리지 않았습니다. 모든 줄 번호는 아래 최종 SHA의 실제 트리에서 읽었습니다(확인).

## 고정 값

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 승인 계획 | `~/Developer/zigmini-gateway/.omo/plans/agent-model348-middlebug-20261114.md` | 옛 접점표 Binding 절 |
| 승인 당시 계획 SHA-256 | `fd962c787754f079c74e16957b0598626ec5e8422d3560ab5cc6a956244a4469` | 옛 접점표 Binding 절(확인) |
| 지금 계획 파일 SHA-256 | `33b8e778451765c84188a2b4f335d6dcca3b243082519eb94fbee7956fc0b448` | 2026-11-19 `shasum -a 256`(확인). 체크박스와 command21·24 결정 기록으로 바뀐 것으로 봅니다(추정). 승인 해시는 바꾸지 않습니다. |
| 기준 origin/dev | `88268720` | `models/task5-int-gate.json` merged_base, `slash/task8-int-gate.json` originDev(확인) |
| A 최종 | `df106cdc634b14e2a9f7d0e49a08eec83996b73a`, 트리 `9dda5b0120a1c49e6599038831d967c3811c2565` | `git rev-parse df106cdc df106cdc^{tree}`(확인) |
| A 기능 브랜치 끝 | `9d931366c50af351b235849d9f806b6c70b0a10d` (`feat/agent-model-picker-348`) | `models/task5-int-verify.json` feature_ref(확인) |
| B 최종 | `8092dd4778155f11dd2488263de6cabbdee459a5`, 트리 `f6d970dc198a80a9bc69be037982dd184945083d` (`test/slash-ime298-b-int`) | `git rev-parse 8092dd47 8092dd47^{tree}`(확인) |
| A·B 관계 | 서로 합치지 않은 별도 트리입니다. `0c34eae6`은 `df106cdc`의 조상이 아니고, `6e30fae2`는 `8092dd47`의 조상이 아닙니다. | `git merge-base --is-ancestor` 종료 1, 두 방향 모두(확인) |

## 접점

| 접점 | 제공자 → 소비자 | 경로·API·이벤트·데이터 | 호환 조건 | 충돌·수정 소유자 | 구현 (A `df106cdc`) | 검증 사례와 증거 |
| --- | --- | --- | --- | --- | --- | --- |
| 기존 main 모델 API (무쿼리) | `src/main.ts` routeApi → 웹 상단, Android main | `GET /api/model`, `PUT /api/model`, `ModelInfo`, main `model.changed.data` | 같은 합성 입력에 응답과 이벤트 data가 그대로입니다. 무쿼리 GET은 `hub.models("main")`, 무쿼리 PUT은 `hub.setModel`로 갑니다. | todo 1 서버. Android와 bridge는 읽기 전용이고 바꾸지 않았습니다. | `src/main.ts:1045-1050`(GET, `conv ?? "main"`), `src/main.ts:1064,1069`(scope null이면 `setModel`), `src/hub.ts:1283-1307`(`setModel`), `src/hub.ts:1303`(`model.changed` 전송) | A12 심층 비교가 `models/main-contract-before.json` 기준으로 통과했습니다(`models/task5-int-test-all-rerun.raw.txt:7490`, F1 고정 계약 1·7 행). `git diff --name-only 88268720 df106cdc`에 `android/`가 없습니다(F1 todo 1 행). 확인 |
| 대화별 모델 읽기 | `src/main.ts` → 웹 현재 대화 | `GET /api/model?conv=<id>`가 `conv`, `source`, `dedicated`, `sessionActive`를 더합니다. | 신뢰되지 않은 요청의 non-main은 404, 없는 대화는 404, 회전과 겹친 읽기는 `stale_model_state` 503, 그 밖의 실패는 `model_state_unavailable` 503입니다. `conv=main`은 `source:"global"`입니다. | todo 1 제공, todo 3 소비 | `src/main.ts:1047`(404), `src/main.ts:1050`(main 표시), `src/main.ts:1052-1056`(404/503) | A05·A11 통과(raw:7491-7492). 확인 |
| q2 대화별 변경 (예전 400 행을 대체) | `src/main.ts` → `Hub.setConversationModel` | `PUT /api/model?conv=<id>` + `{provider, modelId}` | 지정되지 않은 에이전트 대화만 받습니다. 그 대화 세션에만 `zgw.set_model`을 보내고 `omo.model.conversation:<id>`에 저장합니다. `model.changed`는 보내지 않습니다. 404(신뢰 아님·없는 대화·숨은 대화), 409 `model_designated`, 400(`unknown_model…`, 에이전트가 아닌 대화의 `model_change_scope_unsupported`, body 누락), 503(그 밖)입니다. | todo 1·command21 소유. 운영자 결정 q2(계획 :316-323) | `src/main.ts:1061-1076`, `src/hub.ts:1311-1329`, `src/hub.ts:1355-1360`(`requireUndesignatedAgent`), `src/hub.ts:559`(`CONVERSATION_MODEL_SETTING`) | C21-q2 통과(raw:7493). q1 잠금은 C21-q1·C27(raw:1918, :7494). 확인. 옛 접점표의 "Return 400 with no global configuration write"는 이제 맞지 않습니다. |
| N5 따라가기(follow-global) 해제 | `src/main.ts` → `Hub.clearConversationModel` | `DELETE /api/model?conv=<id>` | `conv`가 없거나 `main`이면 400 `model_change_scope_unsupported`. 신뢰되지 않은 요청은 404. 없는 대화나 숨은 대화는 404. 지정된 대화는 409 `model_designated`. 에이전트가 아닌 대화는 400. 그 밖의 실패는 503. 성공하면 대화별 선택을 지웁니다. 열린 세션은 바로 전역 모델로 옮기고, 닫힌 세션에는 follow-global 표식을 남깁니다. | command27 option 가(`models/command21-fix2-tdd.json:13`). 무쿼리 main 계약에는 DELETE가 없습니다. | `src/main.ts:1078-1091`, `src/hub.ts:1332-1352`, `src/store.ts:3086-3088`(`deleteSetting`) | C27 통과(raw:7494). Android 변경이 없는 이유는 `command21-fix2-tdd.json:14`에 있습니다(F1 N5 행). 확인 |
| follow-global 표식 | `Hub` 내부 설정 → 다음 세션 열기, 대화별 읽기 | 설정 키 `omo.model.followGlobal:<id>` | 닫힌 세션에서 따라가기를 고르면 표식을 남깁니다(재시작 뒤에도 남음). 열지 않은 대화의 읽기는 표식이 있으면 `global`로 봅니다. 다음 열기에서 지정이 우선입니다. 그다음은 저장된 대화별 선택이고, 그다음이 표식(global)입니다. 다시 연 파일이면 전역 모델을 한 번 적용하고 표식을 지웁니다. 새 파일은 이미 전역으로 시작합니다. | command27 fix3 (`6e30fae2`) | `src/hub.ts:561`(상수), `src/hub.ts:1346`(설정), `src/hub.ts:1228`(읽기), `src/hub.ts:3972-3981`(소비와 삭제) | `models/command21-fix3-verify.json:15` verdict confirmed. 남은 낮은 위험(표식 정리 시점)은 같은 파일 `residual_low`(:71-)에 후속 후보로 있습니다. 확인 |
| 대화 삭제 때 선택 제거 | `Hub.deleteAgentConversation` → 설정 저장소 | `omo.model.conversation:<id>` 삭제 | 삭제된 대화는 자기 모델 선택을 남기지 않습니다. | command27 N5 | `src/hub.ts:1454-1458` | C27 범위(F1 N5 행). 확인 |
| 적용 모델 출처 | 세션 열기와 적용 snapshot → 전역 변경 필터, 대화별 읽기 | `agent.applied.model`, runtime `modelOrigin.source` (`global`, `conversation`, `dedicated`, `unknown`) | 전역 변경(`setModel`)은 main과 `global` 세션에만 갑니다. 열린 동안 지정이 생기면 그 세션을 전역 변경에서 뺍니다. | todo 1, command21 | `src/hub.ts:1291-1301`, `src/hub.ts:3968-3978` | A01-A04·A11(F1 todo 1 행), q3 사례 `models/command21-tdd.json:116`. 확인 |
| 편집기 원자 선택 | 모델 목록 → 에이전트 편집기, 정의 저장 | `#pe-field-model`, `model.provider`/`model.modelId` | 한 번 고르면 쌍으로 저장합니다. 손대지 않은 부분 값을 보존합니다. | todo 2 (`d74ddce8`, `95c6ec35`) | `web/agents.js`, `web/app.js:6364-6373`(편집기 목록 읽기 `GET /api/model`) | `models/task-2-verify.json:9` confirmed. 통합 변이 agent-web 24/24, agent-web-model-select 12/12(`models/task5-int-gate.json` mutation). 확인 |
| 상단 대화 모델 표시와 잠금 | 대화별 읽기·변경 → `#model-select` | 대화 ID와 요청 번호, 따라가기 선택지 | 지정된 대화와 알 수 없는 대화에서는 PUT을 보내지 않습니다. 늦게 온 응답은 다른 대화를 덮지 않습니다. 에이전트 대화는 `?conv=`로 PUT/DELETE를 보내고, main과 일반 대화는 무쿼리 PUT을 씁니다. | todo 3 (`ac344ab7`), command21 (`aa4f88e5`, `493b086a`) | `web/app.js:2089-2232` (2126 따라가기 선택지, 2179 읽기, 2212 scopedPut, 2214 followGlobal, 2221-2222 DELETE/PUT), `web/app.js:7944`(언어 변경 때 다시 그리기) | UI 8조합 32장, 40개 확인 항목 모두 통과(`models/task5-int-ui/report.json`). `models/task-3-verify.json:11` confirmed. 확인 |
| 모델 갱신 이벤트 | hub 이벤트 → 현재 대화 읽기 | main `model.changed`, `agent.applied`, `session.rotated` | main payload는 main에만 바로 적용합니다. 에이전트 화면은 대화별 상태를 다시 읽습니다. 대화별 변경과 해제는 `model.changed`를 보내지 않습니다. | todo 1·3 | `src/hub.ts:1303`, `src/hub.ts:1405`(둘 다 `models("main")`), `src/hub.ts:1311-1352`(전송 없음) | A09-A12(F1 고정 계약 1·7 행). 확인 |
| 슬래시 조합 경계 (B) | `web/slash.js` `slashComposition` → `#input` 리스너 | compositionstart/end, keydown, `.slash-item` | 조합을 끝내는 Enter는 고르지도 보내지도 않습니다. 따로 누른 다음 키는 한 번 고릅니다. 타이머는 쓰지 않습니다. | todo 6 (`b1c00f01`), B 트리 | B `8092dd47`: `web/slash.js:71`, `web/app.js:23`(import), `web/app.js:2771`(`const slashIme`), `web/app.js:2773-2775`, `web/app.js:2812-2813` | `slash/task8-int-verify.json` C3, 통합 변이 slash-ime seed 737239907 12/12(B 트리). 확인 |
| A/B `web/app.js` 영역 | A 모델 연결 ↔ B IME 연결 | 같은 파일의 다른 영역 | 두 동작을 함께 지켜야 합니다. | 루트 오케스트레이터가 반영 순서를 정합니다. dev 머지는 허가 범위 밖입니다. | A `df106cdc`의 `web/app.js:2853,2910-2911`에는 B의 `slashIme`이 없습니다. B `8092dd47`의 `web/app.js:2079-2128`에는 A의 `?conv` 연결이 없습니다. A 모델 영역은 2089-2232, B 슬래시 영역은 2769-2817입니다. | 두 트리를 합친 트리는 아직 없고, 합친 트리의 시험도 없습니다(확인). 두 영역은 줄이 겹치지 않아 충돌이 없을 것으로 봅니다(추정). 합칠 때는 dev 머지 단계에서 합친 트리로 다시 확인해야 합니다. |

## 남은 의존성

- 298 실제 기기 확인(맥 Safari·Chrome 한글 IME, 폰 가상 키보드)은 운영자 수락 조건입니다. 결과는 아직 없습니다(F1 "298 실제 기기 확인" 절, `slash/task8-int-gate.json` bug298Status). 확인
- A·B를 합친 트리와 그 검증은 dev 반영 단계의 일입니다. 이 작업 범위 밖입니다.
- 실엔진 계약 사례는 A 통합 test:all의 계약 단계에서 실제로 돌았고 모두 통과했습니다. `omo_requester_unavailable`은 0줄입니다(`models/task5-int-rerun-gate.json`, F1 "실엔진 계약 사례" 절). 확인
