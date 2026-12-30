# 개선 927: 일반 폰에서는 앱을 세로로 고정하기 (작업 3a19d263)

바탕은 `test/kit-20261229`의 `8735b5c40`이고, 브랜치는 `feat/phone-portrait-3a19d263`입니다. 코드 커밋은 `b7548a47e`입니다. 시각은 KST입니다.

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
| 그래도 센서만 알리고 기능은 알리지 않는 기기가 있다. 접힘 센서를 넣은 안드로이드 15 가상 폰이 그렇다. 그래서 두 가지를 함께 본다 | 확인됨 | `phone-check.txt`의 `emu-fold` 첫 줄 |
| 안드로이드 16은 짧은 쪽이 600dp 이상인 화면에서 방향 고정을 무시한다. 600dp보다 좁은 화면은 예외이다 | 확인됨 | [App orientation, aspect ratio, and resizability](https://developer.android.com/develop/adaptive-apps/guides/app-orientation-aspect-ratio-resizability) |
| 화면을 나눠 쓰는 동안 방향 고정은 무시된다 | 확인됨 | [Orientation restriction](https://developer.android.com/develop/adaptive-apps/cookbook/orientation-restriction) |
| 폴드7의 센서 목록에 `hinge_angle`(Wakeup, Samsung)이 있다. S25 울트라의 목록에는 없다 | 공개 자료에서 봄 | [Galaxy Z Fold7](https://www.deviceinfo.app/devices/samsung/galaxy-z-fold7/), [Galaxy S25 Ultra](https://www.deviceinfo.app/devices/samsung/galaxy-s25-ultra/) |
| 폴드8에도 접힘 센서가 있다 | 추정 | 이 맥의 adb 서버에 연결된 폰이 없어서 읽지 못했다. 새로 연결하지 않았다 |
| QR 라이브러리의 스캔 화면은 매니페스트에서 `sensorLandscape`이다 | 확인됨 | 합친 매니페스트의 `com.journeyapps.barcodescanner.CaptureActivity` |

## 앱 테스트 (합친 코드 `d38137f1b`, 작업 f4f8f4e3이 13:11~13:22에 돌림)

| 테스트 클래스 | 결과 |
|---|---|
| `UprightTest` | 8개 통과 |
| `UprightGuardTest` | 5개 통과 |
| `UprightMutationTest` | 통과. 시드 `8426899580194673086`, 변이 47개 가운데 2개 제외, 45개 모두 잡음, 살아남은 것 0개(`mutation-upright.txt`) |
| `MainActivityTest`, `ScreensTest`, `OldestPhoneTest`, `MoreFirstScreenTest`, `InboxNotificationTest`, `AccountsFlowTest` | 모두 통과(2, 62, 1, 5, 4, 5개) |

- 제외한 변이 2개는 0인지만 보는 값 1을 2로 바꾼 것입니다. 어떤 입력에서도 결과가 같습니다. 이유는 기록에 있습니다.
- 같은 실행에서 다른 클래스의 테스트 10개가 실패했습니다(`ChatEdgeScreenTest`, `ChatThreadScreenTest`, `MyMessagePlaceTest`, `SwitchMotionScreenTest`). 네 클래스는 `MainActivity`와 `Upright.kt`를 쓰지 않습니다.
- **아직 보지 않음:** 고치기 전 코드에서 `UprightTest`의 세 개가 실패하는 것. f4f8f4e3이 돌립니다. 가상 폰에서는 고치기 전 앱이 같은 세 가지에서 어긋나는 것을 봤습니다(아래 표).

## 가상 폰 확인 (안드로이드 15, 13:25~13:30)

합친 앱은 `d38137f1b`로 만든 것입니다(SHA-256 `5c7188940c5f7ebe9270bed4c8deb120e4a2bad70c8d87d4693eb4c28a370eb0`). 고치기 전 앱은 이 수정이 없는 작업 78761c5e의 것입니다(SHA-256 `1317d8e3de90f6c12959d705432298b9b11eb13ddaab2c53d5446f7884cb38f7`). 같은 장면을 두 앱으로 돌렸습니다. 순서는 `check.mjs`와 `emu.mjs`에, 기록은 `phone-check.txt`에 있습니다.

| 장면 | 고치기 전 앱 | 합친 앱 | 판정 |
|---|---|---|---|
| 일반 폰(411dp)에서 글을 쓰다가 눕힘 | 가로 2340x1080 | 세로 1080x2340. 키보드와 글과 커서가 남음 | 됨 |
| 다시 세움 | 글이 남음 | 글이 남음 | 됨 |
| QR 스캔. 스캔하다가 눕힘 | 가로, 가로 | 세로, 세로 | 됨 |
| 홈에서 눕힌 채 켬, 가로로 놓인 다른 앱에서 켬 | 가로 | 세로. 앱의 가로 화면은 녹화의 어느 장면에도 없음 | 됨 |
| 위의 두 경우의 시작 그림(시스템이 그리는 앱 아이콘) | 가로 | 1초 안쪽으로 누워 보인 뒤 돌아감 | **안 됨** |
| 처음 깔고 눕힌 채 켬 | 알림 권한 창이 나옴 | 세로로 돈 뒤에도 알림 권한 창이 남음 | 됨 |
| 태블릿 크기(800dp)를 세우고 눕힘 | 1600x2560, 2560x1600 | 같음 | 됨 |
| 접힘 센서를 넣은 펼친 폴드(768dp)를 세우고 눕힘 | 2016x2184, 2184x2016 | 같음 | 됨 |
| 가상 폴드에서 글을 쓰다가 접고 펼침 | 글이 남음 | 글이 남음 | 됨 |
| 접은 폴드의 폭(416dp), 접힘 센서 있음: 눕힘, 눕힌 채 켬 | 가로, 가로 | 가로, 가로. 쓰던 글이 남음 | 됨 |
| 같은 폭(416dp), 접힘 센서 없음: 눕힘, 눕힌 채 켬 | 가로, 가로 | 세로, 세로. 쓰던 글이 남음 | 됨 |
| `fixed-to-user-rotation`으로 강제로 눕힘 | 가로 전체 | 빈 화면이 아님. 가운데에 좁은 세로 화면으로 나옴 | 참고 |

앱이 멈춘 기록은 0건입니다.

### 시작 그림이 누워 보이는 까닭

시작 그림은 앱의 코드가 돌기 전에 시스템이 매니페스트의 방향으로 그립니다. 매니페스트에는 방향이 없습니다. 방향은 `MainActivity.onCreate`에서 정합니다. 매니페스트는 기기가 접히는지 가릴 수 없기 때문입니다. 매니페스트를 세로로 하면 일반 폰의 시작 그림은 바로 서지만, 눕힌 폴드와 태블릿에서 시작 그림이 먼저 서 있다가 돕니다. 폴드를 그대로 두라는 결정과 어긋나서 하지 않았습니다. main도 그대로 두기로 정했습니다.

### 접은 폴드의 좁은 화면 (13:38~13:40에 따로 돌림)

첫 확인에서는 가상 폰의 접기 명령이 화면의 폭을 줄이지 못했습니다(768dp). 768dp는 센서가 없어도 막지 않는 폭이라, 접힘 센서를 보는 줄이 맞는지 알 수 없었습니다. 그래서 `wm size 1092x2184`로 폭을 줄이고, 접힘 센서가 있는 가상 폰과 없는 가상 폰을 같은 앱 파일로 비교했습니다. 순서는 `check-closed-fold.mjs`에, 기록은 `closed-fold-check.txt`에 있습니다.

- 열여섯 장면 모두 시스템이 `sw416dp`라고 알렸습니다.
- 접힘 상태는 펼침이었습니다. 이 가상 폰은 접기 명령을 받지 않습니다. 앱은 접힘 상태를 읽지 않고 센서와 폭만 읽습니다.
- QR 스캔은 접힘 센서가 있으면 두 앱이 같습니다. 센서가 없으면 고치기 전 앱은 가로, 합친 앱은 세로입니다.
- 접힘 센서가 있는 가상 폰에서는 스캔 화면이 위쪽 절반에만 나옵니다. 고치기 전 앱도 같습니다. 폴드8에서 그런지는 확인하지 않았습니다.

### 사진

사진은 이 폴더에 있고 저장소에는 올리지 않습니다(`.gitignore`). `sheet-old.png`, `sheet-new.png`는 일반 폰의 아홉 장면, `film-lying.png`, `film-home.png`는 합친 앱을 눕힌 채 켠 녹화의 장면, `wide.png`는 태블릿과 펼친 폴드(왼쪽이 고치기 전, 오른쪽이 합친 앱)입니다. `sheet-closed-fold.png`는 416dp 폭의 장면이고, 위에서부터 센서 있음(고치기 전, 합친 앱), 센서 없음(고치기 전, 합친 앱)입니다.
