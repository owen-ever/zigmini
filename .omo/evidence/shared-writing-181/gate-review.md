# improvement181 최종 독립 검토

- recommendation: **APPROVE**
- blockers: []
- 대상: `zigmini-gateway-review-writing181`, `76086b44d6f646f0b79fb9e29e111b8b875e8664`
- 비교 기준: `origin/dev`, `dc5eb78c3bd56f4433dc9dceb8eb585b9426920f`
- 판정 범위: 구현과 제출 증거의 독립 검토입니다. 운영 배포나 dev 통합을 승인하는 판정은 아닙니다.
- 통합 검사 상태: 정확한 대상 커밋의 `test:all`은 검토 중 진행 상태였습니다. 부모가 종료 코드 0과 전체 결과를 확인해야 합니다. 진행 중이라는 이유로 코드 결함을 판정하지 않았습니다.

## originalIntent / desiredOutcome

모든 설치의 main 답변, 작업 보고, 프리코멘트, 확인함 질문에 일반적인 ASD-STE100 명확한 글쓰기 원칙을 전달하려는 요청입니다. 한국어 응답 설정과 개인 선호는 설치별 규칙에 남겨야 합니다. 기본 공통 규칙과 승인된 단일 요청 문단은 독립 파일이어야 합니다. 요청 문단은 실제 응답 생성 요청마다 한 번 전달하되 대화 이력과 내부 압축 요청에 추가하지 않아야 합니다. 설치된 운영 환경은 변경하지 않고, 향후 패키지 설치와 새 확장 인스턴스에서 적용해야 합니다.

## userOutcomeReview

구체적인 요구사항 위반을 발견하지 않았습니다. 일반 글쓰기 원칙과 요청 문단이 분리되어 있고, 요청 경계에서 GPT 지시문 및 Claude SDK 옵션을 복사해 장식합니다. 기본 프롬프트와 대화 배열을 수정하지 않습니다. 실제 브리지 증거에는 main/work 각각 초기 요청, 도구 후속, 다음 턴, steering, 재시도, 압축, 압축 후 요청이 있습니다. 응답 요청은 블록 1개, 압축은 0개이며 저장 이력 검사도 0개입니다. 모델 출력의 임의적 준수나 정식 ASD 인증까지 입증했다고 해석하지 않았습니다.

## 요구사항별 검토

| 기준 | 판정과 직접 확인한 근거 |
| --- | --- |
| R1. 일반 원칙, 언어 독립성, 단일 요청 문단 | 충족. `assets/agent/gateway-rules.md:22`의 규칙 17은 사용자 언어를 따르고 영어 통제 어휘를 다른 언어에 강제하지 않습니다. `assets/agent/gateway-request-rules.md:1`에는 지정된 문단 하나만 있습니다. UI나 별도 스타일 프레임워크는 추가하지 않았습니다. |
| R2. 독립 파일, 초기화 시 캡처, 기본 규칙 유지 | 충족. `host/omo-bridge/task-control.ts:145-171`에서 기존 기본 규칙 로딩과 시스템 프롬프트 반환을 유지하며 요청 파일을 한 번 읽어 훅에 캡처합니다. `src/agent-rules.ts:41-55`의 설치별 우선순위도 유지합니다. |
| R3. main/work 및 응답 목적 한정 | 충족. `host/omo-bridge/task-control.ts:145-153`의 역할 판별과 `src/agent-request-rules.ts:29`의 `streamKind === main` 조건을 확인했습니다. 엔진 패치는 기존 구분값을 전달하며 context transform이나 압축 코드를 변경하지 않습니다. 실제 브리지 두 증거에서 응답/압축 구분이 일치합니다. |
| R4. 블록 하나, 재시도 안전성, 입력 불변성, 이력 비누적 | 충족. `src/agent-request-rules.ts:31-80`의 재삽입 방지와 복사 반환을 직접 검토했습니다. 요청 guards는 동결 입력, 다른 훅의 접미문, 반복 적용, 배열 슬롯을 검사합니다. 브리지 계약은 실제 JSONL 및 `get_messages`를 검사한 후 요약 증거를 기록합니다. 원본 transcript는 이번 검토에서 열지 않았습니다. |
| R5. GPT/Claude 최종 전달, 비동기 콜백, 인증 경계, resident 재사용 | 충족. `host/omo-check/patches/omo-5.1.35-request-rules.patch:68-109`는 완성된 Claude 옵션에서 훅 결과를 기다리고 두 인증 경로에서도 이를 기다린 뒤 인증 환경을 붙입니다. `providers-mock.json`의 20개 시나리오와 생성 코드를 대조했습니다. 20회 훅/19회 query 경계는 resident delta가 새 query를 만들지 않는 결과와 일치합니다. candidate의 `session-stream.js:43-125` 및 `session-sync.js:92-95`에서 장식된 옵션의 fingerprint와 기존 query 재사용을 확인했습니다. |
| R6. Claude 요청 지시문 비저장 | 충족하는 코드 및 경계 증거가 있습니다. `src/agent-request-rules.ts:59-75`는 full/custom/preset에 `snapshot: false`를 설정합니다. candidate SDK `sdk.d.ts:2378-2431`은 이 옵션의 비기록 의미와 지원 타입을 명시합니다. live 두 Claude query에도 해당 옵션이 전달되었습니다. SDK 비공개 디스크 transcript 직접 검사는 별도 한계로 남깁니다. |
| R7. 패키징과 미래 적용 | 충족. `scripts/package-shape.ts:6-10`은 두 자산을 필수로 요구하며 `package.json`의 기존 `assets/` 허용 목록이 이를 포함합니다. 두 REQUIRED fixture 갱신은 변경된 불변식에 맞습니다. `docs/operator.md:110-132`, `docs/operator.ko.md:127-149`는 향후 설치/새 세션 적용과 그전 로컬 ASD 유지, 설치 후 중복 부분만 수동 제거를 설명합니다. |
| R8. 제한된 변경 범위와 검증 정직성 | 충족. 패키지/lock/compat/Android 버전 파일에 차이가 없으며 changelog는 Unreleased에만 추가했습니다. 보안 검사기나 allowlist 변경도 없습니다. `verification.md`는 실패, 동등 mutant 제외, 아직 끝나지 않은 전체 검사를 숨기지 않습니다. |

## 독립 확인과 증거의 신뢰 범위

- git 상태, HEAD와 origin/dev를 직접 확인했습니다. 검토 트리는 깨끗한 detached HEAD였습니다. `git diff --check`와 버전/의존성 파일 무변경 검사는 종료 코드 0이었습니다.
- candidate 엔진의 변경된 파일 7개에 직접 SHA-256을 계산했습니다. 모두 manifest 및 `test/fixtures/engine/request-rules/sources.json`의 최종 해시와 일치했습니다. 문서의 성공 선언만으로 candidate를 신뢰하지 않았습니다.
- `/tmp/zgw-writing181-contract.log:275-278`에서 122 pass, 0 fail, 43 files를 읽었습니다. 해당 로그의 request-rules 두 계약 통과도 확인했습니다. `/tmp/zgw-writing181-release-fixture.log:23-26`에서 17 pass, 0 fail을 확인했습니다. 로그에 없는 프로세스 종료 코드는 독립 확인했다고 주장하지 않습니다.
- 엔진 mutation은 7개 결과 각각의 변경과 실패 guard를 확인했습니다. 요청 mutation 최신 seed는 16개 결과 모두 killed이며, 제외된 Claude 마지막 return 삭제는 실제 default fallthrough와 동등합니다. 패키지 mutation 20개도 결과와 실패 guard를 확인했습니다. 이 숫자만으로 요구사항 충족을 판정하지 않았습니다.
- 네 live 출력은 한국어/영어 요청과 상태 구분에 부합합니다. 다중 행동이 들어간 단계도 있으며, 이는 제한된 지침 준수 관찰입니다. 추가 모델 호출이나 테스트 재실행은 하지 않았습니다.
- 읽은 fixture의 인증 값은 명시적으로 합성한 값입니다. 제출된 QA JSON에 실제 인증 헤더나 계정 값을 발견하지 않았습니다. 전체 보안 스캔의 독립 재실행은 하지 않았으며 최종 `test:all` 결과는 부모 확인 대상입니다.

## remove-ai-slops / programming 직접 검토

현재 노출된 스킬 목록과 스킬 디렉터리에는 두 스킬이 없었습니다. 요청에 적힌 기준을 diff, production 코드, tests에 직접 적용했습니다.

- 과도하거나 무의미한 테스트: 요청 guard 11개와 엔진 guard 13개는 슬롯 형태, 제외 경로, 비동기 인증 경로, 반복 호출 등 서로 다른 계약을 검사합니다. 명시적인 guards 비율은 각각 새 단위 테스트 13개 중 11개, 14개 중 13개로 20%를 넘습니다.
- 삭제만 확인하는 테스트/문구 고정: 발견하지 않았습니다. 부정 검사는 이력 및 auxiliary 비장식이라는 요구사항을 검증합니다. 실제 문구 검사는 파일에서 읽은 내용의 전달 일치이며 한국어 문장을 테스트에 중복 고정하지 않습니다.
- 동어반복/구현 복제: payload 예상값은 공급자 계약 검증입니다. 엔진 fixture는 원본 함수 창에 실제 패치를 적용하여 실행하며, 실제 candidate transport/SDK 경계 증거가 이를 보완합니다. 다만 로딩 guard에서 파일 수정 뒤 이미 받은 문자열이 같은지 보는 단독 assertion은 확장 수명까지 입증하지 못합니다. 확장 초기화 캡처는 실제 코드와 다른 증거로 확인했습니다.
- 과도한 production 추출/파싱/정규화: 발견하지 않았습니다. 새 production 모듈은 파일 로딩과 최종 payload 변환에 한정됩니다. 새로운 의존성, 문장 파서, 출력 검증기, 일반 프레임워크가 없습니다.
- 유지보수 및 오신뢰: mock resident-delta의 블록 요약은 실제 두 번째 query 캡처가 아니라 재계산입니다. 이를 독립적인 두 번째 SDK 경계 증거로 세지 않았습니다. 첫 query 캡처, 실제 query 재사용 검사, resident fingerprint 코드가 해당 계약을 뒷받침합니다.
- 비결정적 대기: 새 계약은 정확한 요청 도착/idle 이벤트를 구독한 뒤 동작하며 시간 지연으로 성공을 기다리지 않습니다. 검토 대상에서 `test.skip`, `test.only`, 타입 오류 억제, TODO stub을 발견하지 않았습니다.

## exactEvidenceGaps / NOTES

1. 정확한 대상 커밋의 전체 `test:all` 최종 성공은 미확인입니다. `/tmp/zgw-writing181-76086b4-all.log`는 마지막 확인 때 진행 중인 단위 테스트 로그였습니다. 기존 122개 계약 성공과 17개 release fixture 성공을 전체 재실행 성공으로 대체하지 않았습니다. 부모가 통합 전에 전체 성공을 확인해야 합니다.
2. 별도 code review report와 notepad의 경로가 입력에 없었습니다. 지정된 증거 디렉터리에도 별도 코드 검토 보고서는 없었습니다. 따라서 다른 보고서가 같은 스킬 관점/overfit 기준을 명시했는지는 확인하지 못했습니다. 이번 직접 검토를 대신 수행했고, 별도 보고서를 확인한 것처럼 적지 않았습니다. 명시된 제품 성공 기준의 위반으로는 판단하지 않았습니다.
3. live QA는 `test/fixtures/request-rules-provider-mock.ts:44-45,119-121`의 합성 기본 프롬프트와 실제 요청 문단을 사용합니다. 설치의 전체 기본 글쓰기 규칙을 포함한 live 비교 실험은 아닙니다. 실제 기본 규칙의 전달은 브리지 계약이 확인합니다. 네 출력은 제한된 smoke QA이며 임의 출력 준수 보장이 아닙니다.
4. SDK 디스크 transcript의 비기록은 직접 열어 확인하지 않았습니다. 공개된 candidate SDK 타입 문서, `snapshot: false` 실제 query 경계 전달, engine 이력 및 SDK 입력의 비장식 증거까지만 확인했습니다.
5. 이 세션에는 JS eval 도구가 없어 toolkit의 `currentAttemptDir` 조회를 실행하지 못했습니다. 부모 세션의 로컬 ulw-loop/ulw evidence 경로도 발견되지 않아 허용된 fallback `.omo/evidence/improvement181-gate-review.md`에 기록했습니다. 잠긴 검토 트리는 수정하지 않았습니다.

## checkedArtifactPaths

위 본문에서 인용한 파일 외에 다음 경로를 읽고 diff 또는 결과와 대조했습니다.

- `AGENTS.md`, `CHANGELOG.md`, `docs/patch-notes-next.md`
- `host/omo-check/patches/README.md`, `host/omo-check/patches/omo-5.1.35-gateway-port.manifest.json`
- `scripts/check-agent-request-rules.ts`
- `test/unit/agent-request-rules.test.ts`, `test/unit/agent-request-rules.guards.ts`
- `test/unit/engine-request-rules.test.ts`, `test/unit/engine-request-rules.guards.ts`
- `test/unit/engine-phantom-attach.test.ts`, `test/unit/package-shape.guards.ts`, `test/unit/release-pack.guards.ts`의 변경 부분
- `test/mutation/agent-request-rules.test.ts`, `test/mutation/engine-request-rules.test.ts`
- `test/contract/agent-request-rules.contract.test.ts`
- `test/fixtures/request-rules-model.ts`, `test/fixtures/request-rules-provider.ts`, `test/fixtures/request-rules-provider-mock.ts`
- `test/fixtures/engine/request-rules/evidence/verification.json`, `test/fixtures/engine/request-rules/evidence/seed179190319.json`
- `.omo/evidence/shared-writing-181/verification.md`, `bridge-main.json`, `bridge-work.json`, `providers-mock.json`, `providers-live.json`
- `.omo/evidence/shared-writing-181/mutation/agent-request-rules-1430853556.json`
- `.omo/evidence/shared-writing-181/mutation/2026-10-21T104736.298Z-package-shape-seed612283405.json`
- candidate `5.1.35-zgw.5`의 `stream.js`, `session-stream.js`, `session-sync.js` 관련 코드와 SDK `sdk.d.ts`; manifest 변경 대상 7파일의 SHA-256

과거 mutation seed 파일은 이번 결론의 증거로 사용하지 않았습니다. 원본 작업/세션 transcript, 금지된 작업, 운영 DB, 개인 규칙이나 인증 저장소는 열지 않았습니다. 이 보고서 외의 파일 작성, 커밋, 네트워크 호출, 설치, 운영 변경은 하지 않았습니다.
