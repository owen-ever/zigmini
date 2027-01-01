# 안드로이드 앱: 메인 대화의 추론 수준 선택 (작업 47ca2c5d)

상태: 코드와 시험 작성 끝. 합친 트리에서 새 일반 시험 18개 중 17개가 통과했고, 고친 1개와 뮤테이션 시험은 다시 돌려야 합니다. 시험은 main의 지시로 작업 책임자가 합친 트리에서 한 번에 돌립니다.
작업 폴더: `~/Developer/zigmini-gateway-wt/easy-setup-app-47ca2c5d` (origin/dev 8de3a14ff 기준, 커밋하지 않음). 변경은 책임자의 합친 트리에 들어갔습니다.

## 사용자에게 달라지는 점

- 메인 대화 머리의 모델 바로 옆에서 추론 수준을 고릅니다. 수준 이름은 웹과 같습니다.
- 에이전트 대화, 고를 수준이 둘보다 적을 때, 수준 목록을 보내지 않는 옛 게이트웨이에서는 보이지 않습니다.
- 읽는 중, 저장 중, 연결이 끊긴 동안에는 모델과 추론 수준을 모두 고를 수 없습니다.
- 바꾸지 못하면 다시 시도해 달라고 알리고 지금 수준을 다시 읽습니다.
- 새 모델이 옛 수준을 쓸 수 없으면 바뀐 수준을 한 번 알립니다. 선택기가 숨어도 알립니다.
- 좁은 화면(글자 크기 1배에서 480dp 이하)에서 추론 수준이 보이면 새 세션은 아이콘만, 정상 연결은 점만 남습니다. 웹과 같습니다. 화면 읽기 프로그램은 글자를 그대로 읽습니다.

문구는 합친 트리의 것이 최종입니다. 이 작업 폴더에는 옛 한국어 용어("사고 수준")와 모델 변경 뒤의 옛 알림 문장이 남아 있습니다. 뮤테이션 시험은 둘 다 고정하지 않습니다.

## 함께 바뀐 기존 동작

- 모델 선택기도 연결이 끊겼거나 읽는 중이면 눌리지 않습니다(계약의 Interaction).
- 다시 연결하면 모델 정보를 다시 읽습니다. 전에는 끊긴 동안 놓친 `model.changed`가 반영되지 않았습니다.
- 요청보다 새로운 이벤트가 먼저 오면 늦게 온 응답은 버립니다. 모델 변경 응답도 같습니다.

## 바뀐 파일

- 요청과 데이터: `android/core/.../Gateway.kt`, `Protocol.kt`
- 문구: `android/core/.../strings/AppStrings.kt`, `ScreensStrings.kt`
- 규칙(새 파일): `android/app/.../ThinkingLevel.kt`
- 상태와 호출: `android/app/.../AppModel.kt`, `MainActivity.kt`
- 화면: `android/app/.../ui/ChatScreen.kt`, `ui/Picker.kt`, `ui/Frame.kt`
- 디버그 전용 머리 화면: `android/app/src/debug/.../HeaderFixtureActivity.kt`
- 새 시험: `ThinkingLevelApiTest.kt`(3), `ThinkingLevelGuardTest.kt`(5), `ThinkingLevelScreenTest.kt`(8), `ThinkingLevelMutationTest.kt`(5)
- 늘린 시험: `HeaderLayoutTest.kt`(+2)

새 시험은 23개이고 그중 5개(22%)가 뮤테이션 감시입니다.

## 명령과 결과

| 명령 | 결과 |
| --- | --- |
| `bun run heavy android --clean-env -- ./android/build.sh app-test 'dev.zigmini.app.ThinkingLevel*'` | 결과 없음. 앱을 컴파일하던 중 책임자가 취소했습니다(종료 코드 143, 실패 아님). 컴파일은 아래 뮤테이션 실행이 확인했습니다. |
| 기능을 끈 사본 `$TMPDIR/zgw-thinking-red-rut5yyc8`의 `build.sh app-test 'dev.zigmini.app.ThinkingLevel*'` | **기대한 대로 실패.** 책임자가 한 번에 돌린 실행에서 새 시험 18개가 모두 실패했고 통과한 것은 없습니다. 시험별 이유는 `red.txt`에 있습니다. 화면 시험 대부분은 선택기가 없어서 실패하므로, 늦게 온 응답을 버리는 동작이나 다시 연결할 때 읽는 동작만 따로 끈 확인은 아닙니다. |
| `bun run heavy mutation --clean-env -- ./android/build.sh mutation '' 'dev.zigmini.app.ThinkingLevelMutationTest'` | **종료 코드 1.** 앱 코드와 모든 시험 코드가 컴파일됐습니다. 시험 5개 중 4개 통과, 1개 실패(살아남은 변이 2개). 아래에 설명합니다. |

## 뮤테이션 결과

기록: `.omo/evidence/mutation/android-thinking-level-*-20270101-143346-seed*.txt` (5개). 제외하지 않은 변이는 모두 돌렸습니다.

| 규칙 | 시드 | 돌린 변이 | 살아남음 |
| --- | --- | --- | --- |
| 보일 수준(`offeredThinkingLevels`) | 645286364335 | 13 | 0 |
| 바뀐 수준 알림(`replacedThinkingLevel`) | 645076275126 | 13 | 2 |
| 좁은 머리(`headerIsTight`) | 645693702501 | 12 | 0 |
| 수준의 폭(`headerLevelMaxWidth`) | 646078774918 | 1 | 0 |
| 수준 이름(`thinkingLevelLabel`) | 645346682626 | 2 | 0 |

살아남은 둘은 `replacedThinkingLevel@ARETURN#0:returnNull`과 `ARETURN#1:returnNull`입니다. 일찍 끝나는 `return null` 두 곳을 "null 반환"으로 바꾼 것이라 원래 코드와 동작이 같습니다. 컴파일된 코드에서 두 곳 모두 바로 앞 명령이 상수 null(`ACONST_NULL`)인 것을 확인했습니다. 그래서 근거와 함께 동등 변이로 적었습니다(`ThinkingLevelGuardTest.kt`의 `ReplacedLevelMutator`). 수준을 돌려주는 세 번째 반환의 변이는 시험이 잡았습니다.

**이 수정 뒤에는 다시 돌리지 않았습니다.** 다른 Android 명령을 줄에 세우지 말라는 지시 때문입니다. 통과(종료 코드 0) 기록은 아직 없습니다.

## 책임자의 실행을 기다리는 것

- 고친 `ThinkingLevelGuardTest.kt`를 합친 트리로 옮긴 뒤 뮤테이션 시험 한 번 더: `./android/build.sh mutation '' 'dev.zigmini.app.ThinkingLevelMutationTest'`. 옮기지 않으면 합친 트리에서도 같은 2개로 실패합니다.

- 고친 `ThinkingLevelScreenTest`의 다시 실행. 합친 트리의 첫 전체 `./android/build.sh test`(1980개)는 2개 실패였고, 이 작업의 새 시험은 18개 중 17개가 통과했습니다. 다른 실패(`WindowsFilesScreenTest`)는 첨부 작업의 것입니다.
  - 실패: `aRefusedLevelSaysSoAndReadsTheOneInUseAgain`. 원인은 시험입니다. `NoticeBar`(`ui/Common.kt:165-172`)는 실패한 요청의 문장 뒤에 시각을 붙이는데, 시험은 시각 없는 문장과 정확히 같은 글자를 찾았습니다. 보이는 알림 안에 그 문장이 모두 있는지 확인하도록 고쳤습니다. 앱은 고치지 않았습니다.
- 밝은 화면과 어두운 화면 사진: `screens/` 16장(폭 390과 720, 영어와 한국어, 닫힘과 열림)을 확인했고 문제가 없습니다. 머리는 한 줄이고 모델과 수준 이름이 잘리지 않습니다. 시험 화면은 창의 그림자를 그리지 않아 밝은 화면에서 목록의 가장자리가 옅게 보입니다.
- 에뮬레이터 확인: 아래 스크립트.

## 에뮬레이터 스크립트

- `python3 -I .omo/evidence/easy-setup-47ca2c5d/reasoning/android/emulator.py --apk <디버그 APK>`는 스스로 켜고, 누르고, 찍고, 끕니다.
- 이미 켠 에뮬레이터에서는 `--attached`를 붙입니다. `phone/emulator` 폴더가 같은 트리에 없으면 `--emulator <폴더>`를 줍니다.
- 영어 화면만 누르므로 바뀐 한국어 용어의 영향을 받지 않습니다.
- 가짜 에뮬레이터로만 시험했습니다. 정상일 때 12단계 통과와 종료 코드 0, 수준이 바뀌지 않게 했을 때 실패와 종료 코드 1을 확인했습니다.

## 확인하지 않은 것

- 위의 기다리는 항목 전부.
- 실제 게이트웨이와 앱 사이의 요청, 실제 폰. 에뮬레이터 스크립트는 게이트웨이 없는 디버그 화면을 씁니다.
- 형식 검사(typecheck): 돌리지 않았습니다. 이 변경에는 TypeScript가 없습니다.

## CHANGELOG에 넣을 내용 (책임자가 기록)

- EN: The Android app lets you pick the thinking level of the main chat beside its model, as the web does. It needs a gateway that offers the levels; with an older one the choice is not shown.
- KO: 안드로이드 앱에서도 웹처럼 메인 대화의 모델 옆에서 추론 수준을 고를 수 있습니다. 수준 목록을 보내는 게이트웨이가 필요하며, 옛 게이트웨이에서는 선택기가 보이지 않습니다.

## 정리

- 기능을 끈 사본은 책임자의 확인 뒤 지웠습니다.
- `/tmp/zgw-thinking-*.log`는 지웠습니다. 이 작업이 띄운 프로세스와 컨테이너는 남아 있지 않습니다.
