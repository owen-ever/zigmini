# 앱의 설정 스위치 미끄러짐 (작업 2a31df47, 앱 쪽)

2026-12-30 KST에 썼습니다. 이 단계에서 한 일은 코드, 컴파일, 영상입니다. 시험, 뮤테이션, 보안 검사, CPU 측정, 커밋은 하지 않았습니다.

## 한 일

- `ZigSwitch`(켜고 끄는 스위치): 손잡이가 240ms 동안 EaseOut으로 반대쪽 끝까지 미끄러지고, 바탕색은 손잡이가 간 만큼 따라 바뀝니다.
- `WordSwitch`(낱말 중 하나를 고르는 스위치): 고른 낱말의 바탕이 표식 하나가 되어 다음 낱말로 미끄러집니다. 낱말의 폭이 달라도 가는 길에 폭이 따라 바뀌고, 모서리와 테두리 선은 그대로입니다. 낱말의 글자색은 표식이 덮은 만큼 진해집니다.
- 둘 다 폰의 페이지 바와 같은 `glidingMark`를 씁니다. 저사양 모드와 안드로이드의 애니메이션 끄기에서는 바로 바뀝니다.

## 결과 요약

| 항목 | 결과 |
| --- | --- |
| 컴파일 | 통과. android 헤비슬롯에서 `:app:assembleDebug :app:compileDebugUnitTestKotlin`, `BUILD SUCCESSFUL in 3m 48s`, 종료 코드 0. 시험은 돌리지 않았습니다. 기록: `app-compile.txt` |
| 영상 | 26개(실제 속도 20개, 4분의 1 속도 사본 6개). 모두 H.264, yuv420p, 1080x2340 |
| 사용처 | 코드의 호출 자리 7곳. 6곳은 영상에서 중간 프레임을 찾았고, 1곳은 화면에 나오지 않음을 코드로 보였습니다. 보안 스위치 둘은 앱에서 누르면 게이트웨이가 거절하므로, 웹 포트에서 값을 바꿔 움직임을 찍었습니다 |
| 정지 상태 그림 | 바꾸기 전 앱과 새 앱의 스위치 36곳이 화소 하나까지 같습니다. 기록: `app-rest.json` |
| 찍지 못한 것 | 처음 읽은 값의 순간, 펼친 폰 오른쪽 칸의 사용량 스위치, 어두운 테마에서 보안 스위치의 되돌림 |

## 바뀐 파일

모두 작업트리 `~/Developer/zigmini-gateway-wt/switch-slide-app-2a31df47`(브랜치 `feat/switch-slide-app-2a31df47`)에 스테이징하지 않은 상태로 있습니다. `git -C <작업트리> diff`로 읽을 수 있습니다. 인덱스에 있는 3f00c800(페이지 바 미끄러짐 작업)의 9개 파일은 건드리지 않았습니다.

| 파일 | 바뀐 것 |
| --- | --- |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/Buttons.kt` | `ZigSwitch`, `WordSwitch`, `SwitchWordButton`. 낡은 주석("it jumps: nothing slides") 고침 |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/Motion.kt` | 순수 함수 `markEdge` 하나 추가. `markPlace` 바로 뒤에 두었습니다. `markCover` 뒤의 줄은 건드리지 않았습니다. fe7772f7(페이지 바와 키보드 작업)이 `barRoom`을 넣을 자리입니다 |
| `android/app/src/main/kotlin/dev/zigmini/app/ui/SecuritySettings.kt` | `SettingSwitch`의 `checked`를 `Boolean?`로 바꾸고, 두 호출부가 아직 모르는 값을 null 그대로 넘김 |
| `android/DESIGN.md` | 5절의 ZigSwitch와 WordSwitch 설명, 6절 움직임 표의 `glidingMark` 줄, 스위치 문단 추가, "States switch instantly" 문장 |

`Frame.kt`, `Pages.kt`, `AppModel.kt`, `ui/AccountsSettings.kt`, `ui/ChatScreen.kt`, `web/**`, `CHANGELOG.md`, `docs/patch-notes-next.md`는 고치지 않았습니다. `More.kt`와 `Usage.kt`도 고칠 필요가 없었습니다. `Motion.kt`에는 사용처 목록이 없어서 고칠 낡은 줄이 없었습니다.

## 고른 설계와 이유

1. **위치는 "몇 번째 항목인지"로 셉니다.** `glidingMark(항목 번호)`가 주는 값을 그대로 쓰고, px는 그리거나 놓는 순간에 지금의 크기에서 계산합니다. 그래서 언어, 글꼴, 폭이 바뀌면 표식은 새 자리에 바로 섭니다.
2. **ZigSwitch.** 켜짐은 1, 꺼짐은 0입니다. 손잡이의 자리는 배치 단계에서 `markPlace(mark(), 여유)`로 정합니다. 여유는 바탕 안쪽 폭에서 손잡이 폭을 뺀 px이고, 전에 정렬(`CenterStart`, `CenterEnd`)이 주던 두 끝과 같은 값입니다. 바탕색은 그리기 단계에서 `lerp(꺼짐 색, 켜짐 색, mark())`로 칠합니다. 두 색은 구성할 때 테마에서 읽어 두므로 테마가 바뀌면 가는 중에도 바로 새 색이 됩니다. 그리는 방법(둥글게 자른 층에 사각형 하나)은 전과 같습니다.
3. **WordSwitch.** 낱말마다 자기 바탕을 그리던 것을 없애고, 낱말들 밑에 표식 하나를 그립니다. 표식의 왼쪽 끝과 오른쪽 끝을 따로 옮기므로 폭이 길에서 저절로 변합니다. 늘이거나 줄이는 변형을 쓰지 않아서 모서리 반지름(7dp)과 선 굵기(1dp)가 어느 폭에서나 같습니다. 바탕과 선은 전에 `Modifier.background`와 `Modifier.border`가 그리던 것과 같은 도형으로 그립니다(채운 둥근 사각형, 선 굵기의 반만큼 안쪽에 온 px 굵기의 선).
4. **낱말의 자리를 알려고 `Row`를 `Layout`으로 바꿨습니다.** `Row`는 자식이 어디에 놓였는지 알려 주지 않습니다. 새 `Layout`은 `Row`와 같은 규칙으로 놓습니다(낱말마다 제 폭, 차례로, 높이의 가운데). 낱말의 경계는 배치 단계에서 적고 그리기 단계에서 읽습니다.
5. **`markEdge` 하나만 더했습니다.** 기존 `markPlace`는 항목 간격이 같을 때만 쓸 수 있습니다. `markEdge(at, edges)`는 항목이 시작하는 자리들(마지막 값은 줄의 끝) 사이를 `at`만큼 간 px을 줍니다. 표식의 왼쪽 끝은 `markEdge(at, …)`, 오른쪽 끝은 한 항목 뒤인 `markEdge(at + 1, …)`입니다. 다른 규칙처럼 순수 함수이고 온 px로 반올림합니다.
6. **글자색은 그리기 단계에서 정합니다.** 페이지 바의 `PageItem`처럼 `BasicText`의 색 람다에 `lerp(흐린 색, 진한 색, markCover(…))`를 줍니다. 글자의 크기, 줄 높이, 굵기는 전과 같아서 낱말의 폭이 변하지 않습니다.
7. **처음 읽은 값은 미끄러지지 않습니다.** 보안 화면의 두 스위치는 게이트웨이가 답하기 전에 값이 null이고 꺼짐으로 그려집니다. `ZigSwitch`의 `checked`를 `Boolean?`로 받고, null에서 값으로 바뀔 때는 표식의 상태만 새로 만듭니다(`key(checked != null)`). 스위치 자체는 그대로 있어서 TalkBack이 잡고 있던 자리와 이름이 바뀌지 않습니다. 대안 두 가지는 버렸습니다. 호출부에서 스위치 전체를 `key`로 감싸면 값이 올 때 스위치가 새것으로 바뀌어 TalkBack의 초점을 잃습니다. `known` 같은 값을 하나 더 받으면 "값은 켜짐인데 아직 모름" 같은 맞지 않는 조합이 생깁니다.
8. **프레임마다 다시 구성하거나 재지 않습니다.** `mark()`를 읽는 곳은 배치 블록 한 곳(손잡이)과 그리기 블록 세 곳(바탕색, 표식, 글자색)뿐입니다.

## 사용처 표

코드에서 센 수는 7입니다. 두 부품을 직접 부르는 줄은 4개이고(`ZigSwitch`는 `More.kt:254`와 `SecuritySettings.kt:356`, `WordSwitch`는 `More.kt:267`과 `Usage.kt:242`), 이 줄을 감싼 함수를 부르는 자리가 7곳입니다. 표의 줄도 7개입니다.

"프레임 수"는 그 스위치의 그림이 바뀐 프레임의 수이고, "중간"은 그중 앞 그림과도 끝 그림과도 다른 프레임의 수입니다. 240ms를 60Hz로 그리면 14프레임쯤입니다.

| 번호 | 이름과 코드 | 화면 | 확인한 방법 | 결과 |
| --- | --- | --- | --- | --- |
| 1 | 음성 답변. `More.kt:154` → `MoreSwitchRow` → `ZigSwitch` | 더보기 목록 | 눌러서 찍음. `app-more-light.mp4`, `app-more-dark.mp4`: 켤 때와 끌 때 14프레임, 중간 13. 손잡이의 오른쪽 끝이 61px에서 108px로 가고 바탕이 회색에서 보라색으로 따라 바뀜. 그림 `app-frames-switch-light.png` | 미끄러짐. 가는 중에 다시 누르면 제자리로 되돌아옴(`app-more-turned-*.mp4`). 저사양에서는 1프레임(`app-more-lowspec-*.mp4`) |
| 2 | 저사양 모드. `More.kt:157` → `MoreSwitchRow` → `ZigSwitch` | 더보기 목록 | 눌러서 찍음. `app-more-lowspec-light.mp4`, `app-more-lowspec-dark.mp4`. 그림 `app-frames-switch-lowspec-light.png` | 켤 때는 1프레임(누른 순간부터 저사양이므로 바로). 끌 때는 14프레임, 중간 13(누른 뒤에는 저사양이 아니므로 미끄러짐) |
| 3 | 쓰는 손(왼손, 오른손). `More.kt:159` → `MoreHandRow` → `WordSwitch` | 더보기 목록 | 눌러서 찍음. `app-more-light.mp4`, `app-more-dark.mp4`: 14프레임, 중간 13. 표식의 폭이 161px에서 131px로 줄어듦(어두운 테마 163px에서 133px). 그림 `app-frames-words-light.png`, `app-frames-words-dark.png` | 미끄러짐. 되돌림은 `app-frames-words-turned-light.png`. 저사양에서는 1프레임 |
| 4 | 엔진으로 가는 메시지 검사. `SecuritySettings.kt:216` → `SettingSwitch` → `ZigSwitch` | 보안과 검증 | 눌러서 찍음. `app-security-light.mp4`, `app-security-dark.mp4`. 그림 `app-frames-security-light.png` | 앱에서 누르면 게이트웨이가 거절해서(아래 "동작 4") 손잡이는 움직이지 않음. 밝은 테마의 영상에는 저장하는 동안 반투명해진 프레임이 한 장 있고, 어두운 테마에서는 답이 한 프레임 안에 와서 그 프레임도 없음. 웹 포트에서 값을 바꾸면 13~14프레임, 중간 12~13으로 미끄러짐. 저사양에서는 1프레임(`app-security-lowspec-*.mp4`) |
| 5 | 결과물 검사. `SecuritySettings.kt:226` → `SettingSwitch` → `ZigSwitch` | 보안과 검증 | 4번과 같은 영상 | 4번과 같음. 14프레임, 중간 13 |
| 6 | 형식 검증 도구마다 하나. `SecuritySettings.kt:281`(`FormalToolRow`) → `SettingSwitch` → `ZigSwitch` | 보안과 검증 | 누를 수 없음을 코드로 확인. `FORMAL_SETTINGS_SHOWN = false`(`SecuritySettings.kt:259`)라서 236행이 이 묶음을 그리지 않습니다(형식 검증 묶음을 숨긴 버그 377) | 화면에 없음. 4, 5번과 같은 `SettingSwitch`를 쓰므로 묶음이 다시 나오면 같은 방식으로 움직입니다. 값은 줄이 생길 때 이미 아는 값(`tool.enabled`)입니다 |
| 7 | 사용, 남음. `Usage.kt:213` → `SideSwitch` → `WordSwitch` | 작업 화면의 "AI 구독 사용량". 펼친 폰에서는 오른쪽 칸에도 같은 것이 나옴(`SideColumn.kt:156`) | 작업 화면에서 눌러서 찍음. `app-usage-light.mp4`, `app-usage-dark.mp4`: 13~14프레임, 중간 12~13. 그림 `app-frames-usage.png` | 미끄러짐. 되돌림 `app-usage-turned-*.mp4`. 저사양에서는 1프레임. 오른쪽 칸에 놓인 것은 찍지 못함 |

## 동작 3에서 7까지 하나씩

| 동작 | 근거 | 확인한 것 |
| --- | --- | --- |
| 3. 위치는 배치나 그리기에서만 읽는다 | 코드 | `mark()`를 읽는 곳은 `Buttons.kt` 436행(그리기, 바탕색), 441행(배치, 손잡이), 473~477행(그리기, 표식), 513행(그리기, 글자색)뿐입니다. 구성이나 측정에서 읽는 곳이 없습니다 |
| 3. 가만히 있을 때 프레임을 요청하지 않는다 | 측정 | 안드로이드가 센 프레임 수(`app-frames-counted.json`): 가만히 5초 동안 더보기 0, 보안과 검증 0, 작업 0. 한 번 누르면 13~15 |
| 4. 가는 중에 누르면 그 자리에서 되돌아간다 | 그림 | `app-more-turned-light.mp4`, `app-more-turned-dark.mp4`, `app-usage-turned-*.mp4`, `app-security-turned-light.mp4`. 표식이 3분의 1쯤 가다가 그 자리에서 돌아옵니다(`app-frames-words-turned-light.png`) |
| 4. 저장이 실패하면 되돌아간다 | 그림과 코드 | 앱에는 손잡이가 먼저 가는 경우가 없습니다. 보안 스위치는 게이트웨이가 답할 때까지 게이트웨이의 값을 그대로 둡니다(`AppModel.kt:2885`의 주석과 2892~2910행). 그리고 게이트웨이는 이 두 설정의 변경을 웹 포트에서만 받습니다(`src/security-check.ts:489`, `src/repo-security-setting.ts`의 403). 그래서 폰에서 누르면 "이 설정은 맥의 웹 설정에서만 바꿀 수 있습니다."가 뜨고 손잡이는 움직이지 않습니다. 영상에서 확인했습니다 |
| 4. 저장하는 동안은 전처럼 쓸 수 없다 | 그림 | `app-frames-security-light.png`의 첫 줄. 저장하는 동안 50%로 흐려졌다가 돌아옵니다. 이 흐려짐은 전과 같이 바로 바뀝니다 |
| 5. 화면이 열릴 때 미끄러지지 않는다 | 그림 | `app-open-screen.mp4`. 앱을 새로 켜고 보안 화면을 열면, 화면이 바뀌는 그 한 프레임에 스위치가 이미 켜진 자리에 있습니다(`app-frames-open-screen.png`) |
| 5. 처음 읽은 값에서 미끄러지지 않는다 | 코드 | `Buttons.kt:426`의 `key(checked != null)`, `SecuritySettings.kt:220`과 230이 null을 그대로 넘김. 값이 null에서 참으로 바뀌면 표식의 상태가 새로 만들어지고, 새 상태는 목표 값에서 시작합니다. 영상으로는 확인하지 못했습니다(아래) |
| 5. 새 언어, 글꼴, 폭에서 바로 선다 | 코드 | 위치를 항목 수로 들고 있고 px는 놓거나 그릴 때 계산합니다(`Buttons.kt` 441, 477, 492행). 영상은 없습니다 |
| 6. 테마가 바뀌면 바로 새 색이 되고 표식은 계속 간다 | 그림 | `app-theme-on-the-way.mp4`. 밝은 테마의 정지 그림 다음 프레임이 이미 어두운 테마이고, 표식은 가던 길의 60%쯤에 있으며 거기서 끝까지 갑니다(`app-frames-words-theme-on-the-way.png`) |
| 6. 저사양에서는 바로 | 그림 | `app-more-lowspec-*.mp4`, `app-security-lowspec-*.mp4`, `app-usage-lowspec-*.mp4`. 모두 1프레임, 중간 0 |
| 6. 안드로이드의 애니메이션을 끄면 바로 | 그림 | `app-animations-off.mp4`. 1프레임, 중간 0(`app-frames-switch-turned-theme-animations-off.png`의 아래 두 줄) |
| 7. 정지 상태의 그림이 전과 같다 | 그림 | 바꾸기 전 앱과 새 앱을 같은 가상 폰에 차례로 깔고 스위치 자리의 화소를 비교했습니다. 밝은 테마와 어두운 테마, 스위치마다 두 상태, 저사양을 켠 더보기 목록까지 36곳이 모두 같습니다(다른 화소 0) |
| 7. 크기, 누르는 영역, 초점 선, TalkBack 역할, 태그, 이름 | 코드와 그림 | `toggleable`, `selectable`, `selectableGroup`, `testTag`, `contentDescription`, `focusRing`의 줄은 그대로입니다(`Buttons.kt` 423, 430, 482, 506~508행). 위 비교에서 스위치의 자리와 크기도 두 앱에서 같았습니다 |

## 영상

`~/Documents/zigmini-output/ui-renewal-feedback-20261229/settings-switch-slide/`에 있습니다. 가상 폰은 안드로이드 15, 1080x2340, 폭 411dp입니다. 화면에 보이는 내용은 모두 지어낸 것입니다.

| 영상 | 내용 |
| --- | --- |
| `app-more-light.mp4`, `app-more-dark.mp4` | 음성 답변을 켜고 끄기, 쓰는 손을 왼손과 오른손으로 |
| `app-more-turned-light.mp4`, `app-more-turned-dark.mp4` | 같은 둘을 가는 중에 다시 누르기 |
| `app-more-lowspec-light.mp4`, `app-more-lowspec-dark.mp4` | 저사양 켜기, 켠 채로 음성 답변과 쓰는 손, 저사양 끄기 |
| `app-security-light.mp4`, `app-security-dark.mp4` | 앱에서 누르기(거절됨), 이어서 웹 포트에서 두 검사를 끄고 켜기 |
| `app-security-turned-light.mp4` | 웹 포트에서 바꾼 값을 곧바로 되돌리기 |
| `app-security-lowspec-light.mp4`, `app-security-lowspec-dark.mp4` | 저사양을 켠 채로 웹 포트에서 바꾸기 |
| `app-usage-light.mp4`, `app-usage-dark.mp4` | 사용과 남음 |
| `app-usage-turned-light.mp4`, `app-usage-turned-dark.mp4` | 가는 중에 다시 누르기 |
| `app-usage-lowspec-light.mp4`, `app-usage-lowspec-dark.mp4` | 저사양을 켠 채로 |
| `app-theme-on-the-way.mp4` | 누른 직후에 테마를 바꾸기 |
| `app-animations-off.mp4` | 안드로이드의 애니메이션을 끄고 누르기 |
| `app-open-screen.mp4` | 앱을 새로 켜고 보안 화면 열기 |
| `app-…-slow4.mp4` 6개 | 4분의 1 속도 사본: `more-light`, `more-dark`, `more-turned-light`, `security-light`, `usage-light`, `theme-on-the-way` |

같은 폴더에 결과 파일을 더 남겼습니다.

| 파일 | 내용 |
| --- | --- |
| `app-frames/` 112장 | 영상과 스위치마다, 움직임 하나의 앞 그림, 중간 프레임(많으면 여덟 장), 끝 그림을 붙인 그림. 이름은 `app-<영상>-<스위치>-<번호>.png` |
| `app-rest/` 36장 | 정지 상태 비교. 왼쪽이 바꾸기 전 앱, 오른쪽이 새 앱 |
| `app-security-turned-dark-no-move.mp4` | 움직임이 찍히지 않은 영상(아래 "확인하지 못한 것" 3) |
| `app-failed-step-side-column.png` | 오른쪽 칸을 찾지 못한 단계가 남긴 화면(같은 절 2) |

이 증거 폴더에는 그중 열 장(`app-frames-*.png`)과 영상마다의 숫자(`app-analysis.txt`, `app-analysis.json`), 실행 기록(`app-run-log.txt`), 스위치의 자리(`app-filmed.json`)를 두었습니다.

## 확인하지 못한 것

1. **처음 읽은 값의 순간.** 게이트웨이의 답을 늦추려고 가상 폰의 네트워크 지연 명령을 썼는데 이 연결에는 듣지 않았습니다. 화면을 열었을 때 이미 값이 와 있었습니다. 게이트웨이를 잠깐 멈추는 방법으로 다시 찍으려 했으나 test 헤비슬롯 줄의 18번째여서(이 맥에 헤비 명령 19개) 거뒀습니다. 코드로만 확인했습니다.
2. **펼친 폰 오른쪽 칸의 사용량 스위치.** 오른쪽 칸은 대화 화면 옆에만 나오는데 더보기 화면에서 찾았습니다. 같은 `SideSwitch` 코드이고 작업 화면에서는 확인했습니다.
3. **어두운 테마에서 보안 스위치의 되돌림.** 웹 포트에서 60ms와 120ms 간격으로 값을 바꿨다가 되돌렸는데 어두운 테마의 영상에는 움직임이 찍히지 않았습니다. 두 변경이 앱에 한 프레임 안에 닿았을 것으로 추정합니다(확인하지 못함). 밝은 테마에서는 찍혔고, 같은 `ZigSwitch`인 음성 답변의 되돌림은 두 테마 모두 찍혔습니다.
4. 새 언어, 글꼴, 폭으로 바꾸는 순간의 영상. 키보드 초점 선. 실제 TalkBack. 실제 폰. 안드로이드 15가 아닌 판(이 맥에는 15의 이미지만 있습니다).
5. 기존 시험이 통과하는지. 이 단계에서는 시험을 돌리지 않았습니다.

1에서 3까지는 `app-film.ts`의 `extra` 부분이 그대로 찍습니다(아래 "다시 돌리는 방법").

## 혼자 정한 것

물을 수 없어서 안전한 쪽으로 정했습니다.

- `ZigSwitch`와 `SettingSwitch`의 `checked`를 `Boolean?`로 바꿨습니다. 기존 호출부와 시험은 `Boolean`을 그대로 넘겨도 됩니다.
- `WordSwitch`의 테두리 선은 전에 낱말 위에 그려졌고 지금은 낱말 밑에 그려집니다. 선과 글자가 겹치는 일이 없어서 그림은 같습니다.
- 키보드 초점이 고르지 않은 낱말에 있을 때의 그림이 한 경우에 달라집니다. 전에는 첫 낱말에 초점이 있고 둘째 낱말이 골라져 있으면 둘째 낱말의 바탕이 초점 선의 오른쪽 부분을 덮었습니다. 지금은 표식이 모든 낱말 밑에 있어서 초점 선이 온전히 보입니다. 영상으로는 확인하지 못했습니다.
- `WordSwitch`에 자기 층을 주지 않았습니다. 표식이 가는 240ms 동안은 스위치가 들어 있는 층을 프레임마다 다시 그립니다. 자기 층을 줄지는 CPU 측정 때 정하는 것이 맞습니다.
- `WordSwitch`는 낱말 하나가 골라져 있다고 봅니다. 지금의 두 호출부가 그렇습니다.
- 앱에서 보안 스위치를 누르면 게이트웨이가 늘 거절한다는 것은 이번에 코드를 읽다 안 사실입니다. 이 작업의 범위가 아니어서 고치지 않았습니다.

## 남은 일

이 단계에서 하지 말라고 한 것들입니다.

1. 시험 쓰기와 돌리기. `markEdge`의 규칙 시험과 뮤테이션 감시(`MotionGuardTest`의 규칙 목록에 넣기), 화면 시험(시간에 따른 손잡이 자리, 처음 읽은 값, 저사양, 가는 중에 되돌리기, 표식의 폭, 정지 상태 그림), 그리고 `./android/build.sh test`.
2. 뮤테이션 실행(`./android/build.sh mutation`).
3. 보안 검사(`zigmini scan`).
4. CPU 측정.
5. 커밋, `CHANGELOG.md`와 `docs/patch-notes-next.md` 항목.

## 다시 돌리는 방법

1. 앱 두 개를 빌드합니다. 새 앱은 작업트리에서, 바꾸기 전 앱은 `android/` 사본에 인덱스의 세 Kotlin 파일을 넣은 폴더에서 `:app:assembleDebug`로 만듭니다. 이번에 돌린 것은 `app-build-both.sh`이고, 그 옆에 있던 임시 파일 두 가지는 그 파일의 머리말에 적었습니다. `android/build.sh`에는 시험 없이 컴파일만 하는 명령이 없어서, 그 사본에 Gradle 작업을 넘기는 경우 하나를 더해 썼습니다. 저장소의 `build.sh`는 고치지 않았습니다.
2. `~/.zigmini-release/android-emulator/emulator.sh <작업 폴더> start-adb`로 adb 서버를 켭니다.
3. 작업트리에서 `bun run heavy test --clean-env -- bun app-film.ts <작업트리> <새 apk> <전 apk 또는 -> <작업 폴더>/emulator.sh <결과 폴더> rest,films`를 돌립니다. 10분쯤 걸립니다. 찍지 못한 세 가지만 찍으려면 끝의 낱말을 `extra`로 씁니다.
4. `bun app-analyze.ts <결과 폴더>`가 영상마다 중간 프레임을 찾아 그림으로 붙입니다. `app-rest-view.sh <결과 폴더>`는 정지 상태 비교를 그림으로 만듭니다. 분석은 영상 하나에 0.5초, 208MB로 쟀습니다.

`app-film.ts`는 `.omo/evidence/ui-renewal-52664c6d/app/phone-check.ts`의 방식을 따랐고 그 파일은 고치지 않았습니다. 게이트웨이는 임시 홈, 빈 포트, 시험용 엔진, 가짜 모델을 썼습니다. 시작 직전에 찍은 값은 `ZIGMINI_HOME`과 `ZGW_HOME`이 보조 파일의 임시 폴더, `BUN_INSTALL`이 제 임시 폴더, `ZIGMINI_LAUNCHD_PREFIX`가 `test.zgwfilm2a31df47`, `ZGW_PORT`가 52563이었습니다.

## 헤비 명령과 자원

| 명령 | 시각 (KST) | 전 | 후 |
| --- | --- | --- | --- |
| 컴파일(android 헤비슬롯). 줄 서기 13분, 실행 6분 | 09:43~10:03 | 디스크 여유 123.0GiB, fseventsd 5.7MB | 121.1GiB, 5.5MB |
| 영상 실행(test 헤비슬롯). 줄 서기 21분, 실행 10분 | 10:04~10:35 | 121.1GiB, 5.0MB | 116.1GiB, 7.9MB |
| 두 번째 영상 실행. 줄에서 거둠, 시작하지 않음 | 10:43~10:46 | 115.3GiB, 6.8MB | 115.2GiB, 6.2MB |
| 정리 뒤 | 10:50 | | 115.8GiB, 4.9MB |

헤비슬롯 하나에는 처음부터 끝까지 다 하는 명령 하나만 올렸습니다. 영상 실행은 `app-film.ts` 하나가 게이트웨이와 가상 폰을 띄우고, 앱을 깔고, 찍고, 모두 내린 뒤 끝났습니다. 그림은 실행이 끝난 뒤에 봤고, 그동안 슬롯을 잡고 있지 않았습니다. 영상 분석과 느린 사본은 먼저 하나로 재어 보고(0.5초에 208MB, 0.4초에 1.1GB) 가벼워서 슬롯 밖에서 돌렸습니다.

## 정리한 것

- 제가 띄운 가상 폰, 격리 게이트웨이, adb 서버는 모두 내렸습니다. 다른 작업의 가상 폰과 adb 서버는 건드리지 않았습니다.
- 결과 파일(영상, 그림, 기록, 숫자, 스크립트)은 모두 영상 폴더와 이 증거 폴더로 옮겨 남겼습니다.
- 그 뒤에 임시 작업 폴더(`/private/tmp/zgw-2a31df47-app.qXf1G0`)를 지웠습니다. 그 안에 남아 있던 것은 가상 폰의 데이터, 바꾸기 전 앱의 소스 사본과 빌드 결과, APK 두 개입니다. 세션 대화 기록이나 사용량 기록은 없었습니다(이름으로 찾아 확인).
- 게이트웨이 보조 파일(`test/fixtures/inbox-server.ts`)이 만든 임시 홈 둘은 그 보조 파일이 끝날 때 스스로 지웠습니다. `phone-check.ts`와 같은 동작입니다. 그 안에는 가짜 모델과 주고받은 지어낸 내용만 있었습니다.
- 작업트리의 `android/app/build` 같은 빌드 결과는 남겼습니다. git이 무시하는 폴더이고 다음 빌드가 다시 씁니다.
- 운영 게이트웨이, `~/.zigmini`, 8700번 포트는 건드리지 않았습니다.
