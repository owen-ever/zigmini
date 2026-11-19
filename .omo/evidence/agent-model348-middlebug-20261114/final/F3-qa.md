# F3 실제 화면 QA (작업 2db2011d command28)

판정: **APPROVE**

- 검증자: 별도 검증 세션입니다. 제품 코드는 고치지 않았습니다. 이 세션이 만든 파일은 `final/F3/driver/`의 QA 구동 스크립트, `final/F3/` 아래 캡처·보고서, 그리고 이 문서뿐입니다.
- 실행 환경 확인: eval로 확인한 값은 `PI_PROVIDER=anthropic-subscription`, `PI_MODEL=claude-opus-5-5`입니다(2026-11-19 12:25 UTC 무렵).
- 기준 문서: 계획 `.omo/plans/agent-model348-middlebug-20261114.md`의 F3 행, todo 2·3·6, 그리고 command21의 q1~q4 결정과 N5(command27 가안, `models/command21-fix2-tdd.json`)입니다. 계획 문구와 결정이 충돌하는 곳은 결정을 따랐습니다. 지정 모델이 없는 에이전트 대화의 상단 변경은 그 대화에만 적용합니다(`PUT /api/model?conv=`). "전역 모델 따르기"는 `DELETE /api/model?conv=`입니다.

## 대상 트리

| 트리 | 경로 | HEAD |
| --- | --- | --- |
| A | `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-a-int` | `df106cdc634b14e2a9f7d0e49a08eec83996b73a` |
| B | `~/Developer/zigmini-gateway-wt/agent-model348-2db2011d-b-int` | `8092dd4778155f11dd2488263de6cabbdee459a5` |

## 실행 방법

- 게이트웨이: 트리마다 `final/F3/driver/serve.ts`로 띄웠습니다. 이 스크립트는 그 트리의 `test/fixtures/inbox-server.ts`(`startInboxServer`)를 씁니다. 격리 임시 홈, 빈 포트, 가짜 모델(`fake/fake-1`, `fake/fake-2`)을 쓰고 8700은 쓰지 않습니다. 사용 포트는 A 61208, B 61549, 대조군 61639입니다. 실행마다 heavy 슬롯을 하나씩 썼고 동시 실행은 없었습니다.
  - 명령: `cd <트리> && env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- env -i HOME PATH USER LOGNAME SHELL TMPDIR LANG=en_US.UTF-8 bun final/F3/driver/serve.ts <임시폴더> <a|b>`
  - 첫 시도는 `env -i` 없이 해서 실패했습니다(12:26:53Z). 원인은 브리지의 OMO 시작 오류 `internal_key_unavailable`이고, 세션에서 물려받은 환경 때문입니다. 깨끗한 환경으로 다시 띄워 통과했습니다. 실패한 시도의 임시 폴더는 harness가 직접 지웠습니다(남은 `zgw-inbox-server-*` 0개).
- 브라우저: Aside CLI `aside repl`만 썼습니다(순위 1). 먼저 `aside guide repl`을 읽었고, `aside exec`과 `aside help`는 쓰지 않았습니다. 조합마다 `openTab`으로 자기 탭을 하나 열고, 끝나면 `closeTab`으로 닫았습니다. 크기 설정(`setViewportSize`)과 색 테마 흉내(`emulateMedia`)는 그 탭에만 걸었고 탭과 함께 사라졌습니다. 끝난 뒤 `listBrowserTabs()`에서 시험 포트의 탭은 0개였습니다.
- 조합: en/ko × 1280×900·390×844 × 밝음/어두움, 트리마다 8개입니다. 언어는 격리 게이트웨이의 `PUT /api/settings/language`로 바꿨습니다.
- 요청 기록: 페이지의 `window.fetch`를 감싸 모든 요청의 메서드·URL·본문·상태를 기록했습니다. B는 `WebSocket.prototype.send`도 감싸 `input.text` 프레임 수를 셌습니다.
- 실패 주입(A): 가짜 모델 서버에는 목록 실패나 지연을 만드는 장치가 없습니다. 그래서 같은 fetch 래퍼로 주입했습니다. 목록 503은 `GET /api/model`을 503으로 응답합니다. 빈 목록은 실제 응답의 `options`를 `[]`로 바꿉니다. 지연 GET은 실제 응답을 받아 두고 해제할 때까지 넘기지 않습니다(Promise 게이트, 시간 대기 없음). 같은 ID의 다른 제공자는 편집기 목록에 `alt/fake-1`을 덧붙입니다. 서버 동작이 아니라 화면 쪽 입력이라는 점을 기록해 둡니다.
- 조합 이벤트(B): 실제 `#input` 요소에 합성 `CompositionEvent`·`InputEvent`·`KeyboardEvent`를 정확한 순서로 보냈습니다. 신뢰되지 않은(untrusted) 키 이벤트는 글자를 넣지 않으므로, input 이벤트를 보내기 전에 값을 먼저 넣었습니다. 엔진은 Aside(Chromium)입니다. Safari 순서는 이벤트 순서만 재현했고 WebKit에서 돌리지는 않았습니다.

## 트리 A 결과: 8/8 조합 통과, 조합마다 22개 확인 항목(176/176)

보고서: `final/F3/A/A-report.json`(요청 기록 `reqlog` 포함). 캡처 104장: `final/F3/A/A-*-<언어>-<폭>-<테마>.png`.

| # | 시나리오 | 확인한 내용 | 결과 |
| --- | --- | --- | --- |
| 1 | main 상단 | 선택창 활성, fake-1, 옵션 `[fake/fake-1, fake/fake-2]`, 지정 표시 없음, "전역 모델 따르기" 없음 | 8/8 |
| 2 | 지정 에이전트 상단 | 잠김(disabled), 옵션 1개 fake-1, 표시 `(designated model)`/`(지정모델)`. 코드로 change 이벤트를 보내도 모델 쓰기 요청 0건, 잠금이 다시 그려짐 | 8/8 |
| 3 | 목록 밖 지정 모델(ghost/ghost-9) | 잠김, ghost-9와 지정 표시 유지, 다른 모델로 바꾸지 않음 | 8/8 |
| 4 | 지정 없는 에이전트 상단 | "Follow global model"/"전역 모델 따르기"를 고른 상태. fake-2를 고르면 `PUT /api/model?conv=<P>` 1건(`{"provider":"fake","modelId":"fake-2"}`, 200). main은 fake-1 유지, 다른 에이전트는 `source: global` 유지, 그 대화는 `source: conversation`. 다시 따르기를 고르면 `DELETE ?conv=<P>` 1건(200), `source: global` | 8/8 |
| 5 | 빠른 대화 전환 + 지연 GET | 지정 대화의 GET을 붙잡아 둔 채 다른 대화로 옮긴 뒤 해제: 상단은 옮긴 대화 상태(잠금 없음, 따르기, 표시 없음, 머리줄 이름 일치). 반대로 지정 없는 대화의 GET을 붙잡아 둔 채 지정 대화로 옮긴 뒤 해제: 잠금과 표시 유지. 전환 중 모델 쓰기 요청 0건 | 8/8 |
| 6 | main 상단 불변 | 에이전트 쪽 변경 뒤 main 상단의 옵션·값·상태가 처음과 같음 | 8/8 |
| 7 | 편집기 목록 실패 | 503: 모델 행만 비활성, 저장값 `ghost/ghost-9` 유지, 상태 문구와 다시 시도 버튼, 제공자 글 입력 0개, 이름 칸은 계속 편집 가능. 빈 목록: 비활성, 저장값 유지, 첫 항목 자동 선택 없음. 정상 목록: 저장값이 "(not in the list)" 비활성 항목으로 유지되고 fake 묶음 제공. 이 흐름에서 이 에이전트의 저장 요청 0건 | 8/8 |
| 8 | 편집기 선택과 저장 | 모델 행은 select 1개(제공자 묶음, 첫 항목 상속/해제). fake-2를 고르면 미리보기 요청마다 `provider: fake`와 `modelId: fake-2`가 함께 들어감(반쪽 쌍 0건). 저장은 PUT 1건(200), 그 대화의 scoped GET이 `dedicated fake-2`. 해제 뒤 저장은 model 줄 없는 PUT 1건, `source: global` | 8/8 |
| 9 | 같은 ID, 다른 제공자 | `alt/fake-1`을 고르면 미리보기가 `alt/fake-1`, `fake/fake-1`을 고르면 `fake/fake-1`, 섞인 쌍 0건, 저장 요청 0건 | 8/8 |

## 트리 B 결과: 8/8 조합 통과, 조합마다 20개 확인 항목(160/160)

보고서: `final/F3/B/B-report.json`(단계별 이벤트 추적 `traces` 포함). 캡처 40장: `final/F3/B/B-*.png`.

| # | 재생한 순서 | 기대와 실제 | 결과 |
| --- | --- | --- | --- |
| B1 | Safari 순서 `/옵션`: compositionend → Enter keydown(isComposing false) → keyup → Enter | 첫 Enter는 막힘(preventDefault), 선택 0, 전송 0, 메뉴 유지(첫 항목 `/옵션`). 다음 별도 Enter는 `/옵션`을 선택 1번, 전송 0 | 8/8 |
| B2 | Chrome 순서 `/기기`: keydown 229(isComposing) → compositionend → 두 번째 Enter keydown → keyup → Tab | 229는 무시. 두 번째 Enter는 막힘, 선택 0, 전송 0, 메뉴 유지(첫 항목 `/기기`). 다음 Tab은 `/기기` 선택 | 8/8 |
| B3 | Chrome 순서 `/옵션` + Enter, Safari 순서 `/기기` + Tab | 확정 키는 막히고 다음 별도 키는 선택 | 8/8 |
| B4 | 확정 전 글자 keyup(`ㄴ`)이 끼어든 경우, 글자가 아닌 keyup(Shift) | 글자 keyup은 보호를 풀지 않음(막힌 뒤 다음 Enter가 선택). 글자가 아닌 keyup은 보호를 풂(바로 선택) | 8/8 |
| B5 | compositionend 뒤 blur, 입력창 클릭, IME 없이 `/기` 입력 | blur는 메뉴를 닫고 보호를 풂. 클릭도 풂. 둘 다 다음 Enter가 바로 선택. IME 없는 입력은 Enter가 바로 `/기기` 선택(기존과 같음) | 8/8 |
| B6 | 화살표·Escape·blur | ArrowDown은 활성 행 1, ArrowUp은 0, Escape는 메뉴를 닫음, 선택·전송 0. blur는 열린 메뉴를 닫음 | 8/8 |
| B7 | Shift+Enter, 일반 전송, 메뉴 없는 한글 IME 전송 | Shift+Enter는 막지 않고 전송 0, 글 유지. 일반 Enter는 `input.text` 프레임 정확히 1개(conv main, 입력한 글 포함)를 보내고 입력창을 비움. 화면에 메시지 표시. 메뉴가 없으면 compositionend 뒤 Enter도 그대로 전송(보호는 메뉴가 열렸을 때만) | 8/8 |
| B8 | 파일 선택기 `@` | `@`를 치면 파일 선택기가 열림, 슬래시 메뉴는 닫힌 채, Escape로 닫힘, 전송 0 | 8/8 |

### 대조군: 수정 전 코드에서는 재현됨

같은 B 재생을 버그 298 수정이 없는 트리 A(`web/slash.js`·`web/app.js`에 `slashComposition` 0건)에 ko-1280-dark로 돌렸습니다(`final/F3/B-control-without-fix/B-report-ko-1280-dark.json`). B1·B2·B3·B4의 확정 키 항목 7개는 실패합니다. 확정 Enter/Tab이 바로 명령을 고르기 때문입니다. 나머지 13개(229 무시, 글자가 아닌 keyup, blur, 클릭, 화살표, Escape, Shift+Enter, 일반 전송, 파일 선택기)는 통과합니다. 따라서 이 재생은 버그를 실제로 재현하고, B 트리에서 그 버그가 사라졌으며, 바뀌지 않아야 할 동작은 두 트리에서 같습니다.

## 덧붙이는 관찰 (판정에 영향 없음, 이번 범위 밖)

1. 웹 색상은 어두운 테마만 있습니다. 밝음 흉내를 걸면 `matchMedia('(prefers-color-scheme: dark)')`는 false인데 화면은 어둡게 보입니다(task5 증거와 같음). 밝음/어두움 캡처가 같아 보이는 이유입니다.
2. 아직 세션을 열지 않은 지정 에이전트 대화(F3 Designated, F3 Outside)의 머리줄에 "The definition changed, press New session…" 배지가 보입니다(A 보고서 `conv` 값). 모델 표시·잠금과는 별개라 판정에 넣지 않았습니다. 원인은 확인하지 않았습니다.
3. 영어 화면에서 빠르게 여러 번 보냈을 때 한국어 알림 "메시지의 실행 소비를 확인하지 못했습니다…"가 한 번 보였습니다(`final/F3/B/B-file-picker-en-1280-light.png`). 재생 검사와는 무관합니다. 문구 출처와 원인은 확인하지 않았습니다.
4. 1280 폭 편집기에서 목록 밖 저장값 항목 "ghost/ghost-9 (not in the list)"가 선택창 폭 때문에 잘려 보입니다(`A-editor-outside-en-1280-*.png`). 값과 동작은 맞습니다.

## 확인하지 못한 것

- 실제 OS 한글 IME, WebKit(Safari) 엔진, 폰 가상 키보드에서의 동작은 이번 QA에서 보지 않았습니다. 합성 이벤트로 순서만 재현했습니다. command24 결정에 따라 버그 298은 운영자의 실제 기기 확인 전까지 완료가 아닙니다. 이 F3 승인은 그 확인을 대신하지 않습니다.
- A의 목록 실패, 지연 GET, 같은 ID의 다른 제공자는 화면 쪽 fetch 주입입니다. 서버가 실제로 503을 내는 경로는 이번 QA 범위가 아닙니다.

## 정리

- 게이트웨이 3개(A, B, 대조군)는 정지 파일로 멈췄습니다. 세 실행 모두 `F3_STOPPED`, 종료 코드 0입니다. 남은 `serve.ts` 프로세스는 0개, 남은 `zgw-inbox-server-*` 폴더도 0개입니다.
- Aside 탭: 조합마다 연 자기 탭은 모두 닫았습니다. 시험 포트의 탭은 0개입니다.
- 자기 임시 폴더 `$TMPDIR/f3-qa-own-nh6bXg`(ready.json, 정지 파일, 시험 실행 산출물)는 `trash`로 휴지통에 옮겼고, 옮긴 뒤 존재하지 않음을 확인했습니다.
- `~/.zigmini`: 시작 표식(12:26:51Z) 뒤에 새로 생긴 파일은 0개입니다(생성 시각으로 확인). 수정 시각이 바뀐 것은 이미 있던 `logs/gateway.log`, `logs/bridge-b.log`, `heavy-slots`, `data/gateway.sqlite`, `data/gateway.sqlite-wal`입니다. heavy-slots를 뺀 나머지는 계속 돌고 있는 운영 게이트웨이가 쓰는 파일입니다. DB는 열지 않았고 파일 메타데이터만 봤습니다.
- 증거 텍스트 파일에서 홈 절대경로와 로컬 사용자 이름은 0건입니다(`grep -rIl`).
