# 버그 880 (앱): 답을 쓰는 중에 연 대화에 답의 앞부분이 없음

기준 커밋은 `7f45a1c98`입니다. 변경은 커밋하지 않고 작업 폴더에 두었습니다. 행 번호는 고친 뒤의 파일 기준입니다.

## 결과

통과입니다. 답을 쓰는 중에 연 대화와 다시 연결한 대화가 답을 처음부터 보여 줍니다. 새 시험은 고치기 전에 11개가 실패했고, 고친 뒤에 모두 통과했습니다.

## 원인 (확인됨: 코드와 재현)

- 게이트웨이는 글 조각(`message.delta`)을 저장하지 않습니다. 새 화면이 받는 `history` 답에는 저장한 이벤트만 있습니다.
- 앱은 처음 받은 조각으로 답의 행을 만듭니다(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:184`). 그래서 화면을 열기 전의 글이 없습니다.
- 최신 페이지(`latest`)는 대화를 저장한 이벤트만으로 다시 만듭니다(`Chat.kt:130`, `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:1617`). 페이지보다 먼저 온 조각의 행도 이때 사라졌습니다.
- 다시 연결한 뒤의 페이지(`after`)는 놓친 저장 이벤트만 더합니다(`AppModel.kt:1609`). 끊긴 동안의 조각은 빠진 채로 남았습니다.

## 바꾼 것과 이유

| 파일 | 바꾼 것 | 이유 |
|---|---|---|
| `android/core/.../Protocol.kt:165-174` | `LiveAnswer`와 `HistoryPage.live`를 넣고 `data.live`를 읽습니다 | 정해진 통신 계약입니다. 필드가 없으면 `null`입니다 |
| `android/core/.../Chat.kt:156` | `ChatState.writing(live, before)` 함수 하나를 더했습니다 | 쓰는 중인 행을 만들거나 통째로 바꿉니다. 이어 붙이지 않습니다. 행은 맨 끝에 두고, 이미 보던 행은 시작 시각을 지킵니다 |
| `android/app/.../AppModel.kt:1609, 1617` | `after`와 `latest`가 페이지의 이벤트 다음에 이 함수를 부릅니다 | 상태를 한 번만 바꿉니다. 중간 화면이 보이지 않습니다 |

- `before` 페이지는 바꾸지 않았습니다. 계약에서 `live`가 오지 않습니다.
- 모아 둔 조각은 다른 프레임보다 먼저 적용됩니다(`AppModel.kt:1371`). 그래서 페이지 앞뒤의 조각이 두 번 붙거나 빠지지 않습니다.
- 보고 음성용 요청(`AppModel.kt:1579`)도 `after` 페이지로 같은 길을 지납니다. 같은 글로 바꾸므로 달라지는 것이 없습니다.
- 앱에는 대화를 바꾸는 기능이 없습니다. `chat.conv`는 시작할 때 정해집니다. 그래서 "바꿨다가 돌아오기"는 대화를 비우는 게이트웨이 전환으로 시험했고, 등록 에이전트의 대화는 `conv`를 정해 시험했습니다.

## 작업과의 대화 (`work.chat.*`)

같은 결함이 없어 고치지 않았습니다(코드로 확인).

- `android/core/.../WorkChat.kt:241-252`의 `paged()`가 `live`를 읽어 글을 통째로 바꿉니다.
- `WorkChat.kt:220`의 `writing()`이 시작 시각을 지킵니다. 이어지는 조각은 `WorkChat.kt:192`에서 붙습니다.

## 재현

| 경우 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 답을 쓰는 중에 새 화면을 엶 | " 뒷부분"만 보임 | "앞부분 뒷부분" |
| 페이지 전후에 조각이 옴 | " 셋"만 남음 | "하나 둘 셋" |
| 끊겼다가 다시 연결함 | "하나 셋" (가운데가 빠짐) | "하나 둘 셋", 시작 시각 유지 |
| 등록 에이전트의 대화 | " 끝"만 보임 | "에이전트의 답 끝" |
| 게이트웨이를 바꿈 | " 둘"만 보임 | "A 하나 둘", 돌아온 뒤에도 전체 |
| `live`가 없는 옛 게이트웨이 | 지금과 같음 | 지금과 같음 |

## 실행

두 번 모두 같은 명령입니다. `app-test`는 앱 시험만 돌리고 필터를 하나만 받습니다. 그래서 `android/build.sh`의 임시 사본(저장소 밖, 삭제함)에서 그 한 줄만 바꿔 core 시험을 함께 돌렸습니다. 헤비슬롯, 잠금, 컨테이너 설정은 그대로입니다.

```
env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android --clean-env -- bash <임시 사본> app-test
gradle --continue :core:test --rerun --tests 'dev.zigmini.core.ChatStateTest' :app:testDebugUnitTest --rerun
  --tests 'dev.zigmini.app.LiveAnswer*' 와 GatewayIsolationTest, StreamingLagTest, ChatOrderGuardTest, AgentConversationGuardTest, AppModelTest
```

| 실행 | 시험 | 실패 | 종료 코드 | 기록 |
|---|---|---|---|---|
| 고치기 전 | 89 | 11 | 1 | `bug-880-app-red.txt` |
| 고친 뒤 | 89 | 0 | 0 | `bug-880-app-green.txt` |

- 고치기 전 실행에서는 새 이름이 없으면 컴파일이 안 됩니다. 그래서 지금과 똑같이 동작하는 빈 함수를 잠시 두었습니다. `live`는 늘 `null`이었습니다.
- 첫 번째 대기 명령은 자리를 얻기 전에 SIGTERM으로 끝났습니다. Gradle은 시작하지 않았습니다. 명령을 띄운 셀이 정리되며 끝난 것으로 추정합니다. 그래서 백그라운드 세션으로 한 번 더 세웠습니다.

## 그림

폴더: `~/Documents/zigmini-output/recorded-bugs-11429b50/app/`. 모두 직접 열어 보았습니다.

| 그림 | 보이는 것 |
|---|---|
| `before.png` (고치기 전) | 답이 "셋째, 비가 오는 날에는…"으로 시작합니다. 제목, 첫째, 둘째가 없습니다. 쓰는 중 표시와 중지 단추가 있습니다 |
| `after.png` (고친 뒤) | 같은 순간입니다. 제목, 첫째, 둘째, 쓰고 있는 셋째가 모두 있습니다. 쓰는 중 표시와 중지 단추가 있습니다 |
| `after-finished.png` (고친 뒤) | 답이 끝났습니다. 같은 행에 마지막 문단까지 한 번씩만 있습니다. 쓰는 중 표시와 중지 단추가 없습니다 |

## 새 시험

새 시험은 13개이고 그중 4개(31%)가 뮤테이션 감시 시험입니다.

| 파일 | 수 | 뮤테이션 감시 |
|---|---|---|
| `ChatStateTest` (core) | 2 | 아니요 |
| `LiveAnswerTest` | 5 | 아니요 |
| `GatewayIsolationTest` | 1 | 아니요 |
| `LiveAnswerScreenTest` (그림) | 1 | 아니요 |
| `LiveAnswerGuardTest` | 4 | 예 |

- `LiveAnswerMutationTest`가 `ChatState.writing`과 `historyPage`의 변이를 만듭니다. 지시대로 돌리지 않았습니다.
- 동등 변이로 뺀 자리는 세 곳입니다. 모두 Kotlin 기본 인자의 빈 자리 값과 마스크입니다. 컴파일한 바이트코드를 읽어 번호를 정했고, 이유는 `LiveAnswerGuardTest.kt`에 있습니다.
- `AppModel.kt`의 두 줄은 변이 도구가 다루지 않습니다. 이 줄은 `LiveAnswerTest`, `GatewayIsolationTest`, `LiveAnswerScreenTest`가 지킵니다.
- 기대값을 바꾼 옛 시험은 없습니다.

## 함께 돌릴 시험

- 앱 전체: `./android/build.sh test`
- 변이: `./android/build.sh mutation <시드> dev.zigmini.app.LiveAnswerMutationTest`. `Chat.kt`를 감시하는 `AgentConversationMutationTest`, `ChatOrderMutationTest`, `AgentWarningNoticeMutationTest`와 `Protocol.kt`를 감시하는 `PairingStatusMutationTest`, `VoiceAvailabilityMutationTest`, `AgentToolPermissionMutationTest`도 대상입니다.
- `test/mutation/agent-android.test.ts`: `Chat.kt`의 `ChatState.apply` 위치를 읽습니다. `apply`는 바꾸지 않았습니다.
- `history` 답을 쓰는 게이트웨이 시험(게이트웨이 쪽 변경의 영향): `test/unit/outbox-web.guards.ts`, `test/unit/text-receipts-gateway.test.ts`, `test/runtime/compaction-gateway.test.ts`, `test/engine-source/provider-port.guards.ts`, `test/contract/`의 `update-restart-continuity`, `turn-stats`, `diagrams`, `work-notice`, `decision-routing`, `scheduled-runs`, `notification-server`, `question-notifications`, `message-references`, `agent-session`
- `history` 답을 쓰는 보조 파일: `test/fixtures/inbox-ui-server.ts`, `test/fixtures/agent-ux-qa.ts`, `test/fixtures/attachments/`의 `web/server.ts`, `runtime/world.ts`, `android/submission-echo-ws.test.ts`, `test/preview/pages-server.ts`

## 틀리게 된 문서

`docs/patch-notes-next.md`의 880 항목(3416행 무렵)은 상태가 "수정은 미착수"입니다. 머지할 때 바꿔야 합니다. 그 밖에는 찾지 못했습니다.

## 확인하지 않은 것

- 실제 게이트웨이와 실제 폰으로는 확인하지 않았습니다. 시험의 프레임은 정해진 계약대로 만든 것입니다.
- 변이 시험, 앱 전체 시험, APK 빌드는 돌리지 않았습니다.

## 머지할 때 주의

- 게이트웨이의 `live`가 함께 있어야 사용자에게 효과가 있습니다. 앱만 먼저 나가면 지금과 같습니다.
- `Chat.kt`의 `writing`을 고치면 `LiveAnswerGuardTest.kt`의 제외 번호를 다시 확인해야 합니다.

## 새로 찾은 문제 (고치지 않음)

긴 차례의 중간에 화면을 열면 중지 단추가 없을 수 있습니다. 추정이며 코드만 읽었습니다. 앱은 "답하는 중"을 페이지에 있는 `turn.started`로만 압니다(`Chat.kt:130`, 단추는 `ui/Composer.kt:482`). 최신 페이지는 100개입니다(`AppModel.kt:4011`). 차례가 시작된 뒤 저장 이벤트가 100개를 넘으면 `turn.started`가 페이지 밖에 있습니다.
