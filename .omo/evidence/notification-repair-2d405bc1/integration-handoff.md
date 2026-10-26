# 알림 수리 로컬 통합 인계 (2d405bc1)

- 작성일: 2026-10-26 KST, 작업 명령 8 기준.
- 대상 독자: 운영 담당자와 게이트웨이 main.
- 이 문서는 이미 기록된 영수증만 요약합니다. 새 검사는 실행하지 않았습니다.

## 1. 현재 상태

- 완료: 통합 후보의 로컬 검사, 실제 앱 QA, 소유 자원 정리와 독립 통합 검토.
- 미완료: 최종 증거 보안검사, dev 머지와 push.
- 이 인계 문서 자체도 아직 부모 작업의 최종 고정 보안검사를 받지 않았습니다.
- dev 전달과 운영 배포는 이 문서에서 주장하지 않습니다.

근거: `integration-result.json`, `integration-gate-review.md`의 APPROVE 판정.

## 2. 후보와 입력

| 항목 | 값 | 근거 |
| --- | --- | --- |
| 후보 커밋 | `ee4524fae474dd42026065f224dc5be6c17c8927` | `integration-result.json` |
| 후보 트리 | `3f390d5b5e839e34c7f2103201fc835fe8d57b37` | `integration-result.json` |
| 실제 전달된 dev 입력 | `2daf3218506bf33146653e5d3bc8d58bacc51b5f` | `integration-result.json` |
| 유지한 수리 커밋 | `ff7f4dcb`, `5b400a46` | `integration-final-qa.md` |
| 유지한 이전 통합 머지 | `70a6e8f5` | `integration-checks-df09d999.json` |
| 최종 APK SHA-256 | `5f554a932d1abc1f0a701794ec93c8e9eddec123a414a210fafa2cf6e4d87a99` | `integration-final-qa.md` |

소스 파일 5개의 SHA-256은 `integration-result.json`의 `sourceSha256`에 있습니다.

## 3. 권한 기준

- 명령 5~8은 검사 통과 뒤 최종 dev 머지와 일반 push를 허가합니다.
- 보안 기준은 정식 정책 205입니다.
- 명령 5는 과거 PR 결과가 모두 사라질 때까지 기다리던 이전 조건을 대체합니다.
- 버전 변경, main PR, 릴리스, CI 수동 실행, 운영 작업, 엔진 교체, 폰 설치는 허가 범위가 아닙니다.

근거: `integration-plan-command5.md`의 "Scope and completion", "Security condition".

## 4. 로컬 검사 결과

### 4.1 최종 후보에서 새로 실행한 검사

| 검사 | 결과 | 모니터 |
| --- | --- | --- |
| Android `./android/build.sh test` | exit 0, 202초, 85 suites, 593 cases, 실패 0, 오류 0, 건너뜀 1 | `mon_48YAE933E91K22NM` |
| 타입 검사 + 영향받는 웹 가드 | exit 0, 3개 파일 77건 통과, 실패 0 | `mon_PNMBYWJ5RSHC3GGE` |
| 추적 파일 보안검사 | exit 0, 1 통과, 실패 0, 9.56초 | `mon_B10VNSWNGDPV5802` |
| 생성 산출물(APK/PNG) 검사 | exit 0, 입력 9, 결과 total 0 | `mon_2MCKQY8HBZT7MH9Y` |
| 유지 ref 이력 검사 | exit 0, 1 통과, 실패 0, 42.34초 | `mon_629R6X0HYV42PAAF` |

주의 사항:

- Android 건너뜀 1건은 기존 `GatewayLiveTest`입니다. 별도 live fixture가 필요한 테스트입니다.
- 산출물 검사의 입력 9개는 모두 바이너리라 텍스트 검사가 건너뛰어졌습니다(`binaryTextSkipped: 9`).
  통과 판정은 `binaryAwareCanonicalPass: true`에 근거합니다. 텍스트 건너뜀만으로 통과라고 보지 않습니다.

### 4.2 재사용한 검사 (df09d999 조합)

| 검사 | 결과 | 모니터 |
| --- | --- | --- |
| `bun run test:all` | exit 0. unit 2618 통과(159 파일), contract 152 통과(49 파일) | `mon_GCK4XS1MFZRAQE0Z` |
| `bun run test:mutation notification-server security-check` | exit 0. 알림 시드 180615000, 16/16 제거. 보안 시드 328794022, 16/16 제거. 생존 0 | `mon_TKMKB0AQ4C86GVRZ` |

재사용 범위: backend 소스, contract, 두 뮤테이션 입력이 `70a6e8f5`와 바이트 단위로 같습니다.
그래서 이 결과만 재사용합니다. 헤더와 웹 입력은 바뀌었으므로 4.1에서 따로 검사했습니다.
근거: `integration-checks-df09d999.json`의 `reuseBoundary`.

### 4.3 통합 중 고친 Android 테스트 실패

- 첫 실행: `mon_GKGWAE498XEETSGP`, exit 1, 450건 중 1건 실패.
- 실패 테스트: `AppVersionTest.connectionScreenShowsAppAndGatewayVersions` (`AppVersionTest.kt:112`).
- 원인: 설정 화면에 알림 선택지가 추가되어 Close 버튼이 첫 화면 밖으로 밀렸습니다.
- 수정: Close로 스크롤한 뒤 기존 `assertIsDisplayed`를 그대로 실행합니다.
- 모든 단언을 유지했습니다. 제품 우회, 건너뜀, 대기 시간 추가는 없습니다.
- 통합 중 새 테스트 케이스는 추가하지 않았습니다.

근거: `integration-android-failure.md`.

## 5. 실제 앱 QA

- 대상: 최종 APK를 소유한 API 36 arm64 에뮬레이터에 `adb install -r`로 설치했습니다.
- 실제 폰이 아닙니다. 폰 설치는 하지 않았습니다.
- 화면: 기본 1080x2340, 좁은 화면 320dp, 글꼴 150%.
- 실제 게이트웨이, 브리지, 고정된 native 엔진을 합성 provider와 68 MiB 합성 기록으로 실행했습니다.

확인한 결과:

1. 앱에서 두 모드("모든 답장 알림", "확인함 알림만")를 저장했고 웹 GET이 같은 값을 반환했습니다.
2. 설정을 닫았다 다시 열어도 선택이 유지되었습니다.
3. 웹 PUT(HTTP 200)이 앱 화면에 반영되었습니다.
4. 게이트웨이와 앱을 다시 시작해도 선택이 유지되었습니다.
5. 작업 상태 화면에는 알림 선택지가 없습니다.
6. 두 선택지는 Manual 위에 있고, 보안 허용값 버튼은 Manual 아래에 있습니다.
7. `historicalOpens: 0`, `modelRequests: 0`이었습니다.

- 부모 작업이 PNG 8개를 직접 열어 확인했습니다.
- 첫 API 조회는 잘못된 URL을 쓴 QA 호출 실수였습니다. 제품 결함이 아닙니다.
- 상태 화면의 사용자 카드 잘림은 별도 버그 198입니다. 이 수리 범위가 아닙니다.

근거: `integration-final-qa.md`.

## 6. 보안 범위

- 유지 ref 131개를 검사했고, 정확한 과거 PR 1~19 루트 19개만 제외했습니다.
- 현재 브랜치, 태그, 새 PR(`refs/pull/20/head`, `refs/pull/21/head`)과 공유 객체는 검사에 남았습니다.
- 원격 ref 목록이 일치했습니다(`remoteInventoryMatches: true`).
- 과거 미러의 14,922건 결과는 이력 증거로 그대로 보존했습니다.
- 이력 재작성, ref 삭제, 검사기 완화는 하지 않았습니다.

근거: `integration-result.json`의 `retainedHistory`, `gate-review.md`.

## 7. 원래 결함 기록

- 수정 전 native contract 테스트는 HTTP 500으로 실패했습니다(`failure-before.md`).
- 원인은 약 71 MB 기록 응답이 64 MiB 소켓 한도를 넘은 것입니다.
- 2026-10-23 독립 검토는 로컬 패치 준비에 대해 차단 문제 없이 APPROVE였습니다(`gate-review.md`).
- 그 검토는 통합 허가가 아니었습니다. 최종 통합 후보의 새 검토도 차단 사항 없이 APPROVE였습니다(`integration-gate-review.md`).

## 8. 정리 상태

- fixture: `NOTIFICATION_UI_CLEAN`, exit 0, 프로세스 종료 확인.
- 에뮬레이터 정지 exit 0, 격리 ADB 정지, 소유 포트 7개 해제.
- 런타임 폴더 `.cache/notification-integration-qa` 삭제, SDK 원본은 변경하지 않았습니다.
- 소스, APK, 캡처, 영수증은 남겨 두었습니다.

근거: `integration-result.json`의 `cleanup`.

## 9. 다음 행동 (부모 작업)

1. 이 문서를 포함한 최종 증거에 고정 보안검사를 실행합니다.
2. 독립 통합 검토가 확인한 후보와 최종 문서 외 제품 코드가 같은지 확인합니다.
3. origin/dev를 다시 가져와 변경을 확인합니다.
4. 일반 머지 후 dev를 push합니다.
5. 원격 dev와 검증 트리가 같은지 확인합니다.
