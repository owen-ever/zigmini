# 테스트와 화면·구조의 결합 지도 (작업 52664c6d, 기준 HEAD f593c8164)

테스트, 뮤테이션, 빌드는 실행하지 않았습니다. 모두 코드를 읽고 검색한 결과입니다.

## 판정 단어

- `stays`: id, 글자, 동작이 그대로면 그대로 통과합니다.
- `moves`: 새 앵커나 새 위치가 필요합니다. 클래스 이름, 마크업 문자열, 요소 순서, 앵커 줄에 묶여 있습니다.
- `changes`: 리디자인이 바꾸는 모양(색, px, 배치)을 값으로 고정합니다.

판정은 추정입니다. 표 2의 JS 앵커는 앵커 줄의 내용(DOM 생성·class 조작이 있으면 `moves`, 함수 선언과 순수 로직은 `stays`, 그림·기하 상수는 `changes`)으로 자동 분류했습니다. 함수 선언 앵커가 `stays`여도 함수 본문의 class를 바꾸면 guard가 실패할 수 있습니다.

주의: 프로젝트 규칙상 테스트를 약하게 만들거나 지울 수 없습니다. `changes` 항목은 요구(모양)가 실제로 바뀔 때만 새 값으로 고칩니다.

## 표 1. web/style.css · web/index.html · web/onboarding-bootstrap/* · web/DESIGN.md를 읽는 테스트

`web/DESIGN.md`를 읽는 테스트는 없습니다(`git grep` 0건). `web/onboarding-bootstrap/*`의 본문을 고정하는 테스트도 없습니다.

| 테스트 파일:줄 | 고정하는 것 | 판정 |
|---|---|---|
| `test/fixtures/attachments/web/server.ts:141` | index.html을 그대로 제공(내용 고정 없음) | stays |
| `test/fixtures/enroll-web-server.ts:122` | index.html을 그대로 제공(내용 고정 없음) | stays |
| `test/fixtures/inbox-ui-server.ts:174` | index.html을 그대로 제공(내용 고정 없음) | stays |
| `test/fixtures/setup-qr-web-qa.ts:237-240` | index.html의 boot.js 태그를 찾아 마스크 style을 끼움(태그 문자열) | moves |
| `test/fixtures/tour-dom.ts:5,388-` | `tourPage()`가 index.html의 투어 대상 구조를 1440x900/390x844 좌표로 손으로 복제(파일은 읽지 않음: name only in a comment) | moves |
| `test/fixtures/transition-ui-server.ts:54` | index.html을 그대로 제공(내용 고정 없음) | stays |
| `test/mutation/chat-overflow-web.test.ts:12-73` | style.css 선언을 셀렉터 단위로 변이(대상은 guards `MUTATION_TARGETS` :64) | moves |
| `test/mutation/conn-lost-web.test.ts:12` | copy 목록: app.js, style.css, index.html, activity.js | stays |
| `test/mutation/head-avatar-web.test.ts:12` | copy 목록: app.js, style.css, activity.js | stays |
| `test/mutation/manual-layout.test.ts:7` | copy 목록: style.css | stays |
| `test/mutation/onboarding-bootstrap.test.ts:10` | **web/onboarding-bootstrap 파일을 읽지 않음**(guard 모듈 이름만; `onboarding.ts` 버전 판정) | stays |
| `test/mutation/onboarding-server.test.ts:10` | 위 guards 실행(본문 고정 없음) | stays |
| `test/mutation/sendmode-web.test.ts:13` | copy 목록에 style.css와 web JS 다수 | stays |
| `test/preview/work-status-server.ts:19` | index.html을 그대로 제공(내용 고정 없음; preview는 boot 태그를 demo로 바꿈) | stays |
| `test/unit/accounts-web.test.ts:29-31` | HTML 문자열 그대로: `<section class="settings-section accounts" id="accounts" …tabindex="-1">`, `#accounts-title`(data-i18n=accounts.title), `<div class="accounts-body" id="accounts-body">` | moves |
| `test/unit/accounts-web.test.ts:32` | 설정 섹션 순서 `#update` → `#accounts` → `#enroll` | moves |
| `test/unit/accounts-web.test.ts:41-43` | `<header class="chat-head">` 안에 `#schema-notice` 있음, `#accounts-attention`·`#accounts-open`·`#login-notice` 없음 | stays |
| `test/unit/accounts-web.test.ts:108` | CSS 규칙 문자열 `.setup-foot[hidden]`, `.login-notice[hidden]`, `.update-notice[hidden] { display: none; }` | stays |
| `test/unit/accounts-web.test.ts:110` | 폰 폭 44px 터치 영역의 셀렉터 목록 한 줄 전체(`#accounts .text-btn, … .setup-foot .update-run { min-height: 44px; }`) | changes |
| `test/unit/agent-collaboration-hold-web.test.ts:70-71` | `.inbox-review-unscanned` = `var(--warn)`, `.inbox-review-outcome` = `var(--text)` | changes |
| `test/unit/agent-collaboration-hold-web.test.ts:72` | 폰 44px 규칙 두 줄 전체(`.inbox-tool-choices .btn, …` / `.inbox-review-hide`) | changes |
| `test/unit/agent-collaboration-hold-web.test.ts:73` | `.inbox-review*` 규칙에 `#rrggbb` 직접 색 없음(토큰만) | stays |
| `test/unit/agent-collaboration-web.test.ts:60` | `.pe-file-origin.collaboration-copy { color: #a3acff; border-color: #5865f2; }` | changes |
| `test/unit/agent-collaboration-web.test.ts:133` | `.collaboration-card` 한 줄 전체: margin 8/16/8/68px, max-width 640px, `#4e5058` 테두리, radius 6px, padding 12px, 14px | changes |
| `test/unit/agent-collaboration-web.test.ts:134-135` | `.collab-state::before` 8x8px 점, `.collab-state.{ok,busy,warn,danger}` color | changes |
| `test/unit/agent-collaboration-web.test.ts:136-139` | 640px 이하: 카드 margin 8/8/8/16px, `.collab-actions .text-btn` 44x44px; `.collaboration-card {`부터 `.btn { border: 0;`까지의 순서 | changes |
| `test/unit/agent-collaboration-web.test.ts:141` | `.pe-target-name { flex: none; font-size: 13px; }` | changes |
| `test/unit/agent-tool-names.test.ts:18,97-195` | 확인함 DOM: `.inbox-tool-migration-item/-label/-facts/-choice(s)`, `dl.inbox-tool`, `.inbox-chip`, 버튼 className `btn neutral\|danger inbox-tool-migration-choice`, `[data-choice]`, `small.tool-internal-name` (app.js가 만든 가짜 DOM) | moves |
| `test/unit/agent-tool-names.test.ts:205-207` | 영어 버튼 글자 Allow / Do not allow / Apply choices / Cancel | stays |
| `test/unit/agent-tool-web.test.ts:101-177` | 확인함 도구 카드 DOM 클래스(`.inbox-tool*`, `.inbox-actions .btn.ok`, `.approval-options .btn`)와 라벨 순서 Agent/Request source/Tool/Target/Duration | moves |
| `test/unit/agent-tool-web.test.ts:372-533` | 에이전트 편집기 도구 권한 DOM(`#pe-tools`, `.pe-tool-row/-name/-sub/-meta/-actions/-switch`, `#pe-tool-revoke-all`, `[role="switch"]`) | moves |
| `test/unit/agent-tool-web.test.ts:526-529` | `.tool-internal-name` 11px·muted, `.inbox-tool-migration-item` `#4e5058`/`#1e1f22`, `.pe-tool-search` flex, `.pe-tool-add.primary` accent | changes |
| `test/unit/agent-tool-web.test.ts:530-531,586-587` | `.inbox-tool {` 뒤 CSS의 hex 색은 `#4e5058 #1e1f22 #a3acff #f38b8d` 4개만 허용 | changes |
| `test/unit/agent-tool-web.test.ts:574-585` | `.inbox-tool` grid `auto minmax(0,1fr)`, dt muted, note 12px, monospace URL, chip 색 토큰, `.pe-tool-edit` 테두리 `#4e5058` radius 4px | changes |
| `test/unit/agent-tool-web.test.ts:594-601` | 640px 블록: 각 도구 버튼·입력·스위치 `min-height: 44px` (셀렉터 목록 그대로), `.switch-row` 44px | changes |
| `test/unit/agent-tool-web.test.ts:895` | `.pe-tool-all .text-btn.danger:disabled` 배경/글자/cursor | changes |
| `test/unit/agent-tool-web.test.ts:263,542` | app.js 함수 이름으로 잘라 실행(`function name(` 부터 `\n}`) | stays |
| `test/unit/agent-web.test.ts:120,161,207,296,484-485` | 셀렉터 존재: `.pe-note, .pe-help`, `.pe-guide`, `.pe-skill`, `.pe-draft-status`, `.pe-capabilities`, `.pe-cap-line` | moves |
| `test/unit/agent-web.test.ts:988-992` | 주석 `/* agent-ux todo 14` 블록이 `/* Bug 90: the page-drawn tooltip`보다 앞, 블록 안 640px `.pe-upload-hint` 숨김 | moves |
| `test/unit/agent-web.test.ts:1043-1140` | 셀렉터 존재 `.pe-area*`, `.pe-last-daily`, `.pe-file-delete/-confirm/-trash*`, `.pe-file-download/-time`, 640px `.pe-file { flex-wrap: wrap; }` | moves |
| `test/unit/agent-web.test.ts:1150,1210-1211` | `.pe-file-name` text-overflow ellipsis, `.pe-upload-state.queued::before` | moves |
| `test/unit/agent-web.test.ts:1788-1806` | index.html: `#agent-group/#agent-list/#agent-head/#agent-stale/#agent-manage/#toggle-agents/#rotate-session`, `<aside class="settings agents" id="agents" role="dialog" …>`, `#agents-nav-*`; `#new-agent`/`#new-conv`/`#agent-edit` 없음 | stays |
| `test/unit/agent-web.test.ts:1800` | 위 `<aside class="settings agents" …>` 태그 문자열 그대로(class 포함) | moves |
| `test/unit/agent-web.test.ts:1805-1806` | `#conv-list`가 `#agent-group`보다 앞 | moves |
| `test/unit/agent-web.test.ts:1834-1837` | 셀렉터 존재 `.agent-group/.agent-head/.agent-stale/.agents-card/.pe-row…`, 640px `.agent-head-name max-width:120px; .pe-row grid 1fr`, `.agents-body .text-btn` 44px | changes |
| `test/unit/agent-web.test.ts:1863-1868` | `#agent-stale` 마크업 순서·클래스(`⚠` 아이콘, `.agent-stale-hint(.short)`), `#rotate-session` 버튼 태그 문자열 | moves |
| `test/unit/agent-web.test.ts:1912-1919` | `.text-btn.attention`(inset 1px warn, warn-soft, 600), `::before content "\21BB"`, `.agent-stale-status` 방향 column→640px row | changes |
| `test/unit/agent-web.test.ts:1979` | `#agents-apply-now` 버튼 태그 문자열(class 포함) | moves |
| `test/unit/agent-web.test.ts:2305-2307,2310` | app.js의 `.msg:not(.mine)` 호출 줄, `.bot-avatar, .agent-avatar { font-size: 18px; line-height: 1; }` | changes |
| `test/unit/app-download-web.test.ts:15-24` | 설정 `<aside class="settings"` 안 `#enroll` → `#app-download`, `#apk-qr` → `#apk-renew` → `#apk-message`, `.settings-body` 안 위치 | moves |
| `test/unit/app-download-web.test.ts:18-19` | id `apk-title/-left/-qr/-version/-message/-renew`, `data-i18n="settings.apk.title"` | stays |
| `test/unit/app-download-web.test.ts:26-27` | `.settings-body { flex: 1; min-height: 0; overflow-y: auto;`, `.enroll-qr { flex: none;` | changes |
| `test/unit/blockcopy-web.test.ts:12` | `.msg-text.streaming .block-copy { visibility: hidden; }` | stays |
| `test/unit/chat-overflow-web.guards.ts:27-59` | `.msg-text img` max-width 100%/height auto, `.msg-text pre/table` overflow-x auto(table display block), `body` overflow-wrap anywhere, `.chat/.msg-body` min-width 0, `.messages` margin-right ≥ `.scroll-nav` right + `.nav-btn` width, `.messages/.messages-wrap` min-height 0 | moves |
| `test/unit/chat-overflow-web.test.ts:7-13` | style.css를 읽어 아래 guards 실행, `.msg-text img {` 규칙을 지우면 실패하는지 확인 | moves |
| `test/unit/cli-access.test.ts:39-40` | id `access-title/-current/-form/-choice/-domain/-save/-message`, `<option value data-i18n="settings.access.*">` | stays |
| `test/unit/cli-setup.test.ts:31` | `#accounts-open/#accounts-attention/#login-notice` 없음 | stays |
| `test/unit/conn-lost-web.guards.ts:89,146-149` | `<div class="…" id="conn-lost" … role="status" aria-live="polite"></div>` (class 뒤 id 순서인 정규식) | moves |
| `test/unit/conn-lost-web.guards.ts:128-144` | 폭 320~1441px·상태별로 연결 끊김 알림과 `#…me-sub` 줄 중 정확히 하나가 보임, `--lost` = 28px; `.app > .sidebar > .sidebar-foot > #owner-profile > .me-text > .me-sub` 구조 | changes |
| `test/unit/conn-lost-web.guards.ts:154-160` | `.conn-lost` fixed·height `var(--lost)`, `.app` padding-top; `top:0` fixed 층은 `.conn-lost/.inbox/.tour`뿐; 100dvh 높이는 `.app/.inbox/.settings-card`뿐 | changes |
| `test/unit/decisions-web.test.ts:18,55-82` | app.js 함수를 이름으로 잘라 가짜 DOM에서 실행(`.approval-state`, `button, textarea, input`) | stays |
| `test/unit/enroll-page-web.guards.ts:39-130` | index.html 등록·외부 접속 영역을 흉내 낸 가짜 노드(`.enroll-message`, `.update-buttons`, `.device-revoke`, `.enroll-request`, role=listitem) | moves |
| `test/unit/enroll-page-web.guards.ts:178-267` | 요청 카드 버튼 순서·className·포커스 이동 규칙 | stays |
| `test/unit/enroll-page-web.test.ts:14-18` | id 등장 순서 enroll-message→enroll-note→device-reenroll→device-list→access-current…access-message | moves |
| `test/unit/enroll-page-web.test.ts:16-21,25,28` | `<p class="enroll-message" …>`·`<select class="access-input" id="access-choice" aria-describedby="access-note">`·`#enroll-requests`·`#device-request-alert` 태그 문자열 | moves |
| `test/unit/enroll-page-web.test.ts:26-27` | `#enroll-title` < `#enroll-requests` < `#enroll-qr` | moves |
| `test/unit/enroll-page-web.test.ts:35-37` | 640px 블록: `.settings { padding: 0; grid-template-columns: minmax(0,1fr); }`, `#enroll .btn, .device-request .btn` 44px | changes |
| `test/unit/enroll-web.test.ts:22-24` | vendor/qrcode.js 해시, VERSIONS.txt 항목 | stays |
| `test/unit/enroll-web.test.ts:26-27` | `/vendor/qrcode.js` 스크립트가 `/boot.js`보다 앞 | stays |
| `test/unit/enroll-web.test.ts:32-34` | `<aside class="settings" id="settings" role="dialog" aria-labelledby="settings-title" hidden>`, `#toggle-settings`, id 7개 | stays |
| `test/unit/enroll-web.test.ts:36-42` | `#enroll-renew/#enroll-qr/#enroll-copy` 태그 문자열(class·속성 순서), qr → renew → message | moves |
| `test/unit/enroll-web.test.ts:72` | style.css에 `.pairing` 없음 | stays |
| `test/unit/force-session-web.test.ts:322-329` | index.html의 `id="force-*"` 목록이 app.js와 일치, `<dialog … id="force-dialog" aria-labelledby="force-title">` | stays |
| `test/unit/formal-verification.test.ts:29-35` | `#toggle-security/#toggle-repo-security/#formal-tools`, `data-i18n` 두 제목, formal 토글 없음 | stays |
| `test/unit/formal-verification.test.ts:50-53` | `<section id="formal-verification">`, `.settings-section[hidden] { display: none; }` | stays |
| `test/unit/gc-web.test.ts:113-116` | id `gc-*` 7개, `#gc-clean disabled`, `#gc-audit` 버튼·`#gc-audit-list` 태그 문자열(class 포함) | moves |
| `test/unit/gc-web.test.ts:153` | 셀렉터 존재 `.gc-group-head/.gc-count/.gc-row.readonly/.gc-mark/.gc-badge/.gc-note/.gc-audit` | moves |
| `test/unit/gc-web.test.ts:171-172` | `#gc-summary` 뒤 `<label class="gc-all" id="gc-all-label" hidden>` 마크업 | moves |
| `test/unit/gc-web.test.ts:118-183` | app.js 구간 문자열(`gcEls.clean.onclick` 등)과 `input[type=checkbox]:enabled` 셀렉터 | stays |
| `test/unit/head-avatar-web.guards.ts:110` | `head-avatar\|head-track\|toggle-status` 셀렉터에 animation/transition 없음 | changes |
| `test/unit/head-avatar-web.guards.ts:112-146` | 엔진 상태 줄 글자와 `ok` class | stays |
| `test/unit/head-avatar-web.guards.ts:150-155` | (앵커) 표 2 | stays |
| `test/unit/heavy-slots-web.test.ts:25-31` | `#heavy-slots-settings` 섹션 태그 문자열과 설정 섹션 안 순서 | moves |
| `test/unit/heavy-slots-web.test.ts:33-44` | 섹션 안 id 목록 순서, `.section-label`·`.switch-row`·`.switch-label` 마크업, explain 키 1회 | moves |
| `test/unit/heavy-slots-web.test.ts:57-` | app.js의 문서 click 리스너 구조 | stays |
| `test/unit/manual-layout.guards.ts:12-17` | `.settings.manual`의 `grid-template-columns`가 `minmax(0, 1fr)` 또는 `100%`(긴 글이 카드를 밀지 않음) | moves |
| `test/unit/manual.test.ts:59-60` | id `manual-open/manual/-title/-close/-lang/-body`, `#manual-open`이 `#settings` 뒤 | stays |
| `test/unit/merge-check.guards.ts:203` | `web/index.html`은 문서가 아닌 코드 경로 | stays |
| `test/unit/onboarding-bootstrap.test.ts:3` | 위와 같음(이름만 일치) | stays |
| `test/unit/onboarding-server.guards.ts:204` | `web/onboarding-bootstrap/` 페이지 서버의 `/app.js` 200 (본문 고정 없음) | stays |
| `test/unit/onboarding-web.guards.ts:30-100` | 설정 대화상자(네 단계 섹션 + `#enroll` 끝 접속 블록)를 가짜 DOM으로 복제 | moves |
| `test/unit/onboarding-web.test.ts:28` | `<section class="settings-section…" id="…">` 형태 | moves |
| `test/unit/onboarding-web.test.ts:30-38` | `#setup-intro/#setup-foot` 안 `#setup-count/back/skip/next` 태그 문자열(class·글자) | moves |
| `test/unit/onboarding-web.test.ts:39` | `.settings:not(.onboarding) .setup-done, …` 숨김 규칙 문자열 | moves |
| `test/unit/onboarding-web.test.ts:49-50` | `#access-title` 블록 안 id 7개 순서 | moves |
| `test/unit/package-shape.guards.ts:23` | REQUIRED 파일 목록에 `web/index.html` (표 4) | stays |
| `test/unit/question-card-markdown-web.test.ts:40-45` | CSS 규칙 6줄 전체: `.msg-text table`, `.approval .msg-text table…` max-width, `.approval-options .btn`, `.approval-qtext(>p)`, `.approval-detail.msg-text` | moves |
| `test/unit/release-pack.guards.ts:27` | REQUIRED 파일 목록에 `web/index.html` (표 4) | stays |
| `test/unit/scheduled-runs-web.test.ts:695-697` | `#scheduled-runs-settings` 섹션 태그·라벨·`#scheduled-runs-body` 문자열 | moves |
| `test/unit/scheduled-runs-web.test.ts:698` | `#main-goal-settings` → `#heavy-slots-settings` → `#scheduled-runs-settings` 섹션 순서 | moves |
| `test/unit/scheduled-runs-web.test.ts:757-761` | `.schedule-field[hidden]`, 640px 안 44px 셀렉터 목록 한 줄 | changes |
| `test/unit/scheduled-runs-web.test.ts:252-649` | `[data-part]/[data-action]` 속성, `.text-btn`, `.device-name` (web/schedules.js가 그린 DOM) | moves |
| `test/unit/sendmode-web.guards.ts:136-152` | `/* Ultra send and Swarm send` 주석부터 첫 빈 줄까지를 glass 블록으로 잘라 파싱 | moves |
| `test/unit/sendmode-web.guards.ts:291-389` | 전송 단추 동작, `--w` 182px/162px, kbd 글자 ⌘↵/⌥↵/Ctrl ↵/Alt ↵ | changes |
| `test/unit/sendmode-web.guards.ts:588-700` | glass 블록 애니메이션 시계·레이어 class(`.w/.surge/.turn`), 링 SVG `0 0 {182\|162} 44` | changes |
| `test/unit/sendmode-web.test.ts:20-28` | `.messages-wrap`에서 `.ref-tray` 앞까지에 `data-mode="ultra\|swarm"` 단추, `type=button`, `data-tip-keep data-tip-beside`, aria-keyshortcuts | moves |
| `test/unit/sendmode-web.test.ts:41-45` | reduced-motion/transparency 규칙, `url(#send-lens)` 1회·`.send-modes.refract` | changes |
| `test/unit/sendmode-web.test.ts:66-96` | keyframes는 transform/translate/opacity만, `.send-modes.open`·`.away` 구조 | changes |
| `test/unit/sendmode-web.test.ts:100-102` | lens map 170x44 | changes |
| `test/unit/sendmode-web.test.ts:105-110` | `.scroll-nav` translateY = `.nav-btn` 높이·gap·container 높이의 산술 관계 | changes |
| `test/unit/settings-i18n-web.test.ts:32-42` | 설정 스위치 `id/-label/-summary` + `.switch-row`, `.update-note switch-summary` 마크업 | moves |
| `test/unit/settings-i18n-web.test.ts:63-76` | formal 섹션 태그 문자열과 id 3개 | moves |
| `test/unit/settings-i18n-web.test.ts:95-105` | `.formal-install`, `.switch[aria-checked]` 색 `var(--ok)`·translateX(16px), focus 2px `#a3acff`, `.last-sent::before` | changes |
| `test/unit/settings-i18n-web.test.ts:110-112` | `#language-settings` 섹션·`#ui-language` select 태그 문자열 | moves |
| `test/unit/settings-i18n-web.test.ts:137-156` | index.html/app.js에 한글 직접 문자열 없음, 모든 i18n 키 존재 (표 4) | stays |
| `test/unit/setup-page-route.guards.ts:222-229` | `/setup` 응답이 index.html, `/style.css` 응답이 파일 그대로(내용 고정 아님) | stays |
| `test/unit/shortcuts-web.test.ts:38-40` | `button#toggle-*` 순서: `toggle-dev`가 `toggle-inbox` 바로 다음 | moves |
| `test/unit/tooltip-web.test.ts:31-42` | `data-tip-keep` 요소의 id 목록 KEPT(:22)·info-tip 목록 KEPT_INFO_TIPS(:25), 모두 title/data-i18n-tip 보유, `#input`에는 없음 | stays |
| `test/unit/tooltip-web.test.ts:54-58` | app.js의 `data-tip-keep` 5회와 함수별 횟수 | stays |
| `test/unit/tooltip-web.test.ts:93-96` | `.zgw-tip` fixed·pointer-events none·z-index 4자리 이상·`[hidden]` | moves |
| `test/unit/tour-web.test.ts:27-52` | 투어 대상 셀렉터·닫기 id가 index.html에 있음, `.send-modes` > `.send-mode ultra` 마크업, `#tour-settings` 섹션+라벨 | moves |
| `test/unit/tour-web.test.ts:69-83` | `.tour/.tour-shade/.tour-ring` pointer-events, z-index 순서, `.app.tour-drawer .sidebar` 640px, `body[data-tour-step]` 규칙 문자열, `.tour {`가 `.security-card`보다 뒤 | moves |
| `test/unit/tour-web.test.ts:105-141` | 단계별 포커스 순환 요소(`text-btn tour-next` 등) | stays |
| `test/unit/tour-web.test.ts:172-187` | `.tour-more` 표시/줄간격, `body[data-tip-quiet] .zgw-tip` 문자열 | moves |
| `test/unit/update-web.test.ts:17-18` | `#update-*` id, `#update` 섹션이 `#enroll`보다 앞 | moves |
| `test/unit/update-web.test.ts:34-35` | `#update-check/-error/-warning`, warning이 `#update-run`보다 앞 | moves |
| `test/unit/voice-web.guards.ts:45-60` | index.html 시작 상태를 흉내 낸 가짜 노드(info 단추·note hidden) | moves |
| `test/unit/voice-web.test.ts:113-121` | `#toggle-voice` 단추, `.chat-actions` 안 위치, VOICE_CONTROL_IDS | stays |
| `test/unit/voice-web.test.ts:124-131` | `.voice-off` 숨김 규칙, `.no-mic` 규칙 한 줄, `#toggle-voice` 셀렉터 없음 | moves |
| `test/unit/voice-web.test.ts:181` | `<span class="voice-gate">` 안 단추 3개 순서·class | moves |
| `test/unit/voice-web.test.ts:194-197` | `.voice-gate` flex gap 4px 등 규칙 4줄 전체 | changes |
| `test/unit/work-heavy-web.guards.ts:72-78` | 카드 타이틀 12px, 상태 10px, 마크 글리프 4.8px, FIGURE 2.5 허브 반경: style.css/workstatus.js의 글꼴을 가정한 배치 계산 | changes |
| `test/unit/work-id-copy-web.test.ts:30` | `.ws-id-toast.error` pointer-events auto·user-select text | stays |
| `test/unit/work-state-line-web.guards.ts:29-102` | 상태 줄 600 10px monospace, 카드 148px 중 120px 폭, 8~10px 축소 | changes |
| `test/windows-tests.json:95` | 테스트 파일 이름만 일치 | stays |

## 표 1b. web/app.js를 읽는 테스트 (앵커 선언과 표 1에 없는 것 포함)

| 테스트 파일:줄 | 고정하는 것 | 판정 |
|---|---|---|
| `test/unit/accounts-sign-in-language.test.ts:13` | app.js 원문을 guard에 전달(언어 관련 로직) | stays |
| `test/unit/agent-editor-update.test.ts:17,24` | 함수 `receiveAgentUpdate`, `reloadOpenEditor`를 이름으로 추출 | stays |
| `test/unit/agent-isolation-t27.test.ts:73,205` | 협업 함수 이름 목록과 MUTATION_REGIONS 앵커 문자열 | stays |
| `test/unit/agent-lock-web.test.ts:41-317` | `renderAgentGroup` 등 함수 이름, 가짜 DOM의 class/hidden | moves |
| `test/unit/agent-model-web.test.ts:6` | app.js 원문을 guards에 전달(표 2 앵커) | stays |
| `test/unit/card-bind-web.test.ts:12-14` | 문자열 `for (const card of cardsOf(decision))` 있음, `function cardOf(` 없음 | stays |
| `test/unit/chat-labels-web.test.ts:14-20` | 태그 라벨은 `t(tag)`로만(정규식), `messageRow`의 `tagEl.textContent = t(tag);` | stays |
| `test/unit/diagram-web.test.ts:12-22` | `renderMarkdown` 함수 추출 실행 | stays |
| `test/unit/inbox-chat-question-web.test.ts:15-18` | `function renderInboxItem(` 이후에 `make("details", "inbox-context")` | moves |
| `test/unit/profile-web.test.ts:55-65` | `messageRow`/`botRow({` 호출 4회, `.msg:not(.mine)` 셀렉터 줄, `avatar.textContent = nicknameInitial(...)` | moves |
| `test/unit/read-receipt-web.test.ts:7-31` | `markRead` 함수 추출 | stays |
| `test/unit/reference-upload-web.test.ts:10-126` | `addAttachments/sendWithImages/uploadImage` 추출 | stays |
| `test/unit/security-web.test.ts:20-24` | 함수 이름으로 추출해 실행 | stays |
| `test/unit/turn-stats-web.test.ts:16-88` | `renderEvent/resetCollaboration/clearMessages` 추출 | stays |
| `test/unit/windows-phone.test.ts:23` | app.js를 guards에 전달(표 2) | stays |
| `test/unit/windows-web.test.ts:77-78` | `ws.onopen = () => {` ~ `ws.onmessage =` 구간 | stays |
| `test/unit/work-question-handoff.test.ts:9` | app.js를 guards에 전달(표 2) | stays |
| `test/unit/agent-collaboration-f3.guards.ts:199,310` | `make("span", "inbox-work", …)` 앵커(제거·치환 변이) | moves |
| `test/unit/agent-collaboration-notice.guards.ts:144` | app.js 원문에서 협업 알림 건너뜀 줄 | stays |
| `test/unit/runtime-generations.guards.ts:240` | 임시 패키지에 가짜 `web/app.js`를 씀. 실제 파일은 안 읽음 | stays |
| `test/unit/app-download.guards.ts:201` | `app.json()` 호출 결과. app.js와 무관(이름 일치) | stays |
| `test/engine-source/text-is-no-path.guards.ts:135` | 산문 안의 문자열 `web/app.js`. 파일을 읽지 않음 | stays |
| `test/fixtures/question-card-markdown-web-qa.ts:25` | QA 카드 글 안의 이름. 파일을 읽지 않음 | stays |
| `test/fixtures/agent-collaboration-hold-web-qa.ts:307` | 증거 문자열 안의 이름 | stays |
| `test/fixtures/agent-collaboration-web-qa.ts:585` | 증거 문자열 안의 이름 | stays |
| `test/mutation/agent-collaboration-notice.test.ts:50` | 표 2의 app.js 앵커 1개를 선언 | stays |
| `test/unit/agent-draft-reopen.guards.ts:160` | 표 2의 app.js 앵커 2개를 선언 | stays |
| `test/unit/agent-model-web.guards.ts:318` | 표 2의 app.js 앵커 17개를 선언 | moves |
| `test/unit/agent-tool-blocked-web.guards.ts:66` | 표 2의 app.js 앵커 2개를 선언 | moves |
| `test/unit/blockcopy-web.guards.ts:185` | 표 2의 app.js 앵커 2개를 선언 | stays |
| `test/unit/chat-labels-web.guards.ts:184` | 표 2의 app.js 앵커 3개를 선언 | stays |
| `test/unit/heavy-slots-web.guards.ts:405` | 표 2의 app.js 앵커 5개를 선언 | stays |
| `test/unit/outbox-web.guards.ts:674` | 표 2의 app.js 앵커 7개를 선언 | stays |
| `test/unit/owner-guard.guards.ts:270` | 표 2의 app.js 앵커 4개를 선언 | stays |
| `test/unit/question-card-markdown-web.guards.ts:223` | 표 2의 app.js 앵커 9개를 선언 | moves |
| `test/unit/question-input-split-web.guards.ts:241` | 표 2의 app.js 앵커 9개를 선언 | moves |
| `test/unit/question-multiline-web.guards.ts:167` | 표 2의 app.js 앵커 11개를 선언 | moves |
| `test/unit/settings-i18n-web.guards.ts:442` | 표 2의 app.js 앵커 19개를 선언 | stays |
| `test/unit/slash-ime.guards.ts:485` | 표 2의 app.js 앵커 6개를 선언 | moves |
| `test/unit/voice-mic-web.guards.ts:252` | 표 2의 app.js 앵커 5개를 선언 | stays |
| `test/unit/windows-phone.guards.ts:846` | 표 2의 app.js 앵커 6개를 선언 | stays |
| `test/unit/work-question-handoff.guards.ts:683` | 표 2의 app.js 앵커 1개를 선언 | stays |
| `test/mutation/agent-collaboration-f3.test.ts:23` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/agent-draft-reopen.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/agent-model-web.test.ts:10` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/agent-tool-blocked-web.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/blockcopy-web.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/chat-labels-web.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/enroll-web-page.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/heavy-slots-web.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/outbox-web.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/owner-guard.test.ts:41` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/question-card-markdown-web.test.ts:11` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/question-input-split-web.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/question-multiline-web.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/settings-i18n-web.test.ts:9` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/slash-ime.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |
| `test/mutation/voice-mic-web.test.ts:12` | mutant 트리에 app.js를 복사해 guards 실행(자체 고정 없음, 앵커는 표 2) | stays |

### name only in a comment

아래 파일은 `style.css`·`index.html`·`app.js`라는 이름이 주석에만 나옵니다. 앵커나 guard로 간접 결합된 것은 표 1·2에 따로 있습니다.

- `test/fixtures/tour-dom.ts` - name only in a comment
- `test/unit/accounts-sign-in-language.guards.ts` - name only in a comment
- `test/unit/accounts-web.guards.ts` - name only in a comment
- `test/unit/agent-lock-web.guards.ts` - name only in a comment
- `test/unit/agent-tool-names.guards.ts` - name only in a comment
- `test/unit/agent-tool-web.guards.ts` - name only in a comment
- `test/unit/attachment-compose.machine.ts` - name only in a comment
- `test/unit/chat-order-web.test.ts` - name only in a comment
- `test/unit/chat-overflow-web.guards.ts` - name only in a comment
- `test/unit/gc-web.guards.ts` - name only in a comment
- `test/unit/onboarding-web.guards.ts` - name only in a comment
- `test/unit/owner-guard-web.test.ts` - name only in a comment
- `test/unit/slash-ime.test.ts` - name only in a comment
- `test/unit/tour-web.guards.ts` - name only in a comment
- `test/unit/voice-web.guards.ts` - name only in a comment
- `test/unit/work-heavy-web.guards.ts` - name only in a comment
- `test/unit/work-state-line-web.guards.ts` - name only in a comment

## 표 2. web 파일의 mutation 앵커

`index.html`의 앵커는 0개입니다(package-shape, release-pack, merge-check는 경로 문자열만 씁니다). `lines` 칸은 앵커 줄부터 세는 줄 수이고, 비어 있으면 중괄호 블록 전체입니다. 앵커 문자열이 파일에 없으면 `bun run test:mutation`이 `MUTATION_ANCHOR_MISSING`으로 멈춥니다.


### web/app.js


감시 모듈 `test/mutation/agent-collaboration-notice.test.ts` / mutation 파일: `test/mutation/agent-collaboration-notice.test.ts:81`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `if (isCollaborationFallback(e)) break;` | `web/app.js:1615` | `test/mutation/agent-collaboration-notice.test.ts:50` |  | stays |

감시 모듈 `test/unit/agent-collaboration-f3.guards.ts` / mutation 파일: `test/mutation/agent-collaboration-f3.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `make("span", "inbox-work", decision.work ? decision.work.title : decision.ownerConv === "main" ? t("inbox.m...` | `web/app.js:5089` | `agent-collaboration-f3.guards.ts:310` |  | moves |

감시 모듈 `test/unit/agent-draft-reopen.guards.ts` / mutation 파일: `test/mutation/agent-draft-reopen.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `const local = saved === false \|\| saved === null ? draftAutosave.latest(id) : null;` | `web/app.js:6576` | `agent-draft-reopen.guards.ts:160` | 1 | stays |
| `if (local && saved === false) setDraftStatus(t("agents.draft.recovered"), "warn");` | `web/app.js:6582` | `agent-draft-reopen.guards.ts:161` | 1 | stays |

감시 모듈 `test/unit/agent-model-web.guards.ts` / mutation 파일: `test/mutation/agent-model-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `case "model.changed":` | `web/app.js:2011` | `agent-model-web.guards.ts:318` | 6 | stays |
| `const designated = source === "dedicated" ? info.dedicated : null;` | `web/app.js:2276` | `agent-model-web.guards.ts:319` | 1 | stays |
| `modelDesignated.hidden = !designated;` | `web/app.js:2280` | `agent-model-web.guards.ts:320` | 1 | moves |
| `if (load !== modelLoad \|\| conv !== state.current) return;` | `web/app.js:2348` | `agent-model-web.guards.ts:321` | 1 | stays |
| `if (modelSelect.disabled \|\| (state.current !== "main" && modelInfo.source !== "global" && modelInfo.sourc...` | `web/app.js:2373` | `agent-model-web.guards.ts:322` | 1 | stays |
| `` const chosen = modelInfo.options.find(m => `${m.provider}/${m.id}` === modelSelect.value); `` | `web/app.js:2382` | `agent-model-web.guards.ts:323` | 1 | stays |
| `: { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ provider: chosen...` | `web/app.js:2389` | `agent-model-web.guards.ts:324` | 1 | stays |
| `const scopedPut = conv !== "main" && Boolean(state.conversations.find(c => c.id === conv)?.agentId);` | `web/app.js:2379` | `agent-model-web.guards.ts:328` | 1 | stays |
| `const changeable = source === "global" \|\| source === "conversation";` | `web/app.js:2275` | `agent-model-web.guards.ts:329` | 1 | stays |
| `case "agent.updated":` | `web/app.js:1932` | `agent-model-web.guards.ts:330` | 3 | stays |
| `if (retry && body.error === "stale_model_state") return loadModels(false);` | `web/app.js:2351` | `agent-model-web.guards.ts:331` | 1 | stays |
| `const followable = changeable && state.current !== "main" && Boolean(state.conversations.find(c => c.id ===...` | `web/app.js:2278` | `agent-model-web.guards.ts:333` | 2 | stays |
| `if (followable) modelSelect.append(new Option(t("model.followGlobal"), FOLLOW_GLOBAL));` | `web/app.js:2293` | `agent-model-web.guards.ts:334` | 1 | moves |
| `if (!following && !selected) modelSelect.append(new Option(t(info.sessionActive === false ? "model.notStart...` | `web/app.js:2295` | `agent-model-web.guards.ts:335` | 1 | moves |
| `` modelSelect.value = following ? FOLLOW_GLOBAL : selected && (changeable \|\| designated) ? `${selected.prov... `` | `web/app.js:2308` | `agent-model-web.guards.ts:336` | 1 | stays |
| `const followGlobal = scopedPut && modelSelect.value === FOLLOW_GLOBAL;` | `web/app.js:2381` | `agent-model-web.guards.ts:337` | 3 | stays |
| `` const res = await fetch(scopedPut ? `/api/model?conv=${encodeURIComponent(conv)}` : "/api/model", followGlo... `` | `web/app.js:2388` | `agent-model-web.guards.ts:338` | 1 | stays |

감시 모듈 `test/unit/agent-tool-blocked-web.guards.ts` / mutation 파일: `test/mutation/agent-tool-blocked-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `if (page.policy?.accessState !== "blocked") section.append(make("p", "pe-empty", t("agents.tool.empty")));` | `web/app.js:7961` | `agent-tool-blocked-web.guards.ts:66` | 1 | moves |
| `if (page.policy?.accessState !== "blocked") {` | `web/app.js:8024` | `agent-tool-blocked-web.guards.ts:67` | 6 | stays |

감시 모듈 `test/unit/blockcopy-web.guards.ts` / mutation 파일: `test/mutation/blockcopy-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function renderMessage(el, text) {` | `web/app.js:823` | `blockcopy-web.guards.ts:185` |  | stays |
| `async function copyBlock(text) {` | `web/app.js:829` | `blockcopy-web.guards.ts:186` |  | stays |

감시 모듈 `test/unit/chat-labels-web.guards.ts` / mutation 파일: `test/mutation/chat-labels-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function markRead(body, seq) {` | `web/app.js:780` | `chat-labels-web.guards.ts:184` |  | stays |
| `if (tag) {` | `web/app.js:763` | `chat-labels-web.guards.ts:185` |  | stays |
| `function thinkingBlock(item) {` | `web/app.js:884` | `chat-labels-web.guards.ts:186` |  | stays |

감시 모듈 `test/unit/conn-lost-web.guards.ts` / mutation 파일: `test/mutation/conn-lost-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `let connState = "connecting";` | `web/app.js:2416` | `conn-lost-web.guards.ts:177` | 1 | stays |
| `function renderConn() {` | `web/app.js:2418` | `conn-lost-web.guards.ts:178` |  | stays |
| `connState = "connected";` | `web/app.js:2442` | `conn-lost-web.guards.ts:179` | 2 | stays |
| `connState = "waiting";` | `web/app.js:2478` | `conn-lost-web.guards.ts:180` | 4 | stays |

감시 모듈 `test/unit/enroll-page-web.guards.ts` / mutation 파일: `test/mutation/enroll-web-page.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function setText(node, text) {` | `web/app.js:2906` | `enroll-page-web.guards.ts:332` |  | stays |
| `function requestButton(kind, action) {` | `web/app.js:2910` | `enroll-page-web.guards.ts:333` |  | stays |
| `function drawAnswers(node, request) {` | `web/app.js:2921` | `enroll-page-web.guards.ts:334` |  | stays |
| `function drawRequests(container, requests, create, update, next) {` | `web/app.js:2936` | `enroll-page-web.guards.ts:335` |  | stays |
| `function requestCard(request) {` | `web/app.js:2955` | `enroll-page-web.guards.ts:336` |  | stays |
| `function updateRequestCard(card, request) {` | `web/app.js:2971` | `enroll-page-web.guards.ts:337` |  | stays |
| `function requestRow(request) {` | `web/app.js:2984` | `enroll-page-web.guards.ts:338` |  | stays |
| `function updateRequestRow(row, request) {` | `web/app.js:2997` | `enroll-page-web.guards.ts:339` |  | stays |
| `function renderDeviceRequests(requests = enrollment.view().requests) {` | `web/app.js:3005` | `enroll-page-web.guards.ts:340` |  | stays |
| `function deviceRow(row, armedId) {` | `web/app.js:5479` | `enroll-page-web.guards.ts:341` |  | stays |
| `function renderEnrollment(view, svg, rows, armedId) {` | `web/app.js:5506` | `enroll-page-web.guards.ts:342` |  | stays |
| `function setPhoneAddress(address) {` | `web/app.js:5710` | `enroll-page-web.guards.ts:343` |  | stays |
| `function renderAccessChoice() {` | `web/app.js:5716` | `enroll-page-web.guards.ts:344` |  | stays |
| `function renderAccess(body) {` | `web/app.js:5722` | `enroll-page-web.guards.ts:345` |  | stays |

감시 모듈 `test/unit/head-avatar-web.guards.ts` / mutation 파일: `test/mutation/head-avatar-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `` els.thread.textContent = conv?.threadId ? `thread ${conv.threadId}` : ""; `` | `web/app.js:1723` | `head-avatar-web.guards.ts:151` | 7 | stays |
| `case "activity.updated":` | `web/app.js:1903` | `head-avatar-web.guards.ts:152` | 3 | stays |
| `connState = "connected";` | `web/app.js:2442` | `head-avatar-web.guards.ts:153` | 3 | stays |
| `documents.disconnect();` | `web/app.js:2480` | `head-avatar-web.guards.ts:154` | 3 | stays |
| `function renderOmo() {` | `web/app.js:2248` | `head-avatar-web.guards.ts:155` |  | stays |

감시 모듈 `test/unit/heavy-slots-web.guards.ts` / mutation 파일: `test/mutation/heavy-slots-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function setupSwitch({ path, button, nameKey, enabled = true }) {` | `web/app.js:3825` | `heavy-slots-web.guards.ts:405` |  | stays |
| `function manualSection(anchor) {` | `web/app.js:6245` | `heavy-slots-web.guards.ts:406` |  | stays |
| `function showManual() {` | `web/app.js:6279` | `heavy-slots-web.guards.ts:407` |  | stays |
| `function openManualAt(anchor) {` | `web/app.js:6293` | `heavy-slots-web.guards.ts:408` |  | stays |
| `manualEls.body.addEventListener("click", (ev) => {` | `web/app.js:6321` | `heavy-slots-web.guards.ts:409` |  | stays |

감시 모듈 `test/unit/outbox-web.guards.ts` / mutation 파일: `test/mutation/outbox-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `if (obj.type === "input.text" && !obj.data.submissionId) return outbox.add(obj.conv, obj.data);` | `web/app.js:608` | `outbox-web.guards.ts:674` | 1 | stays |
| `function outboxAction(key, run) {` | `web/app.js:674` | `outbox-web.guards.ts:675` |  | stays |
| `function outboxRow({ id, data, at, state: delivery }) {` | `web/app.js:683` | `outbox-web.guards.ts:676` |  | stays |
| `for (const [id, row] of rows) {` | `web/app.js:710` | `outbox-web.guards.ts:677` | 13 | stays |
| `applyHistory(unseenEvents(page.events, hist.seen));` | `web/app.js:1789` | `outbox-web.guards.ts:678` | 1 | stays |
| `outbox.receive(e);` | `web/app.js:2471` | `outbox-web.guards.ts:679` | 1 | stays |
| `outbox.disconnect();` | `web/app.js:2479` | `outbox-web.guards.ts:680` | 1 | stays |

감시 모듈 `test/unit/owner-guard.guards.ts` / mutation 파일: `test/mutation/owner-guard.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `async function macOwnerFetch(send, retried = false) {` | `web/app.js:5630` | `owner-guard.guards.ts:270` |  | stays |
| `const res = await macOwnerFetch((owner) => fetch(UPDATE_PATH, { method: "POST", headers: { "content-type": ...` | `web/app.js:5642` | `owner-guard.guards.ts:271` | 2 | stays |
| `const sent = await macOwnerFetch((owner) => fetch(UPDATE_CONSENT_PATH, { method: "POST", headers: { "conten...` | `web/app.js:5652` | `owner-guard.guards.ts:272` | 2 | stays |
| `const res = await macOwnerFetch((owner) => fetch("/api/access", { method: "POST", headers: { "content-type"...` | `web/app.js:5810` | `owner-guard.guards.ts:273` | 1 | stays |

감시 모듈 `test/unit/question-card-markdown-web.guards.ts` / mutation 파일: `test/mutation/question-card-markdown-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function cardMarkdown(tag, className, text) {` | `web/app.js:834` | `question-card-markdown-web.guards.ts:223` |  | stays |
| `function questionHead(parts) {` | `web/app.js:847` | `question-card-markdown-web.guards.ts:224` |  | stays |
| `function detailBlock(permission, text) {` | `web/app.js:842` | `question-card-markdown-web.guards.ts:228` |  | stays |
| `if (req.detail) card.append(detailBlock(req.permission, req.detail));` | `web/app.js:1142` | `question-card-markdown-web.guards.ts:229` | 1 | moves |
| `const head = questionHead({ header: q.header ?? "", text: q.question, hints: q.multiSelect ? t("approval.mu...` | `web/app.js:1161` | `question-card-markdown-web.guards.ts:230` | 1 | stays |
| `block.append(questionHead(questionParts(q)));` | `web/app.js:4687` | `question-card-markdown-web.guards.ts:231` | 1 | moves |
| `if (group.parts) block.append(questionHead(group.parts));` | `web/app.js:4748` | `question-card-markdown-web.guards.ts:232` | 2 | moves |
| `if (o.description) item.append(cardMarkdown("small", "approval-option-desc", o.description));` | `web/app.js:4753` | `question-card-markdown-web.guards.ts:233` | 1 | moves |
| `if (!tool && payload.detail) li.append(detailBlock(decision.permission, payload.detail));` | `web/app.js:5096` | `question-card-markdown-web.guards.ts:234` | 1 | moves |

감시 모듈 `test/unit/question-input-split-web.guards.ts` / mutation 파일: `test/mutation/question-input-split-web.test.ts:6`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function makeQuestionLockHint() {` | `web/app.js:4605` | `question-input-split-web.guards.ts:241` |  | stays |
| `function syncQuestionLock({ opts, other, hint }, lock, locked = false) {` | `web/app.js:4612` | `question-input-split-web.guards.ts:242` |  | stays |
| `for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = disabled \|\| el.dataset.q...` | `web/app.js:1008` | `question-input-split-web.guards.ts:243` | 1 | moves |
| `const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, { selected: [...chosen], text: ot...` | `web/app.js:1172` | `question-input-split-web.guards.ts:244` | 1 | stays |
| `for (const el of opts.children) el.classList.toggle("picked", chosen.has(el.dataset.label));` | `web/app.js:1180` | `question-input-split-web.guards.ts:245` | 2 | moves |
| `other.oninput = refreshLock;` | `web/app.js:1187` | `question-input-split-web.guards.ts:246` | 4 | stays |
| `const refreshLock = () => syncQuestionLock(controls, questionInputLock(q, given), locked);` | `web/app.js:4694` | `question-input-split-web.guards.ts:247` | 1 | stays |
| `given.selected = [...chosen];` | `web/app.js:4702` | `question-input-split-web.guards.ts:248` | 4 | stays |
| `given.text = other.value;` | `web/app.js:4717` | `question-input-split-web.guards.ts:249` | 6 | stays |

감시 모듈 `test/unit/question-multiline-web.guards.ts` / mutation 파일: `test/mutation/question-multiline-web.test.ts:6`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `const other = document.createElement("textarea");` | `web/app.js:1166` | `question-multiline-web.guards.ts:167` | 3 | moves |
| `const comment = document.createElement("textarea");` | `web/app.js:1193` | `question-multiline-web.guards.ts:168` | 4 | moves |
| `const selected = [...picked.get(q.id)];` | `web/app.js:1202` | `question-multiline-web.guards.ts:169` | 6 | stays |
| `const box = document.createElement("textarea");` | `web/app.js:1219` | `question-multiline-web.guards.ts:170` | 5 | moves |
| `for (const el of card.querySelectorAll("button, textarea, input")) el.disabled = true;` | `web/app.js:1232` | `question-multiline-web.guards.ts:171` | 1 | moves |
| `else if (a.kind === "question" && res.by === "user") {` | `web/app.js:1236` | `question-multiline-web.guards.ts:172` | 4 | stays |
| `if (a.answers && typeof a.answers === "object") {` | `web/app.js:4358` | `question-multiline-web.guards.ts:173` | 4 | stays |
| `} else if (decision.method === "input" \|\| decision.method === "editor") {` | `web/app.js:4672` | `question-multiline-web.guards.ts:174` | 10 | stays |
| `const other = make("textarea", "approval-input");` | `web/app.js:4690` | `question-multiline-web.guards.ts:175` | 1 | moves |
| `given.text = other.value;` | `web/app.js:4717` | `question-multiline-web.guards.ts:176` | 1 | stays |
| `const comment = make("textarea", "approval-input");` | `web/app.js:4725` | `question-multiline-web.guards.ts:177` | 10 | moves |

감시 모듈 `test/unit/sendmode-web.guards.ts` / mutation 파일: `test/mutation/sendmode-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function startsWorks() {` | `web/app.js:2567` | `sendmode-web.guards.ts:746` |  | stays |
| `async function sendWithMode(mode) {` | `web/app.js:2576` | `sendmode-web.guards.ts:747` |  | stays |
| `blocked: () => !startsWorks() \|\| !slash.el.hidden \|\| documents.visible \|\| attach.busy \|\| $("send")....` | `web/app.js:3069` | `sendmode-web.guards.ts:748` | 4 | moves |
| `if (attach.interceptSend?.(mode)) return;` | `web/app.js:2533` | `sendmode-web.guards.ts:749` | 3 | stays |
| `const data = withMode(s.mode, inputData(s.text, { images: s.uploaded, references: s.references }));` | `web/app.js:2698` | `sendmode-web.guards.ts:750` | 1 | stays |
| `if (ev.key === "Escape") { cancelAutoSend("Esc"); sendModes.dismiss(); }` | `web/app.js:3206` | `sendmode-web.guards.ts:751` | 7 | stays |
| `const mode = knownMode(e.data.mode);` | `web/app.js:1500` | `sendmode-web.guards.ts:752` | 1 | stays |
| `if (mode) body.querySelector(".msg-head").append(sendModes.tag(mode));` | `web/app.js:1502` | `sendmode-web.guards.ts:754` | 1 | moves |
| `if (mode && !fromHistory) riseFrom(body.parentElement, els.input.getBoundingClientRect().top);` | `web/app.js:1517` | `sendmode-web.guards.ts:755` | 1 | stays |
| `if (!send({ type: "input.text", conv, data: withMode(mode, inputData(text, { images: names, references })) ...` | `web/app.js:2849` | `sendmode-web.guards.ts:756` | 1 | stays |
| `if (!send({ type: "input.text", conv: state.current, data: withMode(mode, plan.data) })) return;` | `web/app.js:2556` | `sendmode-web.guards.ts:757` | 1 | stays |

감시 모듈 `test/unit/settings-i18n-web.guards.ts` / mutation 파일: `test/mutation/settings-i18n-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function uiLocale(lang = getLanguage()) {` | `web/app.js:94` | `settings-i18n-web.guards.ts:442` |  | stays |
| `function renderLanguageSelect() {` | `web/app.js:99` | `settings-i18n-web.guards.ts:443` |  | stays |
| `function applyUiLanguage(body) {` | `web/app.js:105` | `settings-i18n-web.guards.ts:444` |  | stays |
| `async function readUiLanguage(first = false) {` | `web/app.js:111` | `settings-i18n-web.guards.ts:445` |  | stays |
| `async function saveUiLanguage(language) {` | `web/app.js:128` | `settings-i18n-web.guards.ts:446` |  | stays |
| `function renderSwitch(button, on, busy = false) {` | `web/app.js:147` | `settings-i18n-web.guards.ts:447` |  | stays |
| `function infoTipButton(text) {` | `web/app.js:154` | `settings-i18n-web.guards.ts:448` |  | stays |
| `const FORMAL_SETTINGS_SHOWN = false;` | `web/app.js:3871` | `settings-i18n-web.guards.ts:449` | 1 | stays |
| `function showFormalSettings(section, shown) {` | `web/app.js:4004` | `settings-i18n-web.guards.ts:450` |  | stays |
| `function formalStatusText(status) {` | `web/app.js:3876` | `settings-i18n-web.guards.ts:451` |  | stays |
| `function formalToolDetail(tool) {` | `web/app.js:3882` | `settings-i18n-web.guards.ts:452` |  | stays |
| `function formalToolSummary(tool) {` | `web/app.js:3889` | `settings-i18n-web.guards.ts:453` |  | stays |
| `function formalInstallAction(status) {` | `web/app.js:3900` | `settings-i18n-web.guards.ts:454` |  | stays |
| `function formalStateNewer(current, body) {` | `web/app.js:3953` | `settings-i18n-web.guards.ts:455` |  | stays |
| `function renderFormal() {` | `web/app.js:3912` | `settings-i18n-web.guards.ts:456` |  | stays |
| `async function installFormal(id) {` | `web/app.js:3988` | `settings-i18n-web.guards.ts:457` |  | stays |
| `function setMicState(state) {` | `web/app.js:3370` | `settings-i18n-web.guards.ts:458` |  | stays |
| `function renderSendButton() {` | `web/app.js:3490` | `settings-i18n-web.guards.ts:459` |  | stays |
| `` els.conn.textContent = t(`conn.${connState}`); `` | `web/app.js:2419` | `settings-i18n-web.guards.ts:461` | 1 | stays |

감시 모듈 `test/unit/slash-ime.guards.ts` / mutation 파일: `test/mutation/slash-ime.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `if (ev.isComposing \|\| ev.keyCode === 229 \|\| documents.composing) { slashIme.composingKey(ev); return; }` | `web/app.js:3186` | `slash-ime.guards.ts:485` | 1 | stays |
| `if (slashIme.consumes(ev, !slash.el.hidden)) { ev.preventDefault(); return; }` | `web/app.js:3188` | `slash-ime.guards.ts:486` | 1 | moves |
| `els.input.addEventListener("keyup", (ev) => slashIme.keyup(ev.key, ev.timeStamp));` | `web/app.js:3214` | `slash-ime.guards.ts:487` | 1 | stays |
| `els.input.addEventListener("compositionend", () => { slashIme.composition(false); documents.composition(fal...` | `web/app.js:3230` | `slash-ime.guards.ts:488` | 1 | stays |
| `els.input.addEventListener("click", () => { slashIme.release(); documents.input(); });` | `web/app.js:3231` | `slash-ime.guards.ts:489` | 1 | stays |
| `els.input.addEventListener("blur", () => { slashIme.release(); closeSlashMenu(); });` | `web/app.js:3233` | `slash-ime.guards.ts:490` | 1 | stays |

감시 모듈 `test/unit/voice-mic-web.guards.ts` / mutation 파일: `test/mutation/voice-mic-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `const voice = { enabled: true, known: false, busy: false, reads: 0, install: null, unsupported: null };` | `web/app.js:2065` | `voice-mic-web.guards.ts:252` | 1 | stays |
| `function autoStartClap() {` | `web/app.js:3665` | `voice-mic-web.guards.ts:253` |  | stays |
| `async function applyVoiceSetting(enabled) {` | `web/app.js:3708` | `voice-mic-web.guards.ts:254` |  | stays |
| `async function readVoiceSetting() {` | `web/app.js:3737` | `voice-mic-web.guards.ts:255` |  | stays |
| `voiceBlock.render(voice.unsupported);` | `web/app.js:3702` | `voice-mic-web.guards.ts:260` | 3 | stays |

감시 모듈 `test/unit/windows-phone.guards.ts` / mutation 파일: `test/mutation/windows-phone.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function renderAccess(body) {` | `web/app.js:5722` | `windows-phone.guards.ts:846` |  | stays |
| `async function loadAccess() {` | `web/app.js:5743` | `windows-phone.guards.ts:847` |  | stays |
| `async function appPortOpens() {` | `web/app.js:5778` | `windows-phone.guards.ts:848` |  | stays |
| `function accessSettled() {` | `web/app.js:5785` | `windows-phone.guards.ts:849` |  | stays |
| `async function followApproval() {` | `web/app.js:5794` | `windows-phone.guards.ts:850` |  | stays |
| `async function submitAccess(payload) {` | `web/app.js:5806` | `windows-phone.guards.ts:851` |  | stays |

감시 모듈 `test/unit/work-question-handoff.guards.ts` / mutation 파일: `test/mutation/work-question-handoff.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `if (decision.reason === "no_longer_needed") return t("decision.noLongerNeeded");` | `web/app.js:1058` | `work-question-handoff.guards.ts:683` | 1 | stays |

### web/style.css


감시 모듈 `test/unit/conn-lost-web.guards.ts` / mutation 파일: `test/mutation/conn-lost-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `.conn-lost { display: none; position: fixed; top: 0; left: 0; right: 0; height: var(--lost, 0px); overflow:...` | `web/style.css:322` | `conn-lost-web.guards.ts:181` | 6 | changes |
| `.app { display: grid; grid-template-columns: var(--side-w) minmax(0, 1fr) 360px; grid-template-rows: minmax...` | `web/style.css:44` | `conn-lost-web.guards.ts:182` | 1 | changes |
| `.settings { position: fixed; inset: var(--lost, 0px) 0 0; z-index: 30; display: grid; place-items: center; ...` | `web/style.css:652` | `conn-lost-web.guards.ts:183` | 1 | changes |
| `.settings-card { width: 100%; height: calc(100dvh - var(--lost, 0px)); max-height: none; border: 0; border-...` | `web/style.css:818` | `conn-lost-web.guards.ts:184` | 1 | changes |
| `.app.tour-drawer .sidebar { display: flex; position: fixed; top: var(--lost, 0px); left: 0; z-index: 9400; ...` | `web/style.css:1295` | `conn-lost-web.guards.ts:185` | 1 | changes |

감시 모듈 `test/unit/manual-layout.guards.ts` / mutation 파일: `test/mutation/manual-layout.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `.settings.manual { z-index: 31; grid-template-columns: minmax(0, 1fr); }` | `web/style.css:809` | `manual-layout.guards.ts:6` |  | changes |

셀렉터 기반 변이(`test/mutation/chat-overflow-web.test.ts:12-18`, 대상 선언 `test/unit/chat-overflow-web.guards.ts:64-73`):

| 대상 | 선언 줄 | 판정 |
|---|---|---|
| `body` { overflow-wrap } | `test/unit/chat-overflow-web.guards.ts:65` | moves |
| `.chat` { min-width } | `test/unit/chat-overflow-web.guards.ts:66` | moves |
| `.msg-body` { min-width } | `test/unit/chat-overflow-web.guards.ts:67` | moves |
| `.msg-text img` { max-width, height } | `test/unit/chat-overflow-web.guards.ts:68` | moves |
| `.msg-text pre` { overflow-x } | `test/unit/chat-overflow-web.guards.ts:69` | moves |
| `.msg-text table` { display, overflow-x } | `test/unit/chat-overflow-web.guards.ts:70` | moves |
| `.messages` { margin-right, overflow-y, min-height } | `test/unit/chat-overflow-web.guards.ts:71` | moves |
| `.messages-wrap` { min-height } | `test/unit/chat-overflow-web.guards.ts:72` | moves |

### web/workstatus.js


감시 모듈 `test/unit/work-failed-card.guards.ts` / mutation 파일: `test/mutation/work-failed-card.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `clearable: CLEARABLE.has(item.state),` | `web/workstatus.js:342` | `work-failed-card.guards.ts:186` | 1 | stays |

감시 모듈 `test/unit/work-heavy-web.guards.ts` / mutation 파일: `test/mutation/work-heavy-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function feedTime(value) {` | `web/workstatus.js:102` | `work-heavy-web.guards.ts:22` |  | stays |
| `function parseBasis(value) {` | `web/workstatus.js:110` | `work-heavy-web.guards.ts:23` |  | stays |
| `function parseEstimate(value, name) {` | `web/workstatus.js:120` | `work-heavy-web.guards.ts:24` |  | stays |
| `function heldExtras(value) {` | `web/workstatus.js:129` | `work-heavy-web.guards.ts:25` |  | stays |
| `function waitExtras(value) {` | `web/workstatus.js:135` | `work-heavy-web.guards.ts:26` |  | stays |
| `function parseHeavyUse(value, extras) {` | `web/workstatus.js:147` | `work-heavy-web.guards.ts:27` |  | stays |
| `function parseHeavy(value) {` | `web/workstatus.js:155` | `work-heavy-web.guards.ts:28` |  | stays |
| `const heavy = parseHeavy(value.heavy);` | `web/workstatus.js:169` | `work-heavy-web.guards.ts:29` | 2 | stays |
| `function parseCapacity(value) {` | `web/workstatus.js:189` | `work-heavy-web.guards.ts:30` |  | stays |
| `const heavyCapacity = parseCapacity(value.heavyCapacity);` | `web/workstatus.js:206` | `work-heavy-web.guards.ts:31` | 2 | stays |
| `function clockTime(iso) {` | `web/workstatus.js:263` | `work-heavy-web.guards.ts:32` |  | stays |
| `function estimateText(key, at, basis) {` | `web/workstatus.js:272` | `work-heavy-web.guards.ts:33` |  | stays |
| `export function heavyLines(heavy, now) {` | `web/workstatus.js:286` | `work-heavy-web.guards.ts:34` |  | stays |
| `function capacityLine(capacity) {` | `web/workstatus.js:301` | `work-heavy-web.guards.ts:35` |  | stays |
| `const capacity = heavyCapacity ? [capacityLine(heavyCapacity)] : [];` | `web/workstatus.js:330` | `work-heavy-web.guards.ts:36` | 1 | stays |
| `heavyLines: [...heavyLines(item.heavy, now), ...(item.heavy \|\| item === publisher ? capacity : [])],` | `web/workstatus.js:349` | `work-heavy-web.guards.ts:37` | 1 | stays |
| `export const HEAVY_MARK = Object.freeze({ units: 7, unitPx: 8.3, pad: 4, h: 10, baseline: 7.5, card: Object...` | `web/workstatus.js:475` | `work-heavy-web.guards.ts:38` | 1 | changes |
| `function labelUnits(text) {` | `web/workstatus.js:477` | `work-heavy-web.guards.ts:39` |  | changes |
| `export function heavyMark(heavy) {` | `web/workstatus.js:486` | `work-heavy-web.guards.ts:40` |  | changes |
| `function placeMark(mark, left, y) {` | `web/workstatus.js:498` | `work-heavy-web.guards.ts:41` |  | changes |
| `const hubMark = placeMark(heavyMark(view.publisher?.heavy), (w) => hub.x - w / 2, hub.y + hub.r + HEAVY_MAR...` | `web/workstatus.js:510` | `work-heavy-web.guards.ts:42` | 1 | changes |
| `` const markG = heavyMarkNode(layout.hubMark, { tabindex: "0", role: "img", "aria-label": `${view.publisher.t... `` | `web/workstatus.js:786` | `work-heavy-web.guards.ts:43` | 1 | changes |
| `function heavyMarkNode(mark, main) {` | `web/workstatus.js:698` | `work-heavy-web.guards.ts:47` |  | changes |

감시 모듈 `test/unit/work-model-web.guards.ts` / mutation 파일: `test/mutation/work-model.test.ts:6`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `function parseModel(value) {` | `web/workstatus.js:66` | `work-model-web.guards.ts:15` | 6 | stays |
| `function parseChildModels(value) {` | `web/workstatus.js:74` | `work-model-web.guards.ts:16` | 7 | stays |
| `export function modelLabel(model) {` | `web/workstatus.js:83` | `work-model-web.guards.ts:17` | 4 | stays |
| `export function modelExtra(item) {` | `web/workstatus.js:92` | `work-model-web.guards.ts:18` | 8 | stays |
| `export function modelLine(row) {` | `web/workstatus.js:619` | `work-model-web.guards.ts:19` | 3 | stays |
| `const model = parseModel(value.model);` | `web/workstatus.js:174` | `work-model-web.guards.ts:20` | 6 | stays |
| `model: item.model ?? null,` | `web/workstatus.js:345` | `work-model-web.guards.ts:21` | 3 | stays |

감시 모듈 `test/unit/work-state-line-web.guards.ts` / mutation 파일: `test/mutation/web-card-lines.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `export function fitStateLine(text) {` | `web/workstatus.js:438` | `work-state-line-web.guards.ts:16` | 7 | changes |
| `export const STATE_LINE = Object.freeze({ units: 10.8, size: 10, minSize: 8 });` | `web/workstatus.js:437` | `work-state-line-web.guards.ts:17` | 1 | changes |
| `STOPPED_LABEL = t("workstatus.state.stopped");` | `web/workstatus.js:42` | `work-state-line-web.guards.ts:19` | 1 | stays |
| `if (state === "unresponsive" && value.stopped === true) item.stopped = true;` | `web/workstatus.js:181` | `work-state-line-web.guards.ts:20` | 1 | stays |
| `stateLabel: item.waitingFor === "children" ? CHILD_WAIT_LABEL : item.stopped ? STOPPED_LABEL : STATE_LABELS...` | `web/workstatus.js:338` | `work-state-line-web.guards.ts:21` | 1 | stays |
| `const WAITING_FOR = new Set(["children", "instruction"]);` | `web/workstatus.js:50` | `work-state-line-web.guards.ts:23` | 1 | stays |
| `return state === "waiting" && WAITING_FOR.has(value.waitingFor) ? { ...item, waitingFor: value.waitingFor }...` | `web/workstatus.js:182` | `work-state-line-web.guards.ts:24` | 1 | stays |
| `function reasonLine(item) {` | `web/workstatus.js:312` | `work-state-line-web.guards.ts:25` |  | stays |
| `note: reasonLine(item),` | `web/workstatus.js:344` | `work-state-line-web.guards.ts:26` | 1 | stays |

### web/sendmode.js


감시 모듈 `test/unit/sendmode-web.guards.ts` / mutation 파일: `test/mutation/sendmode-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `export function withMode(mode, data) {` | `web/sendmode.js:13` | `sendmode-web.guards.ts:733` |  | stays |
| `export function knownMode(value) {` | `web/sendmode.js:18` | `sendmode-web.guards.ts:734` |  | stays |
| `export function takesMode(draft) {` | `web/sendmode.js:23` | `sendmode-web.guards.ts:735` |  | stays |
| `export function offersMode(commands, mode) {` | `web/sendmode.js:29` | `sendmode-web.guards.ts:736` |  | stays |
| `export function enterMode(ev) {` | `web/sendmode.js:34` | `sendmode-web.guards.ts:737` |  | stays |
| `export function bendsBackdrop(nav) {` | `web/sendmode.js:52` | `sendmode-web.guards.ts:738` |  | changes |
| `export function ringMask(width, thick, soft, strength) {` | `web/sendmode.js:61` | `sendmode-web.guards.ts:739` |  | changes |
| `export function mountSendModes(group, page, random = Math.random) {` | `web/sendmode.js:78` | `sendmode-web.guards.ts:740` |  | changes |

### web/sendwaves.js


감시 모듈 `test/unit/sendmode-web.guards.ts` / mutation 파일: `test/mutation/sendmode-web.test.ts:5`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `const WAVES = [` | `web/sendwaves.js:21` | `sendmode-web.guards.ts:741` | 17 | changes |
| `function picture(wave, mode) {` | `web/sendwaves.js:51` | `sendmode-web.guards.ts:742` |  | changes |
| `function layer(doc, wave, mode) {` | `web/sendwaves.js:58` | `sendmode-web.guards.ts:743` |  | changes |
| `const FIRST_SPAN = 60 * CLOCK;` | `web/sendwaves.js:46` | `sendmode-web.guards.ts:744` | 3 | changes |
| `export function mountWaves(group, random) {` | `web/sendwaves.js:74` | `sendmode-web.guards.ts:745` |  | changes |

### web/tour.js


감시 모듈 `test/unit/tour-web.guards.ts` / mutation 파일: `test/mutation/tour-web.test.ts:6`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `export const TOUR_DONE_KEY = "zgw.tour.done";` | `web/tour.js:28` | `tour-web.guards.ts:766` | 5 | stays |
| `export const TOUR_STEPS = Object.freeze([` | `web/tour.js:51` | `tour-web.guards.ts:767` | 17 | moves |
| `export const COVERS = Object.freeze([` | `web/tour.js:70` | `tour-web.guards.ts:768` | 7 | moves |
| `export function readTourDone(storage) {` | `web/tour.js:78` | `tour-web.guards.ts:769` |  | stays |
| `export function autoStartWanted(storage) {` | `web/tour.js:87` | `tour-web.guards.ts:770` |  | stays |
| `export function startState() {` | `web/tour.js:91` | `tour-web.guards.ts:771` |  | stays |
| `export function tourTransition(state, action, count = TOUR_STEPS.length) {` | `web/tour.js:96` | `tour-web.guards.ts:772` |  | stays |
| `export function stepLabel(at, count) {` | `web/tour.js:104` | `tour-web.guards.ts:773` |  | stays |
| `export function advanceMode(step, hasHit) {` | `web/tour.js:109` | `tour-web.guards.ts:774` |  | stays |
| `export function nextShown(mode, step) {` | `web/tour.js:114` | `tour-web.guards.ts:775` |  | stays |
| `export function hintKey(mode, next = false) {` | `web/tour.js:135` | `tour-web.guards.ts:776` |  | stays |
| `export function keyAction(mode, key, place, shift = false) {` | `web/tour.js:147` | `tour-web.guards.ts:777` |  | stays |
| `export function cycleIndex(length, at, shift) {` | `web/tour.js:159` | `tour-web.guards.ts:778` |  | stays |
| `const offered = () => TOUR_STEPS.filter((each) => !(each.macOnly && onWindows()) && (!each.needs \|\| doc.q...` | `web/tour.js:293` | `tour-web.guards.ts:779` | 1 | stays |
| `const framed = () => (step.or && visibleBoxes(doc, step.target).length === 0 ? step.or : step.target);` | `web/tour.js:295` | `tour-web.guards.ts:780` | 1 | stays |
| `const reveal = (current) => {` | `web/tour.js:298` | `tour-web.guards.ts:781` |  | moves |
| `const prepareHits = () => {` | `web/tour.js:329` | `tour-web.guards.ts:782` |  | moves |
| `const releaseHits = () => {` | `web/tour.js:346` | `tour-web.guards.ts:783` |  | moves |
| `const focusCycle = () => {` | `web/tour.js:367` | `tour-web.guards.ts:784` |  | stays |
| `const placeOf = (el) => {` | `web/tour.js:376` | `tour-web.guards.ts:785` |  | moves |
| `const hitMode = () => advanceMode(step, hits().some((el) => !el.disabled));` | `web/tour.js:385` | `tour-web.guards.ts:786` | 1 | stays |
| `const switchMode = (wanted) => {` | `web/tour.js:390` | `tour-web.guards.ts:787` |  | stays |
| `const paint = () => {` | `web/tour.js:398` | `tour-web.guards.ts:788` |  | moves |
| `const render = () => {` | `web/tour.js:441` | `tour-web.guards.ts:789` |  | moves |
| `const show = () => {` | `web/tour.js:472` | `tour-web.guards.ts:790` |  | moves |
| `doc.addEventListener("keydown", (event) => {` | `web/tour.js:526` | `tour-web.guards.ts:791` |  | stays |
| `doc.addEventListener("keyup", (event) => {` | `web/tour.js:540` | `tour-web.guards.ts:792` |  | stays |
| `doc.addEventListener("focusin", (event) => {` | `web/tour.js:547` | `tour-web.guards.ts:793` |  | stays |
| `export function holeBox(rects, view, pad = HOLE_PAD) {` | `web/tour.js:165` | `tour-web.guards.ts:794` |  | moves |
| `export function shadeRects(hole, view) {` | `web/tour.js:177` | `tour-web.guards.ts:795` |  | moves |
| `export function placeBubble(hole, size, view) {` | `web/tour.js:187` | `tour-web.guards.ts:796` |  | moves |
| `export function lineKeys(step) {` | `web/tour.js:125` | `tour-web.guards.ts:797` |  | stays |
| `export function linkAnchor(step, lang) {` | `web/tour.js:130` | `tour-web.guards.ts:798` |  | stays |
| `const sentence = () => t(lineKeys(step)[0], { name: subjectName(agentName()) });` | `web/tour.js:386` | `tour-web.guards.ts:799` | 2 | stays |
| `const drawMore = () => {` | `web/tour.js:423` | `tour-web.guards.ts:800` |  | moves |
| `doc.addEventListener("transitionend", schedulePaint);` | `web/tour.js:554` | `tour-web.guards.ts:801` | 1 | stays |

### web/onboarding.js


감시 모듈 `test/unit/onboarding-web.guards.ts` / mutation 파일: `test/mutation/accounts-web.test.ts:11`

| 앵커된 코드 | web 줄 | 선언 줄 | lines | 판정 |
|---|---|---|---|---|
| `export function setupWanted(pathname) {` | `web/onboarding.js:19` | `onboarding-web.guards.ts:208` |  | stays |
| `function gated(at, ready) {` | `web/onboarding.js:24` | `onboarding-web.guards.ts:209` |  | stays |
| `export function setupTransition(at, action, ready) {` | `web/onboarding.js:29` | `onboarding-web.guards.ts:210` |  | stays |
| `export function setupView(at, ready) {` | `web/onboarding.js:35` | `onboarding-web.guards.ts:211` |  | stays |
| `export function mountSetup(deps) {` | `web/onboarding.js:51` | `onboarding-web.guards.ts:212` |  | moves |

## 표 3. 색·크기·위치·요소 순서를 고정하는 Android 테스트

모두 `android/app/src/test/kotlin/dev/zigmini/app/` 아래 파일입니다. `AgentProfile*Test`의 ARGB 값은 테스트가 넣는 그림 색이라 앱 모양을 고정하지 않아 뺐습니다. 판정은 testTag와 문구가 유지된다는 가정입니다.

| 테스트 파일:줄 | 고정하는 것 | 판정 |
|---|---|---|
| `HeaderLayoutTest.kt:69-84` | 헤더 요소의 왼→오른 순서(`status-toggle`, `connection-status`, `inbox-open`, `model-picker`, `tts`), 겹침 없음, 한 줄, 화면 안, `inbox-open/tts/model-picker` 최소 40dp | moves |
| `HeaderLayoutTest.kt:89-144` | 큰 글꼴·음성/모델 없음에서 같은 조건, contentDescription과 문구 | stays |
| `SendModeLookTest.kt:57-133` | 파도 위 라벨 대비 4.5:1 이상(`ZigSend.*`, `Zig.bg/deep/accent` 색 사용) | changes |
| `SendModeLookTest.kt:137-178` | 파도 core alpha 0.84~0.92, `settle()` 곡선 값(0.16/1.028/0.355), 열기·닫기 진행 함수 | changes |
| `HostPickerStyleTest.kt:66-83` | `host-sheet`가 `slash-menu`와 같은 left/right/bottom, `messages` bottom 불변 | moves |
| `HostPickerStyleTest.kt:91-98` | 파일 행 48dp 이상, 스킬 행 48dp 미만 | changes |
| `ScreensTest.kt:452-453` | 메모 높이 500dp 초과 | changes |
| `ScreensTest.kt:1080-1082` | 결정 카드 순서(이전 페이지가 아래) | stays |
| `ScreensTest.kt:1248-1256` | 헤더(`head-avatar,inbox-open,model-picker,tts`+상태 글자) 한 줄·화면 안·겹침 없음 | moves |
| `ScreensTest.kt:1477-1483` | `head-avatar`가 `status-toggle` 기준 left+3dp~33dp, 30x30dp에 고정 | changes |
| `ScreensTest.kt:1549-1554` | 헤더 겹침 없음 | moves |
| `ScreensTest.kt:1567-1586` | 작성창이 헤더 아래 | stays |
| `ScreensTest.kt:2198-2244` | 확인 카드 버튼·pill이 카드 안, 겹침 없음 | stays |
| `WorkStatusScreenTest.kt:162-186` | 너비 320dp, 마크는 상태 칩 아래·카드 안, 대기 글자는 허브 아래·카드 오른쪽, `geometry()`/`HUB_R`/`orbitRadius` | changes |
| `WorkStatusScreenTest.kt:313-330` | 완료 카드 높이 = `CHIP_H`, 글자가 카드 안 | changes |
| `WorkStatusScreenTest.kt:423-432` | 목록이 헤더 아래, 칩이 그림·화면 안 | moves |
| `WorkStatusScreenTest.kt:479-503` | 허브와 카드 사이 거리(원형 배치), `s.screenDp` 폭 | changes |
| `WorkStatusScreenTest.kt:541-595` | 전체 이름·메모 말풍선이 그림 안 | moves |
| `WorkStatusScreenTest.kt:808-810` | 아이콘 샘플링 좌표(그림) | changes |
| `WorkStatusLayoutGuardTest.kt:100-111` | 작업 슬롯 순서, 첫 줄이 사용자 카드(52dp) 아래 | changes |
| `SendModeScreenTest.kt:188-191` | Ultra가 Swarm 위, 오른쪽 정렬 | moves |
| `SendModeScreenTest.kt:208-217` | 그림자 레이어 여유(22f, +2f) | changes |
| `SendModeScreenTest.kt:360-366` | 48dp 터치, 설명이 pill 위 | moves |
| `SendModeScreenTest.kt:409-433` | pill이 화면 안·헤더 아래·첨부 행 위·nav 단추와 분리 | moves |
| `SendModeScreenTest.kt:458-469` | nav 단추 이동량 = `sendModeStackDp(n)` | changes |
| `SendModeScreenTest.kt:506-534` | 등장 애니메이션 위치, 60dp 초과 폭 | changes |
| `SendModeScreenTest.kt:544-564` | 배경 복사 영역의 픽셀 색 | changes |
| `SendModeScreenTest.kt:637-647` | 밝은 그림·어두운 채팅 위 pill 화면 캡처(눈 검사용) | changes |
| `ChatDiagramTest.kt:116-119,494` | 도표·소스 토글이 `nav-down` 왼쪽 | moves |
| `ChatDiagramTest.kt:175-217` | 240dp 폭·360dp 높이 상한, 좌우 이동 단추가 도표 아래 | changes |
| `ChatDiagramTest.kt:279-294` | 선에서 12dp 안 탭이 선 선택 | stays |
| `ChatDiagramTest.kt:356-391` | 노드 간격 24dp/48dp, 그룹 이름 띠 32dp, 배치 순서 | changes |
| `DiagramSceneTest.kt:58-130` | 장면 좌표·크기(252x236 등)와 hit 좌표 | changes |
| `ChatTableTest.kt:181-206` | 셀 정렬, 표가 채팅 안, 가로 스크롤 | stays |
| `ChatTableTest.kt:212-213` | 긴 셀 최대 220dp | changes |
| `ChatTableTest.kt:239-333` | 좁은 화면 안, 드래그 선택 좌표(8dp 여백) | stays |
| `AccountsScreenTest.kt:160-163` | `gateways-manual` → `settings-accounts` → `security-settings` 순서 | moves |
| `AccountsScreenTest.kt:434-450` | 좁은 화면·큰 글꼴에서 화면 안 | stays |
| `AnswerCopyTest.kt:117-122` | 복사 단추가 코드 아래·왼쪽 정렬, 코드 오른쪽 = 채팅−20dp | changes |
| `AnswerCopyTest.kt:172-176` | 단추가 나타나도 본문 안 움직임 | stays |
| `NotificationSettingsScreenTest.kt:72-74` | 알림 설정이 Manual 위 | moves |
| `OutboxScreenTest.kt:53-54` | 미확인 글이 저장된 글 아래 | stays |
| `TurnStatsScreenTest.kt:72-75` | 통계 줄이 답 아래·390dp 안 | stays |
| `QuestionMarkdownTest.kt:120-137` | 표가 카드 안, 보내기 단추가 표 아래 | stays |
| `KoreanWrapTest.kt:92-96` | 글이 채팅 폭 안 | stays |
| `ChatCopyTest.kt:124-127` | 목록 스크롤 동작 | stays |
| `LinkGuardTest.kt:92-96,225-227` | 링크 색 `Zig.botName` + 밑줄, 색 `Unspecified` | changes |
| `MessageReferenceScreenTest.kt:99-108` | 참조 태그 화면 안, 입력창 56dp 이상 | changes |

UI 소스를 이름으로 가리키는 Android mutation 테스트(소스 줄을 옮기면 앵커가 깨질 수 있음): `QuestionMarkdownMutationTest.kt:37`(QuestionMarkdown.kt, `moves`), `SendModeMutationTest.kt:15`(SendModes.kt, `moves`), `SendModeWaveMutationTest.kt:15`(ParticleHub.kt, SendModeGlass.kt, SendModeWaves.kt, `changes`). 앵커 문자열 하나하나는 이 문서에서 추출하지 않았습니다.

## 표 4. 새 web/ 파일이나 새 i18n 사전이 걸릴 수 있는 목록·패키지 형태 테스트

| 테스트 파일:줄 | 목록과 새 파일 때 할 일 | 판정 |
|---|---|---|
| `test/unit/settings-i18n-web.test.ts:4-9,143-154` | 사전 5개(main, manual, agents, accounts, schedules)를 손으로 나열. 새 사전의 키를 index.html·app.js가 쓰면 여기에 추가해야 함 | moves |
| `test/unit/ui-language.test.ts:21,28` | `web/i18n/*.js` 전부를 자동 수집(en/ko 키 동일). 추가 등록 없음. Mac 단어가 든 새 문구는 `i18n-dictionaries.ts`의 `NOT_ON_WINDOWS`·`OTHER_ON_WINDOWS`·`WINDOWS_KEY` 확인 | stays |
| `test/unit/web-i18n-c.test.ts:21,36` | `AREAS` 사전 9개만 검사. 새 사전은 안 걸림(빠지면 실패). 새 사전을 이 방식으로 검사하려면 추가 | stays |
| `test/unit/web-i18n-c.guards.ts:154-155` | mutation이 복사하는 모듈·사전 손 목록. 새 모듈을 여기 guard 대상에 넣을 때만 추가 | stays |
| `test/unit/tooltip-web.test.ts:22,25,54-58` | `data-tip-keep` 요소 id 목록·info-tip 목록·app.js 사용 횟수. 새 단추에 붙이면 목록에 추가 | moves |
| `test/unit/tour-web.test.ts:27-52` | 투어 단계 대상이 index.html에 있어야 함. 대상 id를 바꾸면 `web/tour.js`와 함께 | stays |
| `test/unit/package-shape.guards.ts:23-25,49-55` | 필수 파일 목록과 금지 경로. `web/` 전체가 패키지에 들어가므로 새 web 파일은 추가 불필요(이름이 금지 규칙에 걸리지 않을 것) | stays |
| `test/unit/release-pack.guards.ts:27,60` | 위와 같은 REQUIRED, `files: [..., "web/", ...]` | stays |
| `test/unit/merge-check.guards.ts:199-205` | `web/` 파일은 코드 경로. 추가 불필요 | stays |
| `test/fixtures/mutation.ts:422-455` | mutant 트리는 import를 따라 자동 복사(`importClosure`). app.js의 새 import는 copy 목록 추가 불필요 | stays |
| `test/mutation/{agent-web,agent-editor-update,agent-collaboration-web,agent-isolation-t27}.test.ts:24-28` | `copyFileSync`로 `i18n.js`, `agents.js`, `gc.js`만 손으로 복사. 그 모듈이 새 파일을 import하면 추가 | moves |
| `test/mutation/{accounts-sign-in-language,agent-collaboration-hold-web,agent-isolation-t26,agent-lock-web,agent-tool-web,agent-tool-web-names}.test.ts:16-17` | `TREE` 손 목록(web 모듈과 사전). 위와 같음. 자동 import 복사를 쓰는지는 확인하지 않음 | moves |
| `test/unit/enroll-web.test.ts:22-27` | `web/vendor/VERSIONS.txt`와 qrcode 해시, 스크립트 순서. 새 vendor 파일은 VERSIONS.txt에 적는 관례(이 테스트는 qrcode만 확인) | stays |
| `test/windows-tests.json:95` | Windows에서 돌릴 테스트 손 목록. 새 web 테스트 파일을 Windows에서도 돌리려면 추가 | stays |
| `test/timing-sensitive.json, test/parked.json (scripts/test-split.ts:28-29)` | 서비스·시간 목록. web 파일 추가와 무관 | stays |
| `test/unit/onboarding-server.guards.ts:204 (src/cli/onboarding-server.ts:24-28)` | `web/onboarding-bootstrap/`은 제품 코드의 경로 표(`/app.js`, `/style.css` 등)로 제공. 새 파일은 그 표에 추가 | moves |

## 단일 테스트 실행 방법

`package.json` scripts(인용):

```json
"test": "bun test test/unit",
"test:all": "bun scripts/tree-check.ts sh -c 'tsc --noEmit && bun scripts/test-split.ts unit && bun scripts/test-split.ts contract'",
"test:mutation": "bun scripts/mutation-run.ts",
"heavy": "bun host/heavy-slot.ts run"
```

- 단위 테스트 파일 하나: `bun test test/unit/<이름>.test.ts`. 문서의 예는 `docs/operator.ko.md:310`(`bun test test/unit/private-strings.test.ts`)입니다. `bunfig.toml`의 preload(`test/preload.ts`)가 적용됩니다.
- 뮤테이션 파일 하나: `bun run test:mutation <파일 이름 일부>`(`docs/operator.ko.md:319`: "이름 인자는 예전처럼 이름에 그 글자가 든 파일만 돌립니다"). 인자가 없으면 바뀐 줄을 감시하는 파일만 고릅니다(`:315-318`). `--list`는 선택과 앵커 확인까지만 합니다. 같은 실행 재현은 `ZGW_MUTATION_SEED`(`:314`). `scripts/mutation-run.ts`가 `mutation` 헤비슬롯을 스스로 잡습니다(`:321`).
- 작업 규칙상 이 맥에서는 `zigmini heavy <test|mutation> -- <명령>`으로 감싸고, `ZGW_*`·`ZIGMINI_*`를 지운 환경에서 실행합니다(게이트웨이 세션의 환경이 시험을 깨뜨림).
- Android: `./android/build.sh test`(`AGENTS.md`). 클래스 하나만 도는 방법은 확인하지 않았습니다.

## 웹 페이지를 DOM이나 실제 브라우저로 그리는 도우미

| 도우미 | 방식 | 시작 명령 |
|---|---|---|
| `test/preview/work-status-server.ts` + `work-status-demo.js/.css` | 게이트웨이 없이 작업 상태 영역(127.0.0.1, 기본 5191, `?nogl`, `?lang=en\|ko`) | `bun test/preview/work-status-server.ts [port]` |
| `test/fixtures/inbox-ui-server.ts` | 가짜 확인함 데이터 | `INBOX_UI_PORT=<port> bun test/fixtures/inbox-ui-server.ts` |
| `test/fixtures/enroll-web-server.ts` | 가짜 게이트웨이, 기기 등록 화면 | `ENROLL_WEB_PORT=18304 bun test/fixtures/enroll-web-server.ts` |
| `test/fixtures/transition-ui-server.ts` | 가짜 서버, 전환 화면 | `TRANSITION_UI_PORT=<port> bun test/fixtures/transition-ui-server.ts` |
| `test/fixtures/attachments/web/server.ts` | 합성 API, 실제 web 파일 | `ATTACHMENT_FIXTURE_PORT=<port> bun test/fixtures/attachments/web/server.ts` |
| `test/fixtures/inbox-server.ts` | 격리 게이트웨이 + 시험 엔진(`READY {webUrl…}` 출력) | `bun test/fixtures/inbox-server.ts` (헤비슬롯) |
| `test/fixtures/{scroll-nav,turn-stats,diagram,maintenance,message-reference}-server.ts`, `{compaction-ui,notification-settings-ui}.ts` | 격리 게이트웨이 화면 QA. 다른 QA 스크립트나 테스트가 쓰는 것도 있음 | `bun test/fixtures/<이름>.ts` (인자·환경 변수는 파일을 확인) |
| `test/fixtures/*-web-qa.ts` | 격리 게이트웨이 + Aside CLI 실제 브라우저. 머리 주석에 전체 명령 | 예: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-web-qa.ts [evidence-dir]` |
| `test/fixtures/tour-web-qa.ts` | 위와 같음(첫 실행 안내) | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test --clean-env -- bun test/fixtures/tour-web-qa.ts <evidence-dir> [run,...]` |
| `test/e2e/web-onboarding.ts` | 실제 브라우저 온보딩 전 과정. launchd 라벨을 만듦 | `bun run heavy test --clean-env -- bun test/e2e/web-onboarding.ts` |
| `test/fixtures/tour-dom.ts` | 브라우저 없는 작은 DOM(`FakeDocument`, `tourPage()`) | 테스트가 import |

`test/fixtures/scroll-nav-browser.mjs`, `turn-stats-browser.mjs`는 위 서버와 함께 쓰는 브라우저 스크립트로 보이며 실행 방법은 확인하지 않았습니다.

## 가장 비싼 결합 10개 (추정: 영향 행 수와 손볼 양 기준)

1. `web/app.js`의 DOM 생성 줄 앵커(21개 moves)
2. `web/tour.js` 앵커와 `test/fixtures/tour-dom.ts`의 index.html 손 복제, `tour-web.test.ts`의 CSS 순서·z-index
3. `test/unit/sendmode-web.guards.ts`·`sendmode-web.test.ts`의 `/* Ultra send and Swarm send` glass 블록과 `web/sendwaves.js` 앵커
4. `test/unit/work-heavy-web.guards.ts`·`work-state-line-web.guards.ts`의 글꼴 px 가정과 `web/workstatus.js` 그림 앵커
5. `test/unit/conn-lost-web.guards.ts`의 폭 11종 cascade 계산과 CSS 앵커 5개
6. `test/unit/agent-web.test.ts:1788-1919`의 index.html 태그 문자열·순서와 CSS 문자열
7. `test/unit/agent-tool-web.test.ts:526-601,895`의 색·grid·44px 정규식
8. 설정 섹션 순서·태그 문자열(accounts/heavy-slots/scheduled-runs/update/enroll 테스트)
9. Android `WorkStatusScreenTest.kt`·`WorkStatusLayoutGuardTest.kt`·`DiagramSceneTest.kt`의 좌표 기반 배치
10. Android `SendModeLookTest.kt`·`SendModeScreenTest.kt`와 `SendModeWaveMutationTest.kt`

## 검증 (git grep -l 대조)

| 검색어 | test/ 파일 수 | 표 또는 name only 목록에 있는 수 |
|---|---|---|
| `style\.css` | 36 | 36 |
| `index\.html` | 38 | 38 |
| `app\.js` | 106 | 106 |
| 합집합 | 126 | 126 |

name only in a comment: 17개(위 목록).

## 판정별 행 수

| 판정 | 행 수 |
|---|---|
| stays | 307 |
| moves | 125 |
| changes | 77 |
