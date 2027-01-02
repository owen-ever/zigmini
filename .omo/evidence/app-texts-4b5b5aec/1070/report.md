# 버그 1070 (앱의 연결 유지 알림에 바로 전 상태가 남음) 보고

- 작업트리: `~/Developer/zigmini-gateway-wt/app-texts-notify-4b5b5aec`, 브랜치 `fix/app-texts-notify-4b5b5aec`, 기준 `9c8e54a16`
- 상태: 재현하고 고쳤습니다. 이 보고서는 하위 작업이 자기 작업트리에서 쓴 것입니다. 작업 4b5b5aec가 결과를 확인하고 `fix/app-texts-4b5b5aec`에 합쳤습니다. 합친 시험에는 동등 변이의 제외 항목이 들어 있어 뮤테이션이 통과합니다(시드 4092747639, `../mutation/`).

## 1. 재현: 됨 (확인됨, 실제 코드)

진짜 `ConnectionService`와 `NotifyConnections`에 게이트웨이 2곳(Home, Office)을 등록했습니다. 두 곳의 서버는 연결만 받고 답하지 않습니다. 그래서 상태는 시험이 진짜 소켓 리스너로 알릴 때만 바뀝니다. 고정 대기는 없습니다.

1. 시험 스레드가 서비스의 잠금을 쥡니다.
2. 다른 스레드가 Home의 연결을 알립니다. 이 스레드는 "2곳 중 1곳" 글을 만들고 잠금 앞에서 멈춥니다(`BLOCKED`이고 맨 위 프레임이 서비스인 것을 확인).
3. 시험 스레드가 Office의 연결을 알립니다. "2곳 중 2곳" 글이 먼저 적힙니다.
4. 잠금을 풀면 멈췄던 스레드가 옛 글을 덮어씁니다.

`red.txt`의 실패(4개 중 2개 실패):

- `theNewestTextsStayWhenAnOlderReportIsHeldUp`: expected `[2 of 2 gateways connected, Home · connected, Office · connected]` but was `[1 of 2 gateways connected, Home · connected, Office · connecting]`
- `nothingIsPostedAfterTheServiceEnded`: expected null, but was `Notification(channel=connection_v3 ...)`

두 번째는 새로 확인한 증상입니다. 같은 틈 때문에, 멈췄던 스레드가 서비스가 끝난 뒤에 알림을 다시 올립니다.

## 2. 고친 것과 이유

`ConnectionService.kt`만 고쳤습니다(18줄 추가, 4줄 삭제).

- `changed()`는 메인 스레드에 할 일만 넘깁니다. 새 `writeTexts()`가 메인 스레드에서 글을 만들고 바로 적습니다. 만든 순서와 적는 순서가 달라질 수 없습니다.
- `onStartCommand`는 전처럼 `startForeground`를 바로 부르고, `shown = null`로 둡니다. 그래서 다음 변화는 늘 다시 적힙니다.
- `onDestroy`는 남은 할 일을 지웁니다. 늦게 온 할 일은 `keepsRunning()`이 false라서 적지 않습니다.
- 잠금 하나로 묶지 않았습니다. `NotifyConnections`의 잠금과 서로 기다릴 수 있습니다.
- 알림 번호, 소리, 진동, 중요도, 언어 처리(버그 1063: 알림의 언어가 화면과 다름)는 그대로입니다.

달라진 점: 첫 시작의 알림은 연결을 만들기 전의 글("0곳 중 0곳")로 올라가고, 메인 스레드의 다음 차례에 지금 글로 바뀝니다. 전에는 같은 호출 안에서 바뀌었습니다.

## 3. 확인한 경우

새 시험 `ConnectionNotificationOrderTest.kt`: 일반 4개, 뮤테이션 감시 1개(5개 중 1개, 20%).

- 옛 글을 든 스레드가 늦어도 마지막 글이 남음
- 끝나기 전에 출발한 알림과 끝난 뒤에 온 알림 모두 다시 올리지 않음
- 시작이 메인 스레드의 다른 일보다 먼저 알림을 올림
- X가 보임, 시작이 Y를 적음, 다시 X가 됨: X를 적음. 같은 글은 두 번 적지 않음

`green.txt`: `dev.zigmini.app.*Notif*` 92개 통과, 실패 0, `BUILD SUCCESSFUL`. 기존 시험은 고치지 않았습니다.

## 4. 뮤테이션

`app-test`는 `*MutationTest`를 빼고 돌립니다(`android/app/build.gradle.kts`, 뮤테이션은 로컬 전용). 그래서 `build.sh mutation`을 따로 한 번 돌렸습니다.

| 실행 | 시드 | 후보 | 잡음 | 살아남음 |
|---|---|---|---|---|
| 이 작업트리(`green.txt`) | 1206160203 | 12 | 11 | 1 |
| 상위 작업의 첫 실행 | 777501157 | 전달받지 못함 | 전달받지 못함 | 1 |
| 상위 작업의 마지막 실행 | 4092747639 | 11 | 11 | 0 |

- 살아남은 변이는 `writeTexts@BIPUSH#0:6to7` 하나이고, 상위 작업의 첫 실행과 같습니다.
- 상위 작업은 이것을 동등 변이로 판정했습니다. 이 값은 `GatewayStore` 생성자의 기본 인자 표시이고, 생성자는 2와 4 비트만 읽습니다. 7은 1 비트만 더합니다.
- 제외 항목은 상위 작업의 시험 사본에만 있습니다. 지시에 따라 이 작업트리의 사본은 고치지 않았으므로, **이 사본의 뮤테이션 시험은 지금 실패합니다**(`MUTATION_EXIT=1`). 합칠 때 상위 작업의 사본을 써야 합니다.
- 상위 작업의 두 실행은 전달받은 수치입니다. 그 기록을 직접 보지 않았습니다.
- `shown = null`과 `shown = next`를 지운 변이는 둘 다 잡혔습니다.

## 5. 확인하지 못한 것과 알아 둘 것

- 실제 폰과 에뮬레이터에서는 확인하지 않았습니다(금지 범위).
- `removeCallbacks`만 지운 경우를 잡는 시험은 없습니다. `keepsRunning()` 확인만으로도 늦은 글이 막혀서 결과가 같습니다.
- `red.txt` 뒤에 `aStartPutsTheNotificationUpItself`의 기대값을 한 번 고쳤습니다. 첫 시작의 글에 게이트웨이 줄이 이미 있다고 본 시험의 실수였습니다. 실패한 두 시험은 그 뒤로 바꾸지 않았습니다.
- 그 밖의 시험 실수 두 가지(컴파일 오류, Robolectric의 시작 함수가 메인 스레드의 일을 먼저 돌린 것)도 고치고 다시 돌렸습니다.
- 추정: 시드를 주지 않으면 Robolectric의 시계 때문에 같은 시드가 나올 수 있습니다. 후보 12개를 모두 돌리므로 순서만 영향을 받습니다.
- 전체 Android 시험(`build.sh test`)은 돌리지 않았습니다.
