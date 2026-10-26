# 도식 dev 통합 최종 게이트 검토

- recommendation: **APPROVE**
- blockers: []
- 검토일: 2026-10-24. 작업 78cbbf36, 명령 6-8의 허가 범위입니다.
- 검토 트리: `~/Developer/zigmini-diagrams-review-78cbbf36`.
- HEAD: `18318a2833364e7a7ca5fc36dfaed9c213d12cea`.
- base: `4097bb6ea79a824fada1b607c0edd37787314c18`.
- 판정 범위: 위 고정 커밋의 기능·범위·검증 증거입니다. 부모가 별도로 수행하는 후보 Git 객체 검사, 단일 dev 통합·정상 push와 원격 SHA/tree 확인을 완료했다고 판정하지 않습니다.
- 이 보고서만 작성했습니다. 테스트·빌드·보안 suite 재실행, 설치, 원격 쓰기, 운영 조작, 커밋과 worktree 제거는 하지 않았습니다.

## originalIntent / desiredOutcome

사용자는 웹과 Android 채팅 본문에서 실제 흐름도·구조도를 읽기를 원했습니다. 기존의 제한된 `zigmini-diagram` 구현을 최신 dev의 보안 확인함·허용 값 설정과 함께 보존하고, 정확히 한 번 dev에 통합하여 정상 push하는 것이 이번 목표입니다.

원문·복사·참조·스트리밍·기록·인증 경계는 유지해야 합니다. Git 검사는 과거 PR 1-19의 정확한 head/merge 시작점과 ref 이름만 제외해야 합니다. 나머지 모든 ref, HEAD 및 보존 시작점에서도 도달하는 공유 객체는 검사해야 합니다. 검출기·해시·비공개 목록·런타임 허용 항목, beta.7 기록, ASD 안내와 203/204 동작을 보존해야 합니다. 명령 7-8의 기존 테스트 보강과 증명 가능한 좁은 동등 변이 제외 외에 제품 수정을 늘리면 안 됩니다.

## userOutcomeReview

**범위 안의 미해결 결함을 찾지 못했습니다.** 실제 변경 diff, 원래 승인된 모듈과의 해시, 실행 receipt의 변이별 결과 및 실제 화면을 대조했습니다. 이전 APPROVE 문구나 통과 개수만으로 판정하지 않았습니다.

- 새 결합 캡처 9개를 직접 열었습니다. 데스크톱과 모바일의 실제 채팅에 흐름·분기·병합 도식이 표시됩니다. 모바일의 오른쪽 끝 캡처에서 오른쪽 이름이 읽히며, 도식 원문 제어와 기존 이동 버튼이 분리되어 있습니다. Android 실제 이력 화면에서도 노드·연결선·소스 버튼과 이동 버튼이 분리되어 있습니다.
- 웹 보류 확인함과 전송·기억 완료 상태, 양쪽 설정의 같은 합성 값과 승인 메타데이터를 확인했습니다. Android 확인함 캡처 자체는 선택 전 상태입니다. 취소 후 상태와 provider 호출 수 불변은 `combined-qa.md`의 실제 조작 기록으로 검토했으며, 이미지가 그 전 과정을 단독 증명한다고 보지 않았습니다.
- 원래 승인된 확대 글자·원문 선택 캡처 4개도 직접 열었습니다. 긴 이름 줄바꿈, 도식 내부 스크롤, 원문 표시 및 Android 입력란에 붙여넣은 단어가 보입니다. 나머지 원래 malformed/copy/reference/night 행렬은 byte-identical 모듈에 대한 기존 검토와 QA 기록을 재사용했습니다.
- 새 제품 코드는 기존 메시지 본문을 클라이언트에서만 해석합니다. JSON 크기·키·문자·개수·DAG 제한, 미완성/무효 source fallback, native 텍스트와 비활성 연결선을 확인했습니다. Android는 무효·미완성 도식도 기존 image splitter에서 분리합니다.
- `test/fixtures/diagram-server.ts`와 `diagram-model.ts`, 실제 계약 테스트를 읽었습니다. 명시된 고정 .8 엔진, 기존 native/bridge/gateway harness, loopback fake provider, entered/release 신호와 실제 client frame을 사용합니다. 성공 답변을 DOM에 넣거나 본 대화 이력에 미리 심는 구조가 아닙니다. 별도 대화의 참조 거부 fixture만 사전에 만듭니다.

## 기준별 검토

아래 ID는 원래 계약과 이번 명시 지시를 추적하기 위한 보고서 내 이름입니다.

| 기준 | 확인 결과와 근거 |
| --- | --- |
| D1 도식 계약·호환성 | `implementation-contract.md`, `web/diagram.js`, Android `DiagramParser.kt`, `DiagramLayout.kt`, `Diagrams.kt` 및 기존 parser/UI/transport 테스트를 대조했습니다. 원문 fallback·선택·참조·기록을 대체하는 저장 형식 변경은 없습니다. |
| D2 실제 양쪽 화면 | `combined-qa.md`와 새 승인 PNG 9개, 기존 QA 두 보고서와 대표 PNG 4개를 대조했습니다. 현재 결합 QA는 203/204와 공유 표시 경로를 확인하며 기존 전체 행렬을 다시 수행했다고 주장하지 않습니다. |
| S1 정확한 Git 범위 | `scripts/private-strings.ts:193-218`은 정확한 anchored PR 정규식, 모든 included ref의 직접 OID와 HEAD, 양수 root만 사용합니다. 제외 OID를 음수 revision으로 빼지 않습니다. annotated tag OID도 그대로 순회합니다. 이름 검사는 included refs에만 적용됩니다. |
| S2 실제 객체 guard | `test/unit/private-git-scope.guards.ts`의 실제 bare Git fixture를 읽었습니다. 제외 head/merge 38개, branch/tag/새 PR/other 및 경계 이름, annotated tag 메시지, detached HEAD 새 변경, 공유 부모 commit/blob, unborn 저장소를 확인합니다. `private-git-scope.test.ts` mutation은 각 전용 guard를 따로 실행하므로 첫 실패로 뒤 guard를 생략하지 않습니다. 실제 실행 4/14 근거는 `scope-handoff.md`에 있습니다. |
| P1 보존·범위 | `src/` 전체, Android core, 203/204 핵심 UI 파일, detector/rule/hash/allow 파일, package/lock/Android 버전 파일의 base 대비 diff가 비어 있음을 확인했습니다. 제품 보안 수정은 없습니다. 공유 web/Android 접점은 도식 연결만 추가합니다. |
| P2 문서·배포 경계 | CHANGELOG는 Unreleased에만 추가했습니다. 기존 beta.7 절과 203/204 기록은 건드리지 않았습니다. ASD는 모든 답변·설명을 유지하고 도식 조건문 하나만 추가합니다. manual/operator 영문·한국어 변경이 함께 있습니다. main·release·engine·phone 작업은 diff에 없습니다. |
| T1 기존 gate·변경 guard | `full-gate.json`의 exit 0, unit 2607/contract 151, `android-gate.json`의 exit 0과 app 446/core 134(기존 skip 1), 최종 typecheck 기록을 확인했습니다. 보강 guard 7개 해시가 `final-verification.json`과 일치합니다. |
| M20 실제 변이 참여 | 수정된 delivery runner와 새 `delivery-mutation.json`은 각 mutant에 서로 다른 guard 4개를 실행한 결과 16개를 남깁니다. 4/18=22.2%이며 개별 guard의 survived를 mutant 전체 생존과 구분합니다. Android 도식 bytecode runner도 모든 재사용 guard를 계속 실행합니다. 원래 M20 REJECT 및 수정 후 APPROVE는 보존되어 있습니다. |
| E1 정당한 제외 | 아래 6개의 새 exact exclusion을 소스·기존 계약·bytecode excerpt와 대조했습니다. 원래 실패 및 후보 집합 변경이 보존되어 있습니다. |
| Q1 유지보수·과적합 | 아래 직접 slop/programming 검토에서 차단 사유를 찾지 못했습니다. |
| L1 전달 | 후보 객체 검사, dev 단일 통합·push 및 원격 대조는 이번 지시에서 부모의 별도 단계입니다. 미완료 전달을 승인 완료로 바꾸지 않습니다. |

## 해시와 공유 경로

`integration-inputs.json`에 기재된 새 도식 파일 17개 모두에 대해 리뷰 트리와 원래 `~/Developer/zigmini-diagrams-78cbbf36` 파일의 SHA-256을 직접 대조했고 일치했습니다. 기록된 해시와도 같습니다. Android `Markdown.kt`와 `Tables.kt`도 원래 최종 파일과 일치했습니다.

- `web/diagram.js`: `5009271bd21fd7c0b661cc5e34b18aca26fc8bb32de7c477d76223e98bfe454c`.
- `DiagramParser.kt`: `eeb7704b8bcf0a11cb72f4f7bad710de8726eeadd386580f33d7ca0d0d118e9f`.
- `DiagramLayout.kt`: `57f22e8139fee4336eb1562a5c06405391051a162a1ed712bbac31743365b62a`.
- `Diagrams.kt`: `91412e5ca33bfe7fa4360a0d05f48d68bfb9cf1adf40b65ed5f801341022e4e2`.

`Screens.kt` 전체는 최신 dev의 203/204 때문에 원래 clone과 같지 않습니다. 현재 base 대비 diff는 assistant 본문의 `AnswerText` 호출을 `AnswerDiagramText`로 바꾸는 한 곳입니다. `web/app.js:538-545`는 원래 `dataset.raw`와 링크 후처리를 유지하면서 renderer 호출만 교체합니다. CSS는 도식 class에 한정됩니다. 이 공유 접점에는 새 결합 실제 QA를 적용한 것이 타당합니다.

scanner의 Git blob은 `48cc6075c0a63982b3d319fb50556b920fb7aa09`로 scope receipt 및 inventory와 같습니다. `remote-scope-before.json`의 실제 입력은 heads 92, tags 36, 새 PR 2를 보존하고 존재한 과거 PR head 19개를 제외합니다. 그 입력에 merge ref가 없다는 점과 코드가 head/merge 양쪽을 처리한다는 점을 구분했습니다. mirror HEAD는 기존 main SHA이며, 이 사전 inventory를 새 후보 커밋 검사로 오인하지 않았습니다.

## exact-equivalence 직접 감사

1. **`src/security-check.ts:223`의 `found.length > 0` -> `>= 0`**: 같은 함수 218행의 empty-return이 먼저 실행됩니다. 그 뒤 로컬 found 배열을 변경하지 않으므로 최종 분기는 같은 배열을 반환합니다.
2. **같은 파일 222행의 `found.length > 0 && found.every(...)`**: 같은 dominating empty-return 때문에 첫 predicate가 둘 다 참입니다. every 입력과 allow 비교도 그대로입니다.
3. **`scripts/private-strings.ts:233`의 header index `<` -> `<=`**: 달라질 수 있는 첫 빈 separator 행은 author/committer/tagger 정규식과 매치할 수 없습니다. separator가 없으면 index는 모두 음이 아닌 값이고 경계는 -1이어서 양쪽 모두 false입니다. 앞 lane의 미증명 non-equivalent 설명보다 이 구체적인 증명이 우선합니다.
4. **Android `securityCanonicalComplete@ICONST_1#1:1to0`**: `repair/equivalence.md`의 실제 javap excerpt에서 offset 52는 `all`의 empty-list shortcut입니다. 동일 list가 앞 not-empty 판정을 통과해야 도달할 수 있고 중간 변경·callback이 없습니다. `SecurityHolds.kt:27,53`의 실제 caller도 새로 map한 목록을 사용합니다. 정확한 ID에 anchored regex를 적용하며 클래스나 연산자 전체를 제외하지 않습니다. 이 세션에서는 javap를 다시 실행하지 않았습니다.
5. **`src/store.ts:721` claim의 `revision + 1` -> `+ 2`**: 출력 숫자는 같지 않지만 기존 계약에서 hold revision은 전이 횟수가 아닙니다. `security-inbox-9cecda8d/contract.md`는 현재 token 회신, stale new intent 거부, 동일 intent 재시도의 멱등성 및 revision-aware reducer를 규정합니다. `claimSecurityHold`는 변경 전 token을 비교하고 intent가 이미 고정된 재시도는 같은 record를 돌려줍니다. token의 증가 폭은 이 결과를 바꾸지 않습니다.
6. **`src/store.ts:748` reservation의 `revision + 1` -> `+ 2`**: 같은 transaction의 `writeSecurityHold`가 hold와 decision에 동일 token을 기록합니다. 별도의 allowlistRevision은 바꾸지 않습니다. 웹은 `web/security-inbox.js:39-43,120`에서 old/equal/new를 구분하고 받은 token을 그대로 전송합니다. Android는 `SecurityHolds.kt:39`와 `AppModel.kt:1281`에서 같은 방식으로 처리합니다. 후속 전이는 계속 증가합니다. 따라서 중복 방지·stale 거부·순서·상태·hold/decision 일치를 보존합니다. 새 gap-free 요구를 만들어 이 두 변이를 죽일 이유가 없습니다.

5-6은 byte-equivalence가 아니라 **기존 계약에 대한 동등성**입니다. 0이나 감소하는 step, hold/decision 불일치, allowlistRevision 변경까지 허용하는 근거는 아닙니다. exact ID 두 개만 제외한 현재 변경은 허가 범위에 맞습니다.

## 실패 보존과 최종 변이 증거

최초 source sweep 106개 중 102 통과·4 실패라는 기록을 두 번째 full106 성공으로 바꾸지 않았습니다. 원래 private/runtime/security/web 실패 receipt에서 각각 1/1/1/2개의 survivor ID를 확인했고, 별도 repair receipt와 대조했습니다.

| 대상 | 최종 fresh seed / sample | 실제 확인 |
| --- | --- | --- |
| private | 810182772 / 20 | `private-final-fresh/...seed810182772.json`의 20개 결과, survivors 없음. 원래 1796865103 replay의 DEX 비교 반전은 정확한 findings assertion으로 검출됩니다. |
| runtime | 1706991637 / 24 | `retry-direct-fresh/...seed1706991637.json`의 24개 결과, survivors 없음. 원래 921744478의 direct replay에서 `left <= 1`은 새 guard로 44ms에 검출됩니다. 이전 timeout receipt와 구분했습니다. |
| security | 45600353 / 16 | `security-fresh-v3/...seed45600353.json`의 survivors 없음. 13개는 killed, 3개는 기존 runner의 timeout 판정입니다. |
| web | 566755743 / 24 | `web-fresh-v5/security-web-seed566755743.json`의 survivors 없음. 21개는 killed, 3개는 기존 runner의 timeout 판정입니다. 원래 confirmed/loading survivor 두 개는 replay에서 각각 assertion으로 검출됩니다. |
| Android security | 2471552854434137 / 20 | fresh와 2471122328569357 replay의 실제 행별 결과를 읽었습니다. 각각 20개 검출이며 새 제외는 위 unreachable 명령 하나입니다. |
| diagram delivery | 528124397 / 4 | 실제 source before/after 네 쌍과 guard 16회, mutant 전체 survivor 0입니다. |
| Android diagram | 2471115632081063 / 8 | 실제 parser bytecode의 8개 경계 변이가 모두 AssertionError로 검출됩니다. |

보안/web의 timeout을 assertion kill이라고 표현하면 안 됩니다. 현재 runner의 기존 판정 정책과 budget은 이 diff에서 바뀌지 않았으며 새 survivor를 timeout으로 숨기는 변경도 없습니다. 전체 sweep의 suite timeout 0과 개별 mutant timeout은 다른 수치입니다.

private 후보는 148에서 147로, security는 최초 285에서 단계적으로 281로 바뀝니다. Android security 후보도 86에서 85가 됩니다. 따라서 같은 seed의 재실행 일부는 원래와 다른 sample입니다. `equivalence.md`가 이 점을 명시하며 원래 실패를 남깁니다. 웹과 runtime 후보 집합 및 sample budget은 유지됩니다. 후속 web/security 실패들도 separate replay/fresh 경로에 남고 최종 결과로 덮어쓰지 않았습니다.

## remove-ai-slops / programming 직접 검토

제공된 skill 목록과 실제 skill 디렉터리에는 `remove-ai-slops`, `programming` 파일이 없었습니다. 설치하지 않고 요청에 적힌 기준을 직접 적용했습니다.

- 삭제만 확인하는 테스트, 요청한 제거 문구만 고정하는 테스트, prose/prompt snapshot, 항상 참인 assertion은 새 diff에서 찾지 못했습니다. Git scope의 old-only 거부는 요청한 실제 보안 동작이며, 반대 방향인 retained/shared/tag/HEAD 검출도 함께 검사합니다.
- DEX guard는 총수 비교의 false confidence를 없애기 위해 metadata-only와 ordinary 입력의 실제 findings를 따로 확인합니다. 기존 combined assertions를 유지합니다. detector를 복제하거나 허용 범위를 넓히지 않습니다.
- runtime guard는 실제 GenerationRouter와 주입 clock/wait를 사용합니다. wait 진입 신호를 먼저 등록하고 남은 1ms를 명시적으로 구성합니다. wall-clock sleep이나 운 좋은 실행 순서에 기대지 않습니다.
- web guard는 실제 controller의 fetch promise와 synchronous changed callback을 사용합니다. 같은 revision의 미확인 상태, disconnect 즉시 loading 종료, 오래된 finalizer, 실패 DELETE, malformed 목록, 지원 재확인과 terminal detail 제거를 기존 guard에 보강합니다. 실패 응답 후 잘못 발생하는 GET도 먼저 등록한 신호로 잡습니다.
- backend guard는 newline/key-end의 독립 값, 없는 hold의 지정 오류, 메모리 source key 구분을 검사합니다. production parsing/normalization을 새로 추출하거나 복제하지 않았습니다.
- 도식 테스트는 schema 경계의 유효/무효 대조, 실제 Markdown lexer, 실제 Compose 측정, 독립적인 선분/노드 내부 교차 검사, 실제 전송 경로를 사용합니다. 통과 개수를 늘리기 위한 새 기능이나 과도한 production 계층은 없습니다.
- 이전 `diagrams-180-gate-review.md`의 "코드·테스트 품질 직접 검토"와 M20 후속 보고서는 같은 두 skill 관점 및 과적합/무의미 테스트 기준을 명시적으로 다룹니다. 원래 M20의 등록 수와 실제 실행 수 혼동을 지적하고 수정 근거를 남겼습니다. 별도 현재 repair code-review 보고서는 제공되지 않았으므로 그 관점을 확인했다고 꾸미지 않았습니다. 이번 직접 검토가 현재 delta를 다룹니다.

## exact evidence gaps / 비차단 참고

- 테스트·컴파일·실제 UI는 이번 reviewer가 재실행하지 않았습니다. 전체 gate의 exit/count는 지정된 receipt로 확인했고, 실제 코드·최종 변이별 결과·해시·PNG를 독립 대조했습니다. 새로 전체 raw stdout/JUnit를 재수집하지 않았습니다.
- PNG는 화면 상태를 증명하지만 정확한 clipboard 전체 일치, provider 호출 수, 취소 후 전체 전이와 cleanup process 부재를 단독 증명하지 않습니다. 이 부분은 실제 QA 기록과 계약 코드로 검토했습니다. 인간 screen-reader 검증을 주장하지 않습니다.
- `security-input-correction.md`는 package scanner에 저장소 전체를 넣은 결과 84건과 binding tracked-file gate를 구분합니다. `test/unit/private-strings.test.ts`의 기존 tracked-file 검사는 실제 목록 및 사용자 값을 사용하며 이 파일은 변경되지 않았습니다. 두 OMO receipt 경로 정리는 검출기/allow 수정이 아닙니다. issue 212의 기존 writer는 이번 범위 밖에 그대로 남습니다.
- 마지막 staged-file 1 pass/0 fail은 이번 지시문에 전달된 부모 결과입니다. 고정 커밋에 별도 최종 receipt가 없으므로 이를 reviewer 재실행 결과라고 쓰지 않습니다. 후보 Git 객체 검사 및 최종 전달 확인도 부모 단계이며, 명시 지시에 따라 이 검토의 blocker로 삼지 않았습니다. 이 보고서 자체 역시 부모의 제안 파일 보안검사 대상입니다.
- 원래 역사 전체 14922건 실패는 삭제되거나 무효화되지 않았습니다. 이번 범위 변경은 명시적으로 승인된 시작점 정책이며 공유 객체 면제가 아닙니다.
- 기존 고정 dark palette와 도식 밖 header/nav 확대 글자 문제는 재설계하지 않았습니다. 원래 실패 캡처와 잘못된 selector probe는 승인 이미지로 세지 않았습니다.
- 별도 notepad 경로는 제공되지 않았습니다. JS eval/toolkit status 도구도 없으며 이 작업의 currentAttemptDir를 확인할 수 없어 허용된 fallback 경로에 보고서를 작성했습니다.

## checked artifact paths

별도 표기가 없으면 리뷰 worktree 기준입니다.

- 전체 base..HEAD diff/stat, 시작 HEAD/status, `git diff --check`(exit 0), 보존 대상 diff와 위 SHA-256/Git blob 대조.
- `web/diagram.js`, `web/app.js`, `web/style.css`; Android ui의 `DiagramParser.kt`, `DiagramLayout.kt`, `Diagrams.kt`, `Markdown.kt`, `Tables.kt`, `Screens.kt`.
- `scripts/private-strings.ts`; 새 private-git-scope unit/mutation 파일; 변경된 private-strings/runtime-generations/security-check.backend/security-web guards와 두 mutation exclusion 파일; Android `SecurityHoldGuardTest.kt` diff.
- `test/unit/diagram-web.guards.ts`, `test/mutation/diagram-web.test.ts`, `test/contract/diagrams.contract.test.ts`, `test/fixtures/diagram-mutation.ts`, `diagram-server.ts`, `diagram-model.ts`; Android `ChatDiagramTest.kt`, `DiagramGuardTest.kt`, `DiagramMutationTest.kt`.
- 동등성 대조: `src/store.ts:650-839`, `src/security-check.ts:215-223` 및 관련 literal 검색, `web/security-inbox.js`, Android `SecurityHolds.kt`, `AppModel.kt:1281`, `.omo/evidence/security-inbox-9cecda8d/contract.md`.
- 문서 diff: `AGENTS.md`, `CHANGELOG.md`, `assets/agent/gateway-request-rules.md`, paired manual/operator, `docs/security-check.md`, `docs/patch-notes-next.md`, web/Android DESIGN.
- `.omo/evidence/diagrams-180-dev/`: `plan.md`, `integration-inputs.json`, `full-gate.json`, `android-gate.json`, `final-verification.json`, `remote-scope-before.json`, `scope-handoff.md`, `combined-qa.md`, `delivery-mutation.json`, `security-input-correction.md`.
- 같은 폴더의 `repair/equivalence.md`, `dex.md`, `retry.md`, `web.md`, `typecheck.md`, `android-result.json`; 위 표의 final fresh와 original replay, Android replay/fresh 전문. 다른 repair replay/fresh JSON은 seed/candidates/survivors와 관련 mutant 전후·검출 행을 대조했습니다. 최초 네 실패 receipt의 실제 survivor 목록도 읽었습니다.
- 같은 폴더 `mutation/`의 전체 sweep receipt 메타데이터를 페이지별로 검토했고, 보존된 실패와 관련 도식/Android 결과를 직접 읽었습니다. 모든 무관한 mutation 본문을 새로 코드 리뷰했다고 주장하지 않습니다.
- `.omo/evidence/diagrams-180/implementation-contract.md`, `parent-web-qa.md`, `parent-android-qa.md`, 기존 두 gate 보고서.
- 새로 직접 연 PNG, `~/Developer/zigmini-diagrams-dev-78cbbf36/.omo/evidence/diagrams-180-dev/`: `web-mobile-flow.png`, `web-mobile-security-pending.png`, `web-mobile-allowed-values.png`, `web-desktop-combined.png`, `web-mobile-combined.png`, `web-mobile-branch-final-right.png`, `android-combined-history.png`, `android-security-inbox.png`, `android-allowed-values.png`.
- 원래 직접 연 PNG, `~/Developer/zigmini-diagrams-78cbbf36/.omo/evidence/diagrams-180/`: `web-320-large.png`, `web-source-copy.png`, `android-final-wrapped-dark.png`, `android-final-source-copy-paste.png`.

검토한 후보에는 요청한 성공 기준을 위반한다고 입증되는 항목이 없습니다. **APPROVE**를 부모에게 반환합니다. 후보 객체 검사·단일 dev 전달과 그 증거는 부모가 이어서 완료합니다.
