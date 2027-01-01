# 1036 앱의 첫 화면이 폰의 언어를 따르게 하기

기준 커밋은 `f7cfe929d`, 브랜치는 `fix/three-small-b50d8c68`입니다. 쓴 API는 저장소와 공개 소스에서 확인했습니다. 시험은 `run-app.sh`로 돌렸습니다(결과: `app-runs.txt`).

- 고치기 전 코드: `FirstLanguageTest` 7개 중 4개 실패. 나머지 3개는 영어 폰, 일본어 폰, 저장된 언어로, 전부터 맞던 것입니다.
- 고친 코드: 7개 모두 통과. 둘레의 시험까지 26개 묶음 176개가 모두 통과했습니다(1062의 시험 포함).
- 뮤테이션: 시드 3316912089, 변이 3개를 모두 잡았습니다(`../mutation/`).
- 그림: 영어 폰과 일본어 폰의 첫 화면은 고치기 전과 파일까지 같고, 한국어 폰의 그림 4장은 한국어로 바뀌었습니다.

경로를 줄여 씁니다. `app/`은 `android/app/src/main/kotlin/dev/zigmini/app/`, `core/`는 `android/core/src/main/kotlin/dev/zigmini/core/`입니다. 줄 번호는 고친 뒤의 번호입니다.

## 원인 (코드로 확인)

1. `AppModel.gatewayState`는 저장된 언어가 없으면 영어를 골랐습니다(고치기 전 `app/AppModel.kt:728`). 등록하기 전에는 저장된 언어가 없으므로 첫 화면이 늘 영어였습니다.
2. 등록이 끝나면 `activate`가 상태를 새로 만듭니다. 이때도 저장된 언어가 없어서, 게이트웨이가 언어를 알려 줄 때까지 영어였습니다.
3. HTTP 오류 문구는 언어와 관계없이 늘 영어였습니다. `describe`가 `noticeHttpText`에 언어를 넘기지 않아 기본값인 영어를 썼습니다(고치기 전 `app/AppModel.kt:769`). 한국어 게이트웨이에 등록한 폰에서도 그랬습니다.

## 바꾼 것

| 파일 | 내용 |
| --- | --- |
| `core/I18n.kt` | 새 함수 `screenLanguage(saved, phone)`. 저장된 언어, 폰의 언어, 영어 순서로 고릅니다. |
| `app/AppModel.kt:729`, `:745` | `gatewayState`가 `languageWith`로 언어를 정합니다. 폰의 언어는 앱 리소스의 `configuration.locales[0]`에서 읽습니다. |
| `app/AppModel.kt:751` | `followPhoneLanguage()`. 언어를 다시 읽습니다. 저장된 언어가 있으면 바뀌지 않습니다. |
| `app/MainActivity.kt:82` | `onCreate`에서 `followPhoneLanguage()`를 부릅니다. |
| `app/AppModel.kt:782` | HTTP 오류 문구에 화면의 언어를 넘깁니다. |

- **앱을 연 채 폰의 언어를 바꿀 때:** 매니페스트의 `configChanges`는 `uiMode`뿐입니다(`AndroidManifest.xml:24`). 그래서 시스템이 액티비티를 새로 만들고 ViewModel은 남습니다. `onCreate`의 한 줄이면 됩니다.
- **등록한 폰:** 저장된 언어가 늘 이깁니다. 화면 언어는 바뀌지 않습니다. 다만 원인 3을 고쳤으므로, 한국어로 쓰던 폰의 HTTP 오류 문구는 이제 한국어로 나옵니다.
- **언어 설정이 없는 옛 게이트웨이(404):** 저장되는 언어가 없으므로 등록한 뒤에도 폰의 언어를 씁니다. 전에는 영어였습니다.

## 폰의 언어를 읽는 곳이 맞는지

- `Configuration.getLocales()`는 API 24부터 있습니다. 앱의 최소 버전은 26입니다.
- Android 13부터 있는 앱별 언어는 시스템이 그 앱의 프로세스와 액티비티 설정에 덮어씁니다. Android 16 소스의 `PackageConfigurationUpdaterImpl.updateConfig`와 `ConfigurationContainer.applyAppSpecificConfig`에서 확인했습니다. 프로세스 쪽은 `ConfigurationController`가 앱 리소스에 적용합니다. 그래서 앱 리소스를 읽으면 앱별 언어가 폰의 언어를 이깁니다.
- Android 8~12에는 시스템의 앱별 언어가 없습니다. 폰의 언어만 들어옵니다.
- **언어를 여러 개 고른 폰:** Android는 앱에 든 번역에 맞춰 목록의 맨 앞을 바꿀 수 있습니다(`ResourcesImpl.updateConfiguration`). 라이브러리에도 번역이 있어서 대개 첫 언어가 그대로 남습니다. 어느 라이브러리에도 없는 언어가 첫째이고 한국어가 둘째면 한국어가 나올 수 있습니다. 소스를 읽은 결과이고 폰에서 보지는 않았습니다.

**폰 설정의 앱별 언어 목록에 이 앱이 나오는지:** 나오지 않습니다. Android 문서는 `localeConfig`가 없으면 시스템 설정에서 앱의 언어를 따로 고를 수 없게 한다고 설명합니다. Android 14 설정 앱의 `AppLocaleUtil.isAppLocaleSupported`도 같습니다. `localeConfig`가 없으면 거짓을 돌려주고, 이 동작을 정하는 플래그의 기본값은 켜짐입니다. 제조사가 바꾼 설정 앱은 확인하지 않았습니다. 지시대로 `localeConfig`는 넣지 않았습니다.

- <https://developer.android.com/guide/topics/resources/app-languages>

## 등록 전에 나올 수 있는 글

"화면 언어"는 `UiState.uiLanguage`입니다. 등록 전에는 이제 폰의 언어입니다.

| 글 | 위치 | 언어가 오는 곳 |
| --- | --- | --- |
| 첫 화면의 제목, 묶음 제목, QR 버튼, 안내 | `app/ui/Pairing.kt:119`, `:169-171` | 화면 언어 |
| 주소 칸, 등록 글 칸, 등록 버튼 | `app/ui/Pairing.kt:176`, `:187`, `:195` | 화면 언어 |
| 번호를 견주는 화면의 안내, 남은 시간, 취소 | `app/ui/Pairing.kt:94-100` | 화면 언어 |
| "게이트웨이 확인 중" | `app/ui/Frame.kt:288` | 화면 언어 |
| 알림 줄의 반복 횟수와 닫기 이름 | `app/ui/Common.kt:165-175` | 화면 언어 |
| QR 스캐너의 안내 (`PhoneScanActivity`도 같음) | `app/MainActivity.kt:94` | 화면 언어 |
| 잘못된 주소, http 주소, 잘못된 등록 글 | `app/AppModel.kt:799-801` | 화면 언어 |
| 다른 QR, 더 새로운 QR, 예전 집 Wi-Fi QR | `app/AppModel.kt:818-821` | 화면 언어 |
| 이미 쓴 QR, 만료된 QR, 모르는 QR | `app/AppModel.kt:862` (`app.enroll.*`) | 화면 언어 |
| QR과 다른 게이트웨이 | `app/AppModel.kt:874`, `:880` | 화면 언어 |
| 거절, 요청 끝남, 지금 연결 안 됨 | `app/AppModel.kt:911`, `:914`, `:920`, `:1104` | 화면 언어 |
| 다른 컴퓨터 | `app/AppModel.kt:783` | 화면 언어 |
| 그 밖의 HTTP 오류 | `app/AppModel.kt:782` | **고쳤습니다.** 전에는 늘 영어였습니다. |
| 연결 실패 | `app/AppModel.kt:785` | 문장은 화면 언어입니다. 괄호 안은 시스템이 준 영어 원문입니다. 고치지 않았습니다. |
| 컴퓨터에 보내는 기기 이름 | `app/AppModel.kt:870` | 화면 언어. 한국어 폰은 이제 "지그미니 앱 · 모델명"으로 등록됩니다. |
| 카메라 권한 질문 | Android | 폰의 언어. 스캐너 라이브러리(zxing)가 요청합니다. |
| 카메라를 거부했거나 카메라가 고장 났을 때의 창 | zxing 4.3.0 `CaptureManager` | 폰의 언어. 배포된 패키지에 한국어 번역이 있습니다. |
| 알림 권한, 배터리 질문 | `app/MainActivity.kt:66`, `:76` | Android가 폰의 언어로 씁니다. |
| 앱 이름 | `AndroidManifest.xml:15` | 어느 폰에서나 "지그미니"입니다. 아래 "그대로 둔 것"을 보세요. |
| 알림 채널 이름 | `app/ReminderNotifier.kt:64` | 등록 전에는 만들지 않습니다. 첫 채널은 등록이 끝날 때 생깁니다. 아래 버그 1을 보세요. |
| 딥 링크 | 매니페스트 | 없습니다. 등록 글은 스캔하거나 붙여 넣을 때만 읽습니다. 알림을 눌러도 등록된 게이트웨이가 없으면 아무 글도 나오지 않습니다. |

### 그대로 둔 것

- **앱 이름:** 영어 폰의 권한 창과 앱 목록에도 "지그미니"로 나옵니다. 이름을 바꾸면 이미 등록한 폰의 앱 이름도 바뀝니다. 운영자가 정할 일이라 두었습니다.
- **zigmini에 없는 언어의 폰:** 일본어 폰이면 앱은 영어이고, Android와 zxing의 창은 일본어입니다.
- **등록한 뒤의 스캐너 창:** 카메라를 쓸 수 없을 때의 창은 게이트웨이의 언어가 아니라 폰의 언어를 씁니다.
- **이미 나온 알림 글:** 폰의 언어를 바꾸기 전에 나온 오류나 거절 문구는 지워질 때까지 전 언어로 남습니다. 게이트웨이의 언어를 바꿀 때도 전부터 그랬습니다.

## 시험

새 시험은 10개입니다. 그중 3개(30%)가 뮤테이션 감시입니다.

- `dev.zigmini.app.FirstLanguageTest` (7개): 한국어 폰, 영어 폰, 일본어 폰, 스캐너 안내와 오류 문구, 저장된 언어와 다른 폰 언어, 등록이 끝날 때 영어가 잠깐 나오지 않는지, 앱을 연 채 언어 바꾸기
- `dev.zigmini.app.FirstLanguageGuardTest` (3개)

`FirstLanguageTest`는 옛 코드에서도 컴파일되게 썼습니다. 옛 코드에서는 한국어 폰, 오류 문구, 등록의 끝, 언어 바꾸기의 4개가 실패해야 합니다. 나머지 3개는 옛 코드에서도 통과해야 합니다. `FirstLanguageGuardTest`와 `FirstLanguageMutationTest`는 새 함수를 쓰므로 옛 코드에 복사하지 않습니다.

돌릴 Gradle 시험:

```
:app:testDebugUnitTest --rerun
  --tests dev.zigmini.app.FirstLanguageTest
  --tests dev.zigmini.app.FirstLanguageGuardTest
  --tests dev.zigmini.app.EnrollApprovalTest
  --tests dev.zigmini.app.EnrollAgainButtonTest
  --tests dev.zigmini.app.ErrorNoticeTest
  --tests dev.zigmini.app.ErrorNoticeGuardTest
  --tests dev.zigmini.app.MainActivityTest
  --tests dev.zigmini.app.UprightTest
  --tests dev.zigmini.app.MoreFirstScreenTest
  --tests dev.zigmini.app.InboxNotificationTest
  --tests dev.zigmini.app.AccountsFlowTest
  --tests dev.zigmini.app.GatewayIsolationTest
:core:test --rerun --tests dev.zigmini.core.I18nTest
```

뮤테이션: `./android/build.sh mutation <시드> dev.zigmini.app.FirstLanguageMutationTest`. 변이 후보는 3개뿐이라 매번 모두 돕니다. 기록은 `build/mutation/first-language.txt`입니다.

그림: `FirstScreenCaptureTest.kt`를 앱 시험 폴더에 복사해 `dev.zigmini.app.FirstScreenCaptureTest`를 돌립니다. `build/first-screen/`에 `korean-first`, `english-first`, `japanese-first`, `korean-waiting`, `korean-error-expired`, `korean-error-gateway` 그림이 생깁니다. 새 함수를 쓰지 않으므로 `f7cfe929d`에서도 컴파일되어야 합니다.

## 확인하지 않은 것

- 실제 폰과 가상 폰의 화면. 앱별 언어와 카메라 거부 창도 소스로만 확인했습니다.
- 삼성 등 제조사가 바꾼 설정 앱의 앱별 언어 목록

## 머지할 때의 충돌

두 작업의 커밋하지 않은 파일로 `git merge-file`을 돌려 보았습니다. 그 뒤에 바뀐 내용은 들어 있지 않습니다.

- **gpt-login-legacy-60a70beb:** `AppModel.kt`, `MainActivity.kt`, `I18n.kt` 모두 충돌이 없습니다.
- **easy-setup-47ca2c5d:** `AppModel.kt`의 `gatewayState`에서 한 곳이 충돌합니다. `MainActivity.kt`와 `I18n.kt`는 충돌이 없습니다. 이렇게 풉니다.

```kotlin
            uiLanguage = languageWith(entry?.gatewayId),
            onWindows = settings?.getBoolean(GatewayStore.KEY_WINDOWS, false) ?: false,
```

## CHANGELOG 제안

```
- **The app's first screen is in the language of your phone** (improvement 1036, work b50d8c68): on a Korean phone the app started in English, because it only knew the language of a gateway, and before the enrollment there is none. Now the enrollment, the number to compare, the scanner's prompt and the errors are in Korean on a Korean phone, and in English on every other one. Once the phone is enrolled, the app takes the language of the gateway, as before. Until the gateway has told its language, the app keeps the phone's, so no English shows in between. A phone that is enrolled already keeps its language.
  - Fix: errors such as "Gateway error 500" were always in English. They are in the language of the app now.
```

## 문서

`android/DESIGN.md`와 `docs/manual*.md`에는 이 변경으로 틀리게 된 문장이 없어서 고치지 않았습니다. 매뉴얼의 "기본은 영어입니다"는 게이트웨이의 설정을 말하므로 그대로 맞습니다.

### easy-setup-47ca2c5d에서 틀리게 되는 곳

그 폴더는 고치지 않았습니다. 이 변경이 든 앱이 배포된 뒤의 기준입니다. 그 전의 앱은 계속 영어로 시작합니다.

**`docs/phone-app.md:127`**

- 지금: The first screen is in English on every phone. Once connected, the app uses the language of the web page on your computer.
- 제안: The first screen is in Korean on a Korean phone and in English on every other phone. Once connected, the app uses the language of the web page on your computer.

**`docs/phone-app.ko.md:127`**

- 지금: 첫 화면은 어느 폰에서나 영어입니다. 연결한 뒤에는 앱이 컴퓨터의 웹 화면과 같은 언어를 씁니다.
- 제안: 첫 화면은 한국어 폰에서는 한국어로, 다른 언어의 폰에서는 영어로 나옵니다. 연결한 뒤에는 앱이 컴퓨터의 웹 화면과 같은 언어를 씁니다.

**`docs/phone-app.ko.md:101`** (영어판 101행은 그대로 맞습니다)

- 지금: 앱은 아직 내 컴퓨터를 모릅니다. 앱의 첫 화면은 한국어 폰에서도 영어로 나옵니다. **Enroll this device**는 "이 기기를 등록해야 합니다"라는 뜻이고, **Enroll with a QR code**는 "QR로 등록"이라는 뜻입니다.
- 제안: 앱은 아직 내 컴퓨터를 모릅니다. 그래서 첫 화면에 **이 기기를 등록해야 합니다**라고 나옵니다.

**`docs/phone-app.ko.md:103`** (영어판 103행은 그대로 맞습니다)

- 지금: 그다음 앱에서 **Enroll with a QR code**를 누릅니다.
- 제안: 그다음 앱에서 **QR로 등록**을 누릅니다.

**`docs/phone-app.ko.md:105`** (영어판 105행은 그대로 맞습니다)

- 지금: 영어로 나오는 앱의 첫 화면. 누를 단추인 Enroll with a QR code에 표시가 있습니다.
- 제안: 앱의 첫 화면. 누를 단추인 QR로 등록에 표시가 있습니다.

**`docs/phone-app.ko.md:123`** (영어판 123행은 그대로 맞습니다)

- 지금: 앱의 **Paste the enrollment text**(등록 글 붙여 넣기) 칸에 붙여 넣고 **Enroll**(등록)을 누릅니다. **Gateway address**(게이트웨이 주소) 칸은 비워 두어도 됩니다.
- 제안: 앱의 **등록 글 붙여 넣기** 칸에 붙여 넣고 **등록**을 누릅니다. **게이트웨이 주소** 칸은 비워 두어도 됩니다.

**그림 `docs/images/phone-app-first.ko.svg`:** 다시 그려야 합니다. 화면의 글이 영어이고, 1~2행의 설명도 "영어로 나오는 앱의 첫 화면"입니다. 글은 이렇게 바꿉니다.

| 지금 | 바꿀 글 |
| --- | --- |
| Enroll this device | 이 기기를 등록해야 합니다 |
| New enrollment | 새로 등록 |
| Enroll with a QR code | QR로 등록 |
| 여기를 누릅니다 (QR로 등록) | 여기를 누릅니다 |
| Can't scan the code? On the Mac, press Create … | QR을 찍을 수 없으면 맥의 설정 > 폰과 외부 접속 > … |
| Gateway address | 게이트웨이 주소 |

`phone-app-first.en.svg`는 그대로 맞습니다.

**문서 밖에서 함께 틀리게 되는 곳**

- `web/i18n/install-steps.js:84`: 지금은 `앱에서 "Enroll with a QR code"(QR로 등록)를 누르세요.`입니다. 제안은 `앱에서 "QR로 등록"을 누르세요.`입니다.
- `web/i18n/install-steps.js:151-152`: 한국어 그림의 `connect.window`, `connect.button`이 영어입니다. "이 기기를 등록해야 합니다", "QR로 등록"으로 바꿉니다.
- `web/i18n/install-steps.js:101-102`: 첫 화면이 모든 폰에서 영어라는 주석입니다.
- `web/i18n/setup-guide.js:140`: 지금은 `폰의 앱에서 “Enroll with a QR code”(QR로 등록)를 누르고`입니다. 제안은 `폰의 앱에서 “QR로 등록”을 누르고`입니다.
- `test/unit/install-steps-web.guards.ts:193`: 두 언어가 모두 영어 이름을 쓴다고 보는 주석과 시험입니다. 위의 글과 함께 고쳐야 합니다.
- `docs/patch-notes-next.md:417`, `:6301`: 1036의 상태가 "수정은 미착수"입니다.

웹 화면의 언어와 폰의 언어가 다를 수 있습니다. 한국어 웹 화면을 보는 사람의 폰이 영어면 앱의 첫 화면은 영어입니다. 한국어 안내에 영어 이름을 괄호로 남길지는 그 작업에서 정하면 됩니다.

## 찾은 다른 버그 (고치지 않음)

1. **알림 서비스의 글이 늘 영어입니다 (코드로 확인).** `ReminderNotifier.language`의 기본값은 영어입니다(`app/ReminderNotifier.kt:57`). 주석에는 앱이 게이트웨이 설정으로 정한다고 적혀 있지만, `android/` 어디에도 이 값을 바꾸는 코드가 없습니다. `NotifyConnections.lines()`와 `summary()`도 언어를 넘기지 않습니다(`app/NotifyConnections.kt:122`, `:124`). 그래서 한국어로 쓰는 폰에서도 알림 채널 이름, 연결 유지 알림, 일정 알림의 시각 표현이 영어입니다. 등록 전에는 나오지 않으므로 이번 범위에 넣지 않았습니다.
2. **카메라를 거부하면 맞지 않는 글이 나옵니다 (라이브러리 소스로 확인).** zxing 4.3.0은 권한을 거부했을 때도 카메라 고장 문구를 씁니다. 한국어로는 "기기의 카메라에 오류가 생겼습니다. 기기를 재시작 해야될 수도 있습니다."입니다. 앱은 이 문구를 바꾸지 않습니다(`app/MainActivity.kt:92-98`). 사용자는 권한을 켜야 한다는 것을 알 수 없습니다. `MISSING_CAMERA_PERMISSION_DIALOG_MESSAGE`로 우리 문구를 넘기면 고칠 수 있습니다.
