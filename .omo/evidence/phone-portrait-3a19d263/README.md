# 개선 927: 일반 폰에서는 앱을 세로로 고정하기 (작업 3a19d263)

바탕은 `test/kit-20261229`의 `8735b5c40`이고, 브랜치는 `feat/phone-portrait-3a19d263`입니다. 시각은 KST입니다.

## 고른 조건

세 가지가 모두 맞는 기기만 일반 폰으로 봅니다(`android/app/src/main/kotlin/dev/zigmini/app/Upright.kt`).

1. 안드로이드 11(API 30) 이상입니다.
2. 접힘 각도 센서가 없습니다. `android.hardware.sensor.hinge_angle` 기능과 `TYPE_HINGE_ANGLE` 센서 가운데 하나라도 있으면 접히는 기기입니다.
3. 화면 전체의 짧은 쪽이 600dp보다 좁습니다. 앱 창의 폭은 보지 않습니다. 태블릿에서 화면을 나눠 쓰면 창이 600dp보다 좁아지기 때문입니다.

## 근거

| 사실 | 구분 | 근거 |
|---|---|---|
| 접힘 센서의 기능과 종류는 안드로이드 11에서 생겼다 | 확인됨 | [Sensor](https://developer.android.com/reference/android/hardware/Sensor), [PackageManager](https://developer.android.com/reference/android/content/pm/PackageManager) |
| 기기는 센서가 있는지를 `PackageManager`로 정확히 알려야 한다(7.3). 접힘 각도 센서를 지원하는 기기는 `TYPE_HINGE_ANGLE`을 알려야 한다(7.3.12) | 확인됨 | [안드로이드 16 호환성 문서](https://source.android.com/docs/compatibility/16/android-16-cdd) |
| 안드로이드 16은 짧은 쪽이 600dp 이상인 화면에서 방향 고정을 무시한다. 600dp보다 좁은 화면은 예외이다 | 확인됨 | [App orientation, aspect ratio, and resizability](https://developer.android.com/develop/adaptive-apps/guides/app-orientation-aspect-ratio-resizability) |
| 화면을 나눠 쓰는 동안 방향 고정은 무시된다 | 확인됨 | [Orientation restriction](https://developer.android.com/develop/adaptive-apps/cookbook/orientation-restriction) |
| 폴드7의 센서 목록에 `hinge_angle`(Wakeup, Samsung)이 있다. S25 울트라의 목록에는 없다 | 공개 자료에서 봄 | [Galaxy Z Fold7](https://www.deviceinfo.app/devices/samsung/galaxy-z-fold7/), [Galaxy S25 Ultra](https://www.deviceinfo.app/devices/samsung/galaxy-s25-ultra/) |
| 폴드8에도 접힘 센서가 있다 | 추정 | 이 맥의 adb 서버에 연결된 폰이 없어서 읽지 못했다. 새로 연결하지 않았다 |
| QR 라이브러리의 스캔 화면은 매니페스트에서 `sensorLandscape`이다 | 확인됨 | 합친 매니페스트의 `com.journeyapps.barcodescanner.CaptureActivity` |

## 테스트 (2026-12-30 12시 30분 기준: 모두 아직 안 돌림)

앱 테스트는 앱 수정을 모두 합친 코드에서 작업 f4f8f4e3이 한 번에 돌립니다(main의 12시 30분 무렵 지시). 그래서 컴파일도 아직 확인하지 않았습니다.

| 테스트 클래스 | 개수 | 보는 것 | 상태 |
|---|---|---|---|
| `dev.zigmini.app.UprightTest` | 8 | 일반 폰, 접은 폴드, 펼친 폴드, 태블릿에서 앱이 요청하는 방향. 눕힌 채 켤 때. 화면을 나눠 쓸 때. QR 스캔 화면 | 아직 안 돌림 |
| `dev.zigmini.app.UprightGuardTest` | 5 | 조건 함수 네 개의 뮤테이션 감시 | 아직 안 돌림 |
| `dev.zigmini.app.UprightMutationTest` | 1 | `Upright.kt`의 함수 네 개(17행부터 38행)의 변이 | 아직 안 돌림 |

고치기 전 코드(`8735b5c40`)에 `UprightTest.kt`만 넣으면 다음 세 개가 실패해야 합니다. 이것도 아직 보지 않았습니다. 나머지 다섯 개는 폴드와 태블릿이 전과 같다는 테스트라서 고치기 전에도 통과해야 합니다.

- `aPlainPhoneKeepsTheAppUpright`
- `aPhoneOnItsSideShowsNoScreenUntilTheSystemHasTurnedIt`
- `aPlainPhoneScansUpright`

`MainActivity.kt`의 바뀐 줄은 변이 도구가 다루지 않습니다. 그 줄은 `UprightTest`가 봅니다.
