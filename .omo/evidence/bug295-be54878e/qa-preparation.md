# Bug295 브라우저 QA 준비 보고서

작성·후속 수정일: 2026-11-05. 작업: `st_01a1ac57`, 명령 `be54878e`.

지정된 브라우저 회귀 픽스처를 작성하고 단일 진입점 타입 검사를 통과했습니다. 후속 요청의 draft 상태 영역, 복구 본문을 보존하는 추가 편집, 새 정상 reference 탭 비교도 반영했습니다. 실제 브라우저·격리 게이트웨이는 실행하지 않았습니다. 이 보고서는 bug295 해결 판정이나 T18 완료 증거가 아닙니다. 실제 실행, PNG 육안 확인, B1–B6 회귀 판정은 부모 세션 소유입니다.

## 산출물과 범위

- 픽스처: `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/test/fixtures/agent-draft295-qa.ts`
- 보고서: `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/qa-preparation.md`

이 두 파일만 작성했습니다. 제품 파일, 기존 시험, Store, Hub, 배포 문서, 다른 worktree는 수정하지 않았습니다. 커밋·머지·브라우저 실행·운영 서비스/DB 접근·모델 호출도 하지 않았습니다. 같은 worktree의 다른 변경은 그대로 두었습니다.

이 세션에는 JS eval/currentAttemptDir 조회 도구가 제공되지 않아 호출자가 지정한 증거 디렉터리를 사용했습니다. 파일 편집은 상위 지시에서 `write` 도구로 제한되어 있으므로 요청의 `apply_patch` 대신 `write`로 수행했습니다.

## 실행 표면과 정확한 호출

작업 디렉터리와 부모 세션의 실행 명령입니다. 이 준비 단계에서는 실행하지 않았습니다.

```sh
cd ~/Developer/zigmini-gateway-wt/fix-draft295-be54878e
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser
```

부모 계획의 정리된 환경에서 실행하시면 됩니다. 표면은 Aside 실제 브라우저 desktop 1440×900 / mobile 390×844와 `startInboxServer`의 실제 격리 HTTP API입니다. 각 viewport에 별도 12자리 draft id를 사용합니다. 픽스처는 각 표면의 호출을 `SURFACE`로 먼저 출력하고, HTTP는 `curl -i`의 정확한 argv·응답 헤더·본문, 브라우저는 `aside repl`에 전달한 전체 프로그램과 action/snapshot/check 기록을 보관합니다.

예상 실행 산출물 루트는 `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/browser`입니다. `report.json`, `bug295-manual-qa.md`, `desktop.repl.js`, `mobile.repl.js`, viewport별 `.txt`, `*-seed.http.txt`, `*-seed-readback.http.txt`, `*-persisted.http.txt`, PNG 각 7장, `ownership.json`, `cleanup.json`, `gateway.log`, `native-commands.json`, `aside-guide.txt`를 생성합니다. 현재 이 파일들이 생성되었다고 주장하지 않습니다.

## 시나리오와 결정성

1. `curl -i PUT /api/agents/drafts/<id>`로 `OLD DRAFT BODY`와 `old.txt` / 3 bytes를 저장하고 별도 GET으로 전체 source/files를 대조합니다.
2. 실제 관리 UI의 `#pe-drafts-open` → 해당 `[data-draft] [data-act=load]`로 엽니다. `#pe-body`의 이전 본문과 `#pe-draft-files`의 이전 이름을 확인합니다.
3. 이 소유 탭의 `window.fetch`만 감싸고 같은 origin·정확한 draft 경로·PUT 한 건을 실제 전송 전에 보류합니다. 다른 요청은 원래 fetch로 전달합니다. 저장소나 HTTP 응답을 가짜로 만들지 않습니다.
4. 하나의 renderer task에서 `DataTransfer`/`File`로 `new.txt` / 8 bytes를 실제 업로드 영역에 drop하고 textarea에 `NEW UNSAVED BODY` input 이벤트를 전달합니다. 파일 선택과 입력 사이에 debounce가 먼저 실행되는 우연을 없앱니다. 이 단계는 OS 파일 선택기나 하드웨어 키보드가 아니라 실제 DOM 이벤트 경로입니다. 내부 appFunctions, 모듈 상태, saver 메서드는 호출하지 않습니다.
5. 실제 닫기 버튼으로 닫습니다. 보류된 payload에 최신 본문과 정확히 `[{name:"new.txt",size:8}]`이 있는지 확인합니다. 이때 원래 fetch의 실제 GET으로 서버에는 이전 source와 `old.txt` / 3 bytes가 남아 있음을 확인합니다.
6. 같은 draft를 UI에서 다시 엽니다. 클릭 전에 대기 문구의 MutationObserver와 deferred rejection을 연결합니다. 대기 문구가 생긴 microtask에서 즉시 held PUT을 거절합니다. REPL 왕복 시간을 기다리지 않으므로 제품의 10초 timeout 경로를 잘못 통과할 수 없습니다. 거절 순간 editor가 아직 없고 GET이 추가되지 않았다는 관측값을 보관합니다.
7. 복구 editor의 최신 본문, `new.txt` 표시와 `old.txt` 부재, stale GET 부재를 확인합니다. 복구 경고는 반드시 `#pe-draft-status.warn`에 있어야 하며 글로벌 `#agents-status.warn`은 대체 증거로 인정하지 않습니다. 재편집 행동을 설명하는 경고, 활성화된 만들기 버튼을 확인하고 실제 viewport 및 스크롤 조상 경계 안에 있는지 검사·촬영합니다.
8. Acceptance #2: 편집 직전에 textarea 값을 다시 읽어 정확히 `NEW UNSAVED BODY`인지 확인한 후, 그 값에 `\nNEXT EDIT`를 덧붙여 locator `.fill()`로 입력합니다. 본문을 `NEXT EDIT`로 대체하지 않습니다. 실제 다음 PUT은 `NEW UNSAVED BODY\nNEXT EDIT`를 함께 포함하고 `new.txt` / 8 bytes를 가져야 합니다. 성공 후 textarea도 두 줄을 유지해야 합니다.
9. 같은 `#pe-draft-status` 영역이 `.ok`로 바뀌고 `.warn`이 없어지며 이전 경고와 다른 비어 있지 않은 상태 문구가 표시되는지 확인합니다. 성공 화면은 `#pe-draft-status.ok`를 직접 촬영합니다. 별도 `curl -i GET`도 복구 본문과 추가 편집을 함께 포함하는 전체 source 및 `new.txt` / 8 bytes를 대조합니다. 브라우저 PUT과 독립 GET 어느 한쪽에서 복구 본문을 잃어도 실패합니다.

MutationObserver와 deferred promise는 각 동작 전에 등록합니다. `sleep`, polling, 고정 지연 재시도는 없습니다. 20초 타이머는 이벤트 미발생 시 실패시키는 상한일 뿐 성공을 위한 대기 시간이 아닙니다. 스크린샷 누락, 비정상 PNG 크기 비율, CHECK 실패, 단계 오류, 정리 실패, 다음 실제 GET 실패는 전체 성공으로 인정하지 않습니다.

부모 세션이 전달한 사전 재현 정보는 pending rejection 및 이미 실패한 뒤 reopen 양쪽에서 `UNSAVED IMPORTANT TEXT`가 `Role`로 바뀌었다는 것입니다. 이 자식은 해당 실행 산출물을 직접 재검증하지 않았으므로 자체 확인 결과로 기록하지 않습니다. 이 브라우저 fixture는 요청된 pending rejection 경로를 다룹니다. 이미 실패한 뒤 reopen 경로는 부모의 별도 회귀 증거가 필요합니다.

## 실제로 확인한 사항

읽은 자료: `plan.md`, `test/fixtures/agent-web-qa.ts`, `agent-ux-qa.ts`, `inbox-server.ts`, `test/contract/harness.ts`, `web/app.js`, `web/agents.js`, `web/index.html`, i18n 파일, draft API 처리 부분, 관련 기존 `agent-web.test.ts` 구간입니다.

`web/index.html`의 실제 dialog id는 `#agents`입니다. 업로드 선택은 기존 fixture와 같은 `#pe-new-upload` drop 이벤트를 사용합니다. 파일 이름 표시 `#pe-draft-files`에는 현재 크기가 렌더링되지 않습니다. 따라서 이름은 UI, 8 bytes 보존은 보류/다음 PUT과 최종 실제 GET으로 검증합니다. 파일 bytes 자체가 draft에서 복원된다고 주장하지 않습니다. 복구 문구의 i18n 키는 부모가 명시한 `agents.draft.recovered`이며 fixture는 문구 전체를 고정하지 않고 해당 상태 영역과 편집 재시도 안내를 확인합니다.

### Aside 문서 조회와 제한

초기 준비에서 다음 명령을 브라우저 시나리오 실행 없이 조회했습니다.

```sh
aside guide repl
aside guide
aside skills show aside
```

관측된 CLI 버전은 `1.26.906.1630`, skill version은 `3`입니다. 가이드는 `openTab`, `closeTab`, `listBrowserTabs`, `page.evaluate`, locator click/fill, snapshot, screenshot 및 REPL 120초 제한을 설명했습니다. 업데이트 알림은 있었지만 업데이트하지 않았습니다. Aside 자체 skill은 설정/세션 API 문서였으며 설정 API는 호출하지 않았습니다.

가이드에는 `page.emulate()` / `emulate(null)`, `openTab()`의 백그라운드 보장과 생성 창 지정이 구체적으로 명시되지 않았습니다. `agent-ux-qa.ts`가 사용하는 emulate 및 새 정상 reference 탭 방식을 채택했지만 실제 런타임 지원은 아직 검증하지 않았습니다. 첫 owned tab 생성 직후와 정리 reference 생성 후 active target id 불변 여부를 검사합니다. 지원하지 않는 viewport API를 성공으로 우회하지 않습니다. active target 비교는 탭 포커스 증거이며 OS 애플리케이션 포커스 불변의 증거는 아닙니다.

정리 시 새 `about:blank` 소유 탭을 열어 현재 정상 너비와 높이를 읽고 복원된 시험 탭과 비교합니다. 과거 pre-emulation 크기는 참고값으로만 보관하므로 실행 중 창 크기가 달라져도 과거 크기를 정답으로 사용하지 않습니다. 다만 두 탭이 같은 창에 생성됨을 Aside 문서만으로 보장할 수는 없습니다. 부모 실행자는 같은 창인지 확인해야 하며 fixture가 창 동일성을 검증했다고 주장하지 않습니다. 해당 한계는 실행 report에도 남깁니다.

순서는 Aside CLI → attached BrowserSkill → owned headless Chrome입니다. 이 fixture는 첫 순서만 구현합니다. Aside를 사용할 수 없으면 실패 증거를 남기고 중단하며, 다른 엔진으로 조용히 대체하지 않습니다. 이 자식 세션에는 attached BrowserSkill 도구가 제공되지 않았습니다. WebView/WebKit은 사용하지 않습니다.

### 타입 검사 증거

상태 영역·추가 편집·새 정상 reference 수정 이후 아래 명령이 종료 코드 0으로 끝났고 진단 출력은 없었습니다.

```sh
./node_modules/.bin/tsc --ignoreConfig --noEmit --target ES2022 --module ESNext --moduleResolution bundler --lib ES2022,DOM --types bun --strict --noUncheckedIndexedAccess --noImplicitOverride --skipLibCheck --allowImportingTsExtensions --verbatimModuleSyntax test/fixtures/agent-draft295-qa.ts
```

검사 진입점은 새 fixture 하나이며 그 전이 import도 타입 검사 대상입니다. 전체 `test:all`, 빌드, unit/contract 시험은 실행하지 않았습니다. LSP 진단은 설치된 TypeScript 7.0.2 패키지에 `tsserver.js`가 없어 초기화에 실패했습니다. CLI 타입 검사는 그 제한과 별도로 성공했습니다. REPL 문자열 안의 브라우저 코드는 TypeScript 검사의 대상이 아니므로 실제 구문/브라우저 호환성은 부모 실행에서 확인해야 합니다.

## 소유권과 정리

- `startInboxServer({ cleanupRoot: trash })`만 사용합니다. gateway PID, fixture PID, HTTP 포트, bridge socket URL, 격리 home/dataDir, fake-model URL을 `ownership.json`에 기록합니다. 토큰은 기록하지 않습니다.
- 각 `aside repl` PID, 시험 탭 및 새 정상 reference 탭의 owned target id를 기록합니다. `openTab`이 만든 탭만 조작·닫습니다. 기존 사용자 탭에는 attach하지 않습니다. 쿠키와 공유 설정을 변경하지 않습니다. 투어 완료 값은 임시 localhost origin에만 기록합니다.
- 브라우저 `finally`에서 observers를 해제하고 남은 held PUT을 거절하고 원래 fetch를 복원합니다. `emulate(null)` 후 새 정상 reference 탭의 현재 너비·높이와 시험 탭 크기를 비교합니다. 정상 reference 닫기가 실패해도 별도 `finally`가 시험 탭 닫기를 수행합니다. 두 탭 모두 목록에서 소멸해야 하며 `owned reference tab closed`도 필수 성공 체크입니다.
- 바깥 `finally`에서 서버 로그를 보존한 뒤 `server.stop()`을 호출합니다. 기존 fixture가 gateway, owning RPC proxy, harness의 소유 프로세스를 종료합니다. cleanup callback은 temp root 경로와 `zgw-` 접두사를 검사한 뒤 Finder의 Trash로 이동하며 원본 경로 소멸을 확인합니다. 다른 temp 폴더는 건드리지 않습니다.
- 새 fixture가 별도 브라우저 프로세스나 사용자 창을 종료하지 않습니다. 대화 입력을 보내지 않으며 native `prompt`가 관측되면 실패합니다.
- 강제 kill, Aside 자체 120초 중단, 브라우저 연결 단절로 REPL `finally`가 수행되지 못하면 정리 완료로 표시하지 않습니다. 이 경우 부모가 해당 실행의 기록된 owned target만 정리해야 합니다. 현재 실행을 하지 않았으므로 새 탭/프로세스/temp root는 없습니다.

## B1–B6 보존

기존 테스트를 수정·삭제·완화하지 않았습니다. 이 fixture가 B1–B6 전체를 검증한다고 주장하지 않습니다. 부모 계획의 다음 기존 회귀 실행과 새 bug295 시험을 함께 통과해야 합니다.

```sh
bun test test/unit/agent-web.test.ts test/unit/agent-api.test.ts
```

B1(생성 응답과 파일 queue 소유권), B2(draft별 직렬 autosave), B3(preview 소유권), B4(성공한 pending save 후 reopen), B5(이동한 editor 보호), B6(무응답 저장의 bounded reopen)는 기존 단위/통합 증거로 별도 판정해야 합니다. 이 준비 보고서는 해당 결과를 추정하지 않습니다.

## manualQa

아래 `FAIL`은 제품 결함 판정이 아니라 실제 시나리오 미실행으로 인한 증거 게이트 실패입니다. 브라우저/게이트웨이 실행이 부모 소유이므로 이번 단계에서 PASS를 부여하지 않습니다. 실행 후 fixture의 자동 CHECK 결과만으로 수동 시각 판정을 대체하지 말고 PNG를 직접 열어 최종 matrix를 확정해야 합니다.

### surfaceEvidence

| scenarioId | criterionReference | surface | exactInvocation | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| desktop | T18-B7 / F4-B1 / IS-6 / IS-26 / acceptance #2 | Aside actual browser 1440×900 + isolated real API | `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy test -- bun test/fixtures/agent-draft295-qa.ts .omo/evidence/bug295-be54878e/browser` | FAIL — 미실행. 부모의 수정 후 실행·화면 검토 필요 | prep, fixture |
| mobile | T18-B7 / F4-B1 / IS-6 / IS-26 / acceptance #2 | Aside actual browser 390×844 + isolated real API | 위 명령의 두 번째 viewport | FAIL — 미실행. 부모의 수정 후 실행·화면 검토 필요 | prep, fixture |
| existing-guards | T18-B1–B6 | unit/API regression | `bun test test/unit/agent-web.test.ts test/unit/agent-api.test.ts` | FAIL — 이 자식에서는 미실행. 부모의 회귀 결과 필요 | prep |

### adversarialCases

| scenarioId | criterionReference | adversarialClass | expectedBehavior | verdict | artifactRefs |
| --- | --- | --- | --- | --- | --- |
| rejected-put-reopen | T18-B7 | stale state / rejected network / close-reopen | 전달되지 않은 최신 PUT 실패 후 본문·파일 metadata 유지, draft 상태 영역 경고 | FAIL — 실제 실행 증거 없음 | prep, fixture |
| append-preservation | acceptance #2 | data loss hidden by replacement edit | 복구 본문에 추가 편집을 덧붙이고 PUT·독립 GET 양쪽이 두 본문과 new.txt / 8 bytes 보존 | FAIL — 실제 실행 증거 없음 | prep, fixture |
| status-recovery | T18-B7 | stale failure warning | 같은 #pe-draft-status 영역에서 warn → ok, 성공 후 이전 경고 제거 | FAIL — 실제 실행 증거 없음 | prep, fixture |
| timing-order | T18-B7 / B6 경계 | timing / false timeout success | waiting observer에서 거절하며 timeout fallback을 성공으로 오인하지 않음 | FAIL — 설계/정적 확인만 완료 | prep, fixture |
| resource-cleanup | 실행 소유권 | interruption / leaked resources | fetch·viewport 복원, 새 정상 reference와 현재 크기 대조, owned 두 탭 닫기, 서버 정지, own roots Trash | FAIL — 정리 실행 증거 및 같은 창 확인 없음 | prep, fixture |
| false-positive | IS-26 | misleading success / partial evidence | 필수 체크·PNG·독립 실제 GET 없으면 실패 | FAIL — 실제 산출물 없음 | prep, fixture |
| malformed-input | T18-B7 | malformed external input | 고정된 합성 source/files만 사용 | not_applicable — 이 회귀 시나리오는 잘못된 입력 처리 변경을 다루지 않습니다 | prep |
| prompt-injection | T18-B7 | prompt injection | 모델 turn이나 외부 지시 입력 없음 | not_applicable — 이 시나리오는 모델 호출이나 신뢰되지 않은 지시 실행을 하지 않습니다 | prep |

### artifactRefs

| id | kind | description | path |
| --- | --- | --- | --- |
| prep | preparation-report | 실제 읽은 코드, 명령 결과, 미실행 범위 및 제약 | `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/qa-preparation.md` |
| fixture | executable-fixture | 탭 한정 실패 주입, 추가 편집 후 실제 저장, 상태 영역 전환을 검증하는 소스. 실행 결과 증거는 아님 | `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/test/fixtures/agent-draft295-qa.ts` |
