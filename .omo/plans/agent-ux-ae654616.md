# agent-ux-ae654616 - Work Plan

## TL;DR (For humans)

**Who this is for and what changes for them:** 에이전트를 만들고 쓰는 운영자입니다. 만들기 화면에서 바로 파일을 올리고, 쓰던 내용을 잃지 않고, 정의가 바뀌면 눈에 띄는 버튼 하나로 새 세션에 적용합니다. 에이전트는 파일 이름을 듣지 않아도 올린 자료를 찾아 읽고, 결과물은 정해진 결과물 폴더에 남깁니다.

**What you'll get:** 정리된 만들기·편집 화면(스키마 칸 제거, 쓰기 안내, 스킬 체크 목록, 임시 저장·불러오기, 할 수 있는 일/없는 일), 새 업로드 UI(여러 파일, 끌어다 놓기, 진행 표시, 파일별 삭제·되살리기), 정확한 정의 변경 표시와 "지금 적용", 에이전트 이름·아이콘으로 보이는 대화, 파일 목록 자동 알림, 결과물 폴더와 내려받기, 일일 기록 누락 알림, 되살리기 ID 충돌 해결, 앱 전체 첫 사용 투어, 영어·한국어 사용자 문서.

**Why this approach:** 파일 목록은 매 턴 확장이 직접 읽어 지시문 끝에 붙입니다. 그래서 세션 시작과 업로드 직후 모두 별도 알림 경로 없이 맞습니다. 정의 비교는 확장이 실제로 읽은 정의의 해시를 기준으로 바꿔 "저장된 정의 ≠ 지금 세션 정의"를 항상 잡습니다.

**What it will NOT do:** Android 앱의 에이전트 대화(26), 지그→에이전트 일 넘기기(25, 확장 지점만 기록), 값 출처 표시와 칸 위치(2, 5) 변경은 하지 않습니다. dev 머지·배포·운영 변경은 이 계획의 실행 범위가 아닙니다.

**Effort:** XL
**Risk:** Medium - 확장(host/omo-bridge) 쓰기 정책 변경과 정의 해시 기준 변경이 열린 세션 동작에 닿습니다.
**Decisions to sanity-check:** 결과물 폴더 `knowledge/outputs/`, 임시 저장은 게이트웨이(`~/.zigmini/agents/.drafts/`), 투어는 앱 전체, 일일 기록은 에이전트가 계속 쓰고 누락 알림을 더함(형님 2026-11-04 답).

Your next move: 고정밀 검토 통과 뒤 `/ulw-execute agent-ux-ae654616 --worktree <새 작업 폴더>`로 실행합니다. Full execution detail follows below.

---

> TL;DR (machine): XL, Medium risk; 27 web/server/extension/doc todos in 5 waves + F1-F4; base origin/dev 15cabaaa (evidence re-grounded 2026-11-05 from 959e1606).

## Scope
### Affected user and ideal state

**Affected user:**
1. 운영자(웹, 데스크톱·폰 폭): 에이전트를 만들고, 파일을 올리고, 정의를 고치고, 대화합니다. 지금은 스키마 칸·새 세션 표시·업로드 안내가 헷갈립니다(버그 283·284·285).
2. 에이전트 세션(엔진 확장 `host/omo-bridge/agent-control.ts`가 지시문과 도구 권한을 정함): 지금은 올린 파일 목록을 모르고, `knowledge/` 어디에나 씁니다.
3. 다음 작업 개발자: 25번(지그→에이전트 일 넘기기)을 막지 않는 확장 지점이 필요합니다.

조사 근거(처음 origin/dev 959e1606에서 조사, 2026-11-05에 origin/dev 15cabaaa로 다시 맞춤, 확인됨): 아래 표의 근거 열. 다시 맞춘 내용은 아래 "Re-grounding 2026-11-05" 절에 있습니다. 화면 캡처: `.omo/evidence/agent-ux-ae654616/{d-create,m-create,d-edit,d-edit-files,m-edit-files,d-agent-chat}.png`(격리 게이트웨이, 포트 8793).

| Row | Statement | Reason |
| --- | --- | --- |
| IS-1 | 만들기·편집 화면에 스키마 버전 칸이 없고, 저장 파일에는 항상 `schema: 1`이 들어갑니다. | 바꿀 일이 없는 값이 편집 칸으로 보여 오해를 만듭니다(버그 285 원인 4). |
| GAP-1 | 지금 `schema`는 number 칸으로 보입니다(`src/agent/fields.ts:14`, 캡처 d-create.png). | 사용자가 내용 변경 때 올려야 하는 번호로 읽습니다. |
| IS-2 | 역할 지시문 칸에 담당 범위·할 일·하지 않을 일·호칭 덮어쓰기 쓰기 안내가 보이고, 지시문에 적은 호칭이 실제로 이깁니다. | 무엇을 써야 할지 모르면 빈 정의가 됩니다. |
| GAP-2 | 안내는 한 줄 설명뿐이고(`web/i18n/main.js` `agents.roleInstructions.note`), 호칭 지시문이 정의 본문 뒤에 붙어 "규칙대로 닉네임으로 부르라"고 덮습니다(`host/omo-bridge/agent-control.ts:219`, `src/profile-prompt.ts:41`). | 안내대로 써도 호칭 덮어쓰기가 안 될 수 있습니다. |
| IS-3 | 규칙 스위치 이름이 "공통 규칙", "오버라이드 규칙"입니다(영어 "Shared rules", "Override rules"). | 형님 지정 이름. |
| GAP-3 | 지금 "게이트웨이 규칙 포함", "설치 규칙(rules.md) 포함"(`web/i18n/agents.js:14-15,37-38`). | 이름 불일치. |
| IS-4 | 셸·코드 실행 칸 옆에 금지 이유와 할 수 없는 일이 보입니다. | "(금지)"만으로는 이유를 모릅니다. |
| GAP-4 | 라벨 "(금지)"만 있음(`web/i18n/agents.js` `agents.field.tools.bash/eval.label`). | 설명 없음. |
| IS-5 | 허용 스킬은 설치된 스킬 목록에서 체크로 고르고, 목록에 없는 기존 값도 잃지 않습니다. | 이름을 외워 쓰면 틀립니다. |
| GAP-5 | textarea 글자 입력(`web/app.js` `renderEditorRow`, `widget:"skills"`). | 오타·누락. |
| IS-6 | 만들기 중 쓴 내용이 게이트웨이에 자동 임시 저장되고, 다른 기기에서도 "만들던 내용 불러오기"로 엽니다. | 창을 닫거나 새로고침해도 잃지 않습니다. |
| GAP-6 | 편집 상태는 메모리뿐(`agentView.editor`, `web/app.js:4618` 근처). | 닫으면 사라집니다. |
| IS-7 | 만들기 화면에서도 파일을 고를 수 있고, "만들기"를 누르면 정의 생성 뒤 파일이 이어서 올라갑니다. | 저장 뒤에만 되는 것을 모릅니다. |
| GAP-7 | 파일 절은 `editor.kind==="agent"`일 때만 그립니다(`web/app.js:5048-5049`). | 만들기 화면에 업로드 없음. |
| IS-8 | 파일 절에 실제 위치(`knowledge/source/`, `knowledge/outputs/`)가 보이고, 에이전트도 같은 위치를 압니다. | 어디에 들어가는지 알아야 합니다. |
| GAP-8 | 위치는 설명 문장에만 섞여 있음(`agents.files.note`, `web/i18n/main.js:485`). | 눈에 띄지 않음. |
| IS-9 | 여러 파일을 한 번에 고르거나 끌어다 놓아 올리고, 파일마다 진행·성공·실패가 보입니다. | 자료는 보통 여러 개입니다. |
| GAP-9 | `input type=file` 하나, `multiple`·drop 없음(`web/app.js:4990-4994`). | 한 번에 하나. |
| IS-10 | 업로드는 "올렸습니다. 에이전트가 바로 씁니다(새 세션 필요 없음)"로 알리고, 정의가 그대로인 저장은 "바뀐 정의가 없습니다"로 알립니다. 파일 칸에 "올리면 바로 저장되고 에이전트가 바로 씁니다"가 보입니다. | 버그 285. |
| GAP-10 | 저장은 늘 `agents.saved`(`web/app.js:5135`), 업로드 안내는 적용 시점을 말하지 않음(`web/app.js:5179`). | 새 세션이 필요한지 모름. |
| IS-11 | 파일마다 삭제 버튼이 있고, 삭제한 파일은 30일 동안 보관되어 되살릴 수 있습니다. 30일이 지나면 설정의 "정리" 목록에 후보로 나오고, 운영자가 고르면 macOS 휴지통으로 옮겨집니다. | 휴지통 규칙과 일관(정리 기능 개선 66·버그 286의 동작). |
| GAP-11 | 파일 삭제 없음(`web/app.js:4980-4987`, `src/agent/api.ts:145`). | 잘못 올린 파일을 못 지움. |
| IS-12 | 업로드 UI는 버튼·끌어다 놓기 영역·진행 표시를 갖춘 다른 화면과 같은 스타일입니다. | 형님: "대충, 임시방편 없다." |
| GAP-12 | 브라우저 기본 파일 선택 칸(`web/app.js:4989-4992`, 캡처 d-edit-files.png). | 스타일 불일치. |
| IS-13 | 정의가 바뀌면 대화 머리줄에 상태 글자 "정의가 바뀌었습니다"(버튼 아님)가 보이고, 오른쪽 위 새 세션 버튼이 강조되어 "새 세션으로 적용"을 말합니다. 설명은 마우스 없이도 보입니다. | 버그 283, C12·C15. |
| GAP-13 | 상태 배지가 버튼이고 설명은 `title`뿐(`web/index.html:63`, `web/style.css:625-627`, `web/app.js:4722,5241`). 같은 일을 하는 요소가 둘(`web/app.js:2306`, `5148`). | 누를 수 있는지 모름, 중복. |
| IS-14 | 저장된 정의와 지금 세션의 정의가 다르면 재시작·재부착·엔진 재시작 뒤에도 항상 표시합니다. | C13. |
| GAP-14 | `appliedSha===null`이면 늘 false(`src/agent/api.ts:41-46`). 해시는 게이트웨이가 열 때 계산하고(`src/hub.ts:2903,3009`), 확장은 따로 정의를 다시 읽어(`host/omo-bridge/agent-control.ts:159`) 둘 사이 저장이 끼면 어긋납니다. 재부착(`attached:true`)은 기록하지 않습니다(`src/hub.ts:3007`). | 놓치는 경우가 있음. |
| IS-15 | 편집 창에서 정의 저장 뒤 "지금 적용" 버튼으로 바로 새 세션을 엽니다. | C14. |
| GAP-15 | 없음. | 대화창으로 돌아가야 함. |
| IS-16 | 에이전트 대화의 말풍선 이름(1순위), 말풍선 아바타·사이드바 프로필(2순위)이 그 에이전트 이름·아이콘입니다. main은 지그 그대로입니다. | 버그 284. |
| GAP-16 | 전역 `agentName`, `bubbleIconUrl()` 사용(`web/app.js:176-188,584,657,903,1054,1087`, `web/index.html:47-52`). | 구분 불가. |
| IS-17 | 에이전트는 세션 시작과 매 턴에 `source/`·`outputs/` 파일 목록을 받아, "올린 자료 정리해 줘"만으로 파일을 찾아 읽습니다. | D17. |
| GAP-17 | 지시문에 파일 목록 없음(`host/omo-bridge/agent-control.ts:179-199`), 폴더 목록 도구 없음(`:43`). | 이름을 말해야 읽음. |
| IS-18 | MEMORY.md가 세션 시작 때 주입됨이 시험으로 고정됩니다. | D18(이미 동작: `agent-control.ts:189-197`). |
| GAP-18 | 차이 없음(확인됨): 동작과 회귀 시험이 이미 있음(`agent-control.ts:189-197`, `test/unit/agent-control.test.ts:27-42`). | 확인만 하고 고치지 않음. |
| IS-19 | 에이전트가 일일 기록을 빠뜨리면 다음 턴 지시문에 짧은 알림이 붙고, 편집 화면에 "마지막 일일 기록 날짜"가 보입니다. 게이트웨이는 기록을 대신 쓰지 않습니다. | D19 형님 답: 지금대로 + 놓치지 않을 방법. |
| GAP-19 | 규칙 문장만 있음(`agent-control.ts:45-46`). | 빼먹어도 아무도 모름. |
| IS-20 | 편집 화면에 결과물(`knowledge/outputs/`) 목록과 파일별 내려받기가 있습니다. | E20. |
| GAP-20 | 결과물 폴더·내려받기 없음. | 결과를 꺼낼 수 없음. |
| IS-21 | 에이전트는 `source/`에 못 쓰고, `outputs/`·`notes/`·`MEMORY.md`에만 씁니다. | E21 + 형님 결정. |
| GAP-21 | 지금은 `source/`만 막고 `knowledge/` 나머지 어디든 씁니다(`agent-control.ts:137-145`). | 결과물이 흩어짐. |
| IS-22 | 되살리기에서 같은 ID가 이미 있으면 원인과 방법을 한국어로 알리고 "새 ID로 되살리기"를 고를 수 있습니다. | F22. |
| GAP-22 | 409 `exists` 코드가 그대로 보임(`src/agent/api.ts:205`, `web/app.js:4628-4632`). | 해결 방법 없음. |
| IS-23 | 처음 접속하면 앱 전체 안내 투어가 한 번 뜨고, 설정에서 다시 볼 수 있습니다. | 형님 결정(앱 전체). |
| GAP-23 | 투어 없음(`web/`에 tour/onboard 코드 없음). | 새 사용자 안내 없음. |
| IS-24 | 편집 화면에 이 에이전트가 할 수 있는 일/없는 일이 현재 설정 기준으로 보입니다. | 24. |
| GAP-24 | 없음. | 권한을 추측해야 함. |
| IS-25 | 지그→에이전트 일 넘기기를 나중에 붙일 확장 지점이 설계 문서에 적혀 있고, 이번 변경이 그 길을 막지 않습니다. | 25. |
| GAP-25 | 기록 없음. | 나중 설계가 막힐 수 있음. |
| IS-26 | 저장이 거절되거나 실패해도 쓴 내용이 남고, 오류 코드 대신 이유와 할 일이 한국어/영어 문장으로 보입니다. | 27. |
| GAP-26 | 지금 PUT은 삭제 중일 때만 409 `agent_busy`(`src/agent/api.ts:149,155`)이고 답하는 중에는 거절하지 않습니다(확인됨). 실패 시 편집 상태는 남지만(`web/app.js:5137-5138`), 문구는 오류 코드 그대로입니다. | 이유를 모름. |
| IS-27 | 사용자 문서(영어·한국어)가 새 화면과 동작을 설명합니다. | 문서 규칙. |
| GAP-27 | `docs/manual.md:338-340` 등은 옛 표시("Click the badge")를 설명합니다. | 문서 불일치. |

### Re-grounding 2026-11-05 (origin/dev 959e1606 → 15cabaaa)

959e1606 뒤 dev에 들어간 머지 6개(e70d33de 필수 규칙 도식 문장, 93a3530e 정리 기능 개선 66·버그 282·286, 34a1c79b 버그 290, a8e5baf8 버그 270, 0e7a7656 버그 166, 15cabaaa 버그 236)를 계획 항목과 대조했습니다(`git diff 959e1606 origin/dev`, 180개 파일).

| 변경 | 닿는 계획 항목 | 계획서에서 바뀐 점 |
| --- | --- | --- |
| 개선 66: 정리 규칙이 `src/gc.ts`에서 `src/housekeeping/collectors/*.ts` 수집기로 옮겨짐. 종류 목록은 `src/housekeeping/collectors/shared.ts:13`, 등록은 `src/housekeeping/registry.ts:29`. | todo 2(b)·6의 새 정리 종류, Wave 1 파일 목록, 뮤테이션 필터 | 새 종류를 수집기 파일 + 등록 한 줄 + `web/gc.js`·`web/i18n/gc.js` 이름으로 더하게 고침. 뮤테이션 필터에 `housekeeping-collectors`·`gc-web` 추가. |
| 버그 286: 정리는 영구 삭제가 아니라 macOS 휴지통 이동(`src/housekeeping/trash.ts:44-59`), 경로 종류는 운영자 확인(`shared.ts:126`). | IS-11, Must NOT, todo 2·6·16 | "30일 뒤 지움"을 "30일 뒤 정리 후보, 운영자가 고르면 휴지통"으로 고침. |
| 버그 270: `test:all`·`test:contract`가 `scripts/test-split.ts`로 돬고 시간 한도 시험을 따로 돌림(`package.json:60-61`). | Verification strategy | 명령은 그대로. 분리 실행과 `test/timing-sensitive.json` 규칙을 적음. |
| `web/app.js`(+93줄), `src/hub.ts`, `src/main.ts`, `web/style.css`, `web/i18n/main.js`, `docs/manual*.md`, `docs/patch-notes-next.md` 줄 번호 이동. | 근거 열 전체 | 45개 참조를 `git diff -U0` 대응표로 옮기고, 함수 이름(`renderEditorRow` 4852, `renderAgentFiles` 4969, `saveAgentEditor` 5107, `renderAgentHeader` 4714 등)으로 다시 맞춤. |
| 필수 규칙 도식 문장(`assets/agent/gateway-request-rules.md:3`): 흐름·구조·원인은 도식, 같은 기준 비교는 표. | 없음(답변 문체 규칙). todo 25 문서는 이미 도식 1개를 넣음. | 바꾼 점 없음. |
| 버그 282·290·166·236: 작업 카드 정리, 재시작 계약 시험, Android 확인함 알림, main 지시와 작업 질문. | 없음(`src/agent/*`, `host/omo-bridge/*`, `web/agents.js`, `web/i18n/agents.js`, `src/profile-prompt.ts`, `test/fixtures/agent-*.ts`는 바뀌지 않음). `src/hub.ts:3007`의 `data.attached !== true` 분기는 그대로임. | 바꾼 점 없음. |

### Must have
- 위 IS-1~IS-27 전부. 형님 결정 4건: 결과물 폴더 `knowledge/outputs/`(화면 이름 "결과물"/"Outputs"), 임시 저장은 게이트웨이 `~/.zigmini/agents/.drafts/`, 투어는 앱 전체(순서 1 대화 입력창 → 2 사이드바(main·에이전트) → 3 새 세션 버튼 → 4 확인함 → 5 에이전트 버튼 → 6 에이전트 만들기·지식 파일 → 7 설정), 일일 기록은 에이전트가 계속 쓰고 누락 알림을 더함.
- 모든 새 화면 문구는 `web/i18n/*.js`에 영어·한국어 쌍으로 넣습니다. 한국어는 자연스러운 존댓말, 영어는 자연스러운 영어.
- 켜기/끄기 항목은 스위치 컴포넌트(role=switch, aria-checked)를 씁니다(체크 목록의 스킬 선택은 다중 선택이므로 체크박스).
- 새 시험의 20% 이상을 뮤테이션 감시 시험으로 합니다(아래 Verification strategy).
- 사용자 문서는 영어와 `.ko.md`를 같은 커밋에서 고칩니다.

### Must NOT have (guardrails, anti-slop, scope boundaries)
- 값 출처 표시(2)와 사고 수준·스킬·메모 상한 칸 위치(5)는 바꾸지 않습니다.
- 규칙 스위치에 포함 내용 설명을 넣지 않습니다(이름만 바꿈, 4).
- 파일 "교체" 기능을 만들지 않습니다(B11은 삭제만).
- Android 앱 코드(26)와 지그→에이전트 일 넘기기 구현(25)을 하지 않습니다.
- 게이트웨이가 일일 기록을 대신 쓰지 않습니다.
- 운영 DB(`~/.zigmini/data/gateway.sqlite`)를 열지 않습니다. 운영 게이트웨이·엔진을 재시작하지 않습니다. 시험은 격리 홈과 격리 포트만 씁니다.
- 파일·폴더 삭제 동작은 영구 삭제가 아니라 보관으로 합니다. 30일이 지난 보관 항목은 정리 수집기(`src/housekeeping/collectors/`)의 후보가 되고, 정리는 운영자가 고른 항목만 macOS 휴지통으로 옮깁니다(`src/housekeeping/trash.ts`). 자동 삭제와 영구 삭제를 만들지 않습니다. 경로에 `..`를 받지 않습니다.
- 정의 해시 비교에 지식 파일을 넣지 않습니다(지식 파일은 바로 쓰이므로 새 세션 대상이 아님).
- 시험을 약화하거나 보안검사 규칙·허용 목록을 고치지 않습니다.
- 커밋·문서·증거에 홈 절대경로를 쓰지 않습니다(`~` 사용).

## Verification strategy
> Zero human intervention - all verification is agent-executed.
- Test decision: TDD. 각 todo는 먼저 고치기 전에 실패하는 시험을 쓰고(실패 출력 저장), 고친 뒤 통과를 저장합니다. 프레임워크: `bun test`(단위 `test/unit`, 계약 `test/contract`), 웹 화면은 기존 Aside 픽스처 방식(`test/fixtures/agent-web-qa.ts`: 단계마다 `aside repl` 한 번, `CHECK`/`SHOT` 줄).
- 뮤테이션 감시: 기존 짝 구조를 따릅니다. 감시 시험은 `test/unit/<name>.guards.ts`에 두고, `test/mutation/<name>.test.ts`가 실행마다 새 무작위 시드로 대상 소스 변이(비교 연산자, 조건 반전, 문장 삭제, 반환값 변경)를 만들어 감시 시험이 잡는지 봅니다(예: `test/unit/agent-api.guards.ts` ↔ `test/mutation/agent-api.test.ts`). 새 시험 수의 20% 이상을 감시 시험으로 지정하고, 각 todo의 Acceptance에 감시 시험 이름을 적습니다. 실행: `env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR="$TMPDIR" LANG=en_US.UTF-8 bun run heavy mutation -- bun run test:mutation agent-api agent-files agent-control agent-definition agent-session agent-web tour-web housekeeping-collectors gc-web profile-prompt`(이 계획이 고치거나 만드는 짝만. `housekeeping-collectors`는 todo 2·6의 새 정리 수집기, `gc-web`은 todo 2·6의 `web/gc.js` 종류 이름, `profile-prompt`는 todo 9의 `src/profile-prompt.ts` 변경, `agent-session`은 todo 3의 `src/hub.ts` 재부착 분기 때문에 넣습니다. `agent` 전체 필터는 이 작업과 무관한 기존 실패 `agent-android`(버그 245, Docker 필요)와 `agent-name`(버그 269)을 포함하므로 쓰지 않습니다). 시드·변이·살아남은 변이를 `.omo/evidence/agent-ux-ae654616/mutation-<seed>.txt`에 남깁니다. 동등 변이는 근거와 함께 제외 목록에 적습니다. CI에는 넣지 않습니다.
- 전체 검사(dev 머지 전, 실행 단계 끝): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun run test:all`. 보안 기준 변수를 지정하지 않습니다.
- 시험 전후로 `~/.zigmini` 아래 새 파일이 생기지 않았는지 `find ~/.zigmini -newer <표식> -not -path '*/heavy-slots/*' -not -path '*/data/*' -not -path '*/logs/*'` 결과 0줄로 확인합니다(`data/`·`logs/`는 운영 게이트웨이가 스스로 쓰는 곳이라 뺍니다). 전체 검사 `test:all`은 dev 15cabaaa부터 `scripts/test-split.ts`로 돌고, `test/timing-sensitive.json`의 파일을 따로 한 번씩 돌립니다(버그 270, 재시도 없음). 새 시험을 이 목록에 넣으려면 버그 번호와 이유가 있어야 합니다(프로젝트 규칙 `AGENTS.md`).
- Evidence: `.omo/evidence/agent-ux-ae654616/task-<N>-*.{txt,png,json}`.
- 끝에서 끝 시나리오(E2E-1, todo 26): 격리 게이트웨이 + 가짜 모델(`test/fixtures/agent-web-qa.ts`의 fake model 방식) → 웹에서 에이전트 만들기 → 만들기 화면에서 파일 3개를 끌어다 놓기 → "만들기" → 대화에서 파일 이름 없이 "올린 자료 정리해 줘" → 가짜 모델이 받은 요청 본문에 `<agent-files>` 목록과 세 파일 이름이 있고, 이어진 read 도구 호출이 `source/<이름>`을 읽고, 결과를 `outputs/summary.md`에 쓰고, 편집 화면 결과물 목록에 나타나 내려받기가 200을 돌려주는지 확인. 데스크톱(1440×900)·모바일(390×844) 캡처.

## Execution strategy
### Parallel execution waves

```zigmini-diagram
{"version":1,"title":"구현 순서","nodes":[{"id":"w1","label":"1차: 서버·확장 기반"},{"id":"w2","label":"2차: 편집 화면"},{"id":"w3","label":"3차: 파일·결과물 화면"},{"id":"w4","label":"4차: 대화·적용·투어"},{"id":"w5","label":"5차: 문서·끝에서 끝"},{"id":"fv","label":"최종 검증 F1-F4"}],"edges":[{"from":"w1","to":"w2"},{"from":"w1","to":"w3"},{"from":"w2","to":"w4"},{"from":"w3","to":"w4"},{"from":"w4","to":"w5"},{"from":"w5","to":"fv"}]}
```

- Wave 1 (서버·확장): 한 실행자가 1 → 2 → 6 → 7 → 3 → 4 → 5 순서로 실행합니다. 이유: 같은 파일을 여러 todo가 고칩니다(`src/agent/api.ts`: 2·3·5·6·7, `host/omo-bridge/agent-control.ts`: 3·4·5, `src/housekeeping/collectors/shared.ts`·`src/housekeeping/registry.ts`·`web/gc.js`·`web/i18n/gc.js`: 2·6, `src/agent/files.ts`: 1·2, `test/unit/agent-api.guards.ts`: 2·3·6·7, `test/unit/agent-control.guards.ts`: 4·5). todo마다 커밋 1개와 고치기 전 실패 증거가 섞이지 않게 병렬로 돌리지 않습니다.
- Wave 2 (편집 화면, 모두 `web/app.js` 편집 절 → 순서대로 또는 한 실행자): 8, 9, 10, 11, 12, 13
- Wave 3 (파일 화면, `web/app.js` 파일 절 + `web/style.css`): 14, 15, 16, 17, 18
- Wave 4 (대화·적용·투어): 19, 20, 21, 22, 23
- Wave 5: 24, 25, 26, 27

같은 파일(`web/app.js`, `web/i18n/main.js`, `web/style.css`)을 고치는 todo는 같은 단계 안에서 순서대로 실행합니다(병렬 금지). 무거운 명령은 `bun run heavy <종류>` 슬롯으로만 실행합니다.

정의 비교(todo 3) 흐름:

```zigmini-diagram
{"version":1,"title":"정의 변경 표시","nodes":[{"id":"save","label":"웹 저장"},{"id":"file","label":"agent.md 해시"},{"id":"ext","label":"확장이 읽은 정의 해시"},{"id":"ev","label":"agent.applied 이벤트"},{"id":"cmp","label":"비교"},{"id":"ui","label":"상태 글자 + 새 세션 강조"}],"edges":[{"from":"save","to":"file"},{"from":"ext","to":"ev"},{"from":"file","to":"cmp"},{"from":"ev","to":"cmp"},{"from":"cmp","to":"ui"}]}
```

파일 목록 주입(todo 4) 흐름:

```zigmini-diagram
{"version":1,"title":"파일 목록 주입","nodes":[{"id":"up","label":"웹 업로드"},{"id":"src","label":"knowledge/source"},{"id":"turn","label":"턴 시작(before_agent_start)"},{"id":"list","label":"agent-files 목록"},{"id":"model","label":"모델 요청"},{"id":"read","label":"read 도구"}],"edges":[{"from":"up","to":"src"},{"from":"turn","to":"list"},{"from":"src","to":"list"},{"from":"list","to":"model"},{"from":"model","to":"read"}]}
```

### Dependency matrix
| Todo | Depends on | Blocks | Can parallelize with |
| --- | --- | --- | --- |
| 1 | - | 2,10 | - |
| 2 | 1 | 6,14,15,16,17,18 | - |
| 6 | 2 | 7,11 | - |
| 7 | 6 | 3,22 | - |
| 3 | 7 | 4,20,21 | - |
| 4 | 3 | 5,26 | - |
| 5 | 4 | 16,26 | - |
| 8 | - | 9 | (Wave 2 순서) |
| 9 | 8 | 10 | - |
| 10 | 1,9 | 11 | - |
| 11 | 6,10 | 12 | - |
| 12 | 11 | 13 | - |
| 13 | 12 | 14 | - |
| 14 | 2,13 | 15 | - |
| 15 | 2,14 | 16 | - |
| 16 | 2,5,15 | 17 | - |
| 17 | 2,16 | 18 | - |
| 18 | 2,17 | 21 | - |
| 19 | - | 20 | (Wave 4 순서) |
| 20 | 3,19 | 21 | - |
| 21 | 3,18,20 | 23 | - |
| 22 | 7 | 23 | - |
| 23 | 21,22 | 24 | - |
| 24 | 23 | 26 | 25 |
| 25 | - | 26 | 24 |
| 26 | 4,5,24,25 | 27 | - |
| 27 | 26 | F1-F4 | - |

## Todos
> Implementation + Test = ONE todo. Never separate.

- [x] 1. 스키마 버전 자동 저장(서버)
  What to do / Must NOT do: `src/agent/files.ts`의 `create`·`save`가 저장할 정의에 `schema`가 없으면 `schema: 1`을 넣어 씁니다(기존 값 1은 유지, 1이 아닌 값은 지금처럼 `AgentDefinitionError("schema")`). `src/agent/fields.ts:14` 행에 화면 숨김 표시 `hidden: true`(새 속성, `AgentField`와 `registryMetadata`에 추가)를 둡니다. 공통 기본값(`defaults.md`)은 바꾸지 않습니다. Must NOT: 스키마 번호를 2로 올리거나 기존 파일을 일괄 재작성하지 않습니다.
  Closes: GAP-1
  Parallelization: Wave 1 | Blocked by: - | Blocks: 2, 10
  References: `src/agent/fields.ts:1-42`, `src/agent/files.ts:85-87`(create), `src/agent/definition.ts`(검증), `web/i18n/agents.js:7,19,30,42`.
  Acceptance criteria: `bun test test/unit/agent-files.test.ts test/unit/agent-definition.test.ts` 통과. 새 시험 "schema 없는 저장은 schema: 1로 기록", "registry의 schema 행은 hidden". 감시 시험(guards): `test/unit/agent-files.guards.ts`에 "schema 누락 시 1 기록" 추가.
  QA scenarios: happy - 격리 게이트웨이에 `curl -X POST /api/agents`로 schema 없는 원문 저장 → 파일 첫 머리에 `schema: 1`. failure - `schema: 2` 저장 → 400 `invalid_agent_definition` field `schema`. Evidence `.omo/evidence/agent-ux-ae654616/task-1-schema.txt`.
  Commit: Y | feat(agent): write schema 1 automatically and hide it from the editor
  Recommended task executor category: quick - 서버 두 파일의 작은 변경.

- [x] 2. 지식 파일 API: 여러 파일·삭제(보관)·되살리기·내려받기·위치 정보
  What to do / Must NOT do: `src/agent/api.ts`에 다음을 더합니다.
  (a) `POST /api/agents/<id>/source`는 지금처럼 파일 하나를 받되, 같은 이름이 있으면 409 `file_exists` 대신 `name (2).ext` 식 새 이름으로 저장하고 응답에 실제 이름을 돌려줍니다(웹은 여러 파일을 하나씩 순서대로 보냄, 진행 표시는 todo 15). 
  (b) `POST /api/agents/<id>/files/delete` 본문 `{path}`: `path`는 `source/…` 또는 `outputs/…`의 일반 파일만 허용(`notes/`, `MEMORY.md`, 폴더, `.lock` 거절 400 `file_not_deletable`). 파일을 `~/.zigmini/agents/.file-trash/<id>/<UTC시각>-<base64url(path)>`로 옮기고(`.trash/` 밖: 기존 `agentTrashCandidates`(`src/housekeeping/collectors/agent-trash.ts:10-26`)가 `.trash` 바로 아래 폴더를 에이전트 보관 폴더로 보고, 이름의 시각 또는 폴더 mtime으로 폴더 통째를 정리 후보로 내기 때문) `{entry}`를 돌려줍니다. 
  (c) `GET /api/agents/<id>/files/trash` → 보관된 파일 목록 `{entry, path, size, deletedAt}`. 
  (d) `POST /api/agents/<id>/files/trash/<entry>/restore` → 원래 경로로 되돌림, 같은 이름이 있으면 (a)와 같은 새 이름 규칙. 
  (e) `GET /api/agents/<id>/files/download?path=outputs/…|source/…` → 파일 내용, `Content-Disposition: attachment; filename*=UTF-8''…`. `notes/`·`MEMORY.md`도 읽기 허용. 
  (f) `GET /api/agents/<id>/files` 응답 각 항목에 `area: "source"|"outputs"|"notes"|"memory"|"other"`를 더합니다. 
  경로 검사는 기존 `path()`(심볼릭 링크·`..` 거절, `src/agent/api.ts:68-80`)를 씁니다. 새 정리 종류 `agent-file-trash`를 정리 수집기로 더합니다(정리 기능 개선 66의 구조: "수집기 파일 하나 + 등록 한 줄", `src/housekeeping/registry.ts:39-42`). 순서: ① `GC_KINDS`(`src/housekeeping/collectors/shared.ts:13`)에 `"agent-file-trash"`를 더함, ② 새 파일 `src/housekeeping/collectors/agent-file-trash.ts`에 `agentFileTrashCandidates(roots, deps)`와 `gcCollector({ kind: "agent-file-trash", npmOnly: true, root: (roots) => join(roots.agents, ".file-trash"), candidates })`를 둠(`agent-trash.ts:10-28`과 같은 모양), ③ `GC_COLLECTORS`(`src/housekeeping/registry.ts:29`)에 더함, ④ 화면 종류 이름 `web/gc.js:29` 근처 `KIND_LABELS`와 `web/i18n/gc.js`(`gc.agentTrash` 옆, 영어 8줄·한국어 114줄 근처)에 `gc.agentFileTrash` "Deleted agent knowledge file" / "삭제한 에이전트 지식 파일". 후보는 `.file-trash/<id>/` 안의 개별 파일이고, 나이는 파일 이름 앞의 UTC 시각으로만 잽니다(폴더 mtime을 쓰지 않음, 이름 형식이 틀린 항목은 후보에서 뺌). 30일(`AGENT_TRASH_MIN_AGE_MS`) 지난 항목만 후보입니다. 정리 동작은 `gcCollector`의 기본값을 그대로 씁니다: 운영자 확인(`confirmation: "operator"`), macOS 휴지통 이동(`deps.remove` → `moveToTrash`). 빈 `<id>/` 폴더는 정리하지 않고 둡니다(다음 삭제 때 다시 씀). 기존 `agent-trash` 수집기는 바꾸지 않습니다. `src/agent/files.ts` create에 `knowledge/outputs` 폴더 생성 추가, clone은 `outputs/`를 복사하지 않습니다(설계 2.6 원칙: 결과물·notes 제외). Must NOT: 영구 삭제, 교체 API.
  Closes: GAP-9(서버), GAP-11, GAP-20(서버), GAP-8(서버)
  Parallelization: Wave 1 | Blocked by: 1 | Blocks: 6, 14-18
  References: `src/agent/api.ts:82-94,145-200`, `src/agent/files.ts:85-87,150-200`, `src/housekeeping/collectors/agent-trash.ts:1-28`, `src/housekeeping/collectors/shared.ts:13-20,98-149`, `src/housekeeping/registry.ts:29,39-42`, `src/housekeeping/trash.ts:44-59`, `web/gc.js:20-40`, `web/i18n/gc.js:8,114`, `docs/agent-sessions-design.md:175-205`.
  Acceptance criteria: `bun test test/unit/agent-api.test.ts test/contract/agent-api.contract.test.ts` 통과. 새 시험: 같은 이름 업로드 두 번 → 두 번째 `x (2).txt`; delete `source/a.txt` → 목록에서 사라지고 trash 목록에 있음; restore → 돌아옴; delete `MEMORY.md` → 400; delete `../x` → 400; download `outputs/r.md` → 200 + 본문 일치; download 심볼릭 링크 → 400; `agent-file-trash` 수집기가 31일 된 `.file-trash` 항목은 후보로 내고 29일 된 항목은 내지 않음; 컨테이너 폴더 mtime을 31일 전으로 돌려도 29일 된 항목은 후보가 아님; 후보 정리는 가짜 `deps.remove`로 확인(실제 휴지통을 쓰지 않음); 기존 `agent-trash` 후보에 `.file-trash`·`.drafts` 내용이 나오지 않음; `/api/gc` 보고의 `counts`에 `agent-file-trash`가 있음. 감시 시험: `test/unit/agent-api.guards.ts`에 "삭제 허용 영역 검사", "새 이름 규칙", "다운로드 경로 검사" 3건, `test/unit/housekeeping-collectors.guards.ts`에 "파일 이름 시각으로만 나이 판정" 1건.
  QA scenarios: happy - 격리 게이트웨이 curl로 업로드 2회·삭제·되살리기·내려받기 순서 실행 결과 저장. failure - `path=../../secrets/x` 내려받기 400, `notes/daily` 폴더 삭제 400. Evidence `task-2-files-api.txt`.
  Commit: Y | feat(agent): file delete with archive, restore, download and areas
  Recommended task executor category: unspecified-high - 보안 경계가 있는 여러 API.

- [x] 3. 정의 비교 기준을 "확장이 실제로 읽은 정의"로 바꾸기(C13)
  What to do / Must NOT do: 
  (a) `/internal/agent/<id>` 응답(`src/main.ts:667-678`)에 병합 정의 해시 `sha`를 넣습니다(이미 `mergeAgentDefinition(...).sha`가 있음). 
  (b) 확장 `host/omo-bridge/agent-control.ts`의 `session_start`가 그 `sha`를 저장하고, 기존 RPC `zgw.agent_warnings` 응답에 `appliedSha`를 함께 돌려줍니다. 
  (c) `src/hub.ts:3007-3019`: 세션을 열거나 다시 붙을 때(`attached` 여부 무관) RPC 결과의 `appliedSha`(확장이 읽은 정의의 해시)를 받습니다. 게이트웨이가 `openSession`(`src/hub.ts:2894-2939`)에서 모델·사고 수준을 정할 때 읽은 정의의 해시(지금의 `agent.sha`)를 `openSha`라 합니다. 모델·사고 수준은 `openSha`의 정의에서, 지시문·도구·스킬·메모 상한은 `appliedSha`의 정의에서 옵니다. 그래서 둘이 같을 때만 세션 전체가 한 정의를 쓴다고 봅니다. 세션 열기는 세 경우로 나눕니다. `openSession`이 `open_session`을 보내기 전에 `sessionPath` 파일이 있는지 `existsSync`로 보고 그 값(`resumed`)을 돌려줍니다. 파일이 있으면 엔진은 생성 기본값(모델·사고 수준)을 무시하고 파일에 저장된 값을 씁니다(`src/hub.ts:2926` 주석, `test/contract/cold-session-controls.contract.test.ts:16`). `agent.applied`에는 sha와 함께 그 정의의 `model`·`thinking` 값을 기록합니다. ① 새로 만든 세션(`attached !== true`, `resumed === false`): `appliedSha === openSha`이면 `agent.applied {sha: openSha, model, thinking, …}`를 기록합니다. 다르면(열기 중 저장 경합) `agent.applied {sha: null, mixed: true, …}`를 기록합니다. ①' 기존 세션 파일을 재개한 세션(`attached !== true`, `resumed === true`, 예: 엔진 재시작 뒤): 확장은 지시문·도구를 지금 정의(`appliedSha`)로 다시 읽지만, 모델·사고 수준은 파일에 남은 값입니다. 그래서 마지막 `session.rotated` 뒤 마지막 `agent.applied`를 기준으로 판정합니다. 그 sha가 `appliedSha`와 같으면 기록하지 않습니다. 다르고, 그 기록의 `model`·`thinking`이 `appliedSha` 정의의 값과 같으면 `agent.applied {sha: appliedSha, model, thinking}`를 기록합니다(세션 전체가 새 정의). 다르고 `model`·`thinking`도 다르거나, 마지막 applied에 그 값이 없거나(이전 형식 기록), 마지막 applied가 없으면 `agent.applied {sha: null, mixed: true}`를 기록합니다. `openSha`는 재개의 적용 근거로 쓰지 않습니다. ② 다시 붙은 세션: 모델은 처음 열 때 정해져 게이트웨이가 다시 알 수 없습니다. 그래서 마지막 `session.rotated` 뒤 마지막 `agent.applied`의 sha가 `appliedSha`와 같으면 기록하지 않고, 다르면 `agent.applied {sha: null, mixed: true, …}`를 기록합니다. 마지막 applied가 없으면 기록하지 않습니다((d)에 따라 unknown). RPC가 실패하거나 `appliedSha`가 없을 때는 두 경우를 나눕니다. ① 새로 만든 세션(`data.attached !== true`, `resumed === false`): 지금처럼 게이트웨이가 이번에 열면서 계산한 해시(`agent.sha`)를 기록합니다(옛 확장 호환. 이 해시는 이번 열기의 입력이며, 열기 직전 저장 경합은 옛 확장에서만 남음). ② 다시 붙은 세션(`data.attached === true`)과 파일을 재개한 세션(`resumed === true`): `agent.applied`를 기록하지 않습니다. 세션이 실제로 읽은 정의를 확인할 수 없기 때문입니다. 그래서 기존 적용 기록이 그대로 남고, 마지막 `session.rotated` 뒤 적용 기록이 없으면 (d)에 따라 `stale: true`, `staleReason: "unknown"`이 됩니다. 게이트웨이가 계산한 최신 해시를 재부착의 적용 근거로 쓰지 않습니다. 
  (d) `src/agent/api.ts:38-47` `summary()`: `stale`은 "열린 세션이 있고(`hub`에 세션 ID 있음 또는 마지막 rotated 뒤 applied 있음) appliedSha가 지금 병합 sha와 다름"입니다. 세션이 열린 적 없는 새 대화(rotated 뒤 applied 없음, 세션 없음)는 false. 세션은 열려 있는데 applied가 없거나, 마지막 applied의 sha가 null(섞인 정의)이면 `stale: true`, `staleReason: "unknown"`(보수적으로 표시). 응답에 `appliedSha`를 더합니다. 
  Must NOT: 지식 파일·rules.md를 해시에 넣지 않습니다.
  Closes: GAP-14
  Parallelization: Wave 1 | Blocked by: 7 | Blocks: 4, 20, 21
  References: `src/agent/api.ts:38-47`, `src/hub.ts:2894-2939,2981-3019`, `src/main.ts:667-678`, `host/omo-bridge/agent-control.ts:128,152-203`, `docs/agent-sessions-design.md:140-149`, 패치 노트 285 원인 3.
  Acceptance criteria: `bun test test/unit/agent-session.test.ts test/unit/agent-control.test.ts test/contract/agent-session.contract.test.ts` 통과. 새 시험(고치기 전 실패 저장 필수: ①②④는 지금 코드에서도 통과하므로 회귀 고정용이고, 고치기 전 실패는 ③, ⑤, ②의 변형 "이전 applied 기록 없이 다시 붙은 뒤 저장"으로 보입니다): ① 세션 열림 뒤 저장 → stale true, ② 게이트웨이 재시작 후 재부착(attached:true) 뒤 저장 → stale true, ③ 열기 중 저장 경합(정의 A의 model X로 `open_session`을 보낸 뒤, 가짜 OMO가 `open_session`을 처리하는 동안 정의 B(model Y) 저장 → 확장 `appliedSha`=B, `openSha`=A) → `agent.applied {sha: null, mixed: true}`, stale true/unknown(모델이 A인데 B로 보지 않음), ③' 같은 경합을 사고 수준만 바꾼 저장으로 반복 → 같은 결과, ④ 세션 없는 새 대화 → false, ⑤ 세션 열림 + applied 없음 → true/unknown, ⑥ 정의 A로 세션 실행 → B 저장 → 재부착 때 RPC 실패 → 새 `agent.applied` 기록 없음, 마지막 applied는 A, stale true 유지, ⑦ 적용 기록 없이 재부착 + RPC 실패 → stale true/unknown, ⑧ 새로 연 세션 + RPC 실패 → 게이트웨이 계산 sha로 기록(옛 확장 호환), ⑨ 재부착 + `appliedSha` ≠ 마지막 applied sha → `agent.applied {sha: null}`, stale true/unknown, ⑪ 정의 A(model X)로 실행 → model Y로 바꾼 B 저장 → 엔진 재시작(같은 세션 파일 재개, `attached:false`) → `openSha`=`appliedSha`=B지만 `agent.applied {sha: null}`, stale true 유지(고치기 전에는 B를 기록해 stale false라서 실패), ⑫ 같은 순서에서 B가 본문만 바꾼 경우 → `agent.applied {sha: B}`, stale false, ⑬ 새로 만든 세션(파일 없음)은 ① 규칙. ⑥⑦은 고치기 전 코드에서도 재부착은 기록하지 않으므로 ⑥는 회귀 고정용이고, ⑦은 고치기 전 `stale:false`라서 실패합니다. 감시 시험: `test/unit/agent-api.guards.ts` "stale 판정 4분기", `test/unit/agent-session.guards.ts`에 ⑥⑦ "재부착 RPC 실패 시 기록 없음" 1건과 ⑪⑫ "재개 세션은 마지막 applied의 model·thinking으로 판정" 1건(기존 짝 `test/mutation/agent-session.test.ts`의 `MUTATION_REGIONS`에 `src/hub.ts`의 재부착 분기를 더함).
  QA scenarios: happy - 계약 하네스(`test/contract/agent-session.contract.test.ts` 방식)로 ①② 재현 로그, ③ 모델·사고 수준 경합 재현 로그(가짜 OMO가 받은 `open_session`의 model과 기록된 `agent.applied` 비교), ⑪ 엔진 재시작 재개 로그(`test/contract/cold-session-controls.contract.test.ts` 방식으로 실제 엔진이 파일의 모델을 유지함을 확인하고 stale true 유지). failure - ① 정의 A 실행 → B 저장 → 재부착 때 RPC 실패 시뮬레이션 → `agent.applied` 새 기록 없음, stale true 유지, 오류 없이 세션 계속. ② 적용 기록 없는 대화의 재부착 + RPC 실패 → `staleReason:"unknown"` 표시. ③ 새로 연 세션 + RPC 실패 → 게이트웨이 sha로 기록. Evidence `task-3-stale.txt`.
  Commit: Y | fix(agent): compare the saved definition with the definition the session really loaded
  Recommended task executor category: deep-high - 세션 생명주기·재부착·호환이 얽힌 판정.

- [x] 4. 파일 목록 주입(D17)과 결과물 폴더 안내
  What to do / Must NOT do: `host/omo-bridge/agent-control.ts`의 `before_agent_start`(매 턴, `:208-220`)에서 `root/source`와 `root/outputs`를 읽어(깊이 3, 항목 200개 상한, 숨김 파일 제외, 심볼릭 링크 제외) 다음 블록을 지시문 끝(`prompt` 뒤, 이름·호칭 앞)에 붙입니다:
  ```
  <agent-files>
  사용자가 올린 자료(source/, 읽기 전용): 
  - source/<경로> (<크기>)
  결과물(outputs/, 결과 파일은 여기에 씁니다):
  - outputs/<경로> (<크기>)
  사용자가 "올린 자료"라고 하면 source/의 위 파일을 read 도구로 읽으세요.
  </agent-files>
  ```
  목록이 바뀌면 다음 턴에 자동으로 새 목록이 붙습니다(업로드 직후 열린 세션에도 적용, 새 세션 불필요). 상한을 넘으면 "외 N개" 줄. 영어 지시문 문장은 영어로 쓰고(기존 `DAILY_RULES`처럼), 한국어 사용자 문구는 화면 쪽에만 둡니다 — 즉 위 블록 문장은 영어로 구현: `Files the user uploaded (source/, read-only):`, `Outputs (outputs/, write result files here):`, `When the user mentions uploaded material, read these source/ files with the read tool.` `RESEARCH_RULES` 경로 수정은 todo 5에서 합니다. Must NOT: 파일 내용을 지시문에 넣지 않습니다.
  Closes: GAP-17, GAP-8(에이전트 쪽)
  Parallelization: Wave 1 | Blocked by: 3 | Blocks: 5, 26
  References: `host/omo-bridge/agent-control.ts:43-48,179-220`, 패치 노트 285 "지식 파일을 에이전트가 읽는 시점".
  Acceptance criteria: `bun test test/unit/agent-control.test.ts` 통과. 새 시험: 파일 2개 → 블록에 두 경로·크기; 턴 사이 파일 추가 → 다음 턴 블록에 반영; 201개 → "and 1 more"; 심볼릭 링크 제외; 빈 폴더 → "(none)". 감시 시험: `test/unit/agent-control.guards.ts` "목록 상한·링크 제외" 2건.
  QA scenarios: happy - 가짜 SDK로 턴 2회 실행, 두 번째 요청 본문 블록 비교. failure - `source`가 심볼릭 링크인 경우 블록 생략 + 경고(`warn("knowledge_listing_failed")`)로 세션 계속. Evidence `task-4-files-prompt.txt`.
  Commit: Y | feat(agent): tell the agent its uploaded files and outputs every turn
  Recommended task executor category: unspecified-high - 확장 지시문·파일 시스템 경계.

- [x] 5. 쓰기 범위 제한(E21)과 일일 기록 누락 알림(D19)
  What to do / Must NOT do: 
  (a) `pathDenial`(`agent-control.ts:137-145`)의 쓰기 허용을 `MEMORY.md`, `notes/**`, `outputs/**`로 좁힙니다. 그 밖은 `agent_write_outside_outputs` 거절. 거절 사유 문구(도구 결과)는 "Write result files under outputs/ and notes under notes/."를 포함. 
  (a2) `RESEARCH_RULES`(`agent-control.ts:47-48`)의 경로 `knowledge/notes/companies/…`·`knowledge/notes/research/…`를 `notes/companies/…`·`notes/research/…`로 고칩니다(세션 cwd가 이미 `knowledge/`라서 지금 문장은 `knowledge/knowledge/…`를 가리키고, (a) 뒤에는 그 쓰기가 거절됨). 시험: 문장에 `knowledge/` 접두가 없음.
  (b) `outputs/` 폴더가 없으면(옛 에이전트) 세션 시작 때 확장이 만듭니다(`mkdirSync recursive`, 잠금 획득 뒤). 
  (c) 일일 기록 알림: 확장이 `agent_end`(또는 턴 종료 이벤트; 엔진 SDK의 실제 이벤트 이름은 `host/omo-bridge/*.ts` 기존 사용처에서 확인) 때 이번 턴에 `notes/daily/<KST 오늘>.md` 쓰기가 있었는지 `tool_call` 기록으로 판정합니다. 이 세션에서 오늘 날짜 파일에 한 번도 쓰지 않았고 이번 턴에 사용자 메시지가 있었으면 플래그를 세우고, 다음 `before_agent_start`에서 지시문 끝에 `Reminder: today's notes/daily/<date>.md has no entry yet. Add today's facts, results and decisions before you finish this turn.`을 한 번 붙입니다. 오늘 파일에 쓰면 플래그를 내립니다. 
  (d) `GET /api/agents/<id>` 상세에 `lastDaily: "YYYY-MM-DD"|null`(notes/daily의 가장 최근 파일 이름)을 더합니다(`src/agent/api.ts` detail). 
  Must NOT: 게이트웨이나 확장이 일일 기록 내용을 대신 쓰지 않습니다. 
  Closes: GAP-21, GAP-19
  Parallelization: Wave 1 | Blocked by: 4 | Blocks: 16, 26
  References: `host/omo-bridge/agent-control.ts:45-46,137-151,204-260`, `src/agent/api.ts:51-55`, `docs/agent-sessions-design.md:206-231`.
  Acceptance criteria: `bun test test/unit/agent-control.test.ts test/unit/agent-api.test.ts` 통과. 새 시험: `write outputs/a.md` 허용, `write notes/x.md` 허용, `write MEMORY.md` 허용(상한 검사 유지), `write foo.md` 거절, `write source/a` 거절(기존), 오늘 기록 없는 턴 뒤 다음 턴에 알림 1회, 기록 뒤 알림 없음, KST 날짜 경계(UTC 15:00) 처리, `lastDaily` 값. 감시 시험: `test/unit/agent-control.guards.ts` "쓰기 허용 영역", "알림 플래그" 2건.
  QA scenarios: happy - 가짜 SDK 시나리오 로그. failure - 날짜 파일 이름이 다른 형식(`notes/daily/today.md`)이면 기록으로 치지 않음. Evidence `task-5-write-scope.txt`.
  Commit: Y | feat(agent): limit writes to outputs, notes and MEMORY.md and remind missing daily notes
  Recommended task executor category: unspecified-high - 확장 권한 정책 변경.

- [x] 6. 에이전트 임시 저장 API(게이트웨이 보관)
  What to do / Must NOT do: `src/agent/api.ts`에 `GET /api/agents/drafts`(목록 `{id, name, updatedAt}` 최신순), `PUT /api/agents/drafts/<draftId>`(본문 `{source, kind:"new", files:[{name,size}]}`; `source`는 편집 원문, 검증하지 않음, 64KB 상한 413), `GET /api/agents/drafts/<draftId>`, `DELETE /api/agents/drafts/<draftId>`(보관 이동, `~/.zigmini/agents/.drafts-trash/`, `.trash/` 밖). 저장 위치 `~/.zigmini/agents/.drafts/<draftId>.json`(`draftId`는 웹이 만드는 `[a-z0-9]{12}`, 형식 검사). 만들기 성공(POST /api/agents) 본문에 `draftId`가 있으면 그 임시 저장을 지웁니다(보관 이동). 새 정리 종류 `agent-drafts`를 todo 2와 같은 순서(`GC_KINDS`, 새 파일 `src/housekeeping/collectors/agent-drafts.ts`, `GC_COLLECTORS`, `web/gc.js`·`web/i18n/gc.js`의 `gc.agentDrafts` "Agent draft" / "에이전트 임시 저장")로 더합니다. 후보는 `.drafts/`와 `.drafts-trash/`의 개별 파일이고, 나이는 파일 안 `updatedAt`(`deps.readText`로 읽음, 없거나 읽지 못하면 그 파일 자신의 mtime) 기준 30일입니다. 정리는 운영자 확인 뒤 macOS 휴지통 이동입니다(`gcCollector` 기본값). 파일 자체는 임시 저장하지 않고 이름·크기만 남깁니다(불러오면 "다시 골라 주세요" 표시). 기존 에이전트 편집은 임시 저장 대상이 아닙니다(만들기만, A8 문구 "에이전트 생성 중"). Must NOT: 운영 홈을 시험에서 쓰지 않습니다.
  Closes: GAP-6(서버)
  Parallelization: Wave 1 | Blocked by: 2 | Blocks: 7, 11
  References: `src/agent/api.ts:102-120`, `src/agent/files.ts`(root), `src/housekeeping/collectors/agent-trash.ts:1-28`, `src/housekeeping/collectors/shared.ts:13,49-62,98-149`, `src/housekeeping/registry.ts:29`, `web/gc.js:20-40`, `web/i18n/gc.js:8,114`.
  Acceptance criteria: `bun test test/unit/agent-api.test.ts test/contract/agent-api.contract.test.ts` 통과. 새 시험: PUT→GET 일치, 목록 정렬, 64KB+1 → 413, 잘못된 id → 400, 만들기 성공 시 draft 사라짐, `agent-drafts` 수집기가 31일 항목은 후보로 내고 29일 항목은 내지 않음, 기존 `agent-trash` 후보에 나오지 않음. 감시 시험: `agent-api.guards.ts` "draftId 형식 검사" 1건, `test/unit/housekeeping-collectors.guards.ts` "updatedAt 우선 나이 판정" 1건.
  QA scenarios: happy - curl PUT/GET/DELETE 로그. failure - `../x` id 400. Evidence `task-6-drafts.txt`.
  Commit: Y | feat(agent): keep agent drafts on the gateway
  Recommended task executor category: unspecified-low - 기존 패턴의 작은 API.

- [x] 7. 되살리기 ID 충돌: 새 ID로 되살리기 API(F22)
  What to do / Must NOT do: `POST /api/agents/trash/<entry>/restore` 본문 `{newId:true}`(선택)를 받습니다. 없으면 지금 동작(충돌 시 409 `exists`, 응답에 `{error:"exists", id}`). `newId:true`면: 새 8자리 ID 생성 → 보관 폴더를 `<newId>/`로 옮김 → 숨긴 옛 대화의 `agentId`를 새 ID로 바꾸고(`src/store.ts`에 `setConversationAgent(convId, agentId)` 추가, 컬럼은 기존 `agent_id`) 숨김 해제 → 상세를 돌려줌. 옛 대화가 이미 다른 살아 있는 에이전트에 묶여 있으면(같은 ID 폴더가 살아 있는 경우) 그 대화는 두고, 새 대화를 `createConversation(name, newId)`로 만들고 옛 기록은 숨긴 채 둡니다 — 판정: `conversation(id,false)`가 숨김 상태이면 재사용, 아니면 새 대화. Must NOT: 살아 있는 에이전트 폴더를 덮어쓰지 않습니다.
  Closes: GAP-22(서버)
  Parallelization: Wave 1 | Blocked by: 6 | Blocks: 3, 22
  References: `src/agent/api.ts:134-144,205`, `src/agent/files.ts`(restore ~173-189), `src/store.ts`(`listConversations`, `setConversationHidden`), `src/hub.ts:811`(createConversation).
  Acceptance criteria: 계약·단위 시험: 같은 ID의 보관 항목 두 개(시험이 `agents/.trash/`에 두 번째 항목을 디스크에 직접 만듦. API만으로는 같은 ID의 보관 항목 두 개를 만들 수 없음) → 하나 되살림 → 두 번째 되살리기 409 + id; `newId:true` → 201/200, 새 ID 폴더, 대화 보임, 원래 에이전트 그대로. 감시 시험: `agent-api.guards.ts` "충돌 시 덮어쓰기 금지" 1건.
  QA scenarios: happy - 위 순서 curl 로그. failure - `newId:"x"`(불리언 아님) 400. Evidence `task-7-restore.txt`.
  Commit: Y | feat(agent): restore an archived agent under a new id on conflict
  Recommended task executor category: unspecified-high - 저장소·대화 연결 변경.

- [x] 8. 편집 화면: 스키마 칸 숨김, 규칙 스위치 이름, 셸·코드 실행 설명
  What to do / Must NOT do: `web/app.js` `renderEditorRow`/`editorRows`(`web/agents.js:529`)가 `hidden:true` 행을 그리지 않게 합니다(서버 todo 1과 무관하게 웹도 `schema`를 숨김; 원문에는 그대로 둠). i18n: `agents.field.rules.gateway.label` → 영어 "Shared rules" / 한국어 "공통 규칙", `agents.field.rules.install.label` → "Override rules" / "오버라이드 규칙"(`web/i18n/agents.js:14-15,37-38`). 셸·코드 실행 행은 지금 그려지지 않습니다(`web/agents.js:532`가 `forbidden` 행을 건너뜀, 확인됨). 그래서 `editorRows`가 `forbidden` 행을 켤 수 없는 읽기 전용 행(`kind: "forbidden"`, 꺼진 스위치 `aria-disabled="true"`, 값을 저장 원문에 쓰지 않음)으로 내고, 그 행에 보이는 설명(`.pe-help`, `aria-describedby`)을 더합니다: 한국어 "금지 이유: 셸과 코드 실행은 지식 폴더 경로 검사를 우회합니다. 이 에이전트는 명령 실행, 프로그램 설치, 지식 폴더 밖 파일 읽기·쓰기를 할 수 없습니다." / 영어 대응. 체크박스 대신 스위치 컴포넌트(role=switch)인지 확인하고, 아니면 이 todo에서 규칙·도구 토글을 기존 스위치 컴포넌트로 바꿉니다(설정 화면의 스위치 구현을 `web/app.js`에서 찾아 재사용). Must NOT: 출처 배지·칸 순서 변경, 규칙 내용 설명 추가.
  Closes: GAP-1(웹), GAP-3, GAP-4
  Parallelization: Wave 2 | Blocked by: - | Blocks: 9
  References: `web/app.js:4852-4968`, `web/agents.js:22,37,60-64,529`, `web/i18n/agents.js`, 캡처 d-create.png.
  Acceptance criteria: `bun test test/unit/agent-web.test.ts` 통과. 새 시험: 편집 DOM에 `schema` 입력 없음, 저장 원문에 schema 유지, 라벨 문구 두 언어, 셸·코드 실행 행이 각각 1개 그려지고 켤 수 없으며 설명 `aria-describedby`가 있음. `test/fixtures/agent-web-qa.ts:97`의 "forbidden tools are not offered"(`#pe-field-tools-bash`·`#pe-field-tools-eval` 개수 0) 검사를 "읽기 전용 행 1개씩, 켤 수 없음, 저장 원문에 `bash`·`eval` 값 없음"으로 바꿉니다(시험 약화가 아니라 바뀐 요구에 맞춤). 감시 시험: `agent-web.guards.ts` "hidden 행 생략" 1건.
  QA scenarios: happy - Aside 캡처(데스크톱·모바일) 편집 화면. failure - `hidden` 없는 옛 서버 응답에서도 schema 숨김 유지. Evidence `task-8-*.png`.
  Commit: Y | feat(web): hide schema, rename rule switches, explain prohibited tools
  Recommended task executor category: visual-engineering - 화면 문구·구성.

- [x] 9. 역할 지시문 쓰기 안내와 호칭 덮어쓰기
  What to do / Must NOT do: 역할 지시문 칸 위에 접을 수 있는 안내 상자(기본 펼침, 만들기 화면) 4항목: "담당 범위: 이 에이전트가 맡는 일", "할 일: 순서·형식·결과물 위치(outputs/)", "하지 않을 일: 금지 사항", "호칭: 사용자를 부르는 방식을 바꾸려면 '사용자를 ○○라고 부르세요'처럼 적습니다. 적지 않으면 프로필 닉네임 규칙을 따릅니다." 빈 본문의 placeholder는 위 4개 제목을 가진 예시 틀로 바꿉니다(값이 아니라 placeholder). 확장: `src/profile-prompt.ts:37-42` `nicknamePrompt`에 에이전트용 변형 `agentNicknamePrompt`를 두어 "…Address the user by it unless your role instructions above set another form of address."로 하고 `agent-control.ts:219`에서 그것을 씁니다(main은 기존 그대로). Must NOT: main 지시문 변경.
  Closes: GAP-2
  Parallelization: Wave 2 | Blocked by: 8 | Blocks: 10
  References: `web/app.js:5025-5035`, `web/i18n/main.js`(`agents.roleInstructions*`), `src/profile-prompt.ts:37-46`, `host/omo-bridge/agent-control.ts:219`.
  Acceptance criteria: 단위 시험: 에이전트 지시문 끝 문장에 "unless your role instructions" 포함, main 문장은 그대로; 웹 안내 상자 4항목 두 언어. 감시 시험: `test/unit/agent-control.guards.ts` "에이전트는 agentNicknamePrompt 사용" 1건.
  QA scenarios: happy - 편집 화면 캡처. failure - 닉네임 없음 경우 기존 문장 유지. Evidence `task-9-*.png/txt`.
  Commit: Y | feat(agent): role instruction guide and address override
  Recommended task executor category: unspecified-low.

- [x] 10. 허용 스킬 체크 목록(A7)
  What to do / Must NOT do: `widget:"skills"` 행을 체크 목록으로 그립니다. 목록 출처: `GET /api/commands?conv=main`의 `source==="skill"` 항목(이름에서 `skill:` 접두 제거, 정렬). 이미 저장된 값 중 목록에 없는 이름은 체크된 채 "설치되지 않음" 표시와 함께 위에 남깁니다(저장 시 유지, 해제 가능). 검색 칸(10개 넘으면 표시). 엔진이 준비되지 않아 503이면 "스킬 목록을 불러오지 못했습니다. 다시 시도" 버튼과 함께 현재 값을 읽기 전용 목록으로 보여 줍니다(값은 저장 시 그대로 유지). 공통 기본값 화면에도 같은 위젯. Must NOT: 자유 입력 칸을 남겨 두 방식 혼용.
  Closes: GAP-5
  Parallelization: Wave 2 | Blocked by: 1, 9 | Blocks: 11
  References: `src/main.ts:904-910`, `src/hub.ts:324-325,2104-2119`, `web/commands.js`(기존 목록 사용 방식), `web/app.js:4852-4968`.
  Acceptance criteria: 단위(웹 순수 함수 `skillOptions(commands, saved)` in `web/agents.js`) 시험: 정렬·접두 제거·미설치 유지·503 처리. 감시 시험: `agent-web.guards.ts` "미설치 값 유지" 1건.
  QA scenarios: happy - 격리 게이트웨이(엔진 연결된 계약 하네스 또는 가짜 commands)에서 체크 → 저장 원문 `skills: [a]`. failure - 503 → 다시 시도 버튼, 저장해도 값 유지. Evidence `task-10-*.png/txt`.
  Commit: Y | feat(web): choose allowed skills from the installed list
  Recommended task executor category: visual-engineering.

- [x] 11. 만들기 임시 저장·불러오기 화면(A8)
  What to do / Must NOT do: 만들기 화면에서 값이 바뀌면 1.5초 디바운스로 `PUT /api/agents/drafts/<draftId>`(todo 6). 상태 줄에 "임시 저장됨 · 오후 3:12" 표시. 에이전트 목록 화면의 "+ 에이전트" 옆에 임시 저장이 있으면 "만들던 내용 불러오기 (N)" 버튼 → 목록(이름 또는 "이름 없음", 저장 시각, 불러오기·버리기). 불러오면 편집 원문을 복원하고, 파일은 "이전에 고른 파일: a.pdf, b.docx — 다시 골라 주세요" 안내. 버리기는 확인 뒤 DELETE. 만들기 성공 시 POST 본문에 `draftId`를 넣어 서버가 지움. 저장 실패는 상태 줄 경고(편집은 계속). Must NOT: 기존 에이전트 편집을 자동 저장하지 않음.
  Closes: GAP-6
  Parallelization: Wave 2 | Blocked by: 6, 10 | Blocks: 12
  References: `web/app.js:4999-5143`, `web/agents.js`(saveRequest 650-656), todo 6 API.
  Acceptance criteria: 웹 단위 시험(디바운스는 가짜 타이머가 아니라 주입 가능한 스케줄러로 정확한 호출 횟수 검증), Aside QA: 입력 → 탭 닫기 → 새 탭(모바일 폭) → 불러오기 → 값 복원. 감시 시험: `agent-web.guards.ts` "draftId 포함 생성 요청" 1건.
  QA scenarios: happy - 위 Aside 시나리오 캡처. failure - 서버 413 → 경고 표시, 입력 유지. Evidence `task-11-*.png`.
  Commit: Y | feat(web): autosave agent drafts and reopen them
  Recommended task executor category: visual-engineering.

- [x] 12. 할 수 있는 일/없는 일 표시(24)
  What to do / Must NOT do: 편집·만들기 화면 맨 위(설명 아래)에 두 열 상자. 현재 편집 값(병합 결과)으로 계산하는 순수 함수 `capabilities(merged)`(`web/agents.js`): 할 수 있는 일 — 지식 폴더 파일 읽기, outputs/·notes/·MEMORY.md 쓰기, 자기 대화 기록 검색, 확인 질문, 웹 조사(`tools.web` 켜짐일 때), 허용 스킬 N개, 답 끝 알림(`notify`). 할 수 없는 일 — 셸·코드 실행, source/ 수정, 지식 폴더 밖 파일, 게이트웨이 작업 관리, 다른 에이전트·main 대화 보기, 웹 조사(꺼짐일 때). 값이 바뀌면 즉시 갱신. Must NOT: 서버 권한과 다른 내용(확장 BASE_TOOLS와 todo 5 정책을 근거로 문구 고정).
  Closes: GAP-24
  Parallelization: Wave 2 | Blocked by: 11 | Blocks: 13
  References: `host/omo-bridge/agent-control.ts:43,137-145,178`, `docs/agent-sessions-design.md:206-217,254-260`.
  Acceptance criteria: 단위 시험 `capabilities` 4조합(web on/off × notify on/off). 감시 시험: `agent-web.guards.ts` "web 꺼짐 시 할 수 없는 일에 웹 조사" 1건.
  QA scenarios: happy - 토글 전후 캡처. failure - 스킬 0개면 "허용 스킬 없음". Evidence `task-12-*.png`.
  Commit: Y | feat(web): show what the agent can and cannot do
  Recommended task executor category: visual-engineering.

- [x] 13. 저장 안내 정확화와 오류 문구(B10 일부, 27)
  What to do / Must NOT do: `saveAgentEditor`(`web/app.js:5107-5143`): 저장 전 병합 sha(`editor.definitionSha`)와 응답 `definitionSha`를 비교해 같으면 "바뀐 정의가 없습니다." (`agents.saved.unchanged`), 다르면 "저장했습니다. 열린 세션은 이전 정의를 씁니다." + todo 21의 "지금 적용" 버튼. 원문이 서버 원문과 같으면 PUT 없이 "바뀐 정의가 없습니다." 오류 표시: `errorLine` 결과 대신 코드→문장 사전(`agents.error.<code>`: `agent_busy` "에이전트를 지우는 중이라 저장하지 못했습니다. 잠시 뒤 다시 저장하세요."(저장 전용 키 `agents.error.save.agent_busy`로 둠. 삭제 경로가 쓰는 기존 `agents.error.agent_busy`(`web/agents.js:685`, `web/i18n/agents.js:21,44`)는 바꾸지 않음), `invalid_agent_definition` + field "○○ 값이 올바르지 않습니다.", `exists`(todo 22), `file_exists`, `too_large`, `invalid_filename`, `file_not_deletable`, 네트워크 오류 "게이트웨이에 연결하지 못했습니다. 쓴 내용은 그대로 있습니다."). 실패 때 편집 상태 유지(현재 동작)를 시험으로 고정. 답하는 중 저장은 서버가 받으며(확인됨) 저장 뒤 todo 21 상태 표시가 뜸을 문서화. Must NOT: 서버에 "답하는 중 저장 거절" 새 규칙 추가.
  Closes: GAP-10(저장), GAP-26
  Parallelization: Wave 2 | Blocked by: 12 | Blocks: 14
  References: `web/app.js:4628-4633,5107-5143`, `web/i18n/main.js:508`, `src/agent/api.ts:149-157,202-213`.
  Acceptance criteria: 웹 단위: 같은 원문 저장 → 요청 0회 + unchanged 문구; 실패 → 편집 값 유지; 코드별 문구 두 언어. 감시 시험: `agent-web.guards.ts` "unchanged 판정" 1건.
  QA scenarios: happy - 무변경 저장 캡처. failure - 게이트웨이 끈 상태 저장 → 연결 문구 + 입력 유지. Evidence `task-13-*.png`.
  Commit: Y | fix(web): say when nothing changed and explain save errors (bug 285)
  Recommended task executor category: unspecified-low.

- [x] 14. 업로드 컴포넌트(B12): 버튼·끌어다 놓기 영역·진행 표시
  What to do / Must NOT do: `web/app.js`에 재사용 함수 `renderUploadZone({ id, label, onFiles, multiple:true })`를 만듭니다: 점선 테두리 영역(“파일을 여기에 끌어다 놓거나 [파일 고르기]”), 숨긴 `input type=file multiple`, 키보드로 버튼 접근, `dragenter/over/leave/drop` 강조 상태, 각 파일 행(이름·크기·진행 막대·상태 아이콘 대기/올리는 중/완료/실패+사유, 실패 행 "다시 시도"). 업로드는 `XMLHttpRequest.upload.onprogress`로 진행률(fetch는 업로드 진행 불가). 파일은 하나씩 순서대로 보냄. 스타일은 `web/style.css`의 기존 `.text-btn`, 색 변수, `web/DESIGN.md` 어휘를 따르고, 메모 드롭 상자(`web/memo.js:178-181`)와 첨부 드롭(`web/app.js:2068-2071`)의 강조 스타일을 맞춥니다. 모바일 폭에서는 끌어다 놓기 문구 대신 "파일 고르기" 버튼만 크게. 크기 상한(`MEDIA_MAX_BYTES`)을 웹에서도 미리 검사. Must NOT: 브라우저 기본 파일 선택 칸 노출.
  Closes: GAP-12, GAP-9(웹)
  Parallelization: Wave 3 | Blocked by: 2, 13 | Blocks: 15
  References: `web/app.js:2060-2075,4988-4996`, `web/memo.js:170-190`, `web/style.css`(`.pe-upload`, `.pe-file*`), `web/DESIGN.md`, `src/media.ts`(MEDIA_MAX_BYTES).
  Acceptance criteria: 웹 단위: 상태 전이 함수(대기→진행→완료/실패) 시험; Aside QA: 3파일 drop(합성 `DataTransfer`로 `drop` 이벤트) → 3행 완료. 감시 시험: `agent-web.guards.ts` "상한 초과 파일은 보내지 않음" 1건.
  QA scenarios: happy - 데스크톱 drop·모바일 버튼 캡처. failure - 상한 초과 파일 → 그 행만 실패 문구, 나머지 계속. Evidence `task-14-*.png`.
  Commit: Y | feat(web): upload zone with drag and drop and progress
  Recommended task executor category: visual-engineering.

- [x] 15. 지식 파일 절 재구성: 위치 표시·영역별 목록·즉시 저장 문구(B8·B9·B10)
  What to do / Must NOT do: `renderAgentFiles`를 영역별로 나눕니다: "올린 자료 — knowledge/source/" (업로드 영역 + 목록), "결과물 — knowledge/outputs/"(todo 17), "기록 — notes/, MEMORY.md"(읽기 전용 목록, 마지막 일일 기록 날짜 `lastDaily` 표시, 없으면 "아직 없음"). 각 제목 옆에 경로를 코드 글꼴로 보입니다. 파일 칸 설명: "올리면 바로 저장되고 에이전트가 바로 씁니다. 새 세션은 필요 없습니다." 업로드 완료 안내: "올렸습니다: {name}. 에이전트가 바로 씁니다(새 세션 필요 없음)." 여러 파일이면 "{n}개 파일을 올렸습니다…". 같은 이름 자동 새 이름이면 "같은 이름이 있어 {saved}로 저장했습니다." Must NOT: 지식 파일 때문에 새 세션 표시.
  Closes: GAP-8, GAP-10(업로드)
  Parallelization: Wave 3 | Blocked by: 2, 14 | Blocks: 16
  References: `web/app.js:4969-4997,5168-5184`, `web/i18n/main.js:485-486,494-495,516`, todo 2 `area` 필드, todo 5 `lastDaily`.
  Acceptance criteria: 웹 단위: 영역 분류, 문구 두 언어. 감시 시험: `agent-web.guards.ts` "영역 분류" 1건.
  QA scenarios: happy/failure 캡처(파일 없음/있음). Evidence `task-15-*.png`.
  Commit: Y | fix(web): show file locations and say uploads apply at once (bug 285)
  Recommended task executor category: visual-engineering.

- [x] 16. 파일별 삭제와 삭제한 파일 되살리기(B11)
  What to do / Must NOT do: source/·outputs/ 파일 행마다 "삭제" 버튼(아이콘+글자, `text-btn danger`). 누르면 행 안 확인("삭제한 파일은 30일 동안 '삭제한 파일'에서 되살릴 수 있습니다. 그 뒤에는 설정의 '정리'에서 휴지통으로 옮길 수 있습니다. [삭제] [취소]") → todo 2 API. 파일 절 아래 "삭제한 파일 (N)" 접힘 목록 → 행마다 "되살리기". 삭제·되살리기 뒤 목록 새로고침, 안내 문구. 에이전트가 이번 턴에 그 파일을 읽는 중이어도 삭제는 허용(파일 도구는 매번 직접 엶; 다음 턴 목록에서 빠짐). Must NOT: 교체 버튼.
  Closes: GAP-11
  Parallelization: Wave 3 | Blocked by: 2, 5, 15 | Blocks: 17
  References: todo 2 API, `web/app.js:5069-5101`(행 안 확인 패턴: 삭제 확인 상자).
  Acceptance criteria: Aside QA: 삭제 → 목록 없음 → 되살리기 → 복원. 감시 시험: `agent-web.guards.ts` "MEMORY.md 행에 삭제 버튼 없음" 1건.
  QA scenarios: happy 캡처; failure - 서버 400 → 문구, 목록 유지. Evidence `task-16-*.png`.
  Commit: Y | feat(web): delete knowledge files into the archive and restore them
  Recommended task executor category: visual-engineering.

- [x] 17. 결과물 목록과 내려받기(E20)
  What to do / Must NOT do: "결과물 — knowledge/outputs/" 절: 파일 행(이름·크기·수정 시각)과 "내려받기" 링크(`GET …/files/download?path=outputs/…`, `download` 속성). 비어 있으면 "에이전트가 만든 결과물이 여기에 보입니다. 에이전트에게 '결과를 outputs에 저장해 줘'라고 말하세요." 폴더를 다시 열 때·에이전트 답이 끝날 때(그 에이전트 대화의 `turn.completed` 이벤트, `web/app.js:1114` 수신 시 편집 창이 열려 있으면) 목록 새로고침. source/ 행에도 내려받기 링크. Must NOT: zip 묶음 내려받기(범위 밖).
  Closes: GAP-20
  Parallelization: Wave 3 | Blocked by: 2, 16 | Blocks: 18
  References: todo 2 (e)(f), `web/app.js` 이벤트 수신부(`turn`/`message.final` 처리 위치 검색).
  Acceptance criteria: Aside QA: outputs 파일 생성(가짜 모델 또는 직접 파일 생성) → 목록 → 내려받기 200·본문 일치. 감시 시험: 포함 안 함(웹 표시), 대신 todo 2 감시로 경로 검사 보장.
  QA scenarios: happy/failure(없는 파일 404 문구). Evidence `task-17-*.png/txt`.
  Commit: Y | feat(web): list and download agent outputs
  Recommended task executor category: visual-engineering.

- [~] 18. 만들기 화면 업로드(B7) — gap: T18-B7 failed autosave during draft reopen can silently restore an older copy (see ledger, patch notes)
  What to do / Must NOT do: 만들기 화면에도 "올린 자료" 업로드 영역을 그립니다. 고른 파일은 브라우저 메모리 대기열에 두고 행에 "만들기 뒤 올립니다" 상태. "만들기"를 누르면 POST /api/agents 성공 뒤 대기열을 todo 14 업로더로 순서대로 올리고, 대화를 닫지 않고 새 에이전트의 편집 화면으로 넘어가 진행을 보여 줍니다(지금은 닫고 시스템 줄만 표시, `web/app.js:5129-5132` 변경). 일부 실패하면 편집 화면에 실패 행과 "다시 시도". 임시 저장(todo 11)에는 파일 이름·크기만. Must NOT: 정의 생성 전에 서버에 파일을 보내는 새 API.
  Closes: GAP-7
  Parallelization: Wave 3 | Blocked by: 2, 17 | Blocks: 21
  References: `web/app.js:5048-5049,5129-5132`, todo 14 컴포넌트.
  Acceptance criteria: Aside QA(E2E 일부): 만들기 화면에서 3파일 drop → 만들기 → 편집 화면에 3파일 완료. 감시 시험: `agent-web.guards.ts` "생성 성공 전 업로드 요청 0회" 1건.
  QA scenarios: happy 캡처; failure - 생성 400 → 대기열 유지, 업로드 안 함. Evidence `task-18-*.png`.
  Commit: Y | feat(web): pick knowledge files while creating an agent
  Recommended task executor category: visual-engineering.

- [x] 19. 에이전트 대화의 말풍선 이름·아바타·프로필(D16, 버그 284)
  What to do / Must NOT do: 패치 노트 284 "고치는 방향" 1)-3)을 따릅니다. 1순위로 말풍선 이름: `messageRow` 호출의 `who`를 `speakerName(conv)`(main이면 `agentName`, 에이전트 대화면 `agentState.list`의 `name`)로. 그다음 아바타: `renderAgentAvatar`가 글자 아이콘(이모지/첫 글자/◎, `web/agents.d.ts:37-45`)도 그리게 확장. 사이드바 프로필 `#agent-profile`: 에이전트 대화를 고르면 그 에이전트 이름·아이콘, 부제 "에이전트"; 더블클릭은 그 에이전트의 편집기를 엽니다(main 이름·아이콘을 바꾸지 않음). 이름 변경(`receiveAgentUpdate`) 시 그 대화 말풍선만 다시 칠함. main은 지그 그대로. Must NOT: Android 변경.
  Closes: GAP-16
  Parallelization: Wave 4 | Blocked by: - | Blocks: 20
  References: 패치 노트 `docs/patch-notes-next.md:202-221`, `web/app.js:176-258,581-606,657,903,1054,1087,1223-1248,4714-4725`, `web/profile.js:89-117`, `web/index.html:47-52`, `web/agents.js:760-791`.
  Acceptance criteria: 웹 단위: `speakerName`·아바타 함수; 기존 `test/unit/agent-web.test.ts`·`chat-labels-web.test.ts` 통과. 감시 시험: `agent-web.guards.ts` "에이전트 대화는 에이전트 이름" 1건. 고치기 전 실패 저장.
  QA scenarios: happy - main/에이전트 대화 전환 캡처(데스크톱·모바일). failure - 아이콘 없는 에이전트 → 첫 글자. Evidence `task-19-*.png`.
  Commit: Y | fix(web): show the agent's name and icon in its conversation (bug 284)
  Recommended task executor category: visual-engineering.

- [x] 20. 대화 머리 상태 글자와 새 세션 버튼 강조(C12·C15, 버그 283)
  What to do / Must NOT do: `#agent-stale`(`web/index.html:63`)를 버튼이 아닌 상태 글자(`<span role="status">`, 아이콘 ⚠ + "정의가 바뀌었습니다")로 바꾸고, 그 아래(모바일은 같은 줄 생략 가능한 짧은 문구) 보이는 설명 "새 세션 버튼을 누르면 바뀐 정의가 적용됩니다". 오른쪽 위 새 세션 버튼(`#rotate-session`, `web/app.js:2306`)은 `stale`일 때 강조 클래스(`.attention`: 경고색 테두리·채움, ↻ 아이콘)와 글자/`aria-label` "새 세션으로 적용"으로 바뀝니다(평소엔 "새 세션"). 확인 창 문구도 stale일 때 "새 세션을 열어 바뀐 정의를 적용할까요? 화면 기록은 남습니다."로. `staleReason:"unknown"`(todo 3)이면 "정의 적용 여부를 확인할 수 없습니다" 글자. `web/app.js:5241` 클릭 처리 제거. 쓰이지 않는 `agents.stale.label` 정리(패치 노트 283 원인 5). Must NOT: 확인 창 없는 회전 경로 유지.
  Closes: GAP-13
  Parallelization: Wave 4 | Blocked by: 3, 19 | Blocks: 21
  References: 패치 노트 `docs/patch-notes-next.md:186-200`, `web/index.html:63`, `web/style.css:625-627,695`, `web/app.js:2306-2309,4714-4723,5241`, `web/i18n/main.js:461`, `web/i18n/agents.js:27`, `test/fixtures/agent-web-qa.ts:145-170`(픽스처 갱신).
  Acceptance criteria: 웹 단위: stale true → 상태 요소 role=status(버튼 아님), 새 세션 버튼 `.attention`·라벨; false → 원래. 감시 시험: `agent-web.guards.ts` "stale 시 새 세션 강조" 1건. 고치기 전 실패 저장.
  QA scenarios: happy - 데스크톱·모바일 캡처(마우스 없이 설명 보임). failure - 턴 진행 중 회전 → 기존 `turn_running` 안내. Evidence `task-20-*.png`.
  Commit: Y | fix(web): show definition changes as status and highlight new session (bug 283)
  Recommended task executor category: visual-engineering.

- [x] 21. 편집 창 "지금 적용" 버튼(C14)
  What to do / Must NOT do: 저장 결과가 "정의 바뀜"이고 그 에이전트 `stale`이 true이면 저장 안내 옆에 "지금 적용" 버튼. 누르면 todo 20과 같은 확인 창 → 그 에이전트 대화(`convId`)에 `conversation.rotate`를 `open: true`와 함께 보냅니다. 지금 회전은 세션을 닫고 새 경로만 기록합니다(`finishRetirement`, `src/hub.ts:1595-1620`, `rt.sessionId = null`). 새 세션은 다음 입력 때 열립니다(확인됨). 그래서 서버를 다음과 같이 바꿉니다. ① `src/protocol.ts:167`의 `conversation.rotate`에 선택 필드 `open?: true`를 더합니다(다른 값은 무시하지 않고 거절: `open`이 있으면 `true`만 허용). ② `src/main.ts:574-579`: `rotateSession(conv, "manual")`이 성공하고 `open === true`이며 그 대화가 에이전트 대화(`agentId` 있음)이면, 새 공개 메서드 `hub.openAgentSession(conv)`를 부릅니다. 이 메서드는 `ensureSession(conv)`(`src/hub.ts:2981`)으로 새 세션을 바로 열고, todo 3 규칙으로 `agent.applied`를 기록합니다. main 대화에는 `open`을 적용하지 않습니다(main의 회전 동작은 그대로). 열기가 실패하면 그 대화에 `error {message: agent_open_failed}`를 보냅니다(회전은 이미 끝났으므로 다음 입력 때 새 정의로 열림). ③ 웹은 보내기 전에 그 대화의 `agent.applied`·`error` 이벤트를 기다리도록 등록하고(고정 대기 없이 이벤트로, 30초 상한), `session.rotated` 뒤의 `agent.applied`의 sha가 방금 저장한 정의의 `definitionSha`와 같을 때만 성공("새 세션에 적용했습니다")을 표시합니다. sha가 다르거나 null이면 "새 세션을 열었지만 저장한 정의와 다릅니다. 다시 저장한 뒤 적용하세요.", `agent_open_failed`이면 "새 세션을 열지 못했습니다. 다음 메시지를 보낼 때 바뀐 정의로 열립니다.", 30초 안에 없으면 "적용을 확인하지 못했습니다", `turn_running`이면 "답하는 중이라 지금 적용하지 못했습니다. 답이 끝난 뒤 다시 누르세요."를 편집 창 상태 줄에 표시합니다. ④ 머리줄 새 세션 버튼(todo 20)도 에이전트 대화에서 `stale`이 true이면 같은 `open: true` 요청을 보냅니다(`web/app.js:2306-2309`). 목록 화면 행의 stale 점에도 같은 버튼(선택 아님 — 행에는 표시만). Must NOT: 확인 없이 회전.
  Closes: GAP-15
  Parallelization: Wave 4 | Blocked by: 3, 18, 20 | Blocks: 23
  References: `web/app.js:2306-2309,5107-5143`, `src/main.ts:574-579`(rotate), `src/protocol.ts:167`, `src/hub.ts:1381-1440,1595-1620,2981-3019`, todo 20 확인 문구.
  Acceptance criteria: 웹 단위: 버튼 표시 조건, 성공 판정(회전 뒤 applied sha = 저장 sha일 때만). 서버 단위·계약(`test/contract/agent-session.contract.test.ts` 방식): `conversation.rotate {open:true}` → 추가 메시지 없이 가짜 OMO에 새 `open_session` 1회, 그 세션의 sha와 같은 `agent.applied` 1건, `GET /api/agents/<id>`의 `stale` false; `open` 없는 회전은 지금처럼 `open_session` 0회; main 대화의 `open:true`는 `open_session` 0회; `open:"x"`는 거절; 열기 실패 → `agent_open_failed`. 고치기 전 실패 저장(`open_session` 0회라서 실패). Aside QA: 저장 → 지금 적용 → 성공 문구와 stale false. 감시 시험: `agent-web.guards.ts` "unchanged 저장엔 지금 적용 없음" 1건, `agent-session.guards.ts` "open:true 회전 뒤 에이전트 세션 열기" 1건.
  QA scenarios: happy - 저장 → 지금 적용 → 가짜 OMO 기록에 새 `open_session` 1회와 일치하는 `agent.applied`(추가 메시지 없음), 캡처. failure - turn_running 캡처, 열기 실패 문구 캡처. Evidence `task-21-*.png`, `task-21-open.txt`.
  Commit: Y | feat(agent): apply an edited definition now and open the new session at once
  Recommended task executor category: unspecified-high - 프로토콜·게이트웨이 회전 경로와 웹 표시를 함께 바꿈.

- [x] 22. 되살리기 충돌 안내와 "새 ID로 되살리기"(F22)
  What to do / Must NOT do: 보관함에서 409 `exists` → 그 행 아래 안내 상자: "같은 ID({id})의 에이전트가 이미 있어 그대로 되살릴 수 없습니다. 같은 에이전트를 두 번 지운 뒤 하나를 되살린 경우에 생깁니다. 새 ID로 되살리면 둘 다 남습니다." 버튼 [새 ID로 되살리기] [취소]. 누르면 `{newId:true}`로 재요청 → 성공 문구 "새 ID로 되살렸습니다: {name}". Must NOT: 기존 에이전트 덮어쓰기 선택지.
  Closes: GAP-22
  Parallelization: Wave 4 | Blocked by: 7 | Blocks: 23
  References: `web/app.js:5186-5237`, todo 7.
  Acceptance criteria: 웹 단위: 409 → 안내 상태; Aside QA 시나리오. 감시 시험: 없음(서버 todo 7 감시로 보장).
  QA scenarios: happy/failure(재요청 실패 문구). Evidence `task-22-*.png`.
  Commit: Y | feat(web): explain restore conflicts and restore under a new id
  Recommended task executor category: visual-engineering.

- [x] 23. 앱 전체 첫 사용 투어(23)
  What to do / Must NOT do: 새 모듈 `web/tour.js`(+ `tour.d.ts`, 기존 `.d.ts` 관례). 단계(형님 결정 순서): 1 대화 입력창(`#input`) "여기에 말을 쓰면 지그가 답합니다." → 2 사이드바(main·에이전트 묶음) → 3 새 세션 버튼(`#rotate-session`) → 4 확인함 버튼 → 5 에이전트 버튼 → 6 에이전트 만들기·지식 파일(에이전트 창 목록의 "+ 에이전트", 창을 열어 가리킴) → 7 설정 버튼. 형님 지시(2026-11-04 답): "최대한 간략하지만 명확하게, 인터랙티브 워크스루 방식". 그래서 각 단계는 사용자가 강조된 실제 요소를 직접 누르거나 써야 다음으로 넘어갑니다(예: 2단계는 사이드바 항목 누르기, 5단계는 에이전트 버튼 눌러 창 열기, 6단계는 "+ 에이전트" 누르기; 입력창 단계는 글자를 쓰면 넘어가고 보내지는 않음). 설명은 단계마다 한 문장(한국어 40자 안팎). 각 단계: 대상 요소 강조 구멍 + 말풍선(한 문장, "건너뛰기", n/7; 실제 동작이 위험하거나 불가하면 "다음" 버튼으로 대신), Esc=건너뛰기, 포커스 가둠, 대상이 숨겨진 경우(모바일 사이드바 접힘) 사이드바를 연 뒤 가리키고 끝나면 원래 상태로. 첫 접속 자동 1회: localStorage `zgw.tour.done=1`(브라우저별, 서버 기록 없음). 설정 화면에 "안내 투어 다시 보기" 버튼. 문구는 i18n 두 언어. Must NOT: 외부 라이브러리.
  Closes: GAP-23
  Parallelization: Wave 4 | Blocked by: 21, 22 | Blocks: 24
  References: `web/index.html`(버튼 id들), `web/app.js`(설정 화면 렌더 위치), `web/style.css`, `web/DESIGN.md`.
  Acceptance criteria: 웹 단위: 단계 진행·건너뛰기·완료 플래그 순수 함수 시험; 7개 대상 선택자가 index.html에 존재하는지 시험. 감시 시험: `test/unit/tour-web.guards.ts` "완료 뒤 자동 시작 안 함" 1건 + `test/mutation/tour-web.test.ts`.
  QA scenarios: happy - 데스크톱·모바일 7단계 캡처. failure - 대상 없는 단계(에이전트 버튼 숨김 등)는 건너뛰고 계속. Evidence `task-23-*.png`.
  Commit: Y | feat(web): first-run tour of the app
  Recommended task executor category: visual-engineering.

- [x] 24. 25번 확장 지점 기록과 패치 노트·CHANGELOG
  What to do / Must NOT do: `docs/agent-sessions-design.md`에 새 절 "지그→에이전트 일 넘기기 확장 지점(미구현)": 넘김은 에이전트 대화에 `trust`가 있는 입력으로 들어가는 기존 경로(`src/hub.ts` 입력 처리 ~1055-1066, `src`/`trust` 필드)를 재사용, 파일 전달은 todo 2 업로드 API(내부 호출)와 todo 4 목록 주입으로 자동 인식, 결과 회수는 todo 2 내려받기/outputs 목록. 이번 변경이 막지 않는 이유 3줄. 또 결과물 폴더·쓰기 범위·파일 목록 주입·일일 기록 알림·정의 비교 기준을 해당 절(2.5, 4.1, 4.2, 4.4)에 반영. 패치 노트 283·284·285 상태를 "수정 완료·배포 대기"로, CHANGELOG `## Unreleased`에 항목 추가(오케스트레이터 몫이면 그 지시에 따름: 하위 작업 worktree에서는 고치지 않음 규칙). Must NOT: 25 구현.
  Closes: GAP-25
  Parallelization: Wave 5 | Blocked by: 23 | Blocks: 26
  References: `docs/agent-sessions-design.md:140-260`, `docs/patch-notes-next.md:186-244`, `CHANGELOG.md`.
  Acceptance criteria: `bun run test:all` 문서 검사 통과(링크·보안검사). 
  QA scenarios: happy - 문서 diff; failure - 보안검사 0건 확인. Evidence `task-24.txt`.
  Commit: Y | docs(agent): record the work handoff extension point and new behavior
  Recommended task executor category: writing.

- [x] 25. 사용자 문서 영어·한국어 갱신
  What to do / Must NOT do: `docs/manual.md`와 `docs/manual.ko.md`의 "2.11 Agents"(`docs/manual.md:328-344` 근처)와 화면 설명(22, 37줄): 편집기 칸(스키마 없음, 공통/오버라이드 규칙, 스킬 체크, 할 수 있는 일), 임시 저장·불러오기, 업로드(여러 파일·끌어다 놓기·바로 적용), 파일 삭제·되살리기(30일), 결과물 폴더와 내려받기, 정의 변경 상태와 "새 세션으로 적용"/"지금 적용", 에이전트 대화 이름·아이콘, 일일 기록 알림, 되살리기 충돌, 첫 사용 투어(설정에서 다시 보기). 흐름은 `zigmini-diagram`으로 1개(만들기→올리기→대화→결과물). `README.md`/`README.ko.md` 에이전트 기능 줄(217 근처)도 맞춤. UI 라벨은 영어 문서엔 영어 사전 라벨, 한국어 문서엔 한국어 라벨. 같은 커밋.
  Closes: GAP-27
  Parallelization: Wave 5 | Blocked by: - (내용은 todo 8-23 결과 기준) | Blocks: 26
  References: `docs/manual.md:22,37,106-127,328-344`, `docs/manual.ko.md` 대응 줄, `README.md:211-217`.
  Acceptance criteria: 다이어그램 JSON 검증(`web/diagram.js` 파서로 단위 시험 또는 기존 문서 검사), `test:all` 통과.
  QA scenarios: happy - 웹 도움말(매뉴얼) 화면에서 도식 렌더 캡처; failure - 라벨 사전 불일치 grep 0건. Evidence `task-25-*.png`.
  Commit: Y | docs: describe the new agent editor, files, outputs and tour (en, ko)
  Recommended task executor category: writing.

- [x] 26. 끝에서 끝 시나리오와 화면 캡처(E2E-1)
  What to do / Must NOT do: `test/fixtures/agent-web-qa.ts`를 확장하거나 새 `test/fixtures/agent-ux-qa.ts`(같은 방식: 격리 게이트웨이+가짜 모델, 단계마다 `aside repl` 1회, `CHECK`/`SHOT`)로 E2E-1을 구현합니다. 가짜 모델은 요청 본문을 기록하고, 첫 요청에 `<agent-files>`가 있으면 첫 파일에 `read` 도구 호출 → `write outputs/summary.md` → 답 순서를 내도록 스크립트. 확인: 요청 본문 블록에 3파일 이름, read 대상 `source/…`, outputs 목록에 summary.md, 내려받기 200, 말풍선 이름이 에이전트 이름, 정의 수정 저장 → 상태 글자 + 새 세션 강조 → 지금 적용 → 추가 메시지 없이 가짜 OMO에 새 `open_session` 1회, 같은 sha의 `agent.applied`, 상태 글자 해제. 데스크톱 1440×900, 모바일 390×844 캡처. 실행: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-ux-qa.ts .omo/evidence/agent-ux-ae654616/e2e`. 실행 전후 `~/.zigmini` 새 파일 0 확인. 시작 단계에서 격리 페이지의 localStorage에 `zgw.tour.done=1`을 먼저 넣어 투어가 뜨지 않게 합니다(투어 자체 확인은 todo 23). 기존 `test/fixtures/agent-web-qa.ts`도 같은 줄을 더합니다. 브라우저는 Aside CLI(1순위)만, 안 되면 이유를 적고 BrowserSkill, 그다음 작업 소유 headless Chrome(`--mute-audio`). 작업 탭만 쓰고 닫음.
  Closes: GAP-17(검증), IS 전체 화면 증거
  Parallelization: Wave 5 | Blocked by: 4, 5, 24, 25 | Blocks: 27
  References: `test/fixtures/agent-web-qa.ts`, `test/fixtures/agent-session.ts`, `test/fixtures/agent-control.ts`.
  Acceptance criteria: 스크립트 종료 코드 0, 모든 `CHECK` ok, 캡처 14장 이상.
  QA scenarios: happy - 위; failure - 파일 목록 주입을 끈 변이(환경 변수 없이 코드 변이로, 뮤테이션 실행) 시 시나리오 실패 확인. Evidence `.omo/evidence/agent-ux-ae654616/e2e/`.
  Commit: Y | test(agent): end-to-end agent upload, read and outputs scenario
  Recommended task executor category: deep-low - 하네스·가짜 모델·브라우저 결합.

- [x] 27. 뮤테이션 실행과 전체 검사 증거
  What to do / Must NOT do: 새 시험 수를 세어 감시 시험 비율(≥20%)을 `.omo/evidence/agent-ux-ae654616/mutation-ratio.txt`에 기록. 위 Verification strategy의 좁힌 필터 명령으로 새 무작위 시드 실행. 버그 245·269 짝은 이 계획의 대상이 아니며 실행하지 않았다고 증거에 적습니다, 살아남은 변이 0(동등 변이는 근거와 제외 목록). `bun run heavy test -- bun run test:all` 통과(깨끗한 env). 개인정보·보안검사 0건. Must NOT: 변이 시간 상한 완화.
  Closes: 검증 전체
  Parallelization: Wave 5 | Blocked by: 26 | Blocks: F1-F4
  References: `scripts/mutation-run.ts`, `package.json:58-63`.
  Acceptance criteria: 두 명령 종료 코드 0, 증거 파일 존재.
  QA scenarios: happy - 출력 저장; failure - 살아남은 변이가 있으면 해당 감시 시험 보강 후 재실행(시험 약화 금지). Evidence `mutation-<seed>.txt`, `test-all.txt`.
  Commit: Y | test: record mutation and full-suite evidence for agent ux
  Recommended task executor category: unspecified-low.

## Final verification wave
> Runs in parallel after ALL todos. ALL must APPROVE. Surface results and wait for the user's explicit okay before declaring complete.
- [x] F1. Plan compliance audit — reviews/F1-plan-compliance.md (blockers: docs and test-all evidence; both delivered)
- [x] F2. Code quality review — APPROVE, no findings
- [x] F3. Real manual QA — F3/F3-qa.txt, 55 captures; two visual defects found and fixed (c6d421ff)
- [x] F4. Ideal-state fidelity — reviews/F4-ideal-state.md; IS-6/IS-26 partially met (bug 295, todo 18 [~])

## Commit strategy
- 단위 브랜치 `feat/agent-ux-<work-id>`(origin/dev에서 만듦)에 todo마다 커밋 1개(위 Commit 줄). 작성자 owen-ever `215776236+owen-ever@users.noreply.github.com`, Co-authored-by 줄 없음.
- 영어 문서와 `.ko.md`는 같은 커밋. CHANGELOG·패치 노트는 오케스트레이터가 고침(하위 worktree 금지 규칙).
- dev 머지는 형님이 정한 기능 묶음 단위로, 최신 dev를 합친 트리의 `test:all`·`test:mutation` 통과 뒤에만. 이 계획의 실행 단계는 push까지만 하고 dev 머지는 별도 지시를 기다립니다.

## Success criteria
> One row per IS row. The plan is complete only when every IS row has a delivering todo and a proving QA scenario; F4 checks the delivered behavior against these rows 1:1, and a shortfall becomes new `- [ ] N.` rows, never a note.
| IS | Delivering todo(s) | Proving QA scenario | Evidence |
| --- | --- | --- | --- |
| IS-1 | 1, 8 | schema 자동 기록·칸 없음 | task-1-schema.txt, task-8-*.png |
| IS-2 | 9 | 안내 4항목·agentNicknamePrompt | task-9-* |
| IS-3 | 8 | 라벨 두 언어 | task-8-*.png |
| IS-4 | 8 | 셸 행 설명 | task-8-*.png |
| IS-5 | 10 | 체크 저장·미설치 유지·503 | task-10-* |
| IS-6 | 6, 11 | 탭 닫고 모바일에서 불러오기 | task-6-drafts.txt, task-11-*.png |
| IS-7 | 18 | 만들기 화면 3파일 drop | task-18-*.png |
| IS-8 | 4, 15 | 경로 표시·agent-files 블록 | task-4-files-prompt.txt, task-15-*.png |
| IS-9 | 2, 14 | 3파일 drop 진행 | task-14-*.png |
| IS-10 | 13, 15 | 무변경 저장·업로드 문구 | task-13/15-*.png |
| IS-11 | 2, 16 | 삭제→되살리기 | task-16-*.png |
| IS-12 | 14 | 업로드 영역 데스크톱·모바일 | task-14-*.png |
| IS-13 | 20 | 상태 글자·새 세션 강조 | task-20-*.png |
| IS-14 | 3 | stale ①-⑤ | task-3-stale.txt |
| IS-15 | 21 | 지금 적용·turn_running | task-21-*.png |
| IS-16 | 19 | main/에이전트 전환 | task-19-*.png |
| IS-17 | 4, 26 | E2E-1 이름 없이 정리 요청 | e2e/ |
| IS-18 | 기존 `test/unit/agent-control.test.ts:27-42`(이미 고정, 변경 없음; todo 27에서 통과 확인) | MEMORY 주입 시험 | test-all.txt |
| IS-19 | 5, 15 | 알림 1회·lastDaily 표시 | task-5-write-scope.txt, task-15-*.png |
| IS-20 | 2, 17 | outputs 목록·내려받기 200 | task-17-* |
| IS-21 | 5 | 쓰기 허용·거절 표 | task-5-write-scope.txt |
| IS-22 | 7, 22 | 409 안내→새 ID | task-7-restore.txt, task-22-*.png |
| IS-23 | 23 | 7단계 투어 | task-23-*.png |
| IS-24 | 12 | 토글 전후 | task-12-*.png |
| IS-25 | 24 | 설계 문서 절 | task-24.txt |
| IS-26 | 13 | 게이트웨이 끈 저장 | task-13-*.png |
| IS-27 | 25 | 매뉴얼 도식 렌더 | task-25-*.png |
