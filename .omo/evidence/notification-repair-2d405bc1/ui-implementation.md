# 알림 선택기 설정 화면 이동

작업 위치: `~/Developer/zigmini-notification-repair-2d405bc1`.
범위: `Screens.kt`, `NotificationSettingsScreenTest.kt`, 이 보고서.
기준 소스: `55fd077a`. 커밋은 만들지 않았습니다.

## 소스 확인과 변경

- `android-map.md`를 읽었습니다. 화면 해석을 재확인하거나 선택기를 중복 배치하라는 모호성 문단은 명시된 작업 지시에 따라 적용하지 않았습니다.
- `Screens.kt`의 `ChatScreen/statusOpen`에서 기존 호출과 그 조건을 제거했습니다.
- 같은 호출을 `PairingScreen/gatewaysOpen`의 매뉴얼 버튼 바로 위에 넣었습니다. 기존 간격 컴포넌트를 사용합니다.
- `NotificationSettingsControl`, `PillButton`, `AppModel`은 변경하지 않았습니다. 두 선택기, 선택 표시, 로딩·저장 비활성, 오류와 재시도는 기존 컴포넌트와 같은 액션을 사용합니다.
- 소스 추론: `AppModel.setGatewaysOpen`은 활성 게이트웨이가 있을 때만 설정을 엽니다. 알림 읽기·쓰기는 세션과 세대 번호를 검사합니다. 화면 이동은 게이트웨이별 소유권을 변경하지 않습니다.
- 화면 테스트는 `gatewaysOpen`과 실제 `gateway-<id>`/`select-<id>` 태그를 사용합니다. 매뉴얼보다 위에 있는지 경계 좌표로 검사합니다. 기존 선택·로딩·저장·오류 검사를 유지하고 재시도 콜백 단언을 보강했습니다.

## 수정 전 실행 증거

2026-10-23, 기존 제품 소스에 설정 화면 회귀 테스트를 먼저 적용했습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME ./android/build.sh app-test 'dev.zigmini.app.NotificationSettingsScreenTest.inboxModeWithOneGateway'
```

기존 heavy slot과 Gradle 볼륨 잠금을 사용했습니다. 감시 제한은 1800초입니다.
`USER`와 `LOGNAME`은 변경하지 않았습니다.

```text
NotificationSettingsScreenTest > inboxModeWithOneGateway FAILED
    java.lang.AssertionError at NotificationSettingsScreenTest.kt:54
1 test completed, 1 failed
BUILD FAILED in 2m 28s
exit code: 1

java.lang.AssertionError: Action performScrollTo() failed.
Reason: Expected exactly '1' node but could not find any node that satisfies: (TestTag = 'notification-settings')
```

실패 상세는 당시 `android/app/build/test-results/testDebugUnitTest/TEST-dev.zigmini.app.NotificationSettingsScreenTest.xml`에서 읽었습니다.
원인: `gatewaysOpen = true`인 설정 화면에 기존 알림 컴포넌트가 없습니다.
컴파일 실패가 아닌 실제 Compose 노드 부재입니다.

## 수정 후 실행 증거

다음 명령을 **한 번만** 실행했습니다. 기존 heavy slot과 Gradle 볼륨 잠금을 사용했고, 감시 제한은 1800초였습니다. `USER`와 `LOGNAME`은 변경하지 않았습니다.

```sh
env -u ZIGMINI_HOME -u ZGW_HOME ./android/build.sh notification-test
```

```text
> Task :app:testDebugUnitTest
BUILD SUCCESSFUL in 1m 42s
36 actionable tasks: 7 executed, 29 up-to-date
exit code: 0
```

XML 실행 결과: **88개 통과, 실패 0, 오류 0, 건너뜀 0**.
아래 숫자는 `android/core/build/test-results/test/`와 `android/app/build/test-results/testDebugUnitTest/`의 해당 `TEST-*.xml` 헤더에서 확인했습니다.

| 모듈 | 테스트 클래스 | 실행 수 |
|---|---|---:|
| core | NotificationSettingsApiTest | 3 |
| core | QuestionNotificationsTest | 3 |
| core | ReminderTest | 4 |
| app | GatewayIsolationTest | 6 |
| app | NotificationSettingsGuardTest | 9 |
| app | NotificationSettingsModelTest | 6 |
| app | NotificationSettingsNarrowScreenTest | 10 |
| app | NotificationSettingsScreenTest | 10 |
| app | NotifyConnectionsTest | 6 |
| app | NotifyRoutingGuardTest | 8 |
| app | ReminderNotifierTest | 16 |
| app | StatusGatewaysGuardTest | 3 |
| app | StatusGatewaysScreenTest | 4 |

수정 전 실패한 `inboxModeWithOneGateway`가 수정 후 두 폭에서 통과했습니다.
상태 화면에서 두 선택기와 컨테이너가 없다는 새 회귀도 두 폭에서 통과했습니다.
기존 모델의 지연 읽기·쓰기, 게이트웨이 전환 후 이전 응답 차단 검사도 포함합니다.
이것은 테스트 환경의 실행 증거입니다. 실제 서버나 APK 동작의 증거는 아닙니다.

`git diff --check`는 종료 코드 0입니다. Kotlin LSP는 설치되어 있지 않아 LSP 진단은 실행하지 못했습니다. 두 테스트 실행에서 Kotlin 컴파일은 통과했습니다.
기존 SDK XML 버전 경고와 SDK 36/Java 17 경고는 수정 전에도 있었습니다. 이 테스트는 SDK 35를 명시하며 모두 실행됐습니다.

## 캡처 직접 확인

기존 Robolectric `GraphicsMode.NATIVE`와 `View.draw` 기반 렌더를 사용했습니다.
아래 10개 PNG를 모두 직접 열었습니다. PNG 형식과 크기는 이미지 읽기 결과에서 확인했습니다.
`Screens.kt` 수정 시각은 2026-10-23 18:15:22 +0900이며, 캡처는 모두 같은 날 18:16:59~18:17:06 +0900에 생성됐습니다.
캡처는 삭제하지 않았고 다음 기존 산출물 경로에 남아 있습니다.

경로 기준: `~/Developer/zigmini-notification-repair-2d405bc1/android/app/build/screenshots/`.

| 파일 | 크기 | 변경 대상 시각 판정 |
|---|---|---|
| notifications-inbox-only-single-390.png | 1170×2532 | PASS |
| notifications-all-replies-single-390.png | 1170×2532 | PASS |
| notifications-inbox-only-multi-390.png | 1170×2532 | PASS |
| notifications-all-replies-multi-390.png | 1170×2532 | PASS |
| notifications-all-replies-multi-390-font150.png | 1170×2532 | PASS |
| notifications-inbox-only-single-320.png | 960×2100 | PASS |
| notifications-all-replies-single-320.png | 960×2100 | PASS |
| notifications-inbox-only-multi-320.png | 960×2100 | PASS |
| notifications-all-replies-multi-320.png | 960×2100 | PASS |
| notifications-all-replies-multi-320-font150.png | 960×2100 | PASS |

직접 본 결과: 두 알림 문구가 모두 읽히고 선택 색상이 모드와 일치합니다. 320dp와 150% 글꼴에서도 두 선택기 문구는 겹치거나 잘리지 않습니다. 두 선택기는 버전 카드 다음, 매뉴얼 버튼 앞에 있습니다. 한 세로 스크롤 영역을 그대로 사용합니다.
캡처는 선택기 위치까지 스크롤한 화면입니다. 위쪽 등록 콘텐츠는 화면 밖으로 나가고, 큰 글꼴 캡처의 매뉴얼 버튼은 아래 경계에 일부만 보입니다. 매뉴얼 버튼까지 스크롤해 표시되는지와 선택기보다 아래인지도 테스트에서 확인했습니다. 이 판정은 변경 대상 선택기의 네이티브 테스트 렌더에 한정하며, 화면 전체나 실제 APK QA 통과를 뜻하지 않습니다.

## 새 테스트 수와 부모 변이 게이트

새 일반 테스트는 두 메서드입니다.

- `workStatusHasNeitherNotificationChoice`
- `enlargedFontKeepsBothChoicesAboveManual`

기존 두 화면 클래스의 상속 실행을 포함해 **새 일반 케이스 4개**입니다. 화면 테스트는 기존 16개에서 20개가 됐습니다. 기존 좁은 화면의 네 캡처도 유지했습니다.
새 케이스의 20% 이상에 해당하는 최소 한 케이스는 실제 소스 또는 바이트코드 변이로 감시해야 합니다. 무작위 입력은 변이로 계산하지 않습니다.

부모 변이 게이트: 새 `workStatusHasNeitherNotificationChoice`를 감시 테스트로 지정하고, 실제 `Screens.kt` 또는 컴파일된 `ScreensKt`에 상태 화면 호출을 복원하는 변이를 적용해야 합니다. 새 네 실행 케이스 중 같은 메서드의 두 폭 케이스가 대상이므로 2/4(50%)입니다. 새 무작위 시드, 변이 선택·개수·시간 상한, 생성한 코드 변이, 생존 여부를 기록해야 합니다. 이번 작업에서는 변이를 실행하지 않았습니다. 기존 `NotificationSettingsMutationTest`는 프로토콜 바이트코드 변이이며 UI 배치 변이를 대신하지 못합니다.

## 남은 부모 게이트

- 위 실제 UI 소스/바이트코드 변이 실행과 생존 변이 판정.
- 최종 통합 소스의 전체 검사: `bun run test:all`, `./android/build.sh test` 등 부모가 정한 최종 명령. 매뉴얼·앱 버전·음성 상태·작업 상태 화면의 전체 회귀 확인도 여기에 남습니다.
- 최종 APK 생성과 실제 에뮬레이터 QA. 일반·좁은 화면·큰 글꼴에서 설정 선택기, 매뉴얼 접근, 상태 화면 부재와 게이트웨이 전환을 부모가 확인합니다.

이 작업은 전체 Android 테스트, APK 빌드, 변이 실행을 하지 않았습니다. 커밋·머지·push·버전 변경·운영 쓰기나 재시작도 하지 않았습니다.
같은 worktree에서 부모가 수정 중인 백엔드 파일과 기존 조사·계약 파일은 수정하지 않았습니다.

상태: **UI 소스 이동, 수정 전 실패 기록, 수정 후 집중 검사와 캡처 직접 확인 완료. 부모의 APK·변이·전체 검사 게이트는 미완료.**
