# 패치 예정 노트

다음 패치에서 고칠 버그와 알려진 한계를 릴리스 노트 형식으로 적습니다.

- 기준: `v0.7.0-beta.8`. 작성일 2026-10-04, 갱신일 2026-10-06. 0.7.0-beta.7 배포 때 항목 2를 CHANGELOG로 옮기고 항목 1·8의 상태를 갱신했습니다. 0.7.0-beta.8 배포 때 항목 3·16을 CHANGELOG로 옮겼습니다.
- 이 문서는 "무엇을 언제 고칠지"를 적습니다. 원인 조사의 긴 기록은 [`docs/open-issues.md`](open-issues.md)에 둡니다.
- 출하된 변경은 [`CHANGELOG.md`](../CHANGELOG.md)에 적습니다. 항목을 고쳐 출하하면 이 문서에서 지우고 CHANGELOG의 해당 버전 절에 적습니다.
- 원인 표시: **확인됨**은 코드·로그로 확인한 원인입니다. **추정**은 확인하지 않은 원인입니다. **미확인**은 근거를 다시 찾지 못한 사실입니다.
- 시각은 KST로 적습니다. CI 시각만 UTC(Z)입니다.

## 다음 패치 예정 (0.7.0-beta.8 이후)

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 1 | GitHub CI contract 작업 간헐 실패 (고정 실패는 beta.7에서 해결) | 미착수(간헐 실패) | 미정 | 미배정 |
| 4 | 확인함 삭제 때 `decision_cancel_not_sent` 오류 기록 | 미착수 | 미정 | 미배정 |
| 5 | 작업 세션의 `zgw_work_report kind=question`이 403으로 거절됨 | 미착수 | 미정 | 미배정 |
| 6 | Android 좁은 화면에서 한국어가 글자 단위로 줄바꿈 | 미착수 | 미정 | 미배정 |
| 7 | 웹 390px 폭에서 '중단' 버튼이 입력창 안내 문구를 좁힘 | 미착수 | 미정 | 미배정 |
| 8 | 작업 감시자의 알려진 한계와 이전 앱 호환 | 앱 호환은 beta.7 APK 배포(폰 설치 대기), 한계 2건 미착수 | 한계는 미정 | 한계는 미배정 |
| 9 | `zgw.set_model`이 미뤄진 모델 전환을 성공으로 알림 | 미착수 | 미정 | 미배정 |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음 | 미착수(우회 절차만 있음) | 미정 | 미배정 |
| 11 | Opus main 압축 대책의 운영 검증 미완 | 일부 해결, 검증 대기 | 미정 | 미배정 |
| 19 | 작업이 질문 보고 뒤 확인함 답을 받아도 상태창에 '대기 중(입력 대기)'으로 남음 | 미착수(0.7.0-beta.8 미수정) | 미정 | 미배정 |
| 21 | OMO가 작업 명령 뒤에 안내 블록을 덧붙이면 그 명령 기준 보고가 `report_command_not_received`로 거부됨 | 미착수 | 미정 | 미배정 |
| 22 | 작업 세션에서 30분 시간 초과로 끝난 질문이 게이트웨이에는 미해결 결정으로 남아 completed를 409로 막음 | 미착수 | 미정 | 미배정 |
| 23 | 작업 감시자가 중단(aborted)된 모델 응답 1회만으로 작업을 '고장'으로 판정함 | 미착수 | 미정 | 미배정 |
| 24 | 작업이 확인함 질문 없이 `kind=question` 보고만 보내도 게이트웨이가 작업을 '입력 대기'로 바꿈 | 수정 완료·배포 대기 | 다음 beta | 작업 a8d86c8a |
| 27 | Android 채팅 답변의 Markdown 표가 일반 텍스트로 표시됨 | 수정 완료·배포 대기 | 다음 배포(0.7.0-beta.9 예정) | 작업 53d26217 |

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
- **0.7.0-beta.8 확인(2026-10-05, 작업 56d93177):** 고쳐지지 않았습니다. beta.8 `main`(`8e3727e`)의 `src/store.ts`, `src/decisions.ts`, `src/work-watch.ts`는 dev `812d6b3`과 같고, `src/work-watch.ts:147-148`은 여전히 저장 상태 `waiting_input`만으로 입력 대기를 고릅니다.
- **수정(작업 33fcd0ed):** 고칠 방향 1을 게이트웨이 저장 상태로 구현했습니다. 결정이 `delivered`가 되고 그 작업에 미해결 결정이 남지 않으면, `waiting_input`인 작업을 `running`(사유 `decision_delivered`)으로 되돌립니다(`src/store.ts`의 `transitionDecision`). 감시자 판정(`work-watch.ts:147`)은 바꾸지 않았습니다. 결정 없이 `kind=question` 보고만 한 작업은 계속 입력 대기로 보여야 하기 때문입니다. `decision.updated` 이벤트 때 상태창도 다시 계산합니다(`src/main.ts`). 고칠 방향 2(봉투 안내)는 넣지 않았습니다. 방향 1로 충분하고, 추가 progress 보고는 main을 불필요하게 깨웁니다. 재현 테스트: `test/unit/decision-store.test.ts` "a delivered answer resumes a work that waits for input only when it was the work's last unresolved decision (bug 19)".
- **담당:** 작업 33fcd0ed. **예정:** 다음 beta(게이트웨이 배포). **상태:** 수정 완료·배포 대기.

### 21. OMO가 작업 명령 뒤에 안내 블록을 덧붙이면 그 명령 기준 보고가 `report_command_not_received`로 거부됨

번호 20은 개선 항목이 씁니다. 버그 항목은 21로 이어서 붙입니다.

- **증상:** 작업 11317e4b가 가장 최근 명령의 `command_seq`로 `zgw_work_report`를 보내면 `report_command_not_received`로 거부되는 일이 반복됐습니다. 작업은 직전 seq로 다시 보내 보고를 통과시켰습니다.
  - 명령 3: 2026-10-04 19:06:57, 19:07:04 KST에 completed 거부. 19:07:10에 명령 2 기준 completed가 수락됨.
  - 명령 8: 20:39:38, 20:39:45 KST에 question 거부. 명령 7 기준으로 다시 보냄.
  - 명령 12: 23:41:46 KST에 progress 거부. 명령 10 기준으로 다시 보냄. 같은 메시지 묶음의 명령 11은 보고를 시도하지 않았습니다.
  - 명령 15: 2026-10-05 01:36:17 KST에 question 거부. 명령 14 기준으로 다시 보냄. 이 시각은 0.7.0-beta.8 배포(`deploy-beta8.log` 01:23:07)와 브리지 재시작(`bridge-restart-beta8.log` 01:29:45) 뒤입니다.
- **원인:**
  1. 확인됨: 브리지 확장은 세션의 사용자 메시지 중 `ZGW_WORK_COMMAND `로 시작하는 글 전체를 `JSON.parse`로 읽습니다. 해석에 실패하면 그 메시지를 건너뛰고, 맞는 명령이 없으면 `report_command_not_received`를 던집니다(`host/omo-bridge/task-control.ts:35-46`, 해석은 `:42`). 이 검사는 게이트웨이 HTTP 호출 전에 브리지 안에서 끝납니다. 거부 응답은 9~20ms 만에 왔고 `work_http_` 접두어가 없습니다.
  2. 확인됨: 거부된 명령 3, 8, 11, 12, 15의 사용자 메시지에는 명령 JSON 뒤에 빈 줄과 `<omo-senpi-ulw-execute>` 블록("An active ulw-execute work plan is present in this working directory. …")이 붙어 있습니다. 그래서 `JSON.parse`가 실패합니다. 같은 세션의 나머지 명령 1, 2, 4~7, 9, 10, 13, 14, 16은 블록이 없고 해석에 성공하며, 그 명령 기준 보고는 모두 수락됐습니다.
  3. 추정: 이 블록은 OMO `5.1.10-zgw`(`omo-ai/plugin/extensions/omo.js`)가 작업 cwd에 진행 중인 ulw-execute 계획(`.omo/boulder.json`)이 있을 때 사용자 메시지에 덧붙입니다. 어떤 메시지에 붙이는지의 조건은 확인하지 않았습니다.
  4. 바로잡음: 작업 명령에서 추정한 'delivery가 accepted 전인데 작업이 먼저 보고하는 순서 문제'는 원인이 아닙니다. 거부는 게이트웨이의 delivery 상태를 보기 전에 브리지에서 일어납니다.
- **함께 생긴 증상(같은 원인으로 묶음):** 명령 3 기준 completed가 거부된 뒤, 명령 2 기준 completed는 19:07:10 KST에 수락됐습니다. 그러나 작업 상태는 바뀌지 않았습니다. 게이트웨이는 더 새 명령(3)이 있으면 옛 명령의 보고로 상태를 바꾸지 않습니다(`src/store.ts:1187`의 `current`, `:1210`). 명령 3을 보낼 때 상태는 `submitted`로 바뀝니다(`src/store.ts:1126-1127`). 그래서 목록은 `submitted`로 남았습니다. 이 동작은 설계대로이고, 명령 3 기준 보고가 거부된 것이 원인입니다. `submitted`로 남은 상태 자체는 main 보고로 알았고, 운영 DB를 열지 않아 직접 보지 않았습니다.
- **영향 범위:** 진행 중인 ulw-execute 계획이 있는 cwd에서 일하는 작업. 그 작업은 블록이 붙은 명령에 대해 보고할 수 없습니다. completed·failed가 최신 명령으로 닫히지 않아 작업이 끝나지 않은 것으로 남고, 감시자가 상태 보고를 요청할 수 있습니다.
- **고칠 방향(제안):** 브리지가 `ZGW_WORK_COMMAND ` 뒤의 첫 줄만 JSON으로 읽습니다. 명령 JSON은 한 줄입니다. `mainDecisionEntry`(`task-control.ts:60-82`)는 이미 줄 단위로 읽습니다.
- **근거:** 작업 11317e4b 세션 기록 `~/.zigmini-gateway/omo-agent/sessions/zgw-work-f53691ba….jsonl`의 명령 메시지(항목 1428, 1554, 1957, 1958, 2293)와 보고 결과(항목 1436, 1440, 1445, 1561, 1566, 1962, 2297). beta.8 `main`(`8e3727e`)의 `host/omo-bridge/task-control.ts`와 `src/store.ts`는 dev `812d6b3`과 같습니다.
- **수정(작업 33fcd0ed):** 브리지 `commandEntry`(`host/omo-bridge/task-control.ts`)와 게이트웨이 `parseEnvelope`(`src/work.ts`)가 `ZGW_WORK_COMMAND ` 뒤의 첫 줄만 JSON으로 읽습니다. 게이트웨이의 세션 기록 수신 확인도 같은 함수를 쓰므로, 블록이 붙은 명령도 전달 확인(`command_envelope`)이 됩니다. 받지 않은 명령의 보고는 계속 거부합니다. 재현 테스트: `test/unit/work.test.ts` "the worker report tool finds a received envelope that OMO extended with an injected block, and still refuses an unreceived seq", "a history envelope that OMO extended with an injected block is still receipt evidence".
- **담당:** 작업 33fcd0ed. **예정:** 다음 beta(게이트웨이 배포와 브리지 재시작). **상태:** 수정 완료·배포 대기.

### 22. 작업 세션에서 30분 시간 초과로 끝난 질문이 게이트웨이에는 미해결 결정으로 남아 completed를 409로 막음

- **증상:** 작업 11317e4b는 질문 3건을 `ask_user_question`과 `zgw_work_report kind=question`으로 함께 올렸습니다. 작업 세션에서는 세 질문이 모두 30분 뒤 시간 초과로 끝났습니다("The user did not answer within 30 minutes"). 작업은 그 뒤 스스로 판단해 진행했습니다. 그러나 게이트웨이의 결정 3건은 미해결로 남았습니다. 2026-10-04 18:35:01 KST에 작업의 completed 보고가 409 `required_decisions_pending`(ids 2783d5b4, 500d3aa1, 7be601d0)로 거부됐습니다.

  | 결정 | 내용 | 생성(KST) | 결정 기한 = 세션 시간 초과(KST) |
  | --- | --- | --- | --- |
  | 500d3aa1 | GBrain 두 번째 SHA 고정값 | 13:32:12 | 14:02:12 |
  | 7be601d0 | Product E 승인 | 17:23:06 | 17:53:06 |
  | 2783d5b4 | Task 95 입력 | 17:28:57 | 17:58:57 |

- **원인:**
  1. 확인됨: 게이트웨이는 결정 기한이 지나면 연결 상태(`binding_state`)만 `expired`로 바꿉니다. 결정 상태(`status`)는 그대로입니다(`src/decisions.ts:443-445`). 미해결 조건은 `status IN ('pending','submitted','needs_review')`입니다(`src/store.ts:351`). 그래서 필수 결정이 미해결로 남고, completed는 `waiting_input`·409가 됩니다(`src/store.ts:1214-1221`).
  2. 확인됨: 세 결정의 기한(`deadlineAt`)은 작업 세션의 시간 초과 시각과 0.2초 안에서 같습니다(게이트웨이 API `GET /api/decisions/<id>`, 세션 항목 466, 1243, 1266). 게이트웨이는 질문이 끝난 시각을 알았습니다.
  3. 확인됨: 세 결정은 나중에 main의 recheck 명령(4, 6, 8)과 cancel 명령(5, 7, 12)으로 닫혔습니다. 현재 기록은 `status=closed`, `reason=user_cancelled`, `answer={"cancelled":true}`, `submissionId=null`입니다. 닫힌 시각은 500d3aa1 20:38:02, 7be601d0 20:39:16, 2783d5b4 23:41:33 KST입니다.
  4. 추정: 사용자는 확인함에서 '권장대로' 답했다고 했습니다(명령 3 본문의 사용자 원문 "그거 확인함에서 답장 했는데? 아까 권장대로 하라고"). 그러나 세 결정에는 제출 기록(`submissionId`)이 없습니다. 답이 다른 항목에 연결됐는지, 기한이 지난(`expired`) 결정이라 제출이 반영되지 않았는지는 확인하지 못했습니다. 운영 DB를 열지 않았고, 게이트웨이 로그는 그 뒤 컨테이너 재시작으로 남아 있지 않습니다.
- **영향 범위:** 작업이 질문을 올리고 사용자가 30분 안에 답하지 않은 경우. 작업은 일을 끝내도 completed로 닫히지 않고, main이 결정마다 recheck·cancel 명령을 보내야 합니다. 확인함에는 작업 세션에서 이미 끝난 질문이 계속 보입니다.
- **고칠 방향(제안):** 작업 질문의 기한이 지나면 결정을 닫거나(예: `reason=timeout`), 작업의 completed 보고에서 `expired` 결정을 필수 미해결로 세지 않습니다. 기한이 지난 결정에 사용자가 답할 때의 동작도 정합니다.
- **근거:** 작업 11317e4b 세션 기록(항목 419·1184·1207 질문, 466·1243·1266 시간 초과, 1380 409 응답, 1483~1554·1957~1958 recheck·cancel 명령), 게이트웨이 API `GET /api/decisions/{500d3aa1…,7be601d0…,2783d5b4…}`(2026-10-05 조회), `src/decisions.ts:443-445`, `src/store.ts:351`, `:1214-1221`.
- **추가 확인(작업 33fcd0ed):** 작업 11317e4b의 명령 기록에서, 세 결정에 대한 확인함 조작은 '다시 확인(recheck)'과 '삭제(cancel)'뿐입니다(500d3aa1: 명령 4·5, 7be601d0: 명령 6·7, 2783d5b4: 명령 12). 세 결정에 답 제출 기록은 없고, 다른 결정에 연결된 답 기록도 찾지 못했습니다. 사용자가 '권장대로' 답한 경로는 여전히 확인하지 못했습니다(추정 유지).
- **수정(작업 33fcd0ed, 사용자 결정 "c건 권장대로 진행해"):** 작업의 completed 보고 때, 연결 상태가 `expired`이고 사용자 제출이 없는(`status=pending`, `submission_id` 없음) 필수 질문 결정은 완료를 막지 않습니다. 이 결정은 `reason=work_completed`로 닫히고 기록은 확인함에 남습니다(`src/store.ts`의 `expiredUnansweredQuestion`). 작업이 실행 중일 때의 늦은 답(resume)은 그대로입니다. 아직 대기 중인 필수 질문, 전송 중·검토 필요 결정(사용자 보류 포함), 권한 요청은 계속 완료를 막습니다. 재현 테스트: `test/unit/decision-store.test.ts` "a required question that expired unanswered does not block completion and closes with the work, keeping its record (bug 22)".
- **담당:** 작업 33fcd0ed. **예정:** 다음 beta(게이트웨이 배포). **상태:** 수정 완료·배포 대기.

### 23. 작업 감시자가 중단(aborted)된 모델 응답 1회만으로 작업을 '고장'으로 판정함

- **증상:** 2026-10-05 00:18:59 KST에 작업 11317e4b의 모델 응답 하나가 `stopReason=aborted`, `errorMessage="The operation was aborted."`로 끝났습니다. 작업은 6초 뒤(00:19:05) 다음 응답을 이어서 했고 이후 정상 보고했습니다. 그런데 감시자는 이 작업을 '고장'으로 판정했습니다(main 보고).
- **원인:**
  1. 확인됨: 이 중단은 장애가 아닙니다. OMO의 출력 규칙 `repetitive-turns`가 응답을 끊고 다시 하게 했습니다(세션 항목 2075 `rule-activation`, 2078 `<system-interrupt reason="rule_violation">`).
  2. 확인됨: 감시자는 `errorMessage`가 문자열이면 `stopReason`이 `aborted`여도 `model_error`로 기록합니다(`src/work-watch.ts:341-342`). `:343`의 `aborted` 예외는 `errorMessage`가 없을 때만 적용됩니다.
  3. 확인됨: 기록된 오류는 그 뒤 보고가 없으면 바로 `broken`이 됩니다(`src/work-watch.ts:196-201`). 고장 경보는 최신 명령마다 한 번 기록됩니다(`:446`, `:473`). 다음 정상 응답이 오류를 지워도(`:343-344`) 이미 기록한 경보는 남습니다.
  4. 추정: 01:29:39 KST의 두 번째 `aborted` 응답은 beta.8 브리지 재시작(01:29:43 `bridge listening`)과 같은 시각입니다. 이때 경보가 생겼는지는 확인하지 않았습니다.
- **영향 범위:** 출력 규칙 개입, 사용자 중단, 브리지 재시작으로 응답이 한 번 끊긴 작업. main과 사용자는 정상 작업을 고장으로 알게 됩니다. 경보 기록 자체는 main 보고로 알았고, 운영 DB를 열지 않아 직접 보지 않았습니다.
- **고칠 방향(제안):** `stopReason=aborted`는 `errorMessage`가 있어도 모델 오류로 세지 않습니다. 또는 오류 뒤 짧은 유예 시간 안에 다음 활동이 오면 고장으로 판정하지 않습니다.
- **관련 항목:** 개선 예정 [14번](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)의 3번(상태 표시 보강)은 고장 판정을 바꾸지 않습니다. 이 항목은 고장 판정 자체의 오류입니다.
- **근거:** 작업 11317e4b 세션 기록(항목 2075~2080, 2271), `src/work-watch.ts:196-201`, `:341-345`, `:446`, `:473`, `~/.zigmini-gateway/logs/bridge-restart-beta8.log`. beta.8 `main`(`8e3727e`)의 `src/work-watch.ts`는 dev `812d6b3`과 같습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 24. 작업이 확인함 질문 없이 `kind=question` 보고만 보내도 게이트웨이가 작업을 '입력 대기'로 바꿈(답할 곳이 없음)

- **증상:** 확인됨. 작업 33fcd0ed가 2026-10-04 16:49Z에 설계 결정을 `zgw_work_report kind=question`으로만 보냈습니다. 게이트웨이는 작업을 `waiting_input`으로 바꿨습니다. 게이트웨이 `decisions`에는 이 작업의 행이 0건이었습니다(main 확인). 확인함에는 질문이 없었고, 작업은 약 7시간 40분 멈췄습니다. 보고의 도구 결과도 `"decisions":[]`였습니다.
- **원인:**
  1. 확인됨: 작업이 `ask_user_question` 호출을 빠뜨렸습니다. 확인함 결정은 작업 세션의 네이티브 질문에서만 생깁니다.
  2. 확인됨: 게이트웨이는 연결된 결정이 없어도 `kind=question` 보고로 작업 상태를 `waiting_input`으로 바꿉니다(dev `104e960`의 `src/store.ts:1207` 상태 표, `:1210` 적용 조건). `replaces_decision_id`가 없는 질문 보고는 결정을 만들지 않습니다(`:1195-1201`).
  3. 확인됨: 감시자는 저장 상태 `waiting_input`만으로 '입력 대기'를 고릅니다(`src/work-watch.ts:147-148`). 답이 갈 곳이 없으므로, main이 명령을 보낼 때까지 상태가 풀리지 않습니다.
- **영향 범위:** 확인함 질문 없이 질문 보고만 보낸 작업. 사용자는 답할 곳이 없고, 작업은 계속 기다립니다. main이 보고를 읽고 사용자에게 물어야만 풀립니다.
- **고칠 방향(후보):**
  1. `kind=question` 보고에 미해결 결정이 연결되지 않으면 보고를 거부하거나 경고하고, `waiting_input`으로 바꾸지 않습니다.
  2. 보고 요약으로 확인함 질문을 자동으로 만듭니다.
- **관련 항목:** 버그 19(답을 받은 뒤에도 입력 대기로 남음). 19의 수정은 결정이 `delivered`될 때만 상태를 푼니다. 결정이 없는 이 경우는 풀지 않습니다.
- **근거:** 작업 33fcd0ed의 보고(update `83e026ab`, 2026-10-04T16:49:29Z, 결과 `"decisions":[]`), main의 명령 2(결정 행 0건 확인), dev `104e960`의 `src/store.ts:1195-1210`, `src/work-watch.ts:147-148`.
- **수정(작업 a8d86c8a):** 고칠 방향 1을 거부 방식으로 구현했습니다.
  1. 게이트웨이(`src/store.ts`의 `recordWorkUpdate`)는 `kind=question` 보고가 작업을 `waiting_input`으로 바꿀 때 그 작업의 미해결 결정이 0건이면 보고를 거부합니다. 오류 코드는 409 `question_without_decision`입니다. 작업 상태, 명령 수신 확인, 보고 기록은 바뀌지 않습니다. 같은 작업의 미해결 결정이 있는 질문 보고, 교체 보고(`replaces_decision_id`), 옛 명령 기준 보고, 끝난 작업의 보고는 전과 같습니다.
  2. HTTP 응답의 `detail`은 'ask_user_question으로 확인함 질문을 먼저 만들고 다시 보고할 것'을 영어로 알립니다. 브리지는 이 응답을 도구 오류(`work_http_409:{…}`)로 작업 세션에 그대로 보여 줍니다. 그래서 작업 세션이 오류를 보고 스스로 고칠 수 있습니다.
  3. 기록 재생(`src/work.ts`의 `readEvidence`)은 거부된 질문 엔트리를 건너뜁니다. 브리지가 HTTP 호출 전에 엔트리를 세션에 먼저 쓰므로, 건너뛰지 않으면 재생이 멈춥니다.
  4. 작업 명령 봉투의 `report_rule`에 'kind=question 보고만으로는 확인함 질문이 생기지 않는다, ask_user_question으로 묻는다'를 넣었습니다.
  - 고칠 방향 2(보고 요약으로 질문 자동 생성)는 넣지 않았습니다. 네이티브 질문이 없으면 답이 작업 세션에 전달될 경로가 없기 때문입니다. progress로 처리하는 방식도 고르지 않았습니다. 작업이 성공 결과를 받고 계속 기다리기 때문입니다.
  - 재현 테스트: `test/unit/decision-store.test.ts` "a question report with no unresolved decision of its own work is refused and changes nothing (bug 24)", `test/unit/work.test.ts` "a question report without an inbox decision is refused over HTTP and skipped by recovery; with one it waits for input (bug 24)". 두 테스트는 수정 전 코드(dev `527099e`)에서 실패했습니다.
- **담당:** 작업 a8d86c8a. **예정:** 다음 beta(게이트웨이 배포만). **상태:** 수정 완료·배포 대기.

### 27. Android 채팅 답변의 Markdown 표가 일반 텍스트로 표시됨

번호 25·26은 개선 항목이 씁니다. 버그 항목은 27로 이어서 붙입니다.

- **증상(사용자 보고):** "앱에서 md 의 표 형식 그냥 텍스트로 보임 수정 필요". Android 앱 채팅 답변의 Markdown 표가 열·행·헤더를 구분한 표 레이아웃이 아니라 일반 텍스트로 보입니다.
- **원인(확인됨, dev `5805266` 코드):** 봇 답변은 `CopyOnSelect`와 `AnswerText` 안에서 `Text(markdownLite(...))` 하나로 표시합니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:816-819`). `markdownLite`는 제목·목록·인용·굵게·인라인 코드·코드 블록을 처리하지만 표 구문을 해석하거나 셀 레이아웃을 만들지 않습니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Theme.kt:65-101`).
- **미확인:** 사용자가 본 답변 원문과 당시 설치 APK는 확보하지 않았습니다. 사용자 실기기에서 같은 답변을 재현하지 않았습니다.
- **수정 목표:** 표 헤더·열·행과 정렬을 구분해 표시합니다. 긴 셀은 읽을 수 있게 줄바꿈하고, 넓은 표는 앱 화면을 넘지 않게 탐색할 수 있도록 합니다. 표 밖의 기존 Markdown·링크·코드 블록, 채팅 스크롤, 선택·자동 복사는 유지합니다.
- **수정(작업 53d26217):** `android/app/src/main/kotlin/dev/zigmini/app/ui/Markdown.kt`가 헤더·구분 행으로 표를 인식합니다. 같은 경로의 `Tables.kt`는 헤더와 본문을 선택 가능한 텍스트 셀로 배치하고, 열 정렬과 셀 경계선을 표시합니다. 열 너비는 최대 220dp이며 긴 셀은 줄바꿈합니다. 넓은 표만 가로로 스크롤하고 채팅의 세로 스크롤은 유지합니다. 표가 없는 답변은 기존 `markdownLite` 경로를 그대로 사용합니다. 기존 이미지와 `CopyOnSelect` 경로를 유지하며 새 의존성은 추가하지 않습니다. 스트리밍 커서는 표 구문에 넣지 않고 마지막 본문 또는 표 아래에 표시합니다.
- **검증:** 최신 dev `9a114f2`를 합친 트리에서 `bun run test:all`(타입 검사, 단위 642개·계약 68개), `./android/build.sh test`(core 69개 통과, 별도 live 환경용 1개 제외), `./android/build.sh screens`(app 120개) 통과. `ChatTableTest`는 실제 채팅 경로의 셀·정렬·줄바꿈·가로/세로 스크롤·셀 간 선택과 자동 복사·스트리밍을 검사합니다. 390dp·320dp Robolectric 캡처 7장으로 일반 표, 넓은 표의 스크롤 전후, 코드 블록, 커서를 확인했습니다. 증거: `.omo/evidence/android-markdown-table-53d26217/verification.md`, `android/app/build/screenshots/chat-table*.png`(작업 worktree의 로컬 산출물). 실기기 APK 설치·확인은 하지 않았습니다.
- **영향 범위:** Android 앱 채팅 답변. 웹·게이트웨이·확인함 디자인은 대상이 아닙니다. 수정 반영에는 새 APK 설치가 필요하며, 이 작업은 운영 배포나 폰 설치를 수행하지 않습니다.
- **근거:** 작업 53d26217 명령 1의 사용자 보고와 명령 2의 실제 수정 지시, 위 dev 소스 경로. 기존 자동 복사는 dev 머지 `5d52d19`의 `android/app/src/main/kotlin/dev/zigmini/app/ui/AutoCopy.kt:28-48`입니다.
- **담당:** 작업 53d26217. **예정:** 다음 배포(0.7.0-beta.9 예정, 버전 bump 없음). **상태:** 수정 완료·배포 대기.

## 개선 예정

버그가 아닌 개선 항목입니다. 번호는 위 목록에 이어서 붙입니다.

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 12 | 웹 우상단 '확인함'·'이벤트' 버튼의 활성/비활성 상태를 색으로 표시 | 미착수 | 미정 | 미배정 |
| 13 | 채팅 텍스트를 드래그해 선택하면 자동 복사 (웹·앱) | 수정 완료·배포 대기 | 다음 beta | 작업 86614c7b |
| 14 | 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영) | 미착수(사용자가 구현 보류) | 미정 | 미배정 |
| 15 | 앱 작업 상태 화면에 웹 파티클 디자인 적용 (Android) | 미착수 | 미정 | 미배정 |
| 17 | 입력칸에서 위쪽 방향키로 직전에 보낸 메시지 불러오기 | 미착수 | 미정 | 미배정 |
| 18 | 웹 헤더 바로 아래에 마지막으로 보낸 내 메시지를 한 줄로 표시 | 미착수 | 미정 | 미배정 |
| 20 | 웹 헤더의 확인함 버튼을 이벤트 버튼 왼쪽으로 옮기고 Ctrl+E(이벤트)·Ctrl+I(확인함) 단축키 추가 | 미착수 | 미정 | 미배정 |
| 25 | beta.9에서 게이트웨이 OMO 5.1.10-zgw → 5.1.19-zgw 교체 (사전 검증 결과) | 조건부 교체 가능·후보 CI와 교체 승인 대기 | 0.7.0-beta.9 | 작업 ee398023 |
| 26 | OMO 임시 검증 전용 절차와 예약 재개 경계 | 절차 기록 완료·검증 전용 자동화 미착수(별도 컨펌) | 미정(문서만 기록) | 작업 02e31b40(문서), 자동화 미배정 |
| 28 | [앱 스와이프·웹 우클릭으로 이전 메시지 참조 태그를 채팅 입력창에 추가](#28-앱-스와이프웹-우클릭으로-이전-메시지-참조-태그를-채팅-입력창에-추가) | 미착수 | 미정 | 미배정 |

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
- **관련 항목:** [20번](#20-웹-헤더의-확인함-버튼을-이벤트-버튼-왼쪽으로-옮기고-ctrle이벤트ctrli확인함-단축키-추가)이 같은 두 버튼의 위치와 단축키를 바꿉니다. 이벤트 버튼에 넣는 상태 속성은 Ctrl+E로 열고 닫을 때도 같이 바꿔야 합니다.
- **담당:** 작업 b24a79ba(20번과 함께 구현). **예정:** 다음 운영 배포(번호 미정). **상태:** 수정 완료·배포 대기(dev 머지).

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
- **구현(작업 86614c7b):**
  - 웹: `web/autocopy.js`가 마우스 선택이 끝날 때(`mouseup`) 선택 범위 전체가 `#messages` 안에 있고 입력 요소 밖이면 선택한 텍스트를 복사하고, 화면 아래쪽에 '복사했습니다' 표시를 1.5초 보입니다. Clipboard API(`navigator.clipboard.writeText`)를 먼저 쓰고, 그 API가 없거나 거절되면(LAN의 http 주소 등) `document.execCommand("copy")`로 현재 선택을 복사합니다. 둘 다 실패하면 '복사하지 못했습니다'를 빨간 테두리로 보입니다.
  - 앱: 사용자 메시지 본문과 봇 답변을 `SelectionContainer`로 감쌌습니다(`ui/AutoCopy.kt`의 `CopyOnSelect`). Compose foundation 1.10은 길게 눌러 선택하거나 핸들을 끌기를 끝낸 순간에 선택 툴바를 엽니다. 앱은 이 시점에 시스템 메뉴 대신 그 컨테이너의 '복사' 항목을 실행하고(복사 뒤 선택 해제) '복사했습니다' 토스트를 보입니다. 공개 API `LocalTextContextMenuToolbarProvider`와 `TextContextMenuKeys.CopyKey`만 씁니다. 그래서 메시지 본문에서는 시스템 선택 메뉴(공유·번역 등)가 뜨지 않습니다.
- **담당:** 작업 86614c7b. **예정:** 다음 beta(게이트웨이 배포와 APK 설치). **상태:** 수정 완료·배포 대기.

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

### 20. 웹 헤더의 확인함 버튼을 이벤트 버튼 왼쪽으로 옮기고 Ctrl+E(이벤트)·Ctrl+I(확인함) 단축키 추가

번호 19는 버그 항목이 씁니다. 개선 항목은 20으로 이어서 붙입니다.

- **요청:** "확인함 버튼 이벤트 버튼 좌측으로 위치 이동. 'ctrl + e'는 이벤트 창 열기/닫기, 'ctrl + i'는 확인함 열기/닫기"(사용자)
- **현재(dev `f1dc502`, 코드로 확인):**
  - 웹 헤더 오른쪽 버튼 묶음은 `.chat-actions`(`web/index.html:52-60`)입니다. 왼쪽부터 확인함(`#toggle-inbox`, `:53`), 모델 선택(`:54`), 새 세션(`:55`), 박수 감지(`:56`), 호출어(`:57`), 음성 답변(`:58`), 이벤트(`#toggle-dev`, `:59`)입니다. 화면 순서는 HTML 순서와 같습니다. `web/style.css`에는 순서를 바꾸는 `order`·`row-reverse` 규칙이 없습니다(헤더는 `.chat-head`의 flex, `style.css:49`).
  - 이벤트 창: 버튼 클릭은 `.app`의 `dev-hidden` 클래스를 바꿉니다(`web/app.js:1766`). 첫 화면은 닫힘입니다(`web/index.html:10`). 900px 이하 폭에서는 이벤트 패널(`.dev`)이 숨겨지고(`style.css:215`), 640px 이하 폭에서는 이벤트 버튼도 숨겨집니다(`style.css:221`).
  - 확인함: `openInbox`·`closeInbox`(`web/app.js:2737-2757`)가 열고 닫습니다. 버튼 클릭은 `web/app.js:2815`입니다. 열 때 포커스를 확인함 제목으로 옮기고(`:2745`), 닫을 때 이전 포커스로 되돌립니다(`:2756`). 확인함 안의 Esc 처리는 `web/app.js:2795-2801`입니다.
  - 단축키: 웹 코드에는 Ctrl·Cmd 조합 처리가 없습니다(`web/`에서 `ctrlKey`·`metaKey` 검색 0건). 문서 전체 keydown은 작업 상태창의 Esc(`web/app.js:203-207`)뿐입니다. 채팅 입력칸 keydown(`web/app.js:1737-1747`)은 슬래시 메뉴 키, Esc, Enter만 다룹니다.
  - Android 앱: 헤더는 상태, 확인함, 모델, 음성 답변 순서입니다(`Screens.kt:541-543`, `HeaderLayout` 설명 `:549-551`). 앱에는 이벤트 버튼과 이벤트 창이 없습니다(`android/app/src/main`에서 '이벤트' 검색 0건).
- **개선 내용:**
  1. 웹 헤더에서 확인함 버튼을 이벤트 버튼 바로 왼쪽으로 옮깁니다(`#toggle-inbox`를 `#toggle-dev` 앞으로). 새 순서는 모델 선택, 새 세션, 박수 감지, 호출어, 음성 답변, 확인함, 이벤트입니다.
  2. Ctrl+E는 이벤트 창을 열고 닫습니다. 이벤트 버튼 클릭과 같은 동작입니다.
  3. Ctrl+I는 확인함을 열고 닫습니다. 확인함 버튼 클릭과 같은 동작(`openInbox`·`closeInbox`)입니다.
- **구현 때 확인할 충돌:**
  1. 확인됨(코드): 게이트웨이 웹 코드의 다른 키 처리와 겹치지 않습니다(위 '단축키').
  2. 추정: macOS 브라우저의 입력칸(`textarea`)에서 Ctrl+E는 줄 끝으로 이동(Emacs식 텍스트 키 바인딩)입니다. 단축키를 문서 전체에서 받아 기본 동작을 막으면, 채팅 입력칸(`#input`, `web/index.html:85`)과 쪽지 입력칸(`#memo-text`, `:67`)에서 이 이동이 사라집니다. 입력칸에 포커스가 있을 때 단축키와 줄 끝 이동 중 어느 쪽을 우선할지 구현 때 정합니다. 브라우저에서 실제로 확인하지 않았습니다.
  3. 추정: macOS의 Ctrl+I는 입력칸 기본 동작이 없는 것으로 봅니다. 확인하지 않았습니다.
  4. 추정: Windows·Linux의 Chrome·Edge에서 Ctrl+E는 주소창 검색으로 갑니다. Firefox에서는 Ctrl+E가 검색창으로 가고, Ctrl+I는 페이지 정보 창을 엽니다. 페이지가 `preventDefault`로 이 동작을 막을 수 있는지 브라우저마다 확인해야 합니다. macOS 브라우저는 이런 기능을 Cmd 조합에 두므로 Ctrl+E·Ctrl+I와 겹치지 않는 것으로 봅니다.
  5. 추정: 한글 자판에서는 `ev.key`가 영문자가 아닐 수 있습니다. 판정은 `ev.code`(`KeyE`, `KeyI`)로 하고, 한글 조합 중(`ev.isComposing`)에는 동작하지 않게 합니다.
  6. 확인됨(CSS): 900px 이하 폭에서는 이벤트 패널이 숨겨지므로 Ctrl+E가 화면에 변화를 만들지 않습니다. 이 폭에서 Ctrl+E를 무시할지 구현 때 정합니다.
  7. 대상 키는 Ctrl만입니다(사용자 지정). Cmd+E·Cmd+I와 Shift·Alt가 붙은 조합은 제외합니다(예: Ctrl+Shift+I는 개발자 도구).
- **관련 항목:** [12번](#12-웹-우상단-확인함이벤트-버튼의-활성비활성-상태를-색으로-표시)이 같은 두 버튼의 열림·닫힘 색과 상태 속성(`aria-expanded` 등)을 바꿉니다. 같은 버튼과 같은 파일을 바꾸므로 함께 구현하면 충돌이 줄어듭니다.
- **영향 범위:** 웹 `web/index.html`(버튼 순서)과 `web/app.js`(단축키). 서버·API 변경은 없습니다. Android 앱은 해당하지 않습니다. 앱에는 이벤트 버튼이 없어 버튼 순서를 바꿀 대상이 없고, 하드웨어 키보드 단축키도 대상이 아닙니다.
- **근거:** dev `f1dc502`의 `web/index.html:10`, `:52-60`, `:67`, `:85`, `web/app.js:203-207`, `:1737-1747`, `:1766`, `:2737-2757`, `:2795-2801`, `:2815`, `web/style.css:49`, `:215`, `:221`, `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:541-543`, `:549-551`.
- **담당:** 작업 b24a79ba(12번과 함께 구현). **예정:** 다음 운영 배포(번호 미정). **상태:** 수정 완료·배포 대기(dev 머지).

### 25. beta.9에서 게이트웨이 OMO 5.1.10-zgw → 5.1.19-zgw 교체 (사전 검증 결과)

번호 21~24는 버그 항목이 씁니다. 개선 항목은 25로 이어서 붙입니다.

- **요청:** "게이트웨이 종속 omo 버전 업데이트 beta 9 배포할 때 올릴 수 있게 최신 미리 테스트 해봐"(사용자). 대상은 작업 시작 때의 npm 최신 omo-ai 5.1.19(senpi 2026.10.10)로 고정했습니다.
- **5.1.17이 막힌 이유(확인됨):** 5.1.17에는 패치 매니페스트가 없었습니다. 그래서 야간 점검이 순정 5.1.17을 시험했고, 계약 테스트 4개가 실패했습니다(shared-auth 3개, `ask_user_question` 재전달 1개). `omo/blocked`에 5.1.17이 적혔습니다. 순정 5.1.19도 같은 4개가 실패합니다(`omo/checks/2026-10-05T13-54-45-041Z-5.1.19.json`).
- **후보:** `~/.zigmini-gateway/omo/5.1.19-zgw`. `buildPatched("5.1.19")`가 순정 `omo/5.1.19`에 `host/omo-check/patches/omo-5.1.19-*`를 적용해 만들었습니다. 패치별 상태는 `host/omo-check/patches/README.md` "OMO 5.1.19 gateway port"에 있습니다.
- **함께 바꾼 게이트웨이 코드:** 작업 라우터(`src/work.ts`)는 senpi가 닫히는 세션에 먼저 보내는 `agent_settled`(`reason: "session_closed"`)에서 세션을 다시 읽지 않습니다. session-reload 계약 테스트는 새 `list_sessions` `memory` 필드를 빼고 비교합니다. 두 변경은 5.1.10-zgw에서도 통과합니다.
- **검증 결과(2026-10-05):**
  - `check.ts 5.1.19`(`--accept` 없음): 연동 29/0, 단위 588/0, 통과(`omo/checks/2026-10-05T14-06-25-055Z-5.1.19-zgw.json`).
  - 최종 비교 소스 `efef70a`와 dev 머지 `763fcd5`는 같은 Git 트리입니다. 운영 기준 `test:all`은 unit 594/0, contract 68/0, 종료 코드 0입니다. 같은 트리의 후보는 unit 594/0, contract 67/1, 종료 코드 1입니다.
  - 후보 실패는 `compat.json`이 운영 5.1.10을 가리킨 `versions` 한 건입니다. 원인을 아는 실패도 통과로 바꾸지 않습니다. 판정은 **조건부 교체 가능**입니다. dev CI는 5.1.10-zgw 기준이므로 릴리스 PR에서 후보 기준 CI를 통과시켜야 합니다. 로그·SHA·CI 근거는 [기준 절차의 ee398023 사례](../host/omo-check/patches/README.md#ee398023-기준-사례)에 있습니다.
- **`compat.json`:** 5.1.10에 둡니다. 로컬 테스트는 `ZGW_OMO_BIN`이 없으면 `omo/current`(5.1.10-zgw)를 쓰므로, 지금 바꾸면 다른 작업의 `test:all`이 `versions` 테스트에서 실패합니다.
- **교체·복구:** [기준 문서의 별도 승인 후 교체와 복구](../host/omo-check/patches/README.md#별도-승인-후-교체와-복구)를 따릅니다. 후보 기준 릴리스 CI와 사용자 교체 승인이 먼저입니다. 사전 검증 완료만으로 배포·`--accept`·재시작하지 않습니다.
- **예약:** 2026-10-06 work `788baa8c`에서 `com.zigmini.omo-check` disable+bootout 완료. 현재 예약은 꺼져 있습니다. 기존 `--nightly`는 후보를 직접 적용할 수 있으므로 그대로 재개하지 않습니다. 항목 26의 경계를 따릅니다.
- **영향 범위:** 호스트 OMO(브리지가 띄우는 OMO)와 게이트웨이 컨테이너(`src/work.ts`). 앱 변경은 없습니다.
- **담당:** 작업 ee398023. **예정:** 0.7.0-beta.9. **상태:** 조건부 교체 가능·후보 CI와 교체 승인 대기.

### 26. OMO 임시 검증 전용 절차와 예약 재개 경계

- **요청:** 앞으로 04:00 버전 검증이 필요할 때도 ee398023처럼 패치와 교체 가능 여부까지만 검증합니다.
- **증상과 원인(확인됨):** 기존 `check.ts --nightly`는 테스트 통과 후 `applyVersion`에서 운영 링크와 `compat.json`을 바꾸고 native OMO를 재시작합니다. 검증 전용 요청과 기존 예약의 실행 범위가 다릅니다.
- **절차:** 상세 기준은 [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차) 한 곳에 둡니다. 게이트웨이 코드·테스트 수정은 적용 전 사용자 컨펌이 필요합니다.
- **영향 범위:** 호스트 검증 엔트리와 게이트웨이의 예약 작업 생성·보고·질문 전달 계약. 버전·운영 OMO 변경은 없습니다. 예약은 비활성으로 유지합니다.
- **담당:** 작업 02e31b40(기존 문서), 작업 14bc7a50(검증 전용 예약 자동화).
- **예정 버전:** 미정(dev 반영까지만 허가, 새 버전 배정 없음).
- **상태:** 수정 완료·운영 배포 대기. 기능 `a41b13a`, native 알림 수정 `574b6c1`. 타입·전체 단위/계약 및 수정 영향 검사 통과, 독립 gate APPROVE. 최신 command 4는 구현·검사·dev 머지/push까지만 허가했습니다. main 반영·배포·plist 교체·예약 활성화는 하지 않습니다.
- **추가 조건:** 04:00 최신 조회 결과를 마지막 검증 시도 버전과 비교합니다. 최초 기준은 기존 증거의 5.1.19입니다. 같은 버전 또는 조회 실패이면 새 검증을 시작하지 않습니다. 같은 버전의 실패·컨펌 대기는 기존 작업에서 처리합니다. 상세 알림·운영 변경 경계는 기준 문서에 둡니다.
- **근거:** work 02e31b40 사용자 확정 지시, work 788baa8c 예약 비활성 보고, `host/omo-check/check.ts`의 `main`·`applyVersion`·`installNightly`, 항목 25의 기존 검증 기록.

### 28. 앱 스와이프·웹 우클릭으로 이전 메시지 참조 태그를 채팅 입력창에 추가

번호 27은 버그 항목이 씁니다. 개선 항목은 28로 이어서 붙입니다.

- **요청:**
  - 앱: "게이트웨이 패치 예정에 항목 추가해줘. 앱에서 메시지 영역을 오른쪽에서 왼쪽으로 밀면 채팅 입력창에 태그가 되는거야. 그럼 이전 대화 내역을 쉽게 참조할 수 있지."
  - 웹: "웹에서는 메시지 우클릭하면 채팅 입력창에 태그되서 이전 대화 내역 쉽게 참조할 수 있게 해줘"
- **현재 불편(사용자 요청 기준):** 이전 대화에서 어떤 메시지를 참조하는지 채팅 입력창에 쉽게 지정하고 싶습니다.
- **원인(현행 조사 안 함):** 사용자 개선 요청을 기록합니다. 현재 앱·웹의 참조 기능 유무나 불편의 기술적 원인은 코드·실행으로 확인하지 않았습니다.
- **개선 내용:**
  - Android 앱: 메시지 영역을 오른쪽에서 왼쪽으로 스와이프하면 해당 메시지를 가리키는 참조 태그를 채팅 입력창에 추가합니다.
  - 웹: 메시지를 우클릭하면 해당 메시지를 가리키는 참조 태그를 채팅 입력창에 추가합니다.
  - 두 환경 모두 사용자가 이전 대화 내역의 특정 메시지를 쉽게 참조하는 것이 목적입니다.
- **미설계:** 참조 태그가 단순 텍스트 복사인지 원본 메시지 ID·내용을 연결하는지는 정하지 않았습니다. 대상 메시지의 역할, 태그 개수·제거 방식, 웹 우클릭 메뉴 방식도 미정입니다. 대화 전체 첨부는 이번 확정 요구가 아닙니다.
- **영향 범위:** Android 앱의 메시지 영역·채팅 입력창과 웹의 메시지 영역·채팅 입력창. 서버·API 변경 필요 여부는 구현 설계 때 확인합니다.
- **기록 범위:** 패치 예정 문서에 요청만 추가합니다. 구현 지시나 0.7.0-beta.9 포함 확정이 아닙니다.
- **근거:** 2026-10-06 이번 사용자 요청 2건(작업 d3c7f583, 명령 1·2). 명령 2가 앱 전용 범위를 앱·웹으로 확장했습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

## 운영 메모 (제품 버그 아님)

### 맥 adb 서버(포트 5037)로 무선 페어링·연결이 실패함

- **증상:** 맥에서 2026-09-26부터 떠 있는 adb 서버(포트 5037)는 휴대폰 무선 페어링·연결에서 `No route to host` 또는 `protocol fault`로 실패합니다. 작업 셸에서 띄운 별도 서버(`adb -P 5038`)는 성공합니다.
- **원인:** 추정. macOS 로컬 네트워크 권한(미확인).
- **현재 우회:** `android/README.md`의 별도 포트 adb 서버 절차(`adb -P 5038`)를 씁니다. 쓴 5038 서버는 작업 뒤 끕니다.
- **근거:** 배포 작업 837b46be, 릴리스 작업 2eb14a0d, 앱 설치 작업 9368a061 보고.
