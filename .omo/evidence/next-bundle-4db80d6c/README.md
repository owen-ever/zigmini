# 다음 버전의 묶음 (작업 4db80d6c)

2026-12-31(KST)에 수정 열한 개를 브랜치 하나로 합치고 확인한 기록입니다. 전체 테스트를 통과한 커밋은 `3af764513`입니다. 그 뒤의 커밋은 문서와 증거만 바꿉니다.

## 합친 것

| 번호 | 무엇 | 커밋 |
|---|---|---|
| 954 | 웹의 도구 실행 줄을 기본 꺼짐으로 | `1901db065` |
| 949 | 엔진 메모리를 5분마다 기록(첫 단계) | `822f0eeba` |
| 955 | 웹 쪽지창의 복사 버튼 | `e5c974f59` |
| 957, 958 | 붙인 그림의 미리보기, "할일" 탭 | `bddf1dbe5` |
| 959 | 앱의 게이트웨이 선택 상자 | `a8c326cd8` |
| 961 | 앱에 남는 "업데이트 중" | `09e10a470` |
| 950, 964 | 저사양에서 쉬는 지그 멈추기, 964의 기록 | `11beb9650` |
| 956 | 드래그 복사를 모든 화면에 | `1f6dd1b8a` |
| 963 | 내 말풍선의 마크다운 | `6b4ddef7a` |
| 966 | 설정의 계정 순서와 구독 사용량의 번호 | `3ac629c04` |
| 908, 910, 911, 967 | 헤비슬롯 버그 | `0d92eb4fd` |

손으로 푼 충돌은 `CHANGELOG.md`, `docs/patch-notes-next.md`, `ui/ChatScreen.kt`, `ui/StatusGateways.kt`, `test/preview/pages-server.ts`입니다. `ui/Picker.kt`는 `DisableSelection`으로 감쌌습니다. 감싸지 않으면 목록을 연 채 글을 길게 누를 때 앱이 `IllegalArgumentException: layouts are not part of the same hierarchy`로 멈춥니다(시험 2개로 확인). `EveryScreenCopyTest.whileAPickerIsOpenOnlyTheWordsOfThePageAreCopied`가 이를 지킵니다.

## 확인한 것

| 무엇 | 커밋 | 결과 |
|---|---|---|
| `bun run test:all` (11:50:41~12:55:24) | `3af764513` | 통과 10,960, 건너뜀 25, 실패 0 |
| 앱 전체 테스트(고친 스크립트), 13:08~13:18 | 앱 소스는 `3af764513`과 같음 | 앱 통과 1,505, 건너뜀 10. 핵심 통과 297, 건너뜀 1. 실패 0 |
| merge-check가 고른 문서 시험 6개 파일 | `dc0f91d7f` | 통과 103, 실패 0 |
| `bun run typecheck` | `49a1e6471` | 종료 코드 0 |
| 버그 970 검사 | `49a1e6471` | 종료 코드 0 |
| 뮤테이션 시험의 기준 줄 | `f2567ab1c` | 5,458개, 빠진 것 0 |
| 드래그 복사(실제 브라우저) | `c782d9193` | 139개 모두 통과 |

## 뮤테이션

각 작업이 통과시킨 것 말고, 합치면서 바뀐 것과 묶음에 맡긴 것만 새 시드로 돌렸습니다. 살아남은 변이는 0개입니다.

| 시험 | 잡은 변이 | 시드 |
|---|---|---|
| heavy-schedule | 32/32 | 1233279854 |
| work-heavy-web | 24/24 | 180573285 |
| agent-collaboration-f3 | 15/15 | 2573868890 |
| agent-collaboration-notice | 5/5, 2/2 | 224933529, 1332321209 |
| chat-overflow-web | 10/10 | 997447786 |
| workchat-web | 20/20 | 1316861384 |
| zig-picture-web | 16/16 | 1780073645 |

## 쪽지의 복사 버튼

복사를 거절당했을 때의 알림을 보는 확인이 넓은 http 화면에서 한 번 실패했습니다. 그때 쪽지의 글은 1,070자에서 0자로 바뀌어 있었고, 글이 없으면 버튼이 꺼집니다. 미리보기 서버가 늘 빈 쪽지를 돌려주기 때문입니다. 합치기 전의 `e5c974f59`에서도 같은 자리에서 실패했고, `3af764513`은 같은 실행에서 모두 통과했습니다. 버튼과 알림은 바르게 동작합니다.

## 앱 전체 테스트가 멈춘 원인(버그 941)

원인은 노트의 941번에 있습니다. 여기에는 잰 값만 둡니다.

| 실행(빈 빌드 폴더) | 결과 | 컨테이너의 최고값 |
|---|---|---|
| `EveryScreenCopyTest` 하나 | 9개 통과 | 3,068MiB |
| `:app:testDebugUnitTest` 전체 | 통과 | 3,429MiB |
| 멈췄던 명령 그대로(`:core:test :app:testDebugUnitTest :app:assembleDebug`) | 멈췄던 시험이 도는 중에 `oom_kill` 1 | 3,446MiB |

- 컨테이너의 한도는 3,584MiB이고 닿은 횟수는 세 실행 모두 0입니다. 가상 머신이 쓸 수 있는 전체는 3,919MiB입니다.
- `app-hang-memory.txt`: 세 번째 실행의 메모리를 5초마다 잰 기록입니다. `app-hang-probe.sh`와 `app-hang-probe.gradle`이 이 기록을 만듭니다.

## 앱 소스의 비교

앱 전체 테스트는 고친 `android/build.sh`가 있는 브랜치 `fix/app-test-memory-941-4db80d6c`의 worktree에서, 빈 빌드 폴더로 돌렸습니다. 고침은 이 묶음에 넣지 않았습니다. 테스트가 끝난 뒤 비교한 결과입니다.

```
$ git diff --name-only 3af764513 -- android
android/build.sh
```

앱과 핵심의 소스와 시험은 `3af764513`과 같습니다. 돌린 Gradle 작업도 `./android/build.sh test`의 것(`:core:test :app:testDebugUnitTest :app:assembleDebug`)과 같습니다. 컨테이너의 최고값은 3,182MiB이고 `oom_kill`은 0입니다(`app-final-memory.txt`).

## 버그 941의 고침

브랜치 `fix/app-test-memory-941-4db80d6c`에 있습니다. 이 묶음에는 넣지 않았습니다.

- 새 시험 두 개는 고치기 전의 `android/build.sh`에서 실패하고(`Gradle runs of test: expected 2, got 1`, `exit code: expected 3, got 0`), 고친 것에서 통과합니다.
- 빌드 스크립트에 닿는 시험 7개 파일: 통과 275, 실패 0.
- 고친 스크립트로 빈 빌드 폴더에서 돌린 앱 전체 테스트는 통과했습니다(위의 "앱 소스의 비교").

| 뮤테이션 시험 | 잡은 변이 | 시드 |
|---|---|---|
| android-docker-preflight(고친 줄을 포함한 후보 모두) | 17/17 | 1913076628 |
| android-docker-preflight | 10/10 | 1323188685 |
| android-build-lock-cleanup | 6/6 | 1300131647 |
| android-build-lock | 10/10 | 1086183705 |
| android-mutation-evidence | 10/10 | 1701144974 |
| android-release-signing | 10/10 | 1427242768 |
| agent-android | 12/12 | 991635976 |

`agent-android`는 처음에 실패했습니다(시드 281740689, 종료 코드 143). 이 시험의 240초에는 앱 빌드의 잠금을 기다리는 시간도 들어갑니다. 같은 때에 이 작업의 앱 전체 테스트가 잠금을 쥐고 있었습니다. 잠금이 빈 때에 다시 돌리자 40초에 통과했습니다.
