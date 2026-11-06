# bug295 / T18-B7 독립 최종 검토

**recommendation: APPROVE**  
**codeQualityStatus: PASS_WITH_NOTES**  
**blockers: []**

지정된 수정 범위에서 수용 기준을 위반하는 차단 사유를 발견하지 못했습니다. 실패한 저장 요청의 종료를 저장 성공과 구분하고, 최신 로컬 본문·파일 메타데이터를 복구한 뒤 다음 편집으로 실제 저장하는 경로를 확인했습니다.

이는 **코드·회귀 시험·브라우저 증거에 대한 범위 한정 승인**입니다. 부모가 담당하는 최종 `test:all`, 보안 검사와 dev 통합 완료를 의미하지 않습니다.

`apply_patch` 도구가 없어 파일을 작성하지 않았습니다. 부모가 아래 보고서를 저장할 대상은 `~/Developer/zigmini-gateway-wt/fix-draft295-be54878e/.omo/evidence/bug295-be54878e/final-review.md`입니다.

## 검토 대상과 사용자 의도

- 검토일: 2026-11-05
- 검토 작업: `st_01a1ac77`
- 기준 HEAD 및 `origin/dev`: `1bffaf35f943a911d27ce7fc2e18887b58bd4f55`
- 검토 대상: 지정 체크아웃의 staged 변경. 확인 당시 `web`·`test`의 unstaged diff는 없었습니다.
- 제품 변경: `web/app.js`, `web/agents.js`, `web/agents.d.ts`, `web/i18n/agents.js`
- 아래 상대 경로는 지정 체크아웃 기준입니다. 증거 경로의 `E`는 `.omo/evidence/bug295-be54878e`입니다.

**originalIntent:** 새 에이전트 초안의 저장이 실패해도, 편집 창을 닫았다가 다시 열었다는 이유로 방금 입력한 본문과 선택한 파일 목록을 잃지 않아야 합니다.

**desiredOutcome:** 옛 서버 초안과 다른 최신 로컬 상태를 만든 뒤 PUT을 보류하고, 닫기·재열기 중 그 PUT을 거절해도 최신 본문과 파일 이름·크기가 유지되어야 합니다. 실패와 재시도 방법이 보여야 하며, 다음 편집은 복구한 내용을 포함해 실제 저장되어야 합니다. 기존 B1–B6의 소유권·탐색·미리보기·저장 순서·시간 제한 복구도 유지해야 합니다.

**userOutcomeReview:** 제공된 실제 브라우저 실행은 두 너비 모두 이 결과를 보여 줍니다. 실패 당시 서버에는 `OLD DRAFT BODY`와 `old.txt` 3바이트가 남아 있지만, 다시 열린 편집기에는 `NEW UNSAVED BODY`와 `new.txt`가 보입니다. 다음 편집 후 별도 curl GET은 `NEW UNSAVED BODY\nNEXT EDIT`와 정확히 `new.txt` 8바이트를 반환합니다. 파일 내용 자체의 복구나 페이지 새로고침 이후의 미저장 복구로 확대 해석하지 않았습니다.

## 수용 기준표

표의 PASS는 직접 읽은 코드와 실행 산출물을 대조한 판정입니다. 이 검토에서 시험이나 브라우저를 새로 실행했다는 뜻은 아닙니다.

| 기준 | 판정 | 확인 근거 |
|---|---|---|
| T18-B7 / F4-B1 / IS-6: pending PUT 거절 후 최신 본문 보존 | PASS | `web/app.js:4858-4863`; `agent-draft-reopen.guards.ts:87-98`; `E/browser-final/desktop.txt:657-658,851-854`, `mobile.txt:612-613,800-803` |
| IS-26 / todo 11: 실패 표시와 실행 가능한 안내 | PASS | `web/app.js:4867`; 양쪽 `02-warning.png` 직접 확인. 연결·크기 확인 후 편집으로 재시도하고, 성공 전 새로고침하지 말라는 안내가 잘리지 않습니다. |
| todo 18: 최신 파일 이름·크기 보존 | PASS | 신규 guard의 정확한 `{name:"new.txt",size:8}` 비교; 두 `*-persisted.http.txt:8`. 이름은 화면에서도 확인했습니다. |
| 다음 편집이 복구한 내용을 실제 저장 | PASS | `agent-draft-reopen.guards.ts:109-124`; 두 독립 GET의 source와 files. 양쪽 `06-next-edit.png`, `07-saved.png`도 직접 확인했습니다. |
| 요청 종료와 저장 성공 구분 | PASS | `web/agents.js:843-853,880-889`의 lane별 결과 기록; `web/app.js:4813-4821`의 실패 반환. raw rejection·동기 false·후속 성공 guard가 있습니다. |
| stale GET으로 로컬 상태 덮어쓰기 방지 | PASS | 실패·시간 제한이면 `latest(id)` 사용. 브라우저 WIRE에는 최초 GET 하나만 있고, 실패 후 추가 draft GET이 없습니다. |
| 이미 실패가 끝난 뒤 재열기 | PASS | 별도 `settled-reject` guard 및 `E/after-3.txt` 통과 기록 |
| B1: 생성 응답과 업로드 소유권 | PASS | 기존 시험은 변경되지 않았고 `after-3.txt`에서 통과했습니다. 생성 시점 editor를 캡처하는 `web/app.js:6381-6425` 경로도 유지됩니다. |
| B2: draft별 저장·파일 소유권 | PASS | lane별 `saved` 상태이며 전역 실패 상태를 추가하지 않았습니다. 기존 per-draft 시험 통과 기록과 관련 소스를 확인했습니다. |
| B3: 이전 editor의 preview 폐기 | PASS | preview 경로 변경 없음. 기존 소유권·늦은 응답 시험 통과 기록과 관련 소스를 확인했습니다. |
| B4: pending/expired/flushed 저장 순서 | PASS | 기존 세 분기 시험 유지·통과. `settle()`은 쓰기를 모두 기다린 다음 마지막 결과를 반환합니다. |
| B5: 늦은 재열기의 탐색 침범 방지 | PASS | 기존 탐색 시험 통과. `web/app.js:4860,4863,4865`와 `showAgentView`의 load 검사를 대조했습니다. |
| B6: 응답 없는 저장의 제한 시간 복구 | PASS | 기존 B6 시험 및 신규 timeout guard 통과. `null`은 대기 시간 만료, `false`는 저장 실패로 분리합니다. |
| 범위·문서 | PASS | 제품 변경은 지정된 네 파일뿐입니다. 양 언어 매뉴얼 `:349`와 CHANGELOG는 동일 페이지 복구 및 파일 메타데이터 한계를 설명합니다. |

## 수정의 정확성

근본 원인은 `saveDraft`가 오류를 처리한 뒤 성공 여부를 호출자에게 전달하지 않고, 재열기가 단순한 요청 종료를 성공으로 취급했던 것입니다.

현재 `saveDraft`는 닫힌 editor의 실패까지 `false`로 반환합니다. `createDraftSaver`는 이를 각 draft의 lane에 저장하며, Promise rejection도 실패로 기록합니다. `settle()`은 기존 직렬 저장을 끝낸 다음 그 결과를 반환합니다. 따라서 실패한 마지막 저장은 오래된 서버 GET을 허용하지 않습니다.

후속 성공은 같은 lane의 실패 결과를 지웁니다. 신규 guard는 복구 직후의 화면만 확인하지 않고, 다음 편집의 실제 API 저장과 다시 여는 정상 GET까지 검사합니다. 실패가 이후 저장을 계속 오염시키거나, 성공 후에도 항상 로컬 복구만 사용하는 구현도 통과할 수 없습니다.

다른 `settle()` 호출자인 `saveAgentEditor`도 확인했습니다. 이 호출자는 기존처럼 저장 순서를 기다린 뒤 캡처한 editor 내용으로 생성 요청을 보냅니다. 반환값 변경으로 생성·업로드 소유권을 바꾸지 않았습니다.

## 시험과 mutation 증거

### Red/green

- `E/before.txt`: 두 사례 모두 기대한 `UNSAVED IMPORTANT TEXT\n` 대신 `Role\n`을 표시하며 실패합니다. 문구나 상수 검사가 아니라 실제 데이터 손실 지점에서 실패합니다.
- `E/after-3.txt`: 신규 네 사례와 기존 agent-web/API 시험을 포함해 **131 pass, 0 fail**입니다. 이어서 `tsc --noEmit` 호출이 기록되어 있고 진단 출력은 없습니다.
- 기존 B1–B6 시험의 삭제·skip·완화는 staged diff에 없습니다.

신규 guard는 기존 `appFunctions`가 추출한 제품 함수와 실제 `createDraftSaver`, `AgentApi`, `AgentFileStore`, `Store`, `Hub`를 사용합니다. 저장소를 성공값만 반환하는 mock으로 대체하지 않았습니다. 제어하는 부분은 요청 전달과 timer이며, 고정 sleep은 없습니다.

### Mutation의 실제 의미

`E/mutation-2.txt`와 대응 JSON의 13개 항목을 직접 읽었습니다.

- seed `2044971743`
- 후보 13개 중 13개 실행·검출
- 제외 0개
- 모든 검출은 명명된 assertion 실패이며 timeout/crash 검출이 아닙니다.
- 실제 변경된 로컬 복구 선택, 실패 경고 선택, 동기·비동기 저장 결과, `settle()` 결과 반환을 변형합니다.

기존 mutation도 transcript와 JSON을 대조했습니다.

- seed `686014485`
- 후보 530개 중 표본 24개 검출
- 제외 0개, survivor 없음

첫 실패 seed `389664468`의 **10/13** 기록도 확인했습니다. 남았던 세 항목에 대해 불필요한 성공 반환 제거, timeout과 실패 안내 구분, raw rejection 검사가 현재 코드·guard에 반영되어 있습니다.

다만 **13/13은 선택한 다섯 줄의 변이 집합에 대한 결과**입니다. 새 탐색 검사와 `saveDraft`의 모든 catch 분기까지 mutation으로 전부 증명한 것은 아닙니다. 신규 네 사례가 모두 guard로 등록되었다는 “100% surveillance” 역시 각 사례가 별도 mutant를 죽였다는 뜻은 아닙니다. 이 한계를 승인 범위에 반영했습니다.

## 브라우저 및 픽스처 검토

`E/browser-final/report.json`의 두 너비별 33개 체크를 읽고, 실제 REPL 프로그램·transcript·HTTP 원문과 대조했습니다.

직접 연 PNG는 각 너비의 다음 다섯 종류, 총 10장입니다.

- `02-warning`
- `03-recovered-body`
- `05-action`
- `06-next-edit`
- `07-saved`

경고는 데스크톱과 모바일에서 줄바꿈되어 끝까지 읽힙니다. 최신 본문과 다음 편집 내용이 textarea에 보이고, 저장 성공 후 경고가 초록색 저장 상태로 바뀝니다. `new.txt`도 경고·저장 화면에 보입니다. 파일 크기를 스크린샷으로 확인했다고 주장하지 않습니다.

픽스처는 정확한 tab-local origin/path의 PUT만 **원래 fetch 호출 전** 보류합니다. pending reopen의 DOM 상태를 관찰한 microtask에서 거절하므로, 늦은 REPL 왕복으로 제품의 timeout 경로를 잘못 시험하는 구조가 아닙니다. 후속 PUT은 실제 fetch로 전달되며, 최종 저장 확인은 브라우저 wrapper 밖의 curl GET입니다.

`#pe-save`의 실제 버튼은 **만들기**입니다. 픽스처의 “save action”이라는 이름을 별도 초안 재시도 버튼의 증거로 보지 않았습니다. 초안 재시도는 안내대로 본문 편집으로 실행되고 실제 저장됩니다.

### 이전 픽스처 발견 사항

| 항목 | 현재 판단 |
|---|---|
| H1: 증거 기록 오류가 `server.stop()` 생략 | 수정 확인. `test/fixtures/agent-draft295-qa.ts:297-306`의 중첩 `finally`가 증거 오류와 무관하게 stop을 호출합니다. |
| H2: REPL 실패 후 외부 정리 부재 | 수정 확인. `:183-216,225-243`에 사전 기록된 고유 URL 소유권과 독립 정리 경로가 있습니다. |
| M1: 한국어 문구에 결합된 실패 주입 | 수정 확인. `:109-114`는 상태 영역·editor 부재를 관찰하며 특정 한국어 단어를 요구하지 않습니다. |

최종 실행의 양쪽 outer-cleanup은 종료 코드 0과 남은 소유 탭 없음으로 기록됩니다. `cleanup.json`에는 서버 stop과 두 임시 루트의 Trash 처리가 기록됩니다. `native-commands.json`에는 모델 prompt 호출이 없습니다.

`cleanup-probe`는 의도대로 제품 PASS로 계산되지 않았습니다. 다만 외부 정리 시작 시 이미 `RECOVERY_TARGETS []`였으므로, 이 probe는 **남아 있는 탭을 외부 정리 루프가 실제 복원·닫은 증거는 아닙니다**. 최종 자원 정리 결과와 H2의 코드 경로는 확인되지만, 그 비어 있지 않은 분기의 동적 검증은 남은 증거 한계입니다.

## programming / remove-ai-slops 직접 검사

두 skill과 TypeScript reference를 실제로 읽고 적용했습니다. 읽기 전용·협소한 수정 범위라는 명시 요청을 우선하여 skill의 편집·분할 절차는 수행하지 않았습니다.

| 검사 관점 | 판단 |
|---|---|
| 과다·무용한 시험 | 신규 네 사례는 pending rejection, 이미 끝난 failure, timeout, saver 결과 계약을 구분합니다. 별도 실패 양상을 관찰하므로 무용한 중복으로 보지 않습니다. |
| 삭제-only·요청된 제거 자체를 검사 | 신규 시험에서 발견하지 못했습니다. mutation의 statement deletion은 실제 결과 assertion으로 검출하므로 삭제 여부를 검사하는 시험과 다릅니다. |
| 동어반복·구현 미러링 | 기대 본문·파일은 입력 fixture에서 정하며 실제 API readback과 비교합니다. 저장 결과를 가짜로 만들어 기대값과 비교하지 않습니다. |
| 문구 과적합 | 신규 실패 안내는 warn 상태와 내용 존재를 검사하고 의미는 화면으로 검토합니다. timeout의 번역 함수 비교는 shipped-copy equality입니다. |
| 불필요한 제품 추출·파싱·정규화 | 없음. 기존 serializer와 파일 메타데이터 경로를 재사용합니다. 새 framework나 dependency도 없습니다. |
| 비동기·소유권 | lane별 결과, 직렬 drain, 탐색 token 검사가 일관됩니다. 오류를 성공으로 삼던 공통 지점이 수정되었습니다. |
| 타입·유지보수 | 선언의 `Promise<boolean>`은 구현과 맞습니다. 픽스처의 JSON assertion과 PNG 배열 `!`(`:53,254,259`)는 정적 보증이 약한 부분입니다. 현재 자료의 실패를 입증하지는 않아 NOTE입니다. |
| 크기·범위 | 기존 큰 제품 모듈의 재설계는 요구 범위 밖입니다. 신규 픽스처의 긴 embedded REPL 문자열은 유지보수 부담이지만, 제품 수용 기준을 깨는 근거는 아닙니다. |

기존 `qa-fixture-review.md`도 두 skill 관점, 삭제-only·동어반복·상수/문구 과적합·불필요한 제품 추상화/파싱 검사를 명시합니다. 다만 **현재 신규 guard 전체를 포함한 별도 제품 코드 리뷰 보고서는 제공되지 않았습니다**. 픽스처 보고서의 부분 검토를 전체 검토로 대체하지 않고 이번 직접 검사를 수행했습니다.

## 비차단 발견 사항과 정확한 증거 한계

1. **증거 메타데이터의 실행 경로가 고정되어 있습니다.**  
   `test/fixtures/agent-draft295-qa.ts:15`의 `invocation`은 항상 `browser`를 가리키지만 최종 실행은 `browser-final`입니다. 실제 실행 대상은 `E/browser-final-run.txt:1`과 artifact 경로로 확인됩니다. 제품 실패는 아니지만 `exactInvocation`이라는 필드명과 정확히 맞지 않습니다.

2. **검증 원장 일부는 이전 상태입니다.**  
   `E/verification.md`는 browser-4 및 최종 픽스처 검증 대기 상태를 남기고, `plan.md`도 초기 pending 문구를 유지합니다. 이번 판정은 이를 완료 증거로 사용하지 않고 browser-final 원문을 확인했습니다. 원장 갱신은 부모 담당입니다.

3. **종료 코드 증거의 범위를 구분합니다.**  
   `after-3.txt`에는 131/0 결과와 진단 없는 tsc 호출이 있지만, 상위 명령의 명시적인 `exit=0` 줄은 없습니다. 브라우저 REPL·curl·outer-cleanup에는 종료 코드 0이 있습니다. `browser-final-run.txt`에는 최종 `pass:true`가 있지만 상위 프로세스 종료 코드 자체는 없습니다. 부모가 전달한 종료 코드 0 주장과 이 파일들에 직접 기록된 내용을 구분합니다.

4. **이번 검토는 실행 산출물 감사입니다.**  
   시험·mutation·브라우저를 중복 실행하지 않았습니다. 새 실행이 필요한 구체적 모순을 발견하지 않았고, 전체 검증은 부모 소유입니다. 직접 실행한 scoped `git diff --cached --check`는 종료 코드 0입니다. 전체 evidence의 CRLF/공백 검사 결과는 직접 재실행하지 않았습니다.

5. **도구·입력 한계가 있습니다.**  
   LSP reference 조회는 TypeScript 7.0.2에 `tsserver.js`가 없어 초기화에 실패했습니다. 이후 literal 검색과 소스 읽기로 호출자를 확인했습니다. JS eval/toolkit-status 및 apply_patch는 제공되지 않았습니다. 별도 notepad 경로와 원래 사용자 대화 전문도 없으므로 현재 지시·이전 거절 보고서·plan·verification으로 의도를 재구성했습니다.

전체 `test:all`, 보안 검사, 최신 dev 통합 및 push는 이번 승인에 포함되지 않습니다. 페이지 재로드 후 복구, 새 첨부 기능, 일반적인 완전 오프라인 동작도 검증하거나 요구하지 않았습니다.

## 직접 확인한 주요 산출물

- 이전 거절 보고서:  
  `~/Developer/zigmini-gateway-wt/feat-agent-ux-ae654616/.omo/evidence/agent-ux-ae654616/reviews/agent-ux-ae654616-t18-attempt-5-gate-review.md`
- 현재 staged 제품·문서 diff와 관련 저장·탐색·생성·preview 소스
- `test/unit/agent-draft-reopen.guards.ts`, `agent-draft-reopen.test.ts`
- `test/mutation/agent-draft-reopen.test.ts`
- `test/fixtures/agent-draft295-qa.ts`
- 기존 `agent-web.test.ts`의 관련 회귀 사례, `agent-api.guards.ts`, `settings-i18n-web.guards.ts`, `mutation.ts`, `inbox-server.ts` 관련 구간
- `E/plan.md`, `verification.md`, `qa-fixture-review.md`
- `E/before.txt`, `after-3.txt`, `mutation.txt`, `mutation-2.txt`, `mutation-agent-web.txt`
- focused seed `2044971743` 및 기존 seed `686014485`의 mutation JSON
- `E/browser-final/report.json`, `desktop.repl.js`, 양쪽 transcript의 핵심 동작·WIRE·정리 기록
- 양쪽 `*-persisted.http.txt`, `*-outer-cleanup.txt`, `cleanup.json`, `native-commands.json`, `browser-final-run.txt`
- 위에 명시한 browser-final PNG 10장
- `E/cleanup-probe/desktop.txt`, `desktop-outer-cleanup.txt`, `cleanup.json`

**최종 판정: APPROVE.** T18-B7의 데이터 보존·실패 안내·후속 실제 저장 기준을 충족하는 근거가 있으며, 현재 범위의 미해결 BLOCK은 없습니다. 부모는 남은 전체 검증·보안 게이트를 통과한 뒤 이미 허가된 단일 dev 통합을 진행할 수 있습니다.
