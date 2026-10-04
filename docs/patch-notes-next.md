# 패치 예정 노트

다음 패치에서 고칠 버그와 알려진 한계를 릴리스 노트 형식으로 적습니다.

- 기준: `v0.7.0-beta.7`(dev→main PR #2). 작성일 2026-10-04. 0.7.0-beta.7 배포 때 항목 2를 CHANGELOG로 옮기고 항목 1·8의 상태를 갱신했습니다.
- 이 문서는 "무엇을 언제 고칠지"를 적습니다. 원인 조사의 긴 기록은 [`docs/open-issues.md`](open-issues.md)에 둡니다.
- 출하된 변경은 [`CHANGELOG.md`](../CHANGELOG.md)에 적습니다. 항목을 고쳐 출하하면 이 문서에서 지우고 CHANGELOG의 해당 버전 절에 적습니다.
- 원인 표시: **확인됨**은 코드·로그로 확인한 원인입니다. **추정**은 확인하지 않은 원인입니다. **미확인**은 근거를 다시 찾지 못한 사실입니다.
- 시각은 KST로 적습니다. CI 시각만 UTC(Z)입니다.

## 다음 패치 예정 (0.7.0-beta.7 이후)

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 1 | GitHub CI contract 작업 간헐 실패 (고정 실패는 beta.7에서 해결) | 미착수(간헐 실패) | 미정 | 미배정 |
| 3 | main 질문의 recheck 요청을 대체 처리할 수 없음 | 미착수 | 미정 | 미배정 |
| 4 | 확인함 삭제 때 `decision_cancel_not_sent` 오류 기록 | 미착수 | 미정 | 미배정 |
| 5 | 작업 세션의 `zgw_work_report kind=question`이 403으로 거절됨 | 미착수 | 미정 | 미배정 |
| 6 | Android 좁은 화면에서 한국어가 글자 단위로 줄바꿈 | 미착수 | 미정 | 미배정 |
| 7 | 웹 390px 폭에서 '중단' 버튼이 입력창 안내 문구를 좁힘 | 미착수 | 미정 | 미배정 |
| 8 | 작업 감시자의 알려진 한계와 이전 앱 호환 | 앱 호환은 beta.7 APK 배포(폰 설치 대기), 한계 2건 미착수 | 한계는 미정 | 한계는 미배정 |
| 9 | `zgw.set_model`이 미뤄진 모델 전환을 성공으로 알림 | 미착수 | 미정 | 미배정 |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음 | 미착수(우회 절차만 있음) | 미정 | 미배정 |
| 11 | Opus main 압축 대책의 운영 검증 미완 | 일부 해결, 검증 대기 | 미정 | 미배정 |
| 16 | 작업 감시자의 상태 보고 요청 뒤 completed 보고가 작업을 닫지 못함 ('대기 중'에 머물음) | 수정 완료·배포 대기 | 다음 beta | 작업 2739430f |
| 19 | 작업이 질문 보고 뒤 확인함 답을 받아도 상태창에 '대기 중(입력 대기)'으로 남음 | 미착수 | 미정 | 미배정 |

### 1. GitHub CI contract 작업 실패

- **증상:** `main`에 push하면 GitHub CI의 `contract` 작업이 실패합니다. `unit` 작업은 통과합니다. 2026-10-02 16:25Z(`ad1dde6`)부터 `main`의 CI가 계속 실패합니다. 마지막 성공은 2026-10-01 17:39Z(`cfc0574`)입니다.
- **실패 테스트(beta.6 `cc53d5a`, run 37159354056, 62 통과·6 실패):**
  1. `senpi RPC: ask_user_question ... a question asked in a turn started by a gone connection is replayed to a new one` — 30초 안에 `permission` 이벤트가 오지 않음.
  2. `work routing ... worker question stays pending while main continues` — 30초 안에 `question tool permission` 이벤트가 오지 않음.
  3. `slash pin updates shared selection without changing credentials or session configuration`
  4. `account commands refresh external shared-auth changes in retained sessions`
  5. `gateway Hub dispatches account switching to native without invoking the model`
  6. `real gateway: authenticated races, legacy completeness, recheck, receipt bound, expiry/restart and revocation`
- **원인:** 추정. CI가 설치하는 OMO와 운영 OMO(`5.1.10-zgw`, 저장소 패치 적용판)가 다를 가능성이 있습니다. CI 로그의 확장 경로는 패치하지 않은 전역 설치(`/opt/hostedtoolcache/.../omo-ai`)입니다. 작업 d43fa508의 커밋 제목도 "test the patched gateway OMO"입니다.
- **영향 범위:** 운영 동작에는 영향이 없습니다(같은 코드의 `./deploy.sh` 단위 테스트 554 통과). 새 규칙에서는 `main` 변경이 CI 통과 PR로만 들어가므로, 이 실패가 고쳐질 때까지 다음 운영 배포가 막힙니다.
- **근거:** run 37159193975(main `78314d6`, contract 실패), run 37159354056(main `cc53d5a`), run 37159354346(태그 `v0.7.0-beta.6`). 작업 d43fa508의 브랜치 `ci/pr-merge-flow-d43fa508`(`e90316c`)의 run 37159959308도 2026-10-03 22:53Z에 실패했습니다.
- **간헐 실패(2026-10-04 추가, 작업 b162e80c):** dev push run 37165670284(`6e0fced`, 웹 변경과 `/api/profile` 추가)에서 contract 1건이 실패했습니다. 테스트는 `ordinary gateway restart preserves retained work and conversation controls while fresh and explicit choices use defaults`입니다. 오류는 `inbox_rpc_event_timeout:onboarding turn settles; saw=queued,queued,queued,loaded_surfaces_changed`입니다. 같은 트리의 로컬 `bun run test:all`(contract 68 통과)과, 이 커밋을 포함한 뒤 dev run(`1156efe` 37166721555, `1209e84` 37167470057)은 통과했습니다. 원인: 추정. CI에서 온보딩 턴 완료 이벤트를 기다리는 시간이 부족한 타이밍 문제로 보입니다.
- **beta.7 결과:** 고정 실패 6건의 원인(CI가 패치하지 않은 OMO를 씀)은 작업 d43fa508이 고쳤습니다. CI가 `<버전>-zgw`를 만들어 테스트합니다. 이 수정은 0.7.0-beta.7로 배포됐고, PR #2의 CI(unit·contract·android)가 통과했습니다. 간헐 실패(위 run 37165670284)의 원인은 아직 확인하지 않았습니다.
- **담당:** 미배정(간헐 실패). **예정:** 미정. **상태:** 미착수(간헐 실패만 남음).

### 3. main 질문의 recheck 요청을 대체 처리할 수 없음

- **증상:** main이 낸 질문에 recheck 요청이 오면, 그 결정을 대체하는 보고를 할 수 없습니다. 옛 결정(예: `8462912a`, `001f631d`)이 `live`/`submitted` 상태로 확인함에 남습니다. 사용자가 직접 삭제해야 합니다.
- **원인:** 확인됨. 원인은 두 가지입니다.
  1. main 모델은 `zgw_work_report`의 `details`를 객체가 아니라 JSON 문자열로 보냈습니다(두 사례 모두). 브리지 확장 `host/omo-bridge/task-control.ts:49-50`(`mainDecisionEntry`)은 `details`가 객체가 아니면 받은 `ZGW_DECISION_COMMAND`를 찾기 전에 `main_question_command_required`로 거절합니다. 도구 스키마의 `details`는 형식이 없는 `{}`라서 문자열도 통과합니다. 같은 보고를 객체로 보내면 브리지와 게이트웨이를 통과합니다(기존 계약 테스트).
  2. 첫 사례는 새 질문 대신 이미 답을 받은 결정을 `replacement_decision_id`로 가리켰습니다. 게이트웨이 `src/store.ts`(`replaceDecisionFromReport`)는 권한 결정만 `replacement_decision_id`를 받고, 일반 질문은 `replacement` 객체만 받았습니다. 그래서 1번을 고쳐도 `invalid_decision`으로 거절됐습니다.
- **수정:** 브리지는 main 보고의 `details`가 객체로 해석되는 JSON 문자열이면 객체로 바꿔 기록하고 확인합니다. 게이트웨이는 일반 질문의 recheck에도 `replacement_decision_id`를 받습니다. 조건은 같은 대화·범위·세션의 질문이고, recheck 명령 뒤에 생긴 결정이며, 이미 다른 결정으로 대체되지 않은 것입니다. 답을 받은(`delivered`) 결정도 됩니다. 본인 확인, 받은 명령 확인, `submission_id` 일치 조건은 그대로입니다. 도구 설명과 recheck 명령 안내 문구도 이 계약에 맞췄습니다.
- **영향 범위:** main이 낸 질문의 확인함 항목. 남은 항목은 삭제(확인함 → 삭제)로만 닫힙니다.
- **근거:** `host/omo-bridge/task-control.ts:49-50`, `src/store.ts` `replaceDecisionFromReport`. 재현 테스트: `test/unit/work.test.ts`(JSON 문자열 details), `test/unit/decision-store.test.ts`(답을 받은 결정 연결), `test/contract/decision-routing.contract.test.ts`(main recheck를 JSON 문자열로 보고, 수정 전 `main_question_command_required`).
- **운영 반영:** 게이트웨이 배포(`./deploy.sh`)와 브리지 재시작(`host/omo-bridge/restart.sh`)이 모두 필요합니다. 브리지가 HTTP 요청 전에 거절하므로 게이트웨이만으로는 고칠 수 없습니다. 남은 옛 결정은 배포 뒤 확인함에서 다시 recheck하거나 삭제해 닫습니다.
- **담당:** 작업 02d1c6d6, 브랜치 `fix/main-recheck-replacement-02d1c6d6`의 수정 커밋(이 항목을 바꾼 커밋). **예정:** 다음 beta. **상태:** 수정 완료·배포 대기.

### 4. 확인함 삭제 때 `decision_cancel_not_sent` 오류 기록

- **증상:** 확인함에서 main의 실시간 질문을 삭제하면 목록에서는 정상으로 닫힙니다. 그런데 대기 요청이 이미 사라졌으면 게이트웨이 로그에 `error: decision_cancel_not_sent:<id>`가 남습니다.
- **원인:** 확인됨. `src/decisions.ts:229`는 `answerRoute`가 `live_response`인 결정을 삭제할 때 실시간 취소(`sendLive`)를 보냅니다. 보낼 대기 요청이 없으면 `false`가 돌아오고, 이 경우를 오류로 기록합니다. 대기 요청이 이미 없는 것은 정상 상태일 수 있습니다.
- **영향 범위:** 로그만. 결정은 `closed`(`user_cancelled`)로 바르게 닫힙니다. 오류 기록이 실제 장애 신호를 가립니다.
- **근거:** 2026-10-04 07:33~07:34 KST에 3회(결정 `971aeb8e`, `4b60b274`, `f116f497`), 배포 작업 837b46be 보고. 현재 게이트웨이 컨테이너는 그 뒤 다시 시작돼 그때의 로그가 남아 있지 않습니다. beta.6 CHANGELOG의 "Known issues"에도 적혀 있습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 5. 작업 세션의 `zgw_work_report kind=question`이 403으로 거절됨

- **증상:** 작업 세션이 `zgw_work_report`에 `kind=question`을 보내면 403 `source_role_forbidden`을 받습니다. 작업은 `ask_user_question`으로 우회했고, 그 질문은 확인함 결정이 됐습니다.
- **원인:** 미확인. `src/work.ts:160`은 호출 세션이 main 대화도 아니고, 바인딩된 작업 세션(`work.sessionPath`와 `sessionId`가 같음)도 아니면 이 오류를 냅니다. 의도된 제한인지, 작업 세션 바인딩이 어긋난 버그인지 확인해야 합니다.
- **영향 범위:** 작업이 보고 도구로 질문을 올리는 경로. 다른 보고 종류는 같은 작업에서 통과했는지 확인하지 않았습니다.
- **근거:** `src/work.ts:150-160`. 배포 작업 9368a061과 837b46be 보고.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 6. Android 좁은 화면에서 한국어가 글자 단위로 줄바꿈

- **증상:** 좁은 화면의 Android 앱에서 한국어 문장이 단어 중간에서 줄바꿈됩니다(예: '바꿀까/요?', '드/릴게요'). 결정 카드와 일반 채팅 모두에서 생깁니다.
- **원인:** 추정. `Screens.kt`의 텍스트 줄바꿈 정책이 한국어 어절 단위를 지키지 않습니다.
- **영향 범위:** Android 앱의 결정 카드와 채팅 말풍선(가독성). 웹은 해당하지 않습니다(미확인).
- **근거:** 작업 계획 항목 41 "Fix Korean wrapping in Android decision content"(`.omo/plans/app-busy-animation-dual-confirmation-20261002.md:514`, 저장소에 커밋하지 않은 로컬 계획 파일), 작업 c2e337ce 보고.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 7. 웹 390px 폭에서 '중단' 버튼이 입력창 안내 문구를 좁힘

- **증상:** 웹을 390px 폭으로 볼 때 '중단' 버튼이 보이면 입력창의 안내 문구 영역이 좁아집니다.
- **원인:** 추정. 기존 입력 줄 레이아웃이 버튼 너비를 입력창에서 뺍니다.
- **영향 범위:** 휴대폰 폭의 웹 화면. 기능에는 영향이 없습니다.
- **근거:** 작업 c2e337ce 보고. 화면 증거는 이 문서 작성 중에 다시 확인하지 못했습니다(미확인).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 8. 작업 감시자의 알려진 한계와 이전 앱 호환

- **증상과 원인(확인됨, 설계 문서에 적힘):**
  1. 게이트웨이가 다시 연결된 직후에는 다음 변경 이벤트가 올 때까지 하위 작업 수를 모릅니다. senpi-task에 목록 조회 RPC가 없기 때문입니다.
  2. 터미널 세션·터미널 모니터·DAG 실행을 기다리며 턴을 끝낸 작업은 명령마다 상태 보고 요청을 한 번 받을 수 있습니다. 이 대기원은 OMO 내부 버스의 `wake_source_state`로만 알려지고 RPC로 나오지 않습니다.
  3. 이전 앱은 새 상태(응답 없음·고장) 항목을 목록에서 뺍니다.
- **영향 범위:** 1·2는 작업 상태 표시와 작업 세션의 불필요한 요청 1회. 3은 앱을 업데이트하지 않은 휴대폰.
- **해결 방향:** 3은 beta.7 배포 때 앱을 함께 업데이트합니다. 2는 브리지 확장(`host/omo-bridge/task-control.ts`)이 `wake_source_state`를 RPC 이벤트로 다시 보내야 합니다.
- **해결 방안(조사 반영):** 1·2의 해결 방안은 아래 '개선 예정'의 [14번 항목](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)에 적습니다. 조사 결과 2의 설명을 일부 바로잡습니다. 터미널 감시(`terminal_monitor_state`)와 분리 실행 eval(`wake_source_state`)은 이미 RPC로 옵니다. 내부에서만 보이는 것은 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수입니다(`.omo/ulw-research/20261004-082452/report.md` 4절).
- **근거:** `docs/work-watcher-design.md` "하위 작업 상태의 출처와 한계", `CHANGELOG.md` Unreleased("Older apps drop items in the two new states"), 작업 18d65122 보고.
- **담당:** 한계 1·2는 미배정. **예정:** 1·2는 미정. **상태:** 3은 0.7.0-beta.7 APK(versionCode 9)를 Pre-release에 첨부함(폰 설치 대기), 1·2는 미착수.

### 9. `zgw.set_model`이 미뤄진 모델 전환을 성공으로 알림

- **증상:** 컨텍스트가 큰 상태에서 더 작은 모델로 바꾸면 `PUT /api/model`은 성공을 돌려줍니다. 그러나 모델은 바뀌지 않습니다.
- **원인:** 확인됨. senpi는 이 전환을 "압축 후 적용"으로 미룹니다. `host/omo-bridge/model-control.ts`의 `zgw.set_model`은 이 경우에도 성공을 돌려줍니다.
- **영향 범위:** 모델 선택 화면과 API. 바꾼 뒤 `GET /api/model`로 실제 모델을 확인해야 합니다.
- **근거:** `docs/open-issues.md` "함께 확인된 문제".
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 10. OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음

- **증상:** `chatgpt-subscription` 모델 세션을 압축한 뒤 Claude 모델로 바꾸면, Claude는 한 줄 요약과 압축 뒤 기록만 봅니다.
- **원인:** 확인됨. OpenAI 원격 압축 결과는 같은 제공자·API의 모델만 읽는 암호화 항목입니다. 다른 제공자용 변환이 없습니다.
- **영향 범위:** main 모델을 GPT에서 Claude로 바꾸는 운영 절차. 우회 절차가 있습니다.
- **근거:** `docs/open-issues.md` "OpenAI 원격 압축 뒤 Claude 모델로 바꾸면 맥락을 잃음"(2026-10-04 main 압축).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(우회 절차만 있음).

### 11. Opus main 압축 대책의 운영 검증 미완

- **증상:** 이전에는 OMO 재시작 뒤 Opus main이 `Prompt is too long`으로 멈췄습니다(2026-09-27, 2026-10-03).
- **원인:** 확인됨. `docs/open-issues.md` "Opus(Claude Agent SDK) 모델을 쓸 때 main 세션 압축"에 적혀 있습니다.
- **현재:** OMO `5.1.10-zgw`와 `compaction.model = chatgpt-subscription/gpt-6-luna`를 2026-10-04에 적용했습니다. 같은 문서의 "검증 기준" 1~3을 운영 Claude 세션에서 아직 관찰하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 일부 해결, 검증 대기.

### 16. 작업 감시자의 상태 보고 요청 뒤 completed 보고가 작업을 닫지 못함 ('대기 중'에 머물음)

번호 16은 추가 순서대로 붙였습니다(12~15는 '개선 예정' 항목).

- **상태:** 수정 완료·배포 대기. 담당은 작업 2739430f, 커밋은 `f479eeb`(단위 브랜치 `fix/watch-status-completion-2739430f`)입니다. 고친 방향 1을 택했습니다. `recordWorkUpdate`(`src/store.ts`)는 보고한 명령 뒤의 명령이 모두 감시자 상태 보고 요청이면 그 보고를 최신 보고로 인정합니다. 그 뒤에 main·사용자 명령이 있으면 이전처럼 닫지 않습니다. 방향 2도 했습니다. 작업 명령 봉투(`src/work.ts`)에 `report_rule`(completed·failed는 받은 가장 최근 command_seq로 보고)을 넣었습니다. 운영 반영은 게이트웨이 컨테이너 배포(`./deploy.sh`)만 필요합니다. 브리지 재시작과 DB 이전은 필요하지 않습니다.

- **증상:** 작업 c4570abe(zigmini 저장소 클론·규칙 적용, 릴리스)가 모든 일을 끝내고 completed를 보고했습니다. 그러나 상태창에는 계속 '대기 중'으로 보였고, 카드를 비울 수 없었습니다. 작업의 저장 상태는 unknown(runtime_not_running)으로 남았습니다.
- **원인:** 확인됨(작업 기록과 코드 기준).
  1. 긴 전체 테스트 중에 작업 감시자가 상태 보고 요청을 보냈습니다(command 9, requestKey `watch:status:c4570abe…:8`). 상태 보고 요청은 일반 명령과 같이 작업의 다음 명령 번호를 받습니다(`src/work-watch.ts:463-466`이 `src/work.ts:313`의 `requestStatus`를 부르고, `src/store.ts:1121`이 `latestCommandSeq + 1`을 붙임). 그래서 이 요청이 최신 명령이 됐습니다.
  2. 작업은 command 9에 progress로 답한 뒤, 원래 일(command 8) 기준으로 completed를 보고했습니다.
  3. 게이트웨이는 보고의 `commandSeq`가 최신 명령 번호와 같을 때만 작업 상태를 바꿉니다(`src/store.ts:1206`, 완료 전 미해결 명령 검사도 `:1220`에서 같은 조건). 그래서 command 8의 completed는 기록만 되고 작업을 닫지 않았습니다.
  4. 감시자는 최신 명령 번호와 같은 번호의 자체 보고만 봅니다(`src/work-watch.ts:155`). 최신 명령(9)이 수락됐고 그 번호의 보고(progress)가 있으므로 '대기 중'(`reported_progress`)으로 판정합니다(`src/work-watch.ts:211-213`).
  5. 같은 작업의 앞선 completed(command 1)도 최신 명령이 7일 때 들어와 닫히지 않았습니다(main 보고).
- **영향 범위:** 상태 보고 요청을 받은 긴 작업은 completed를 보내도 닫히지 않을 수 있습니다. 사용자는 그 카드를 비울 수 없습니다. 작업이 여러 명령을 받은 뒤 예전 명령 번호로 보고하는 경우에도 같은 일이 생길 수 있습니다(추정).
- **고칠 방향(제안):** 둘 중 하나 또는 둘 다 합니다.
  1. 감시자 상태 보고 요청(`payload.watcher === "status_request"`, `src/work-watch.ts:111-113`)을 '최신 명령' 판정에서 제외합니다. 또는 그 요청이 가리키는 원래 명령(requestKey의 seq)에 대한 completed도 완료로 인정합니다.
  2. 작업 프롬프트에 'completed는 받은 최신 command_seq로 보고' 안내를 넣습니다.
- **임시 조치:** main이 c4570abe에 최신 command_seq로 completed를 다시 보내라고 지시했습니다. 2026-10-04 이 문서 작성 때 `GET /api/work-status`는 c4570abe를 `completed`로 보여 줬습니다(updatedAt `2026-10-04T02:56:56.905Z`).
- **근거:** 작업 c4570abe의 명령·보고 기록(main 보고), dev `4f2c3c5`의 `src/store.ts:1121`, `:1206`, `:1220`, `src/work-watch.ts:111-113`, `:155`, `:211-213`, `:463-466`, `src/work.ts:313`.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 19. 작업이 질문 보고 뒤 확인함 답을 받아도 상태창에 '대기 중(입력 대기)'으로 남음

번호 17·18은 개선 항목이 씁니다. 버그 항목은 19로 이어서 붙입니다.

- **증상:** 작업 11317e4b(zigmini 플랜)가 GBrain 정책을 `zgw_work_report kind=question`으로 보고하고 확인함 질문을 올렸습니다. 사용자가 확인함에서 답했고, 답은 2026-10-04 03:33:18Z에 작업 세션에 도착했습니다. 작업은 그 뒤 전체 테스트와 Task 94를 계속 진행했습니다. 그런데도 게이트웨이 저장 상태는 `waiting_input`으로 남아 상태창에 대기 상태로 보였습니다. 사용자가 "확인함에서 답장 했는데?"라고 물었습니다(main 보고). `waiting_input`의 표시 이름은 웹 상태창과 앱 상태 화면에서 '입력 대기'(`web/workstatus.js:25`, `WorkStatus.kt:85`), 앱 작업 목록에서 '답변 기다리는 중'(`Screens.kt:1108`)입니다.
- **원인(dev `d325860` 코드 기준):**
  1. 확인됨: `kind=question` 보고는 작업 저장 상태를 `waiting_input`으로 바꿉니다(`src/store.ts:1207`의 상태 표, `:1210`의 적용 조건).
  2. 확인됨: 작업 저장 상태를 다시 바꾸는 경로는 작업의 다음 보고(`src/store.ts:1207-1212`)와 새 `instruct` 명령(`src/store.ts:1126-1127`, `submitted`로 바꿈)뿐입니다. 결정을 `delivered`로 바꾸는 `transitionDecision`(`src/store.ts:1906-1921`)은 `decisions` 표만 고치고 작업 상태는 바꾸지 않습니다. 실시간 질문 답의 수신 확인(`src/decisions.ts:364-373`, reason `question_receipt`)도 같은 함수만 부릅니다.
  3. 확인됨: 감시자는 미해결 결정이 없어도 저장 상태가 `waiting_input`이면 '입력 대기'로 판정합니다(`src/work-watch.ts:147-148`, 미해결 결정 수는 `:403`의 `unresolvedWorkDecisions`). 이 판정은 실행 중 여부보다 앞에 있습니다. 그래서 작업이 다시 일해도 다음 보고 전까지 입력 대기로 보입니다.
  4. 추정: 11317e4b의 답이 실시간 응답(`live_response`)으로 전달되고 결정이 `delivered`가 됐다는 점은 결정 기록을 직접 보지 않았습니다(운영 DB를 열지 않음). 코드 경로는 어느 전달 경로든 작업 상태를 바꾸지 않습니다.
- **영향 범위:** 질문을 한 번 한 작업은 답을 받은 뒤에도 다음 보고 전까지 입력 대기로 보입니다. 사용자는 답이 가지 않았다고 오해합니다.
- **고칠 방향(제안):** 둘 중 하나 또는 둘 다 합니다.
  1. 작업 질문에 연결된 결정이 답을 받아 `delivered`가 되고 그 작업에 다른 미해결 결정이 없으면, 저장 상태를 `running`으로 되돌리거나 판정을 감시자에 맡깁니다(예: `work-watch.ts:147`에서 미해결 결정이 0이면 저장 상태 `waiting_input`만으로 입력 대기를 고르지 않음).
  2. 작업 명령 봉투에 '답을 받으면 progress 보고로 대기 상태를 푼다'를 안내합니다.
- **임시 조치:** main이 11317e4b에 progress 보고를 보내라고 지시했습니다. 2026-10-04 이 문서 작성 때 `GET /api/work-status`는 11317e4b를 `running`으로 보여 줬습니다(updatedAt `2026-10-04T03:54:18.718Z`).
- **근거:** 작업 11317e4b의 보고·답 기록(main 보고), dev `d325860`의 `src/store.ts:1126-1127`, `:1207-1212`, `:1906-1921`, `src/decisions.ts:364-373`, `src/work-watch.ts:147-148`, `:403`.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

## 개선 예정

버그가 아닌 개선 항목입니다. 번호는 위 목록에 이어서 붙입니다.

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 12 | 웹 우상단 '확인함'·'이벤트' 버튼의 활성/비활성 상태를 색으로 표시 | 미착수 | 미정 | 미배정 |
| 13 | 채팅 텍스트를 드래그해 선택하면 자동 복사 (웹·앱) | 미착수 | 미정 | 미배정 |
| 14 | 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영) | 미착수(사용자가 구현 보류) | 미정 | 미배정 |
| 15 | 앱 작업 상태 화면에 웹 파티클 디자인 적용 (Android) | 미착수 | 미정 | 미배정 |
| 17 | 입력칸에서 위쪽 방향키로 직전에 보낸 메시지 불러오기 | 미착수 | 미정 | 미배정 |
| 18 | 웹 헤더 바로 아래에 마지막으로 보낸 내 메시지를 한 줄로 표시 | 미착수 | 미정 | 미배정 |

### 12. 웹 우상단 '확인함'·'이벤트' 버튼의 활성/비활성 상태를 색으로 표시

- **현재:** 웹 헤더 우상단의 확인함 버튼과 이벤트 버튼은 패널이 열려 있는지(활성) 닫혀 있는지(비활성)를 색으로 구분하지 않습니다. 두 버튼은 열림과 닫힘에서 같은 기본색(`.text-btn`)으로 보입니다.
- **확인한 구현(dev `c747c18`):**
  - 확인함 버튼: `web/index.html:53`(`#toggle-inbox`, `.text-btn.inbox-toggle`). `web/app.js:2674`와 `web/app.js:2684`가 패널을 열고 닫을 때 `aria-expanded`를 `true`/`false`로 바꿉니다. 그러나 `web/style.css`에는 이 상태에 따른 색 규칙이 없습니다(`style.css:68` 기본색, `style.css:226` 배치만).
  - 이벤트 버튼: `web/index.html:59`(`#toggle-dev`). `web/app.js:1697`은 `.app`의 `dev-hidden` 클래스만 바꿉니다. 첫 화면은 닫힘입니다(`web/index.html:10`의 `app dev-hidden`). 버튼에는 `aria-pressed`나 `aria-expanded`가 없고, 색 규칙도 없습니다. 640px 이하 폭에서는 버튼이 숨겨집니다(`style.css:214`).
  - 참고: 같은 헤더의 박수 감지·호출어·음성 답변 버튼은 켜짐을 `.text-btn.on`(초록 `#248046`, `style.css:72`)과 `aria-pressed`로 표시합니다.
- **개선 내용:**
  1. 패널이 열린 버튼은 강조색(디자인 토큰 `--accent`, `style.css:9`, `web/DESIGN.md`)으로 보입니다. 닫힌 버튼은 지금의 기본색으로 보입니다.
  2. 확인함 버튼의 색은 이미 있는 `aria-expanded` 상태를 따릅니다.
  3. 이벤트 버튼에 키보드·스크린리더용 상태(`aria-expanded`와 `aria-controls`, 또는 `aria-pressed`)를 넣고, 열고 닫을 때 함께 바꿉니다. 색도 이 상태를 따릅니다.
- **영향 범위:** 웹 화면(`web/index.html`, `web/app.js`, `web/style.css`)만. 서버·API·앱 변경은 없습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 13. 채팅 텍스트를 드래그해 선택하면 자동 복사 (웹·앱)

- **요청:** "채팅창의 텍스트 드래그해서 선택하면 자동으로 복사되는 기능, 앱도 웹처럼 텍스트 드래그해서 선택하면 자동 복사되게 하는 기능 추가"(사용자).
- **현재 동작(dev `5d83585`, 코드로 확인, 화면으로는 확인하지 않음):**
  - 웹: 채팅 메시지는 일반 DOM 텍스트입니다. 메시지 행은 `web/app.js:301`(`messageRow`)이 만들고, 본문은 `web/app.js:348`(`.msg-text`)과 `renderMarkdown`(`web/app.js:337`)이 넣습니다. `web/style.css`에는 `user-select` 규칙이 없으므로 브라우저 기본 드래그 선택은 됩니다. 그러나 웹 코드에는 자동 복사가 없습니다. 클립보드 쓰기(`navigator.clipboard`), 선택 이벤트(`selectionchange`, `mouseup`), 복사 버튼이 모두 없습니다. 클립보드 코드는 붙여넣기용(`web/app.js:1478`, `web/memo.js:169`)뿐입니다. 지금은 사용자가 선택 뒤 직접 복사(Ctrl/Cmd+C)해야 합니다. 웹에서 자동 복사처럼 보인 경험이 있다면 운영체제나 브라우저 확장의 동작일 수 있습니다(미확인).
  - 앱(Android): 메시지는 `LazyColumn`(`Screens.kt:808`) 안의 `MessageRow`(`Screens.kt:869`)가 보여 줍니다. 사용자 메시지 본문은 `Text`(`Screens.kt:813`), 봇 답변은 `AnswerText`와 `Text(markdownLite(...))`(`Screens.kt:816-817`)입니다. 앱 코드에는 `SelectionContainer`가 없습니다. Compose의 `Text`는 `SelectionContainer` 밖에서 선택되지 않으므로, 지금 앱에서는 채팅 텍스트를 선택하거나 복사할 수 없습니다. 클립보드 코드(`ClipboardManager`, `LocalClipboardManager`)와 복사 버튼도 없습니다.
- **개선 내용:**
  - 웹:
    1. 채팅 메시지 텍스트를 마우스로 드래그해 선택을 끝내면, 선택한 텍스트를 클립보드에 자동으로 복사합니다.
    2. 복사하면 짧은 표시(토스트 등)를 보입니다.
    3. 입력창 안의 선택은 자동 복사하지 않습니다.
  - 앱(Android):
    1. 채팅 메시지 텍스트를 길게 눌러 드래그로 선택할 수 있게 합니다(예: 메시지 본문을 `SelectionContainer`로 감쌀).
    2. 선택을 끝내면 선택한 텍스트를 자동으로 복사하고 짧은 표시를 보입니다.
- **영향 범위:** 웹 화면(`web/app.js`, `web/style.css`)과 Android 앱(`android/.../ui/Screens.kt`). 서버·API 변경은 없습니다. 앱은 새 APK 설치가 필요합니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 14. 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영)

- **배경:** 8번 항목의 감시자 한계 1·2를 푸는 방안입니다. 조사는 omo-herdr-dag 확장을 그대로 설치해도 두 한계가 풀리지 않는다고 결론 내렸습니다. 이 확장은 Herdr 환경 변수가 있는 세션에서만 켜지고, 게이트웨이의 RPC 작업 세션에는 그 환경 변수가 없습니다. 권장안은 범위를 좁힌 '아이디어 차용'(가)입니다. 감시자는 OMO가 이미 RPC로 보내는 데이터를 읽습니다(report.md 1절).
- **개선 내용:**
  1. **재연결 직후 하위 작업 수 복구**
     - 지금 감시자는 재연결 때 하위 작업 관측값을 비웁니다. 판정 함수는 모르는 수를 계산상 0으로 다룹니다(state-checkpoints.md 7절).
     - 수를 모르는 동안에는 '하위 작업 수 미확인'으로 두고, 0으로 판정하지 않습니다.
     - 호스트 브리지가 `.omo/senpi-task/tasks/*.json`을 부모 세션 ID로 걸러 pending·running 기록 수를 게이트웨이에 줍니다. 게이트웨이 컨테이너는 이 파일을 읽지 못합니다. 이 수는 실시간 수가 아니라 '저장 기록 기준 수'이므로 기록 시각과 함께 표시합니다.
     - DAG에 연결된 작업은 OMO의 `omo.dag.list`·`omo.dag.snapshot` 요청으로 복구합니다. 목록은 기본 100개, 최대 256개이고, 스냅샷 요청에는 run ID가 필요합니다.
     - senpi-task의 `activeCount`(대기 원인 수)로 하위 작업 수를 대신하지 않습니다. 이 값은 백그라운드 작업과 팀원만 세고, 감시자는 pending·running인 모든 작업을 셉니다.
     - 근거: report.md 1절 권장안 2~4, 3절 매핑표, 4절 한계 1.
  2. **대기 원인 읽기**
     - 이미 RPC로 오는 채널을 감시자가 읽게 합니다: 터미널 감시(`terminal_monitor_state`, 일시정지된 감시도 수에 들어감), 분리 실행 eval(`wake_source_state`), DAG(`omo.dag.updated`).
     - DAG는 끝나지 않은 run으로 대기를 판단할 수 있습니다. 단, 멈춘(paused) run은 스스로 깨어나지 않을 수 있습니다.
     - 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수는 OMO 내부에서만 보입니다. 브리지가 다시 보내야 합니다.
     - 하위 작업 수와 대기 원인 수는 따로 셉니다. 같은 작업을 두 채널에서 이중으로 세지 않습니다.
     - 근거: report.md 1절 권장안 1·2, 4절 한계 2의 표.
  3. **상태 표시 보강(표시만 바꿈, 고장 판정은 바꾸지 않음)**
     - 실패 원인 코드를 표시합니다. 코드는 task_error, task_interrupted, task_lost, task_cancelled, depth_denied, plan_unresolved, start_failed, residency_denied, resume_task_missing, resume_task_orphaned입니다. 작업·노드 실패, 저장된 작업 실패, 감시자의 고장을 나눠 보입니다.
     - 예약됨(scheduled)과 실행 중(running)을 구분합니다. 명령을 보낸 것만으로는 예약 신호가 아닙니다.
     - 활동 단계(첫 토큰 대기, 텍스트·생각, 도구 인자, 도구 실행, 재시도)와 정지 의심 경고를 덧붙입니다. 참고 기준은 omo-herdr-dag의 토큰 무응답 30초, 첫 토큰 대기 90초입니다. 도구 실행·재시도 단계에는 시간만으로 경고하지 않습니다.
     - 건너뛴 하위 단계(skipped)와 그 이유를 표시합니다.
     - 웹·앱 표시는 기존 카드 설명(`note`) 칸으로 요약을 보내는 방식부터 씁니다. 새 `waitingFor` 값, APK 배포, 전체 DAG 화면은 필수 조건이 아닙니다.
     - 근거: state-checkpoints.md 2절(실패 원인 코드), 6절(정지 의심·활동 단계), 7절(빌려 쓸 판정 근거), report.md 1절.
  4. **빌리지 않을 것**
     - 진행 중이 아닌 run을 모두 '완료 그룹'으로 묶는 규칙. running 노드가 없는 pending·paused·failed·cancelled run도 완료처럼 보입니다.
     - skipped를 대기(waiting)로 세는 요약 집계 규칙.
     - 연결 표시(`connected`)를 건강 상태로 쓰기. 이 표시는 소켓이나 모델 상태를 검사하지 않습니다.
     - 정지 의심을 실패로 바꾸기.
     - omo-herdr-dag의 `TaskData`를 권위 있는 하위 작업 목록으로 쓰기. 이 코드는 빈 스냅샷을 받아도 실행 중 작업을 지우지 않습니다(실행 반례 P1).
     - 근거: state-checkpoints.md 6절·7절, report.md 1절 권장안 5, 3절.
  5. **참고 사실(OMO 5.1.10 DAG 엔진)**
     - 노드 상태는 8종입니다: pending, blocked, scheduled, running, completed, failed, cancelled, skipped. paused는 노드 상태가 아니라 run 상태입니다.
     - 노드 상태의 판정 근거는 의존 노드의 결과와 하위 작업(task)의 결과뿐입니다.
     - 시간 제한으로 노드 상태를 바꾸는 규칙은 없습니다.
     - 근거: state-checkpoints.md 1절, 2절.
  6. **비용과 위험**
     - 핵심 작업량은 5~8.5일, 전체는 7~12.5일입니다. 항목별 값은 추정(ASSUMED)이고 측정값이 없습니다. 반론 검토는 활용안 사이의 작업량 순위가 근거 없다고 판정했습니다.
     - 브리지 확장(`host/omo-bridge/task-control.ts`)을 바꾸면 `restart.sh`로 브리지를 다시 시작해야 합니다. 이때 진행 중인 턴과 브리지 소유 OMO가 중단됩니다.
     - 새 `zgw.*` 계약이 생기고, OMO 업그레이드 때 이벤트 형태가 바뀔 위험이 있습니다.
     - 근거: report.md 5절.
- **확인하지 못한 것(report.md 7절):** 재연결 직후 각 채널의 초기 상태 복구를 실행하지 않았습니다. 작업 세션에서 `omo.dag.list`를 실제로 호출하지 않았고 코드만 읽었습니다. `activeCount`와 감시자의 pending·running 수가 같은지 확인하지 않았습니다.
- **사용자 결정이 필요한 것(report.md 7절):** 목표 순서, 브리지 재시작 시점, 수를 모를 때 상태 요청을 보류할지, 새 `waitingFor` 값과 APK 배포를 같은 묶음에 넣을지.
- **근거 문서:** `.omo/ulw-research/20261004-082452/report.md`(omo-herdr-dag 상태 추적 활용 조사, 1·3·4·5·7절), `.omo/ulw-research/20261004-082452/state-checkpoints.md`(OMO DAG 상태 판정 근거, 1·2·6·7절). 두 문서는 저장소에 커밋하지 않은 로컬 조사 파일입니다(main 체크아웃 `~/Developer/zigmini-gateway`).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(사용자가 구현을 보류함).

### 15. 앱 작업 상태 화면에 웹 파티클 디자인 적용 (Android)

- **현재(dev·main `fec9322`, `v0.7.0-beta.7` 기준, 코드로 확인):**
  - 웹: beta.7에서 작업 상태창의 지그 허브가 three.js(WebGL) 파티클 디자인으로 바뀌었습니다(작업 b162e80c, dev `6e0fced`, PR #2 머지 `fec9322`).
    - `web/workstatus-gl.js`(345행)가 지그 프로필 아이콘(`zigmini-profile.svg`)을 점으로 뽑아 허브에 모으고, 궤도 링 2개와 옐은 먼지를 그립니다(1~7행). three.js는 `web/vendor/three.points.min.js`(three 0.186.1, MIT, `web/vendor/VERSIONS.txt`)를 불러 씁니다(`workstatus-gl.js:10`, `web/app.js:212`).
    - main이 일할 때만 링이 돌고, 그 밖에는 정질0 한 장을 그리고 멈춥니다. `prefers-reduced-motion`이면 정지 화면만 그립니다. WebGL이 없으면 기존 SVG 허브를 씁니다(`workstatus-gl.js:5-7`). 페이지가 숨겨지면 그리기를 멈춥니다(`workstatus-gl.js:200`의 `pageVisible`, `:261`의 `cancelAnimationFrame`).
    - 신호는 혜성 꼬리 모양입니다(머리와 작아지며 흐려지는 꼬리 입자, `web/workstatus.js:337`, `:375-415`).
    - 사이드바 폭은 512px입니다(`web/style.css:14`의 `--side-w`).
    - 프로필 닉네임은 게이트웨이가 저장합니다(`GET/PUT /api/profile`, `src/main.ts:551-558`, 이벤트 `profile.updated`). 웹은 `web/app.js:59-70`, `:223`, `:1084`에서 읽고 고칩니다.
  - 앱(Android): 작업 상태 화면은 기능(응답 없음·고장 표시, 판정 근거, 고장 카드 비우기)만 반영했고, 화면 모양은 이전 디자인 그대로입니다(main 보고).
    - 화면은 `android/.../ui/WorkStatus.kt`(581행)의 `WorkStatusPanel`(`:233`)과 `Diagram`(`:381`)입니다. `Diagram`은 Compose `Canvas`(`:396`)로 선·카드·패킷을 그립니다. main이 일하거나 신호가 있을 때 링이 12초 주기로 돕니다(`:383-386`, `rememberInfiniteTransition`).
    - 앱 코드에는 파티클·혜성 꼬리 구현이 없습니다(`android/app/src/main`에서 `particle`·`comet` 검색 0건). `WorkStatus.kt`에는 화면 수명주기(lifecycle)에 따라 그리기를 멈추는 코드가 없습니다. 애니메이션 길이 배율이 0이면 패킷이 바로 도착합니다(`:230`).
    - 상태 화면은 채팅 대신 보입니다. 헤더 좌상단의 지그 아바타 버튼(`Screens.kt:719`의 `BouncingAvatar`, 설명 '작업 상태 보기'/'채팅으로 돌아가기', `:757`)이 `statusOpen`을 바꾸고, `Screens.kt:402-404`가 `WorkStatusPanel`을 보여 줍니다.
    - 앱에는 프로필 닉네임 기능이 없습니다. `/api/profile` 호출과 `profile.updated` 처리가 없고, 프로필은 내장 이미지(`Screens.kt:739`, `R.drawable.zigmini_profile`)만 씁니다.
- **할 일:**
  1. 지그 아이콘 모양의 파티클 형성, 작업 중 링 회전과 대기 중 정지, 혜성 꼬리 신호(지그→작업 카드, 작업 카드→지그, '나'→지그), 카드·배경 스타일을 웹과 맞춥니다.
  2. three.js는 앱에 그대로 옮길 수 없습니다. Compose `Canvas` 또는 OpenGL ES로 다시 구현합니다.
  3. 앱에서 프로필 닉네임(`GET/PUT /api/profile`, `profile.updated`)을 표시·수정할지 함께 정합니다. 지금은 웹 기능이고 앱에는 없습니다.
- **성능:** 화면이 보이지 않거나 상태 화면이 닫히면 그리기를 멈춥니다. 저사양 기기와 시스템의 '애니메이션 줄이기' 설정에 대응합니다(웹의 정지 화면 방식과 같은 목표).
- **진행 방식:** 사용자가 정한 '피드백 모드'로 진행합니다. 미리보기를 보며 확정과 수정을 반복하고, 확정 전에는 dev에 머지하지 않습니다. 앱 화면은 에뮬레이터 캡처나 폰 설치로 확인합니다.
- **배포:** 반영하려면 새 APK(다음 beta, `versionCode` +1)를 폰에 설치해야 합니다.
- **영향 범위:** Android 앱(`WorkStatus.kt`, 필요하면 `Screens.kt`와 프로필 호출). 게이트웨이 API는 이미 있습니다(`/api/profile`). 웹 변경은 없습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 17. 입력칸에서 위쪽 방향키로 직전에 보낸 메시지 불러오기

번호 16은 버그 항목이 씁니다. 개선 항목은 17부터 이어서 붙입니다.

- **요청:** "채팅창에서 입력칸 커서 활성 상태에서 방향키 위쪽 누르면 직전에 보낸 메시지 나오게 해줘."(사용자)
- **현재(dev `1a82c17`, 코드로 확인):**
  - 웹 입력칸은 `<textarea id="input">`(`web/index.html:85`)입니다. 입력칸 keydown 처리(`web/app.js:1737-1747`)는 슬래시 메뉴 키, Esc(자동 전송 취소), Enter(전송)만 다룹니다. 보낸 메시지를 입력칸에 다시 채우는 기능은 없습니다.
  - 지금 ↑/↓는 슬래시 명령 메뉴가 열려 있을 때만 메뉴 항목을 옮깁니다(`web/app.js:1717-1735`의 `slashMenuKey`, 한글 조합 중에는 무시). 새 동작은 이 메뉴 키보다 우선하지 않아야 합니다.
  - 비슷한 기능: 메시지 목록의 ▲/▼ 버튼(`web/index.html:74-75`, `web/app.js:350-365`)은 이전·다음 '내 메시지'로 화면을 스크롤합니다. 입력칸에 내용을 채우지는 않습니다. 내 메시지 행은 `.msg.mine`(`web/app.js:369`)이고, `myRows()`(`web/app.js:337-339`)가 모읍니다.
  - Android 앱: 입력칸 키 처리(`Screens.kt:369-390`의 `onKey`)는 ↑/↓를 슬래시 명령 메뉴 이동에만 씁니다(`:377`). 보낸 메시지 불러오기는 없습니다.
- **동작(제안, 구현 때 확정):**
  1. 입력칸에 포커스가 있고, 입력칸이 비어 있거나 커서가 첫 줄에 있을 때 ↑를 누르면 직전에 보낸 메시지를 입력칸에 채웁니다.
  2. ↑를 더 누르면 더 이전 메시지를 채웁니다. ↓는 다음(최신) 쪽으로 갑니다. 끝에서는 원래 입력하던 내용으로 돌아갑니다.
  3. 한글 조합(IME composing) 중에는 동작하지 않습니다.
  4. 여러 줄 입력에서 줄 사이 커서 이동을 방해하지 않습니다.
  5. 내가 보낸 메시지만 대상입니다.
- **범위:** 웹. Android 앱은 하드웨어 키보드의 ↑ 키에서만 의미가 있으므로 선택 사항입니다(구현 때 결정).
- **영향 범위:** 웹 `web/app.js`(입력칸 keydown). 서버·API 변경은 없습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 18. 웹 헤더 바로 아래에 마지막으로 보낸 내 메시지를 한 줄로 표시

- **요청:** "마지막에 사용자가 보낸 메시지 웹만 채팅창 상단에 첨부한 이미지 영역의 헤더 바로 밑에 한 줄로 나오게 해줘, 텍스트가 길면 ... 처리하고 마우스 hover할 때 내용 보이게 해줘."(사용자)
- **대상 영역:** 웹 채팅 화면 상단 헤더 바입니다. 사용자가 첨부한 스크린샷에는 왼쪽부터 지그 아이콘, `thread /Users/janos/.zigmini-gateway/omo-agent/sessions/zgw-m…` 경로, 확인함, 모델 선택('Claude Opus 5.5'), 새 세션, 박수 감지 꺼짐, 호출어 꺼짐, 음성 답변 꺼짐, 이벤트 버튼이 보입니다. 스크린샷 파일은 저장소에 넣지 않았습니다.
- **현재(dev `1a82c17`, 코드로 확인):**
  - 헤더는 `<header class="chat-head">`(`web/index.html:47-61`)입니다. 스레드 경로는 `#conv-thread`(`.chat-sub`, `web/index.html:50`)이고, 길면 말줄임으로 자릅니다(`web/style.css:69`). 헤더 바로 아래는 `#device-requests`(`web/index.html:62`), 그 아래가 메시지 목록(`web/index.html:63-64`)입니다.
  - 마지막으로 보낸 내 메시지를 헤더 아래에 고정 표시하는 기능은 없습니다.
  - 내 메시지는 `message.user` 이벤트로 그립니다(`web/app.js:796-800`, 이미지는 `imageStrip`, 본문은 `textBlock`). 비슷한 기능은 17번에 적은 ▲/▼ '내 메시지로' 스크롤 버튼뿐입니다.
  - 640px 이하 폭에서는 스레드 경로(`.chat-sub`)와 이벤트 버튼이 숨겨집니다(`web/style.css:221`).
- **동작:**
  1. 웹 채팅 화면 상단 헤더 바로 밑에, 사용자가 마지막으로 보낸 메시지를 한 줄로 고정 표시합니다.
  2. 길면 말줄임(…)으로 자릅니다.
  3. 마우스를 올리면 전체 내용을 보여 줍니다(툴팁 또는 펼침).
  4. 새 메시지를 보내면 갱신합니다.
  5. 보낸 메시지가 없으면 표시하지 않습니다.
  6. 이미지 첨부만 보낸 경우의 표시 방식은 구현 때 정합니다.
- **범위:** 웹만(사용자 지정). 모바일 폭 웹에서 공간을 어떻게 쓸지는 구현 때 정합니다.
- **영향 범위:** 웹 `web/index.html`, `web/app.js`, `web/style.css`. 서버·API·앱 변경은 없습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

## 운영 메모 (제품 버그 아님)

### 맥 adb 서버(포트 5037)로 무선 페어링·연결이 실패함

- **증상:** 맥에서 2026-09-26부터 떠 있는 adb 서버(포트 5037)는 휴대폰 무선 페어링·연결에서 `No route to host` 또는 `protocol fault`로 실패합니다. 작업 셸에서 띄운 별도 서버(`adb -P 5038`)는 성공합니다.
- **원인:** 추정. macOS 로컬 네트워크 권한(미확인).
- **현재 우회:** `android/README.md`의 별도 포트 adb 서버 절차(`adb -P 5038`)를 씁니다. 쓴 5038 서버는 작업 뒤 끕니다.
- **근거:** 배포 작업 837b46be, 릴리스 작업 2eb14a0d, 앱 설치 작업 9368a061 보고.
