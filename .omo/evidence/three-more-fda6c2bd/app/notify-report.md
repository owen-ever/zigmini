# 1063 앱 알림의 글이 화면의 언어를 따르게 하기

기준 커밋은 `beb9e9923`입니다. 시험은 `run-app.sh`로 돌렸습니다(결과: `app-runs.txt`). 아래 "시험"의 표에서 실패해야 할 6개가 옛 코드에서 모두 실패했고, 고친 코드에서는 8개가 모두 통과했습니다. 알림의 글을 고치기 전과 뒤로 나란히 적은 것은 `notify-texts.txt`입니다.

경로를 줄여 씁니다. `app/`은 `android/app/src/main/kotlin/dev/zigmini/app/`, `core/`는 `android/core/src/main/kotlin/dev/zigmini/core/`입니다.

## 원인 (확인됨, 코드)

줄 번호는 고치기 전 `beb9e9923`의 번호입니다.

1. `app/ReminderNotifier.kt:57`의 `language`는 기본값이 영어입니다. 주석은 앱이 이 값을 정한다고 적었지만, 정하는 코드가 없습니다. 만드는 곳은 `app/ConnectionService.kt:42`와 `app/AppModel.kt:944` 두 곳이고, 둘 다 언어를 넣지 않습니다.
2. `app/NotifyConnections.kt:122`와 `:124`는 core의 `connectionLine`과 `connectionSummary`에 언어를 넘기지 않습니다. 두 함수의 기본값도 영어였습니다(`core/NotifyRouting.kt:56`, `:68`).
3. 언어가 바뀌어도 서비스에 알리는 코드가 없었습니다(`app/AppModel.kt`의 `applyUiLanguage`).

## 바꾼 것

줄 번호는 고친 뒤의 번호입니다.

| 파일 | 내용 |
| --- | --- |
| `app/GatewayStore.kt:54`, `:60` | `AppModel`에 있던 언어 규칙을 `languageWith`로 옮겼습니다. `language()`는 지금 쓰는 게이트웨이로 같은 규칙을 부릅니다. 규칙은 이 한 곳에만 있습니다. |
| `app/AppModel.kt:740` | `languageWith`는 이제 `GatewayStore`의 함수를 부릅니다. |
| `app/AppModel.kt:2839` | 화면의 언어가 정말 바뀌었고 자격 증명이 있을 때만 `ConnectionService.start`를 부릅니다. |
| `app/ReminderNotifier.kt:67` | 언어를 들고 있지 않고, 글을 만들 때마다 읽습니다. |
| `app/ReminderNotifier.kt:83` | 새 함수 `nameChannels`가 이미 있는 채널의 이름만 바꿉니다. |
| `app/ConnectionService.kt:77` | 폰의 언어가 바뀌면 연결 알림을 다시 씁니다. |
| `app/ConnectionService.kt:82`, `:98` | 마지막으로 보인 글과 비교할 때 언어도 봅니다. |
| `app/NotifyConnections.kt:123`, `:125` | 언어를 받아 core에 넘깁니다. |
| `core/NotifyRouting.kt:56`, `:68` | 영어 기본값을 없앴습니다. 이제 언어를 빠뜨리면 컴파일되지 않습니다. |

**언어가 바뀌는 길:**

- **앱이나 컴퓨터에서 언어를 고를 때:** `applyUiLanguage`가 서비스를 부릅니다.
- **다른 게이트웨이로 바꿀 때:** `activate`가 목록을 저장한 뒤 서비스를 부릅니다(`app/AppModel.kt:1005`). 이 호출은 전부터 있었습니다.
- **저장된 언어가 없고 폰의 언어가 바뀔 때:** `onConfigurationChanged`가 처리합니다. 저장된 언어가 있으면 아무것도 바뀌지 않습니다.

## 앱이 만드는 알림과 글 전부

알림을 만드는 파일은 `app/ConnectionService.kt`와 `app/ReminderNotifier.kt`뿐입니다. 알림에 단추(`addAction`), `setTicker`, `setSubText`는 없습니다. "화면의 언어"는 지금 쓰는 게이트웨이에 저장된 언어이고, 없으면 폰의 언어입니다.

| 알림 | 글 | 위치 | 언어가 오는 곳 |
| --- | --- | --- | --- |
| 채널 | 연결 유지, 일정 알림, 확인 요청 | `app/ReminderNotifier.kt:83`, `:112` | 화면의 언어 |
| 채널 묶음 | 게이트웨이의 이름 | `app/ReminderNotifier.kt:102` | 게이트웨이가 준 그대로 |
| 연결 알림 | 제목 ("지그 연결 유지 중") | `app/ReminderNotifier.kt:233` | 화면의 언어. 이름은 게이트웨이가 준 그대로입니다. |
| 연결 알림 | 요약 (몇 곳 연결됨) | `app/NotifyConnections.kt:125` | 화면의 언어 |
| 연결 알림 | 게이트웨이마다 한 줄 | `app/NotifyConnections.kt:123` | 상태는 화면의 언어, 이름은 그대로 |
| 일정 알림 | 제목 | `app/ReminderNotifier.kt:189` | 게이트웨이의 이름 그대로 |
| 일정 알림 | 일정 이름과 메모 | `app/ReminderNotifier.kt:190-191` | 게이트웨이가 준 그대로 |
| 일정 알림 | 오늘, 날짜, 종일, 몇 분 전 | `app/ReminderNotifier.kt:262` | 화면의 언어 |
| 질문 알림 | 제목과 글 | `app/ReminderNotifier.kt:205-207` | 게이트웨이가 준 그대로 |
| 답장 알림 | 제목과 글 | `app/ReminderNotifier.kt:165-167` | 게이트웨이가 준 그대로 |

이미 떠 있는 일정 알림은 다시 쓰지 않습니다. 받은 때의 언어로 남습니다. 새로 오는 알림부터 새 언어입니다.

## 폰에서 사용자가 바꾼 설정

그대로 남습니다.

- 앱은 시스템이 돌려준 채널에서 이름만 바꿔 돌려줍니다. 이름이 같으면 부르지 않습니다.
- Android 소스(`PreferencesHelper.createNotificationChannel`)에서 확인했습니다. 이미 있는 채널은 이름과 설명을 새로 받습니다. 중요도는 더 낮은 값이 오고 사용자가 손대지 않았을 때만 내려갑니다. 앱은 지금 값을 그대로 돌려주므로 바뀌지 않습니다. 이 분기에는 소리와 진동을 덮어쓰는 줄이 없습니다. 본 것은 공개 저장소의 `master`이고, 제조사가 바꾼 시스템은 보지 않았습니다.
- 채널 ID는 바꾸지 않습니다.
- 지운 채널은 시스템의 목록에 나오지 않아서 이름 바꾸기로 되살아나지 않습니다. 다만 연결 채널이 없으면 서비스가 시작할 때 다시 만듭니다. 그 채널의 게이트웨이에서 새 알림이 오면 일정·질문 채널도 다시 만듭니다. 둘 다 전부터 그랬습니다.
- 영어 이름으로 설치된 앱은 업데이트 뒤 서비스가 처음 시작할 때 맞는 이름을 받습니다.

연결 알림은 같은 번호로 다시 쓰고 `setOnlyAlertOnce`가 켜져 있어서 다시 울리지 않습니다.

## 시험

새 시험은 11개이고, 그중 3개(27%)가 뮤테이션 감시입니다. 뮤테이션 실행용 시험 1개는 따로 있습니다.

`dev.zigmini.app.NotificationLanguageTest` 8개는 `beb9e9923`에서도 컴파일되게 썼습니다. 진짜 `ConnectionService`를 이 컴퓨터 안의 소켓 게이트웨이에 연결합니다. 서비스는 Android Keystore의 키만 쓰므로, 시험용 Keystore를 잠시 등록합니다.

| 시험 | `beb9e9923`에서 |
| --- | --- |
| `aKoreanGatewayGivesEveryTextOfTheAppInKorean` | 실패해야 함 |
| `channelsWithEnglishNamesGetKoreanOnesAndKeepEverythingElse` | 실패해야 함 |
| `aDeletedChannelStaysAwayWhenTheOthersGetTheirNames` | 실패해야 함 (남은 채널의 이름이 영어) |
| `theRunningServiceFollowsTheLanguageThatIsPickedInTheAppOrOnTheComputer` | 실패해야 함 |
| `anotherGatewayInUseBringsItsLanguageToTheNotificationsOfAll` | 실패해야 함 |
| `withoutASavedLanguageTheNotificationsFollowThePhones` | 실패해야 함 |
| `anEnglishGatewayStaysEnglishOnAKoreanPhone` | 통과해야 함 |
| `aLanguageWithoutAnEnrolledGatewayStartsNoService` | 통과해야 함 |

`NotificationLanguageGuardTest`(3개)와 `NotificationLanguageMutationTest`는 새 함수 `channelNameKey`를 씁니다. 옛 코드에는 복사하지 않습니다.

기존 시험은 기본값이 없어진 곳에 `UiLanguage.EN`을 적었을 뿐입니다(`NotifyConnectionsTest` 2곳, `StringsCoverageTest` 2곳). 기대값은 그대로입니다.

`NotificationCaptureTest`는 `NotificationLanguageTest`의 도우미를 쓰므로 두 파일을 함께 복사해야 합니다.

뮤테이션은 `NotificationLanguageMutationTest`와, 바뀐 `core/NotifyRouting.kt`를 감시하는 기존 `NotifyRoutingMutationTest`입니다. `mutate-app.sh`가 함께 돌립니다(결과: `../mutation/`).

제외한 변이는 하나입니다. `channelNameKey@ICONST_2#0:2to3`은 `substringBefore`의 기본 인자 표시를 2에서 3으로 바꿉니다. 더해지는 비트는 기본값이 없는 인자의 것이라 아무도 읽지 않습니다.

그림과 글은 앱 모듈의 `build/notify/`에 생깁니다. 알림 틀을 그리지 못하면 `texts.txt`에 이유가 한 줄로 남고 시험은 실패하지 않습니다.

## 확인하지 않은 것

- 실제 폰과 가상 폰. 알림 창, 설정의 채널 이름, 다시 울리지 않는지를 눈으로 보지 않았습니다.
- 앱이 뒤에 있을 때 언어가 바뀌는 경우. Android가 서비스 호출을 거절할 수 있습니다. 그때는 기록만 남고, 연결 상태가 다음에 바뀌거나 서비스가 다시 불릴 때 새 언어가 됩니다.
- 언어를 바꾸면 서비스가 목록을 다시 맞추므로, 등록을 거절했던 게이트웨이에도 한 번 더 연결해 봅니다. 게이트웨이를 바꿀 때와 같은 동작입니다.

## 머지할 때의 충돌

임시 사본에 `git merge-file`을 돌렸습니다. 두 작업 폴더의 `android`에는 커밋하지 않은 변경이 없었습니다.

- **fix/gpt-login-legacy-60a70beb (`7ebfb0f48`):** 충돌이 없습니다.
- **feat/easy-setup-47ca2c5d (`98aed7b09`):** `app/AppModel.kt`의 `gatewayState` 한 곳이 충돌합니다. 이 변경이 없어도 `beb9e9923`과 나는 충돌이고, 이 변경으로 늘어난 충돌은 없습니다. 이렇게 풉니다.

```kotlin
            uiLanguage = languageWith(entry?.gatewayId),
            onWindows = settings?.getBoolean(GatewayStore.KEY_WINDOWS, false) ?: false,
```

## 찾은 다른 문제 (고치지 않음)

- **연결 알림에 한 단계 전 글이 남을 수 있습니다 (추정, 코드로만 봄).** `ConnectionService.changed()`는 여러 스레드에서 불립니다. 글을 만드는 일과 `shown`에 적는 일이 한 덩어리가 아니라서, 늦은 스레드가 옛 글로 덮을 수 있습니다(`app/ConnectionService.kt:98-113`, 고치기 전에도 같은 구조). 다음 상태 변화 때 바로잡힙니다. 잠금으로 묶으면 `NotifyConnections`의 잠금과 서로 기다릴 수 있어서 이번에 손대지 않았습니다.

## CHANGELOG 제안

```
- Fix: **the app's notifications are in the language of the app** (bug 1063, work fda6c2bd): the names of the notification channels, the notification that the app stays connected and the times in a reminder were always in English, because nothing told them the language. Now they have the language of the app's screens: the one of the gateway in use, or your phone's until a gateway has told its own. They follow when you pick another language, switch to another gateway or change the language of the phone. After the update the channels you already have get their new names, and what you set for them on the phone (sound, vibration, importance, off) stays. What a gateway writes itself, such as a question or a reply, is shown as it arrives.
```

## 문서

`android/DESIGN.md`에는 틀리게 된 문장이 없어서 고치지 않았습니다. `docs/manual.ko.md:1158`은 연결 알림의 글을 한국어로 적고 있습니다. 한국어로 쓰는 폰에서는 이 변경 뒤에 맞는 문장이 됩니다.
