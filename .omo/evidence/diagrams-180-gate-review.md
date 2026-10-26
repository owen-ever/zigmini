# 다이어그램 로컬 구현 최종 검토

- recommendation: **REJECT**
- 범위: 작업 78cbbf36, 명령 1~4의 로컬 기능 인수 검토·인계. dev 통합·발행 승인이 아닙니다.
- 기준: `~/Developer/zigmini-diagrams-78cbbf36`, HEAD `55fd077a29e5084f84123f5c6cd498918d93a984`와 미커밋 변경.
- 검토일: 2026-10-23. 이 보고서만 작성했습니다. 코드 수정·설치·provider 실행·커밋·push·원격 작업은 하지 않았습니다.
- 명령 4 후 `local-handoff.md`와 현재 전달 mutation 진입점을 확인했습니다. 통과한 UI·테스트·변이는 반복하지 않았습니다. 기존 M20 차단 사유가 그대로여서 판정은 유지합니다. 별도 이력 보안 실패 때문에 로컬 검토 자체를 미완료로 남긴 것은 아닙니다.

## blockers

### 1. 필수 전달 변이 실행 비율 미달

- violatedCriterion: **M20** — `.omo/evidence/diagrams-180/implementation-contract.md:73`의 새 사례 최소 20% 실제 변이 코드 실행 조건. 작업 지시도 각 lane의 20%를 요구합니다.
- evidencePointer: `test/fixtures/diagram-mutation.ts:16-30`, `test/fixtures/diagram-delivery-guards.ts:28-76`, `test/fixtures/mutation-child.ts:35-40`, `.omo/evidence/diagrams-180/final-mutation.json:192-236`.
- 관찰: 전달 lane은 네 guard를 등록하지만 공용 자식 runner가 첫 실패에서 `process.exit`합니다. 최종 seed `846306719`의 앞 세 변이는 첫 guard에서 종료됩니다. 마지막 변이는 첫째·둘째를 통과하고 셋째 `nonmessage diagram event cannot become a reference`에서 종료됩니다. 넷째 `diagram user source retains its original role`는 어떤 최종 변이에서도 실행되지 않습니다.
- 최종 기록이 증명하는 비율은 **3/18 = 16.7%**입니다. 원본 control에서 네 guard가 통과한 것은 변이 코드 실행이 아닙니다. `final-gates.md:32-33`과 `delivery-mutation.md`의 4/18 설명은 등록 개수를 실행 개수로 계산했습니다. 이전 전달 receipt도 첫째 또는 셋째 guard에서 종료되어 누락을 보완하지 않습니다.
- 필요한 결과: 전달 lane에서 최소 네 개의 기존 일반 사례가 실제 production-source 변이에 실행된 증거를 확보하고 비율 기록을 바로잡아야 합니다. 첫 실패 뒤에도 lane의 공유 guard를 실행하거나 guard별 변이 실행을 분리할 수 있습니다. 공용 runner 변경이나 전체 검사 재실행을 요구하지 않습니다.
- 판정 성격: 확인된 채팅 표시 결함이 아니라 명시된 로컬 인수 검증 조건의 실패입니다. 소스와 실제 변이 receipt의 제어 흐름이 근거입니다.

## originalIntent

사용자는 로컬 파일 미리보기나 경로 안내가 아니라 웹과 Android 채팅 본문 안에서 읽을 수 있는 흐름도·구조도를 원했습니다.

## desiredOutcome

기존 메시지 전송을 사용하고 원문·복사·참조·기록·스트리밍·인증 경계를 유지해야 합니다. 기존 ASD 지시문을 보존한 짧은 조건부 문장 하나와 간결한 영문·한국어 작성 문서가 부수 산출물입니다. 외부 renderer·새 서비스·설정·프로토콜·엔진 변경은 범위 밖입니다.

## userOutcomeReview

- 승인 캡처 17개를 직접 열었습니다. 두 클라이언트의 실제 채팅 안에 노드·방향 연결·분기·병합이 보입니다. 웹 1440/390/320 및 확대 글자, Android 최종 320dp/확대 글자 캡처에서 도식과 기존 이동 버튼이 분리되어 있습니다. 최종 Android 긴 이름은 줄바꿈됩니다. 화면 밖 노드는 컴포넌트 스크롤 대상이며 전사 viewport 경계에서 잘린 메시지는 실패로 세지 않았습니다.
- 웹 원문 선택·혼합 본문·재시작 후 도식과 Android의 실제 부분 원문·붙여넣은 `version`·참조 chip·재실행 후 도식을 이미지에서 확인했습니다. 이미지 자체만으로 clipboard 전체 일치나 provider 입력 일치를 증명하지는 않습니다. 상세 동작은 부모 QA 기록과 실제 전송 계약 코드로 검토했습니다.
- parser·fence·layout·source 통합을 확인했습니다. 엄격한 키/형/수량/문자 제한, DAG 검사, 최대 부모 깊이, 원래 순서, 원문 fallback, CRLF 크기 보존, native 선택 가능 텍스트와 비활성 연결선이 구현되어 있습니다. 웹 일반 Markdown은 기존 lexer/parser와 sanitizer, 원래 `dataset.raw`와 링크 처리를 유지합니다. Android는 valid/invalid/unfinished 도식 원문을 image splitter에서 분리합니다.
- 기존 ASD 문장은 그대로이며 추가 문장은 하나의 조건문입니다. manual/operator 양 언어와 DESIGN 계약이 함께 바뀌었습니다. 새 의존성·서비스·프로토콜·설정·엔진 변경은 diff에 없습니다. package는 beta.7, Android는 beta.7/code 26입니다. beta.7 release note 파일은 변경 목록에 없습니다. 발행 기록의 후속 hunk 병합 의존성도 명시되어 있습니다.
- `local-handoff.md`는 현재 로컬 결과와 향후 허가가 필요한 통합·버전·발행을 구분하는 초안입니다. 독립 검토를 이미 통과했다고 쓰지 않았습니다. 후속 인계에는 이 보고서의 M20 미충족을 반영해야 합니다.
- M20 외에 로컬 기능 성공 기준을 위반한다고 입증할 수 있는 코드 결함은 찾지 못했습니다.

## 코드·테스트 품질 직접 검토

`remove-ai-slops`와 `programming`은 제공된 skill 목록과 이 clone에 없었습니다. 요청에 명시된 기준을 직접 적용했습니다.

- 삭제 자체만 확인하는 테스트, prose/prompt 스냅샷, 항상 참인 assertion, production parser 복제, 불필요한 새 abstraction·정규화·의존성을 찾지 못했습니다.
- schema 거부 사례에는 유효한 대조 입력과 정확한 경계 검사가 있습니다. layout의 고정 경로 assertion 외에 독립된 선분/노드 교차 검사도 확인했습니다. 전송 테스트는 성공 답변 seed가 아니라 실제 native/bridge/gateway 경로와 명시적 release 신호를 사용합니다. 고정 sleep에 기대는 새 검사는 없습니다.
- 웹 source와 Android production bytecode, 실제 reference source 복사본을 변이합니다. 입력 무작위화를 코드 mutation으로 세지 않았습니다.
- false confidence는 위 M20입니다. guard 등록 수는 실제 실행 수가 아닙니다. 웹의 초기 다수 경계 사례와 Android의 네 guard 계속 실행 구조에는 같은 비율 문제가 없습니다.
- 별도의 완성된 code-review report는 제공 경로에서 찾지 못했습니다. lane handoff와 중간 typecheck 보고서에는 이 skill 관점의 명시적 coverage가 없습니다. 과거 검토가 같은 기준을 충족했다고 확인할 수 없습니다. 이 보고서가 한 명의 독립 reviewer가 직접 수행한 code/test/slop 검토이며 추가 reviewer 부재 자체를 blocker로 삼지는 않습니다.

## 별도 전역 이력 보안 제한

**전체 원격 이력 gate는 FAILED이며 dev 통합·발행은 계속 차단됩니다.** 이는 로컬 기능 인수 판정과 별개입니다. 명령 4는 이 실패의 면제나 이력 정리를 허가하지 않습니다.

입력과 결과를 다음처럼 분리합니다.

1. **초기 환경 결과 7631건:** USER/LOGNAME을 빠뜨린 최소 환경의 추적 파일 검사 결과입니다. main이 일반 단어 `unknown`을 개인 검사어로 추가하는 경로를 확인했고, 부모의 실제 환경 변수를 보존한 추적 파일 검사는 통과했습니다. 이것으로 나머지 결과의 원인을 설명하지 않습니다.
2. **복사된 로컬 ref 결과 4개 위치:** 준비 사본에서 따라온 obsolete ref의 credential-assignment 위치입니다. 원본 ref와 실패를 보존했습니다. 환경 교정으로 이 결과가 없어졌다고 쓰지 않습니다.
3. **실제-origin 전체 이력 14922건:** 필터 없는 새 mirror를 사용한 고정 검사에서 0 pass/1 fail입니다. 기록된 원격 입력은 heads 92개, tags 36개, other refs 21개와 HEAD/peeled 항목을 합친 173개 항목입니다. 규칙 탐지 건수이지 서로 다른 비밀의 수가 아닙니다. 도식 변경이 이 14922건을 만들었다고 판단하지 않습니다.
4. **이전 beta.7 통과 입력:** 명령 4에서 main이 별도로 확인한 입력은 정확히 refs 39개(heads dev/main/release 3개, tags 36개, other/remotes 0개)입니다. 릴리스 범위 입력이며 새 whole-origin 입력과 같지 않습니다. 이는 main의 확인 결과로 인용하며 이 reviewer가 이전 저장소를 다시 조사했다는 뜻이 아닙니다.

근거는 `security-environment.md:55-96`, `remote-history-input.json` 및 명령 4입니다. 이 reviewer는 원격 검사·ref 열거를 재실행하지 않았고 private scanner 목록·실제 finding 값·무관한 사건 본문을 읽지 않았습니다. ref·이력·scanner·allowlist도 변경하지 않았습니다. 세 실패에 하나의 원인이 있다고 결론 내리지 않으며 전체 `test:all` 통과를 주장하지 않습니다.

## exact evidence gaps / 검증 한계

- 전체 테스트·빌드·provider/UI 세션은 재실행하지 않았습니다. 원래 `test:all` exit 1, 별도 계약 150 pass, Android 535 pass/기존 live-only skip 1, compiler exit 0는 부모/lane 기록입니다. 중간 `integration-typecheck.md`를 최종 완료 증거로 오인하지 않았습니다.
- 현재 Android app XML은 후속 mutation 실행으로 `DiagramMutationTest`만 남아 있습니다. 그 XML의 1 test/0 failures/0 errors와 seed·8개 assertion kill은 직접 확인했습니다. 전체 app 420개 결과를 현재 XML에서 독립 재집계할 수는 없습니다.
- 최종 웹 16개·전달 4개 mutation JSON의 실제 before/after/종료 기록을 읽고 현재 코드와 비교했습니다. 무생존 수와 실행 비율 오류를 분리했습니다.
- `security-current.json`의 82개 입력은 finding 0이지만 PNG 29개와 APK 1개가 **skipped**입니다. 이를 모든 파일 내용 검사가 통과한 것으로 해석하지 않습니다. 승인된 캡처는 직접 육안 확인했습니다. 명령 4의 새 문서 및 이 gate 보고서는 부모의 최종 문서 security scan 대상으로 남습니다. 그 scan을 이 reviewer가 실행했다고 주장하지 않습니다.
- clipboard 전체 일치·접근성 원문 전체 일치·provider 참조 입력 일치는 QA 서술과 계약 소스로 검토했습니다. 원시 clipboard/UI dump/provider capture를 새로 재현하지 않았고 인간 screen reader 세션을 확인했다고 주장하지 않습니다.
- `cleanup.md`를 읽었으나 현재 모든 process/port의 부재를 새로 측정하지 않았습니다.
- JS eval 및 toolkit status 도구가 없고 현 작업의 ULW attempt 경로도 제공되지 않아 허용된 fallback `.omo/evidence/diagrams-180-gate-review.md`를 사용했습니다. 별도 notepad 경로는 제공되지 않았습니다.

## checked artifact paths

아래는 모두 `~/Developer/zigmini-diagrams-78cbbf36/` 기준입니다.

- 전체 tracked diff, HEAD/status, `git diff --check`(exit 0), `package.json`, `android/app/build.gradle.kts`의 버전 선언.
- 새 production 파일 전체: `web/diagram.js`, `web/diagram.d.ts`, `android/app/src/main/kotlin/dev/zigmini/app/ui/DiagramParser.kt`, `DiagramLayout.kt`, `Diagrams.kt`. 변경 연결: `web/app.js`, `web/style.css`, 같은 Android ui 폴더의 `Markdown.kt`, `Tables.kt`, `Screens.kt`.
- 새 테스트/fixture 전체: `test/unit/diagram-web.test.ts`, `test/unit/diagram-web.guards.ts`, `test/mutation/diagram-web.test.ts`, `test/contract/diagrams.contract.test.ts`, `test/fixtures/diagram-data.ts`, `diagram-delivery-guards.ts`, `diagram-model.ts`, `diagram-mutation.ts`, `diagram-server.ts`; `android/app/src/test/kotlin/dev/zigmini/app/ChatDiagramTest.kt`, `DiagramGuardTest.kt`, `DiagramMutationTest.kt`. 공용 `test/fixtures/mutation.ts`, `mutation-child.ts`의 실행·종료 경계도 확인했습니다.
- 문서 diff 전체: `CHANGELOG.md`, `docs/patch-notes-next.md`, `assets/agent/gateway-request-rules.md`, `docs/manual.md`, `docs/manual.ko.md`, `docs/operator.md`, `docs/operator.ko.md`, `web/DESIGN.md`, `android/DESIGN.md`.
- `.omo/evidence/diagrams-180/`: `implementation-contract.md`, `final-gates.md`, `parent-web-qa.md`, `parent-android-qa.md`, `security-environment.md`, `cleanup.md`, `web-handoff.md`, `android-handoff.md`, `delivery-handoff.md`, `web-mutation.md`, `delivery-mutation.md`, `final-mutation.json`, `security-current.json`, `security-inputs.txt`, `checkpoint.md`, `integration-typecheck.md`, `android-diagrams-20261023-113755-seed2386355070735928.txt`, `local-handoff.md`; `remote-history-input.json`의 메타데이터와 앞부분.
- 실제로 연 승인 웹 PNG 9개: `web-1440-structure.png`, `web-1440-light-preference.png`, `web-390-structure.png`, `web-390-light-preference.png`, `web-390-dark-right.png`, `web-320-large.png`, `web-source-copy.png`, `web-mixed.png`, `web-history-restart.png`.
- 실제로 연 승인 Android PNG 8개: `android-flow-history.png`, `android-structure-normal.png`, `android-final-partial-after-connected.png`, `android-final-wrapped-label.png`, `android-final-wrapped-dark.png`, `android-final-source-copy-paste.png`, `android-final-reference.png`, `android-final-reconnect.png`.
- 실제 mutation XML: `android/app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.DiagramMutationTest.xml`.

명시적으로 폐기된 partial/이전 narrow-layout 캡처는 통과 증거로 사용하지 않았습니다. 명령 4 후에는 새 인계와 기존 차단 사유 관련 읽기 및 보고서 갱신만 수행했습니다.
