# 앱의 별 지그 작업 상태 그림 (개선 934, app lane, 작업 129dc19a)

> 앱 갈래의 작업 기록입니다. 이 글에 나오는 `app-shots` 폴더, `ZigShotsCaptureTest.kt`, `test/fixtures/zig-states.json` 링크는 저장소에 넣지 않았습니다. 웹의 테스트는 `android/core/src/test/resources/zig-states.json`을 바로 읽습니다.

- 작업트리: `~/Developer/zigmini-gateway-wt/zig-app-129dc19a`, 가지 `feat/zig-star-app-129dc19a`, 바탕 커밋 `2d6badf9b`
- 참조한 시안: `~/Developer/zigmini-gateway-wt/char-mockup-ee3265d3`의 Kotlin 파일(2026-12-30 16:28~16:38에 마지막으로 바뀜). 완성 알림을 받은 뒤 다시 견주었고 그 뒤로 바뀐 것은 없습니다.
- 참조한 웹: `~/Developer/zigmini-gateway-wt/zig-screens-129dc19a/web/zig.js`(커밋 전, 긴 걸음을 나누는 수정이 들어간 뒤의 파일)
- 커밋, 스테이징, push는 하지 않았습니다. 변경은 모두 작업트리에 있습니다.

## 시험 결과

모두 헤비슬롯에서 돌렸습니다. 건너뛴 시험은 없습니다.

| 시험 | 수 | 결과 | 실행 |
|---|---|---|---|
| `WorkStatusTextTest` | 3 | 통과 | 마지막 코드, 18:36 |
| `WorkStatusFiguresTest` | 11 | 통과 | 마지막 코드, 18:36 |
| `WorkStatusScreenTest` | 43 | 통과 | 마지막 코드, 18:36 |
| `WorkStatusLayoutGuardTest` | 2 | 통과 | 마지막 코드, 18:36 |
| `ZigCrewTest` | 12 | 통과 | 마지막 코드, 18:36 |
| `ZigCrewGuardTest`, `ZigPoseGuardTest` | 5, 3 | 통과 | 18:16 |
| `WorkTalkScreenTest`, `WorkDetailScreenTest`, `FrameScreenTest`, `AgentProfileScreenTest` | 9, 6, 11, 9 | 통과 | 18:20 |
| `HeavySlotGuardTest`, `WorkModelGuardTest`, `ParticleWhiteGuardTest` | 6, 4, 4 | 통과 | 18:20 |

- 18:16과 18:20의 시험 뒤에 `WorkStatus.kt`가 세 곳 더 바뀌었습니다(사용자 카드의 줄 높이, 시계를 함수로 꺼낸 것, 이름의 글자 크기). 이 시험들은 그 뒤로 다시 돌리지 않았으므로 전체 시험에서 확인해야 합니다.
- 돌리지 않은 것: 앱 전체 시험, core 시험, `test:all`, 뮤테이션 시험, 보안 검사(`zigmini scan`).
- 실패가 먼저 나온 시험: 쉬는 조건과 이름 맞춤을 뺀 코드에서(18:32) 프레임 시험은 "0번이어야 하는데 104번"으로, `WorkStatusTextTest`는 108개(폰), 90개(접음), 94개(폄)의 문제로 실패했습니다. 예: "Household"는 11dp에서 164픽셀이라 168픽셀 줄에 들어가는데도 나뉘었습니다. 되돌린 뒤 제품 파일이 원래와 같은지 비교했습니다.
- 새 시험 37개 가운데 뮤테이션 감시가 6개, 그 감시로 변이를 잡는 실행이 3개입니다(24%).

## 영어 화면의 카드 배치

잰 조건: 390dp 폰, 접은 Fold8(416x968dp), 편 Fold8(932x1085dp), 글자 1.0배와 1.5배, 영어와 한국어, 작업 채팅이 있는 게이트웨이와 없는 게이트웨이입니다. 모든 상태 글, 빈칸이 있는 긴 영어 이름, 빈칸이 없는 파일 경로, 영어 화면의 한국어 이름, 모델과 하위 모델 줄, 시간, `mutation +1` 표시, 빈 칸, 사용자 카드, 아래 글, 범례, 말풍선을 넣었습니다.

| 글자 | 고치기 전 | 원인 | 수정 |
|---|---|---|---|
| 1.0배 | 깨진 곳 없음 | | |
| 1.5배 | 상태 글이 미니를 덮고, 영어의 긴 상태에서는 이름이 사라짐 | 카드 높이가 122dp로 고정됨 | 카드 높이가 글자 크기와 같은 비율로 늘어남(1.5배에서 183dp) |
| 1.5배 | "Not resp / onding"처럼 상태의 낱말이 끊김 | 가장 긴 낱말이 한 줄보다 김 | 낱말이 들어갈 만큼만 글자를 줄임(1.0배에서는 11sp 그대로) |
| 1.5배 | 시간이 "1…"이나 "…"만 남음 | 헤비슬롯 표시가 줄을 차지함 | 표시의 폭을 줄여 시간의 앞 글자를 남김 |
| 1.5배 | 사용자 카드의 둘째 줄이 잘림 | 줄 높이가 글자와 함께 커짐 | 두 줄을 24dp씩으로 고정함 |

- 문제 수: 고치기 전 128개(폰), 124개(접음), 122개(폄)입니다. 첫 수정 뒤에는 26개, 26개, 24개였고, 카드의 문제는 없었습니다. 남은 것은 사용자 카드의 3dp 넘침과, 시험이 그림이 아닌 페이지의 좌표로 두 언어를 견준 오류였습니다. 둘 다 고쳤고, 마지막 실행에서는 세 크기 모두 0개입니다.
- 카드의 크기와 자리는 그림 안에서 두 언어가 같습니다. 문제 상태가 여럿이면 페이지 제목 옆의 개수 표시가 영어에서 두 줄이 되어 그림 전체가 내려갈 수 있습니다.
- 이름 안의 낱말: 한 줄이 좁아져 "Trans / late", "House / hold", 1.5배에서는 "Rea / ding"처럼 나뉘었습니다. 가장 긴 낱말이 줄보다 넓은 이름만 그 낱말이 들어갈 만큼 글자를 줄입니다. 바닥은 화면에서 11dp이고, 그래도 넓은 경로 같은 낱말은 나뉩니다. 나머지 이름은 14sp 그대로입니다. 모든 언어에 같은 규칙을 씁니다. 빈칸이 없는 긴 경로는 1.0배에서도 11dp가 되고, 1.5배에서는 줄 간격이 넓어 보입니다.
- "Waiting on work" / "다른 작업 대기": 값에 대한 코드는 쓰지 않고 길이만 봤습니다. 영어는 15자로 잰 글 "Waiting for input"(17자)보다 짧아 1.0배와 1.5배에서 많아야 두 줄입니다. 한국어는 "하위 작업 대기"와 같은 길이라 1.0배에서 한 줄, 1.5배에서 두 줄입니다. 카드에는 세 줄까지 들어갑니다. 잰 글과 견준 계산이며, 이 글 자체를 화면에 그리지는 않았습니다.
- 바꾸기 전 제품(`2d6badf9b`)보다 적게 보이는 곳(390dp, 1.0배, 계산값): 이름의 한 줄이 약 85dp에서 56dp로 좁아졌습니다. 줄 수는 두 줄에서 많게는 네 줄이 됐습니다. 모든 줄이 함께 나오는 카드는 세 줄이라 전체 길이는 비슷합니다(약 170dp와 168dp). 전체 이름은 꾹 누르면 나오는 말풍선에 있습니다.
- 사진: `app-shots/before`와 `app-shots/after`에 같은 이름으로 34장씩 있습니다. `<크기>-x<글자>-<장면>-en-ko.png`는 왼쪽이 영어, 오른쪽이 한국어입니다. `phone-*`, `unfolded-*`의 상황 사진은 왼쪽이 어두운 화면, 오른쪽이 밝은 화면입니다. 일이 끝난 장면은 잠깐 보이는 표현이라 어두운 화면만 찍었습니다.

## 17:28 실행이 멈춘 원인

- 멈춘 시험: `ZigShotsCaptureTest.languagesPhone`(커밋하지 않는 사진 시험), 390dp 폰, 글자 1.5배의 첫 장면입니다. 사진이 이 장면 앞에서 끊겼습니다.
- 끝없이 프레임을 부른 줄: `languages()` 안의 `performScrollTo()`(당시 파일의 82행)입니다.
- 재현: 같은 장면 하나만 돌렸습니다. 스크롤 전에는 1초씩 다섯 번 모두 쉬었습니다. 스크롤을 부른 뒤에는 돌아오지 않았고, 25초부터 뜬 스택 네 개가 모두 `ActionsKt.performScrollTo` → `DefaultScrollableState.scroll` → `Choreographer.onVsync`였습니다.
- 이유: 시험 시계가 멈춰 있어(`autoAdvance = false`) 스크롤이 도착하지 못했고, `performScrollTo`가 스크롤을 계속 다시 시작했습니다. 이 크기에서만 범례가 화면 밖에 있어 여기서만 드러났습니다.
- 고친 것: 스크롤을 한 번만 부르고 시험 시계로 진행시킵니다. 한도를 늘리거나 시험을 빼지 않았습니다.
- 한계: 17:28 실행 자체에서는 스택을 뜨지 못했습니다. 두 실행이 같다는 근거는 사진이 끊긴 장면과 main이 본 `onVsync`입니다. 재현에 쓴 메서드는 확인 뒤 지웠습니다.

## 움직이지 않을 때의 프레임

- 문제: 카드가 없고 지그가 쉬기만 해도 그림의 시계가 초당 10번쯤 깨어나 번개 층을 다시 그렸습니다. 위 멈춤의 원인은 아닙니다. 시안에도 있던 동작입니다.
- 수정: 카드가 없고 모두 쉬면 시계는 다음 판이 올 때까지 잡니다. 번개 층은 번개가 날 때만 다시 그립니다.
- 카드가 있으면 미니가 눈을 깜빡이고 숨을 쉬므로 모두 쉬는 동안에도 초당 10번쯤 그립니다.
- 시험: `WorkStatusFiguresTest.theClockAsksForNoFrameWhileNothingMovesAndForFewOnAQuietBoard`가 시계(`runFigures`)의 프레임 요청 수를 셉니다. 카드가 없는 판에서는 10초 동안 0번이어야 합니다. 보이지 않을 때는 `outOfSightTheFiguresStandStill`이 봅니다.
- 처음 만든 `WorkStatusFramesTest`는 지웠습니다. 시험 도구가 계수기를 덮어써서 고치기 전과 뒤에 모두 같은 이유로 실패했으므로, 그 실패는 증거가 아닙니다.

## 파일

제품 코드 (`android/app/src/main/kotlin/dev/zigmini/app/ui/`)

| 파일 | 내용 |
|---|---|
| `ZigFigure.kt` (새 파일) | 지그와 미니의 모양, 상태마다의 자세, 두 자세 사이의 움직임 |
| `ZigCrew.kt` (새 파일) | `miniState`, `hubState`, `catchesBolt`, 번개의 순서와 시간, 점 지그 |
| `WorkStatus.kt` | 카드와 선의 배치, 자리마다 정한 색, 회색으로 남는 카드, 그림의 시계, `newCards` |
| `ParticleHub.kt` | 가운데에 점 지그나 사용자가 고른 그림을 그림 |

가운데 그림은 사용자가 그림을 골랐는지(`profile.agentAvatar`)만 보고 정합니다. `ParticleHub.kt`는 `zigmini_profile`을 읽지 않으므로 작업 6ced0992가 그 파일을 벡터로 바꿔도 영향이 없습니다.

시험 (`android/app/src/test/kotlin/dev/zigmini/app/`)

| 파일 | 내용 |
|---|---|
| `ZigCrewGuardTest.kt` (새 파일) | 상태 표, 규칙의 순서, 번개를 받는 조건, 새 카드. 뮤테이션 감시 4개 |
| `ZigPoseGuardTest.kt` (새 파일) | 자세의 숫자가 웹 `poseOf`와 같음. 뮤테이션 감시 2개 |
| `ZigCrewMutationTest.kt` (새 파일) | 위 감시로 코드 변이를 잡는 로컬 전용 실행 |
| `ZigCrewTest.kt` (새 파일) | 번개, 자세 지키기, 연결 끊김, 긴 걸음, 그림마다 따로인 정지, 점의 수 |
| `WorkStatusFiguresTest.kt` (새 파일) | 화면에서 본 번개, 자기 그림과 점 지그, 미니 누르기, Tab과 Enter, 카드의 글, 저사양 모드, 동작 끄기, 보이지 않을 때, 프레임 요청 수 |
| `WorkStatusTextTest.kt` (새 파일) | 폰, 접은 Fold8, 편 Fold8에서 글자 1.0배와 1.5배, 영어와 한국어의 글을 잰 줄 상자로 확인 |
| `WorkStatusScreenTest.kt`, `WorkStatusLayoutGuardTest.kt` | 새 배치에 맞춘 기대값 |

커밋하지 않는 파일: `ZigShotsCaptureTest.kt`(사진만 찍습니다). 사진을 다 쓴 뒤 지우면 됩니다.

기대 표와 문서

- `android/core/src/test/resources/zig-states.json`: 미니 24줄, 가운데 30줄입니다. 시안의 웹 `miniState`, `hubState`에 넣었을 때 모든 줄이 같았습니다.
- `test/fixtures/zig-states.json`: 위 파일을 가리키는 심볼릭 링크입니다. Android 시험은 Docker에 `android/`만 붙여서 돌기 때문에 `test/fixtures`를 읽지 못합니다. `diagram-conformance.json`도 같은 이유로 `android/` 아래에 있습니다. 저장소에 심볼릭 링크는 이것이 처음입니다. 링크를 두고 싶지 않으면 지우고, 웹 시험이 `android/core/src/test/resources/zig-states.json`을 바로 읽게 하면 됩니다(`test/unit/diagram-web.guards.ts`와 같은 방식).
- `android/core/src/test/resources/zig-poses.json`: 웹 `web/zig.js`의 `poseOf`에서 뽑은 숫자입니다. 멈춘 자세 8개와 움직이는 자세 55개입니다.
- 두 표를 읽는 core 시험은 없습니다. 읽는 것은 앱의 `ZigCrewGuardTest`와 `ZigPoseGuardTest`입니다.
- `android/DESIGN.md`: 색, 작업 페이지, 움직임 부분을 맞췄습니다.

## 시안과 다른 점과 이유

1. 저사양 모드에서도 움직입니다. 2026-12-29 운영자 결정입니다. 기기의 동작을 끄면 지금처럼 멈춥니다.
2. 스프링 계산을 0.05초보다 긴 걸음에서는 나눠서 합니다. 시안은 쉬는 동안 초당 10번 그리는데, 이 간격에서는 계산이 발산합니다. 웹의 옛 `approach`로 100걸음을 계산하면 0.08초 간격에서는 오차가 0.0008이고, 0.09초에서는 4.5조가 됩니다. 웹도 같은 방법으로 고쳐져 있습니다.
3. 기기의 동작이 꺼지면 날아가던 번개와 기다리던 번개를 지웁니다. 시안에서는 번개가 공중에 멈춰 남습니다.
4. 연결이 끊기면 네모 신호의 기준도 지웁니다. 시안은 옛 기준을 남겨서 다시 연결한 직후에 신호를 보냈습니다. 지금 제품의 규칙을 지킨 것입니다.
5. 카드 이름의 줄 수를 상태 글의 글자 수로 정하지 않고, 아래 줄들이 쓰고 남은 높이로 정합니다. 자리가 있으면 시안과 같은 네 줄입니다.
6. 글자를 키운 기기에서는 카드의 높이가 같은 비율로 늘어납니다. 1.0배에서는 승인된 122dp 그대로입니다.
   가장 긴 낱말이 줄보다 넓은 이름은 글자가 11dp까지 작아집니다(결정, 2026-12-30).
7. 멈춤은 그림마다 따로 가집니다. 멈춘 그림에서는 작은 미니의 흔들림과 부러진 번개의 깜빡임도 멈춥니다(웹의 최종 코드와 같음).
8. 일하는 번개의 자취는 0.1초 뒤부터 그립니다(웹의 최종 코드와 같음).
9. 쉬는 동안 시계는 80밀리초씩 자고, 그 사이에는 화면 갱신을 요청하지 않습니다. 그림이 스크롤로 완전히 가려지거나 앱이 뒤에 있으면 시계가 멈춥니다.
10. 자기 그림을 고른 사용자에게는 점 지그를 계산하지 않습니다.

점의 수, 시간, 색, 미니, 선의 각도, 회색 55%는 시안과 같습니다. 선의 각도는 식을 짧게 고쳤고 값은 같습니다.

## 기존 시험의 변경

- `WorkStatusLayoutGuardTest`: 선이 카드 쪽을 곧바로 향한다는 기대값을 줄마다 정한 각도(-0.70, 0, 0.36라디안)로 바꾸고, 자리의 색과 글자 크기(0.85, 1.0, 1.5배)를 더했습니다. `WorkStatusLayoutMutationTest`는 이 감시를 그대로 쓰므로 파일은 고치지 않았습니다. 동등 변이의 근거 하나는 매개변수가 하나 늘어 비트 4에서 비트 8로 바뀌었습니다.
- `WorkStatusScreenTest`: 카드 가운데의 높이를 48dp에서 `CHIP_H / 2`로 바꿨습니다. 그림이 70dp 길어져 키보드가 열린 화면에서는 셋째 줄이 스크롤 아래에 있으므로, 카드의 자리를 잘리지 않은 좌표로 읽습니다.
- 노란 마름모의 태그를 보던 `publishedReportsArriveAtZigWithoutReplayingASnapshot`은 신호가 번개로 바뀌어 지웠습니다. 같은 내용을 `WorkStatusFiguresTest`의 `aBoltBringsAReportToZigAlongTheLinkOrFromBelow`와 `withoutAConnectionTheLastCardsStayAndNothingFliesThenOrOnTheFirstBoardAfterIt`가 봅니다.
- `HeavySlotGuardTest`, `WorkModelGuardTest`, `WorkTalkScreenTest`: 바뀐 배치나 색을 보지 않아서 고치지 않았습니다.

## 돌릴 시험 (Gradle `--tests`)

```
dev.zigmini.app.ZigCrewGuardTest
dev.zigmini.app.ZigCrewTest
dev.zigmini.app.ZigPoseGuardTest
dev.zigmini.app.WorkStatus*
dev.zigmini.app.WorkModelGuardTest
dev.zigmini.app.WorkTalkScreenTest
dev.zigmini.app.WorkDetailScreenTest
dev.zigmini.app.HeavySlotGuardTest
dev.zigmini.app.ParticleWhiteGuardTest
dev.zigmini.app.FrameScreenTest
dev.zigmini.app.AgentProfileScreenTest
```

뮤테이션(오케스트레이터가 실행합니다. 저는 돌리지 않았습니다): `ZigCrewMutationTest`(새 파일), `WorkStatusLayoutMutationTest`, `ParticleWhiteMutationTest`, `HeavySlotMutationTest`, `WorkModelMutationTest`

```
bun run heavy mutation --limit <분> --clean-env -- ./android/build.sh mutation "" 'dev.zigmini.app.ZigCrewMutationTest'
```

첫 인자는 시드입니다. 비워 두면 새 무작위 시드를 씁니다. 클래스마다 마지막 인자를 바꿉니다. `ZigCrewMutationTest`의 동등 변이 근거 세 개는 컴파일된 바이트코드로 아직 확인하지 않았으므로, 첫 실행에서 살아남는 변이가 나올 수 있습니다.

## 남은 의문

- (차이로 남기기로 정함) 웹의 최종 코드에서는 하위 작업을 기다리는 미니가 작은 미니 둘에게 번개를 던지고, 받은 작은 미니가 한 번 튑니다. 앱 시안에는 이 짧은 움직임이 없습니다. 승인된 앱 시안을 따라 넣지 않았습니다.
- (차이로 남기기로 정함) 폭 320dp 폰에서는 카드의 이름 자리가 약 33dp라서 글자를 11dp까지 줄여도 긴 낱말이 나눌 수 있습니다. 긴 영어 상태와 하위 모델 줄이 함께 있으면 상태 글이 미니에 닿을 수 있습니다(계산으로 본 것이고 재지 않았습니다). 이번에 요청받은 세 크기에는 들어 있지 않습니다.
- 앱의 CPU와, 상태를 처음 볼 때 점의 자리를 뽑는 시간은 재지 않았습니다. 자리는 상태마다 한 번만 뽑습니다.
- 실제 폰과 가상 폰에서는 확인하지 않았습니다.
