# 패치 예정 노트

다음 패치에서 고칠 버그와 알려진 한계를 릴리스 노트 형식으로 적습니다.

- 기준: `v0.7.0-beta.6`(main `cc53d5a`)과 dev `48c547c`. 작성일 2026-10-04.
- 이 문서는 "무엇을 언제 고칠지"를 적습니다. 원인 조사의 긴 기록은 [`docs/open-issues.md`](open-issues.md)에 둡니다.
- 출하된 변경은 [`CHANGELOG.md`](../CHANGELOG.md)에 적습니다. 항목을 고쳐 출하하면 이 문서에서 지우고 CHANGELOG의 해당 버전 절에 적습니다.
- 원인 표시: **확인됨**은 코드·로그로 확인한 원인입니다. **추정**은 확인하지 않은 원인입니다. **미확인**은 근거를 다시 찾지 못한 사실입니다.
- 시각은 KST로 적습니다. CI 시각만 UTC(Z)입니다.

## 다음 패치 예정 (0.7.0-beta.7 이후)

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 1 | GitHub CI contract 작업 실패 | 수정 중 | beta.7 예정 | d43fa508 |
| 2 | 일하는 작업이 '확인 중'/'하위 작업 대기'로 보임 | 수정 완료·배포 대기 | beta.7 예정 | 18d65122 |
| 3 | main 질문의 recheck 요청을 대체 처리할 수 없음 | 미착수 | 미정 | 미배정 |
| 4 | 확인함 삭제 때 `decision_cancel_not_sent` 오류 기록 | 미착수 | 미정 | 미배정 |
| 5 | 작업 세션의 `zgw_work_report kind=question`이 403으로 거절됨 | 미착수 | 미정 | 미배정 |
| 6 | Android 좁은 화면에서 한국어가 글자 단위로 줄바꿈 | 미착수 | 미정 | 미배정 |
| 7 | 웹 390px 폭에서 '중단' 버튼이 입력창 안내 문구를 좁힘 | 미착수 | 미정 | 미배정 |
| 8 | 작업 감시자의 알려진 한계와 이전 앱 호환 | 수정 완료·배포 대기(앱 업데이트 필요), 한계 2건 미착수 | beta.7 예정(앱), 한계는 미정 | 18d65122(배포), 한계는 미배정 |
| 9 | `zgw.set_model`이 미뤄진 모델 전환을 성공으로 알림 | 미착수 | 미정 | 미배정 |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음 | 미착수(우회 절차만 있음) | 미정 | 미배정 |
| 11 | Opus main 압축 대책의 운영 검증 미완 | 일부 해결, 검증 대기 | 미정 | 미배정 |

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
- **담당:** d43fa508. **예정:** beta.7 예정. **상태:** 수정 중.

### 2. 일하는 작업이 '확인 중'/'하위 작업 대기'로 보임

- **증상:** 작업 상태창에서 실제로 일하는 작업이 '확인 중' 또는 '하위 작업 대기'로 보입니다.
- **원인:** 확인됨(main 관찰). 작업이 하위 작업 결과를 받아 다시 일을 시작해도 게이트웨이에 `agent_start` 신호가 오지 않는 경우가 있습니다. 예: 작업 18d65122, 2026-10-03 22:31Z. 이 관찰 기록 자체는 이 문서 작성 중에 다시 확인하지 못했습니다(미확인).
- **영향 범위:** 웹과 앱의 작업 상태 표시만 틀립니다. 저장된 작업 상태와 작업 실행은 바뀌지 않습니다.
- **해결:** 작업 감시자(`src/work-watch.ts`, 설계 `docs/work-watcher-design.md`)가 작업 세션의 이벤트와 senpi-task의 `omo.task.updated`로 상태를 판정합니다. dev `e1d0874`에 머지됐습니다. 운영에는 아직 배포하지 않았습니다.
- **근거:** dev `e1d0874`(작업 18d65122), `CHANGELOG.md` Unreleased의 작업 감시자 항목.
- **담당:** 18d65122. **예정:** beta.7 예정(dev→main PR 대기). **상태:** 수정 완료·배포 대기.

### 3. main 질문의 recheck 요청을 대체 처리할 수 없음

- **증상:** main이 낸 질문에 recheck 요청이 오면, 그 결정을 대체하는 보고를 할 수 없습니다. 옛 결정(예: `8462912a`)이 `live`/`submitted` 상태로 확인함에 남습니다. 사용자가 직접 삭제해야 합니다.
- **원인:** 일부 확인됨. 브리지 확장 `host/omo-bridge/task-control.ts:50`(`mainDecisionEntry`)은 main 결정 보고에 `details.replaces_decision_id`와 `details.submission_id`를 요구합니다. 둘 중 하나가 없으면 `main_question_command_required`로 거절합니다. 이 두 값이 recheck 경로에서 왜 없는지는 추정 단계입니다.
- **영향 범위:** main이 낸 질문의 확인함 항목. 남은 항목은 삭제(확인함 → 삭제)로만 닫힙니다.
- **근거:** `host/omo-bridge/task-control.ts:49-50`. 결정 ID `8462912a`는 저장소 증거에서 다시 찾지 못했습니다(미확인, main 보고).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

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
- **근거:** `docs/work-watcher-design.md` "하위 작업 상태의 출처와 한계", `CHANGELOG.md` Unreleased("Older apps drop items in the two new states"), 작업 18d65122 보고.
- **담당:** 18d65122(앱 업데이트는 beta.7 배포), 한계 1·2는 미배정. **예정:** 3은 beta.7 예정, 1·2는 미정. **상태:** 3은 수정 완료·배포 대기, 1·2는 미착수.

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

## 개선 예정

버그가 아닌 개선 항목입니다. 번호는 위 목록에 이어서 붙입니다.

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 12 | 웹 우상단 '확인함'·'이벤트' 버튼의 활성/비활성 상태를 색으로 표시 | 미착수 | 미정 | 미배정 |
| 13 | 채팅 텍스트를 드래그해 선택하면 자동 복사 (웹·앱) | 미착수 | 미정 | 미배정 |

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
  - 웹: 채팅 메시지는 일반 DOM 텍스트입니다. 메시지 행은 `web/app.js:301`(`messageRow`)이 만들고, 본문은 `web/app.js:348`(`.msg-text`)과 `renderMarkdown`(`web/app.js:338`)이 넣습니다. `web/style.css`에는 `user-select` 규칙이 없으므로 브라우저 기본 드래그 선택은 됩니다. 그러나 웹 코드에는 자동 복사가 없습니다. 클립보드 쓰기(`navigator.clipboard`), 선택 이벤트(`selectionchange`, `mouseup`), 복사 버튼이 모두 없습니다. 클립보드 코드는 붙여넣기용(`web/app.js:1478`, `web/memo.js:169`)뿐입니다. 지금은 사용자가 선택 뒤 직접 복사(Ctrl/Cmd+C)해야 합니다. 웹에서 자동 복사처럼 보인 경험이 있다면 운영체제나 브라우저 확장의 동작일 수 있습니다(미확인).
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

## 운영 메모 (제품 버그 아님)

### 맥 adb 서버(포트 5037)로 무선 페어링·연결이 실패함

- **증상:** 맥에서 2026-09-26부터 떠 있는 adb 서버(포트 5037)는 휴대폰 무선 페어링·연결에서 `No route to host` 또는 `protocol fault`로 실패합니다. 작업 셸에서 띄운 별도 서버(`adb -P 5038`)는 성공합니다.
- **원인:** 추정. macOS 로컬 네트워크 권한(미확인).
- **현재 우회:** `android/README.md`의 별도 포트 adb 서버 절차(`adb -P 5038`)를 씁니다. 쓴 5038 서버는 작업 뒤 끕니다.
- **근거:** 배포 작업 837b46be, 릴리스 작업 2eb14a0d, 앱 설치 작업 9368a061 보고.
