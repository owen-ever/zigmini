# F1 계획 준수 감사 (work 2db2011d command28)

- 판정: **REJECT** (원판정. 증거만 고치면 됩니다. 제품 코드 결함은 없습니다)
- 재판정(R1·R2): **APPROVE**. 이 파일 끝의 "재판정" 절을 보세요.
- 검토자: 읽기 전용 검토자. 실제 프로세스 환경을 eval로 확인한 값은 PI_PROVIDER=anthropic-subscription, PI_MODEL=claude-opus-5-5입니다.
- 작성: 2026-11-19. 이 파일만 썼고 커밋하지 않았습니다. 검사는 다시 돌리지 않았습니다. 시험, 변이, scan, UI를 실행하지 않았고 `aside exec`도 쓰지 않았습니다.
- 계획: `~/Developer/zigmini-gateway/.omo/plans/agent-model348-middlebug-20261114.md` (F1 행 :278-280, todo 1–8, 고정 모델 계약 1–9, IS-1..5, command21 결정 :314-323, command24 결정 :325-330)
- 운영자 결정 입력: 계획 :316-323(q1–q4), `models/command21-fix2-tdd.json:13`(N5 = command27 option ga, follow-global DELETE), `execution-2db2011d/reaudit-impl.json:310-314`

## 대상

| 단위 | 작업트리 | 브랜치 | HEAD | 기준 |
| --- | --- | --- | --- | --- |
| A | `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-a-int` | `test/agent-model348-a-int` | `df106cdc` (부모 `6e30fae2` + `88268720`) | 기능 `feat/agent-model-picker-348` `9d931366` (`…-models`) |
| B | `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-b-int` | `test/slash-ime298-b-int` | `8092dd47` (merge `1667c828` = `0c34eae6` + `88268720`) | `fix/slash-ime-298` |

`git ls-remote origin dev`의 결과는 `88268720`입니다(확인함). 두 단위 모두 지금의 origin/dev를 포함합니다(`merge-base --is-ancestor`가 0을 돌려줌). 제출 뒤 origin/dev는 바뀌지 않았습니다.

## todo별 대조

| todo | 판정 | 근거 |
| --- | --- | --- |
| 1 서버 출처·대화별 읽기 | 충족(q2·N5로 바뀐 계약 기준) | 바뀐 경로는 `src/hub.ts`(+259), `src/main.ts`(+36)이고, 금지 경로 `src/agent/fields.ts`, `src/work.ts`, `src/agent/definition.ts`, `android/`, `host/omo-bridge`의 diff는 0개입니다(`git diff --name-only 88268720 df106cdc`). 계약 사례 A12, A01–A03·A05, A11, C21-q2, C27, A05 app port는 통합 test:all에서 모두 통과했습니다(`models/task5-int-test-all-rerun.raw.txt:7490-7495`). |
| 2 편집기 목록·쌍 저장 | 충족 | `web/agents.js`, `web/i18n/agents.js`, `test/unit/agent-web*`. 감시 비율과 변이는 `models/task-2-verify.json:203`, `models/task5-int-mutation/*agent-web*`(24/24, 12/12)에 있습니다. |
| 3 상단 지정모델·잠금 | 충족 | `web/app.js`, `web/i18n/main.js`, 새 `agent-model-web*` 파일. UI 8조합(32장, 40개 확인 항목)이 모두 통과했습니다(`models/task5-int-ui/report.json`). 언어 고정 시험은 `9d931366`에서 고쳤습니다. 바뀐 기대 조각은 더 엄격해졌습니다(`models/task5-int-verify.json` i18n_fix_9d931366). |
| 4 문서·변경 기록 | 충족 | manual/operator 영문·한국어판을 같은 수의 줄로 고쳤고(각 10줄), CHANGELOG와 patch-notes 347·348도 고쳤습니다. 내용은 `models/task-4-doc-review.md`, `reaudit-impl.json:201`에 있습니다. |
| 5 A 통합 gate | 충족(증거 결함은 아래 R2) | 첫 test:all은 종료 1로 끝났습니다. 원인은 A 자체의 언어 고정 시험이었고, `models/task5-int-failures.md`에 기록돼 있습니다. 고친 뒤 다시 돌린 test:all은 종료 0이고 5617 pass, 0 fail, 1 skip이며 contract 단계도 실행했습니다(`models/task5-int-rerun-gate.json`). 변이는 141/141, 생존 0입니다(`models/task5-int-gate.json` mutation). scan은 didScan:true, total 0입니다(`models/task5-int-scan.txt:2`, untracked). |
| 6 슬래시 IME 보호 | 코드 충족. 298 완료는 보류 | `web/slash.js`(+30), `web/app.js`(+15), 새 slash-ime 시험. 감시 비율은 0.75입니다(`slash/task-6-done.json:89`). |
| 7 슬래시 문서 | 충족 | manual 영문·한국어판을 각 4줄씩 고쳤고, CHANGELOG(+6)와 patch-notes 298도 고쳤습니다. A의 348 항목은 건드리지 않았습니다(command24 :330). |
| 8 B 통합 gate | 충족(증거 결함은 아래 R2) | test:all은 종료 0입니다. unit 5240/0, contract 304/0, skip 1입니다(`slash/task8-int-gate.json` testAll). 변이 slash-ime는 seed 737239907로 12/12입니다. scanAttempt2는 total 0입니다(`slash/task8-int-gate.json:265-268`). app.js의 두 연결이 모두 남아 있습니다(`slash/task8-int-verify.json` C3). `8092dd47`은 `e0eecd3e` 뒤에 증거 파일 3개만 바꿨습니다(드리프트 없음). |

## 고정 계약과 운영자 결정 대조

| 항목 | 결과 |
| --- | --- |
| 계약 1, 7 (무쿼리 main GET/PUT, `model.changed`) | 유지됩니다. 포착해 둔 `models/main-contract-before.json`과의 심층 비교 A12가 통과했습니다(raw:7490). |
| 계약 2·3 (scoped GET, 미시작 열기 0회) | A05·A11이 통과했습니다(raw:7491-7492). |
| 계약 6 → q2 | non-main 400을 대화별 `PUT /api/model?conv=`로 대체했고, C21-q2가 통과했습니다(raw:7493). |
| q1 (지정 시 잠금, 해제하면 그 대화만) | C21-q1과 C27이 통과했습니다(raw:1918, :7494). |
| q3 (기록 없는 옛 세션이고 정의 모델도 없으면 전역 상속) | `models/command21-tdd.json:116`의 사례와 계약 A01이 통과했습니다. |
| q4 (defaults.md = 지정) | 계약 A01은 공통 기본값이 있을 때 main만 전역 변경을 받는지 확인합니다(`command21-fix2-tdd.json:30`). |
| N5 (follow-global DELETE, 대화 삭제 때 선택 제거) | `src/store.ts`에 `deleteSetting`을 더했고(+4) C27이 통과했습니다. Android 변경은 없고, 이유는 `command21-fix2-tdd.json:14`에 있습니다. |

## 실엔진 계약 사례

기능 브랜치의 tdd 기록에는 깨끗한 환경에서 실엔진 계약 파일이 `omo_requester_unavailable`로 붙지 못했다고 적혀 있습니다(`command21-fix2-tdd.json:26`, `command21-fix3-tdd.json:92`). 그래서 그때는 통과로 주장하지 않았습니다. 이후 통합 트리의 test:all은 test-split 계약 엔진으로 이 사례를 실제로 실행했고 모두 통과했습니다. 근거는 `task5-int-test-all-rerun.raw.txt`입니다. stale QA 11/12/13 (:7487), gateway cold recovery (:7660), same-model cold reattach 두 건 (:7754-7755), ordinary gateway restart (:7860)이 통과했고, `omo_requester_unavailable`은 0줄입니다. A에서 남은 실엔진 공백은 없습니다.

## 298 실제 기기 확인

- 상태: **미완료, 운영자 확인 대기**입니다. command24 결정(계획 :329)에 따라 298은 완료로 세지 않습니다. 운영자의 기기 결과(맥 Safari·Chrome 한글 IME, 폰 가상 키보드)는 어떤 증거 폴더에도 없습니다(grep 확인). 절차서는 `execution-2db2011d/bug298-device-check.md`에 있습니다.
- B의 코드와 gate는 위와 같이 충족합니다. 그러나 IS-5와 B 단위의 완료 주장은 운영자 결과를 받기 전까지 할 수 없습니다. 이 항목은 소유 todo로 되돌릴 결함이 아니라 최종 수락 조건입니다.

## 반려 사유 (REJECT)

### R1. 접점표 `final/interfaces.md`가 낡았고 구현과 어긋남 (차단)

- 계획 :156, :273, :280은 F1이 `final/interfaces.md`의 계약·구현을 실제 파일과 대조하라고 정합니다. IS-4의 증거도 이 파일입니다(:307).
- 실제 파일은 `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-models/.omo/evidence/agent-model348-middlebug-20261114/final/interfaces.md` 하나뿐입니다(2026-11-15, untracked). A·B 통합 트리에는 이 파일이 없습니다(`git ls-files` 결과 0건).
- 내용이 지금 구현과 어긋납니다.
  - :23의 "Scoped change rejection … Return 400"은 q2로 대체된 계약입니다. 지금 구현은 대화별 PUT을 받아들입니다(C21-q2).
  - follow-global `DELETE /api/model?conv=`(N5) 행이 없습니다.
  - :25-27의 task 2·3 행과 A/B 통합 행이 "Implementation SHA … pending"으로 남아 있습니다. 최종 SHA `df106cdc`·`8092dd47`이 들어 있지 않습니다.
- 계획 :280에 따라 드리프트를 통과로 셀 수 없습니다.
- 고칠 소유자: 실행 오케스트레이터(todo 5·8의 인계 증거). 제품 코드는 고치지 않아도 됩니다.

### R2. 단위 manifest가 최종 트리에 없음 (차단)

- 계획 :82, :239, :280은 `models/manifest.md`와 `slash/manifest.md`를 요구합니다. 내용은 계획 SHA, 구현 SHA, 명령, 종료 코드, 출력 경로, 정리이고, attempt 폴더의 증거를 연결해야 합니다.
- A·B 통합 트리에는 두 파일이 모두 없습니다. 있는 것은 옛 판뿐입니다.
  - `…-w4-t5/…/models/manifest.md`(2026-11-17, 기준 `39614d03`, `ffd751c7`)는 command21 이후 커밋 `aa4f88e5`, `493b086a`, `6e30fae2`, `9d931366`과 통합 `df106cdc`를 담지 않습니다.
  - `…-w3-t8/…/slash/manifest.md`(2026-11-15, 기준 `1a61b118`)는 `0c34eae6`, `1667c828`, `8092dd47`을 담지 않습니다.
- `task5-int-gate.json`·`task8-int-gate.json`에 명령과 종료 코드가 있지만, todo 1–3의 happy/failure 증거를 연결하지는 않습니다. 그 증거는 각 attempt 작업트리에만 있습니다(`w1-t1/models/task-1-happy.json`, `task-1-failure.json`, `w1-t2/models/task-2-happy.json`, `w2-t3/models/task-3-failure.json`).
- command21 이후의 검증 증거 `command21-verify.json`, `command21-fix2-verify.json`, `command21-fix3-verify.json`, `a-editor-types-repair-verify.json`도 `…-models` 작업트리에 untracked로만 있습니다.
- 고칠 소유자: 실행 오케스트레이터. 각 통합 트리에 최종 SHA 기준 manifest를 두고 위 경로를 연결하면 됩니다. 검사를 다시 돌릴 필요는 없습니다.

## 차단이 아닌 참고

- 통합 merge 커밋 `df106cdc`와 다시 돌린 test:all 트리가 같다는 것을 트리 해시로 입증하지 못합니다(`task5-int-verify.json` N3, 추정상 증거 파일만 더해짐). manifest에 트리 해시를 함께 적으면 해소됩니다.
- `models/task5-int-scan.txt`는 untracked이고 커밋 SHA가 없습니다(N2).
- 계획 허용 경로 밖의 변경이 있습니다. `src/store.ts`(+4)는 N5 결정에서 나온 변경입니다. `web/index.html`(+4/-1)과 `web/style.css`(+4/-2)는 todo 3의 지정 표시 자리를 위한 변경입니다. 범위를 넓힌 것으로 보지 않았습니다.
- 첫 UI 실행에서 `aside exec`를 한 번 잘못 썼습니다(`task5-int-gate.json:161`). 이미 기록돼 있고 다시 쓰지 않았습니다.
- 낮은 잔여 R1과 R2(followGlobal 표식 정리 시점)는 `command21-fix3-verify.json` residual_low에 후속 후보로 기록돼 있습니다.

## 다시 제출할 때 볼 것

1. A·B 통합 트리 각각의 `final/interfaces.md`(또는 공통 1부)에 q2 대화별 PUT 행, N5 DELETE 행, 최종 SHA `df106cdc`·`8092dd47`이 들어갔는지 봅니다.
2. `models/manifest.md`와 `slash/manifest.md`가 최종 SHA, 트리 해시, gate JSON, attempt 증거 경로를 연결하는지 봅니다.
3. 위 두 가지가 맞으면 F1은 APPROVE할 수 있습니다. 298은 운영자의 기기 결과를 받기 전까지 미완료로 따로 남습니다.

## 재판정 (R1·R2만, 2026-11-19)

- 판정: **APPROVE**
- 범위: 위 R1·R2만 다시 봤습니다. 읽기 전용으로 봤고, 검사를 다시 돌리지 않았습니다. `aside exec`도 쓰지 않았습니다. 위의 원판정 기록은 그대로 둡니다.
- 환경: PI_PROVIDER=anthropic-subscription (원판정 때 eval로 확인한 같은 세션)

### 대상 커밋

| 단위 | 커밋 | 부모 | 바뀐 파일 | 제품 코드 diff |
| --- | --- | --- | --- | --- |
| A | `d2c2e842` | `df106cdc` | `final/interfaces.md`, `models/manifest.md` 추가(2개) | 0개 (`git diff df106cdc d2c2e842 -- . ':!.omo'`가 빈 결과) |
| B | `5c247301` | `8092dd47` | `slash/manifest.md` 추가(1개) | 0개 (`git diff 8092dd47 5c247301 -- . ':!.omo'`가 빈 결과) |

두 커밋 모두 작성자와 커미터가 owen-ever <215776236+owen-ever@users.noreply.github.com>입니다. 커밋 메시지에 scan 결과(didScan true, revision 6, total 0)가 적혀 있습니다. scan 원본 출력 파일은 보지 않았고, 이 값은 커밋 메시지에서 옮긴 것입니다(미확인).

### R1 접점표: 해소

`<a-int>/.omo/evidence/agent-model348-middlebug-20261114/final/interfaces.md`가 이제 A 트리에 커밋돼 있습니다. 원판정이 지적한 세 가지를 실제 코드와 대조했습니다(`git show df106cdc:<파일>`).

1. 옛 "Scoped change rejection 400" 행은 "q2 대화별 변경" 행으로 대체됐습니다. 실제 코드와도 맞습니다.
   - `src/main.ts:1061-1064`: non-main `conv`를 scope로 받습니다.
   - `src/hub.ts:1311-1312`: `setConversationModel`이 `requireUndesignatedAgent`를 먼저 부릅니다.
   - `src/hub.ts:1355-1357`: 숨은 대화나 없는 대화는 `unknown_conversation`이 됩니다.
2. N5 DELETE 행과 follow-global 표식 행이 들어갔습니다. 실제 코드와도 맞습니다.
   - `src/main.ts:1078-1080`: DELETE 경로가 있습니다.
   - `src/hub.ts:1332-1333`: `clearConversationModel`이 있습니다.
   - `src/hub.ts:559,561`: 설정 키 두 개가 정의돼 있습니다.
   - `src/hub.ts:3972-3981`: 우선순위가 지정 > 대화별 선택 > 표식이고, 표식은 한 번 쓰고 지웁니다.
   - `src/hub.ts:1454-1458`: 대화를 지우면 선택도 지웁니다.
   - `src/store.ts:3086-3088`: `deleteSetting`이 있습니다.
   - `web/app.js:2212-2222`: `scopedPut`, `followGlobal`, DELETE/PUT 분기가 있습니다.
3. "pending"으로 남았던 SHA가 최종값으로 채워졌습니다.
   - A `df106cdc`의 트리 `9dda5b01…`과 B `8092dd47`의 트리 `f6d970dc…`를 `git rev-parse`로 확인했고, 값이 일치합니다.
   - A·B는 서로 조상이 아닙니다. `merge-base --is-ancestor` 0c34eae6→df106cdc, 6e30fae2→8092dd47 둘 다 종료 1로 일치합니다.
   - B 슬래시 위치도 맞습니다. `web/slash.js:71`에 `slashComposition`, `web/app.js:23`에 import, `:2771`에 `slashIme`, `:2812-2813`에 리스너가 있습니다.
   - "B에는 A의 `?conv` 모델 연결이 없음"도 맞습니다. B `web/app.js`에서 `api/model?conv`는 0건이고, `conv=` 4건은 commands·voice 경로입니다. A `web/app.js`에서 `slashIme`도 0건입니다.
- 옛 접점표(`…-models` 작업트리, untracked)는 지우지 않았습니다. 대신 새 파일 머리말에 대체 관계를 밝혔습니다. 승인 계획 해시와 지금 계획 파일 해시를 나눠 적었고, 바뀐 이유를 추정으로 표시했습니다. 이 처리는 적절합니다.
- 합친 A+B 트리의 검증이 없다는 점을 "추정"과 "dev 반영 단계의 일"로 정직하게 표시했습니다. 계획 범위(dev 반영은 별도 허가, :294-298)와 맞습니다.

### R2 단위 manifest: 해소

- A `models/manifest.md`: 최종 SHA, 트리 해시, 커밋 체인 11개, todo 1–5별 이 트리의 증거와 attempt 폴더 증거(`w1-t1`, `w1-t2`, `w2-t3`, `w3-t4`, `w4-t5`)를 연결합니다. 원판정 때 확인한 파일과 같은 경로입니다. command21 검증 파일 3개와 `a-editor-types-repair-verify.json`도 경로와 판정을 연결합니다. gate 표에 명령, 종료 코드, 합계, seed, 증거 경로가 있습니다. 첫 test:all(종료 1)은 "대체됨"으로 표시했습니다.
- B `slash/manifest.md`: 최종 SHA, 트리 해시, 커밋 체인 6개, todo 6–8 증거와 attempt 폴더, gate 표가 있습니다. scan 1회차(total 1)는 "대체됨", 2회차(total 0)는 "현재"로 표시했습니다. 시험한 트리 `1667c828` 뒤의 커밋이 증거 파일만 바꿨다는 점도 원판정 대조(e0eecd3e→8092dd47은 증거 3개만 바뀜)와 맞습니다.
- 두 manifest의 수치는 원판정 때 읽은 gate·verify 파일의 값과 같습니다. A는 5617/0/1, 141/141이고, B는 5240, 304/1/0, 12/12, seed 737239907입니다.

### 남은 참고 (차단 아님)

- 시험한 merge index 트리와 `df106cdc` 트리가 같다는 것은 여전히 해시로 입증하지 못합니다. manifest가 이를 "추정"으로 표시했으므로 숨긴 주장은 아닙니다.
- `models/task5-int-scan.txt`, `models/task5-int-verify.json`과 command21 검증 파일은 여전히 untracked입니다. manifest는 이 사실을 밝히고 경로를 연결합니다.
- **298 실제 기기 확인은 여전히 미완료입니다.** 이는 F1 판정 밖의 운영자 수락 조건입니다(command24, 계획 :329). F1 APPROVE는 298 완료를 뜻하지 않습니다.

### 결론

R1과 R2는 실제 파일과 지금 코드 기준으로 모두 해소됐습니다. 제품 코드는 바뀌지 않았습니다. F1 계획 준수 감사는 **APPROVE**입니다. 298은 운영자의 기기 결과를 받기 전까지 따로 미완료로 남습니다.
