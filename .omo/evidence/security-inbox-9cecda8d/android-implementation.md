# Android 보안 확인 구현

## 범위

2026-10-23. 작업 트리 `~/Developer/zigmini-security-9cecda8d`,
브랜치 `feat/security-inbox-allowlist-9cecda8d`입니다.
버그 203과 개선 204의 Android 구현입니다. 200-202는 변경하지 않았습니다.
커밋, push, 버전 변경, 운영 변경, 실제 폰, live provider 작업은 하지 않았습니다.

## 구현 파일

- `android/core/src/main/kotlin/dev/zigmini/core/SecurityHolds.kt`
- `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt`
- `android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/MainActivity.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt`
- `android/app/src/main/kotlin/dev/zigmini/app/ui/SecurityHolds.kt`
- `android/core/src/test/kotlin/dev/zigmini/core/SecurityHoldsTest.kt`
- `android/core/src/test/kotlin/dev/zigmini/core/SecurityHoldTransportTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/SecurityHoldModelTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/SecurityHoldScreenTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/SecurityHoldGuardTest.kt`
- `android/app/src/test/kotlin/dev/zigmini/app/SecurityHoldsMutationTest.kt`
- 이 보고서.

기존 다른 담당자의 backend, web, 문서 변경은 보존했습니다.
공유 mutation 파일, build/version 스크립트, detector 규칙, repository/release
검사기와 허용 목록은 변경하지 않았습니다. 의존성을 추가하지 않았습니다.

## 동작과 실제 API 대조

보안 상태는 gateway session에 속한 메모리 상태입니다. HTTP 결과, wildcard
`security-check.state`, detail 이벤트와 재연결 조회를 같은 reducer로 처리합니다.
`security-check.resolved`의 실제 `conv:"*"` 이벤트는 대화 필터 전에 조회를
시작합니다. 일반 wildcard 이벤트를 ChatState에 모두 통과시키지 않습니다.

선택 함수는 coroutine launch 전에 잠급니다. 낮은 revision의 응답은 무시합니다.
opaque 이벤트는 아직 필요한 canonical detail을 없애지 않습니다. terminal
상태에서는 detail을 지웁니다. 응답 유실이나 404는 미전송으로 해석하지 않습니다.
불명 상태는 GET으로 확인하며 원본과 승인을 자동 재전송하지 않습니다.
다른 연결 세대나 gateway의 응답은 버립니다.

기존 확인함과 채팅은 같은 held ID와 선택 함수를 사용합니다. 다른 대화의
보류는 전역 확인함에 남습니다. generic 보안 행에는 native answer/dismiss
선택을 제공하지 않습니다. terminal 표시 숨김은 재조회 후에도 유지합니다.

새 승인 버튼은 원본 전송과 정확 값 기억을 함께 설명하고 `remember:true`를
명시합니다. 기존 allowed-values GET의 성공 응답으로 기억 기능 지원을 확인합니다.
on/off GET의 실제 `{enabled}` 응답에는 capability 필드가 없으므로 사용하지
않습니다. 목록 endpoint가 없거나 읽을 수 없거나 canonical 값이 불완전하면 결합 승인을
막습니다. legacy transport 호출은 remember 필드를 생략하고 send-only를
유지합니다. 취소는 remember 필드를 보내지 않습니다.

답변 422를 Blocked로 해석합니다. 원래 질문과 revision, response draft는
보존하고 보안 보류만 추가합니다. Android 메시지 취소는 기존 정책대로 입력을
자동 복구하지 않습니다. 선택 전에 이 정책을 설명합니다. 새로운 composer
입력을 수정하지 않습니다.

허용 값 화면은 Manual 버튼이 있는 `gatewaysOpen` 설정 화면에서만 엽니다.
작업 상태 화면에는 추가하지 않았습니다. 전체 값, 종류, 승인 시각과 승인
client를 표시합니다. 개별 삭제와 전체 삭제는 inline 확인을 거칩니다.
삭제의 다음 검사 영향과 이미 시작한 전송을 취소하지 않는다는 점을 설명합니다.
읽기 실패 시 기존 값을 보존합니다. 삭제 응답이 불명이면 DELETE를 반복하지
않고 GET으로 확인합니다.

현재 `MessageGuard.list()`는 pending/processing만 반환합니다.
재연결과 명시적 상태 조회는 목록에서 빠진 기존 ID의 `/held/:id` detail을
읽어서 terminal을 복구합니다. `DecisionInfo.security` snapshot도 같은
reducer에 넣습니다. 목록 누락이나 detail 404만으로 미전송을 단정하지 않습니다.
존재하지 않는 receipts 배열 호환 코드는 제거했습니다.
새 승인과 취소는 표시한 `expectedRevision`과 새 UUID `submissionId`를
기존 held POST에 보냅니다. legacy send-only transport는 두 필드를 생략합니다.
allowed DELETE는 JSON `expectedRevision`을 요구하므로 표시한 목록 revision을 보냅니다.
지원 여부 시험은 실제 allowed-values 응답 `{revision:0,values:[]}`의 성공,
구 서버 404와 `{enabled:true}`만 있는 불완전 응답을 구분합니다.
현재 backend는 generic security 행을 counters에 포함하므로 UI는 같은 held
identity를 중복 집계하지 않습니다. backend 저장 구조는 Android가 변경하지
않았습니다. 이 보고서 작성 당시 계약 파일 본문에는 이전 receipts/추가 식별자
없음 설명이 남아 있었으나 lead의 명시적 수정 지시와 실제 backend wire를
적용했습니다. 공통 문서 수정은 lead 소유입니다.

## 새 시험과 변이 감시

새 `@Test` 선언은 **45개**입니다.

| 파일 | 사례 수 |
| --- | ---: |
| core SecurityHoldsTest | 12 |
| core SecurityHoldTransportTest | 6 |
| app SecurityHoldModelTest | 9 |
| app SecurityHoldScreenTest | 7 |
| app SecurityHoldGuardTest | 10 |
| app SecurityHoldsMutationTest | 1 |

변이 감시 사례는 GuardTest의 처음 **9개**입니다. 9/45=20%이며
`ceil(45/5)=9`를 충족합니다. 후보 존재 확인 1개와 mutation 실행기 1개를
감시 사례로 중복 집계하지 않았습니다. 일반 Android gate는 mutation 실행기를
제외하므로 새 일반 사례는 44개입니다.

기존 `CodeMutator`로 `dev.zigmini.core.SecurityHoldsKt`의 다음 bytecode
영역을 변이합니다.

- `securityCanChoose`: pending과 동기 잠금.
- `securityCanApprove`: 온라인·capability·완전 값·선택 가능 조건.
- `securityAcceptRevision`: 이전·동일·새 revision.
- `securityResponseCurrent`: 연결 세대와 gateway 주소 격리.
- `securityIntent`: legacy send-only와 명시적 기억 동의.
- `securityBadge`: 필요한 상태만 집계.
- `securityCanonicalComplete`: 모든 canonical 값의 완전성.
- `securityCanHide`: terminal이고 처리 중이 아닐 때만 숨김.
- `securityHoldResult`: 성공/오류 본문의 권위 있는 보류 상태.

기본 예산은 20 mutants, mutant마다 2초입니다. 실행마다 새 seed를 사용하고,
`ZGW_MUTATION_SEED`로 재현합니다. 기존 근거 기반 bytecode 제외 도구를
재사용합니다. 선택된 변이와 제외 이유, survivor는
`android/app/build/mutation/security-holds.txt`에 기록합니다.
mutation은 요청대로 아직 실행하지 않았습니다. lead의 후속 명령은 다음과 같습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME -u ZGW_MUTATION_SEED \
  bun run heavy mutation -- ./android/build.sh mutation '' \
  'dev.zigmini.app.SecurityHoldsMutationTest'
```

비동기 시험은 action 전에 만든 CompletableDeferred로 응답을 제어합니다.
main looper의 현재 작업을 배출한 뒤 상태를 검사합니다. 고정 sleep과 polling
시험은 추가하지 않았습니다. 새 시험은 문구를 pin하지 않고 요청 필드,
상태, identity, 선택 가능 여부, 삭제 대상과 초안 보존을 검사합니다.

## Android gate

실행 명령:

```sh
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test
```

실행 대상은 기존 Docker toolchain의 `:core:test :app:testDebugUnitTest
:app:assembleDebug`입니다. 20분 bounded background monitor와 공유 Android
슬롯을 사용합니다. USER/LOGNAME은 바꾸지 않았으며 env -i를 쓰지 않았습니다.
복구 세션에서 위 명령을 실행했습니다. **exit 0**, `BUILD SUCCESSFUL in
3m 25s`입니다. bounded monitor `mon_3GDT0XHFJP17G8DW`가 정상 종료했습니다.
복구 세션은 이미 있던 Kotlin 구현과 시험을 읽고 보존했으며 Kotlin 파일을
추가 수정하지 않았습니다. 이전 담당자의 실행 결과와 아래 최종 결과를 구분합니다.

JUnit XML 81개를 읽은 최종 집계:

| 대상 | suites | tests | 통과 | 실패/오류 | skip |
| --- | ---: | ---: | ---: | ---: | ---: |
| core | 21 | 134 | 133 | 0/0 | 1 |
| app | 60 | 433 | 433 | 0/0 | 0 |
| 합계 | 81 | 567 | 566 | 0/0 | 1 |

기존 `GatewayLiveTest.realGatewayAuthInboxCasNativePermissionRestartAndRegressions`
1개는 `run ./android/build.sh test-live` 전제 조건으로 skip됐습니다.
새 skip을 추가하지 않았습니다. 실제 QA는 lead 담당이므로 test-live를
추가 실행하지 않았습니다. 새 보안 일반 사례는 44개 모두 통과했습니다.
mutation 실행기 1개는 기존 Gradle 정책대로 일반 gate에서 제외됐습니다.
`:app:assembleDebug`도 같은 명령에서 성공했습니다.

JUnit 근거는 `android/core/build/test-results/test/TEST-*.xml`과
`android/app/build/test-results/testDebugUnitTest/TEST-*.xml`입니다.

첫 실행은 exit 1, 앱 433개 중 1개 실패, `BUILD FAILED in 4m 10s`였습니다.
422 model 시험의 질문 fixture에 method가 없어 `unknown`으로 해석됐습니다.
실제 답변 요청이 validation에서 거절되어 draft를 만들지 않았습니다.
fixture를 `method:"input"`으로 수정하고 HTTP hook 호출 1회를 검사합니다.
기존 기능을 약화하거나 실패 시험을 제외하지 않았습니다.
이 실행 중 lead의 wire 수정 지시를 받아 source도 바뀌었으므로 첫 실행은
최종 입력의 성공 근거가 아닙니다. 수정 후 같은 명령을 다시 실행했습니다.

최종 실행 시작 전 Kotlin 전체 입력 집계 SHA-256은
`cd02709030043e3c5002edaa27d0c4c52bcf3bd7f90a8c151e1ec4b30aafc908`입니다.
집계 명령은 상대 경로 Kotlin 파일별 `shasum -a 256` 결과를 다시
`shasum -a 256`으로 집계했습니다.
두 번째 실행 중 lead가 지원 탐지의 실제 응답 차이를 지적했습니다.
수정 후 Kotlin 입력 해시는
`65addbe5b9cee717b35a39ecef6027d83a8886b59c522b92ecad0dab03f3e805`입니다.
두 번째 실행 로그의 core 사례 이름은 수정 전 capability 시험 이름이었습니다.
따라서 두 번째 실행 역시 최종 지원 탐지의 증거로 재사용하지 않습니다.
진행 중인 실행이 끝난 뒤 Kotlin 입력을 고정하고 최종 gate를 실행합니다.

복구 세션의 최종 실행 전후 입력 해시는 모두
`58c655bfbc50b4950cbbbe32cfd2700f8d5d98e38e73aeaf9a73808f556d4f30`으로
같습니다. 이전 해시와는 집계 순서가 달라 직접 비교하지 않습니다.
이번 실행의 정확한 집계 명령은 다음과 같습니다.

```sh
find android/core/src android/app/src -type f -name '*.kt' -print |
  LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
```

이 Kotlin 입력과 Android build wiring이 그대로이면 이 성공을 lead의 최종
Android gate로 재사용할 수 있습니다. 같은 입력의 중복 build는 실행하지 않았습니다.

Kotlin LSP 진단은 `kotlin-lsp` 미설치로 실행하지 못했습니다. 설치와 새 의존성을
추가하지 않았습니다. 컴파일은 위 실제 Android gate로 확인합니다.

## 후속 실제 QA 진입점

실제 emulator와 browser, 최종 integration gate, mutation 실행과 독립
gate review는 요청대로 lead 담당입니다. 이 lane은 실행하지 않았습니다.

- 격리된 QA fixture로 synthetic hold를 생성합니다. 채팅과 확인함의
  `security-hold-<id>`가 같은 값과 선택을 표시하는지 확인합니다.
- 승인과 취소를 빠르게 연속 선택하고 다른 client로 해결합니다. 처리 중 잠금,
  HTTP/event 역순과 실제 wildcard 해결을 확인합니다.
- 단절·재연결과 응답 유실 후 `security-refresh`로 결과를 조회합니다.
  원본과 승인 자동 재전송이 없는지 확인합니다.
- 답변 422 후 원래 질문과 초안을 확인합니다. 메시지를 보류한 뒤 새 composer
  문자를 입력하고 보류를 취소해 새 문자가 남는지 확인합니다.
- 연결 설정의 `gateways-security-allowed`에서 목록을 엽니다.
  `security-allowed-remove-<id>`, `security-allowed-clear`,
  `security-allowed-confirm`으로 개별 제거와 전체 삭제를 확인합니다.
- capability 없는 서버, offline, loading, error/retry, busy 상태를 확인합니다.
- native Robolectric 시험은 `security-inbox-390.png`와
  `security-allowed-390.png`를 `android/app/build/screenshots`에 생성합니다.
  두 캡처를 직접 열었습니다. 확인함의 값·설명·선택과 허용 값의 metadata·삭제
  버튼에 겹침이나 빈 화면이 없었습니다. 실제 emulator 증거를 대신하지 않습니다.

## 자원과 정리

실행 전 관찰: 디스크 여유 42 GiB, 사용률 90%, 관찰한 Bun RSS 최대
2,487,664 KiB, fseventsd RSS 12,144 KiB입니다. 호스트 snapshot이며 시험의
peak나 이 lane 소유 프로세스만의 측정값은 아닙니다.
복구 세션 실행 전후 디스크 여유는 모두 42 GiB, 사용률은 모두 90%였습니다.
관찰한 Bun RSS 최대는 1,731,648 → 1,548,960 KiB,
fseventsd RSS는 7,904 → 6,496 KiB였습니다. 이 값은 호스트 snapshot이며
빌드의 peak 측정값이 아닙니다.

최종 Android monitor와 읽기 전용 terminal은 모두 exit 0으로 종료했습니다.
Git 출력이 연 pager는 `q`로 닫았습니다. 최종
`docker ps --filter ancestor=zigmini-android-toolchain` 결과는 빈 목록입니다.
이 세션은 gateway, provider, browser, emulator나 별도 fixture 서버를
시작하지 않았습니다. 실제 폰과 운영 프로세스를 건드리지 않았습니다.
시험 산출물과 화면 캡처는 보존했습니다.

남은 작업은 lead 소유의 combined mutation 실행, 실제 browser/emulator QA,
최종 통합 gate와 공통 문서의 wire 설명 정합성, gate reviewer 1명의 검토입니다.
이 보고서는 해당 작업의 통과를 주장하지 않습니다.
