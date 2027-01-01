# 접은 오른쪽 칸의 5시간 제한 표시 (개선 1062, 앱)

시험은 `run-app.sh`로 돌렸습니다(결과: `app-runs.txt`).

- 고치기 전 코드: `UsageReachedScreenTest` 3개 중 2개 실패. 나머지 1개는 "막힌 계정이 없으면 전과 같다"로, 전에도 맞아야 하는 것입니다.
- 고친 코드: 3개 모두 통과. 둘레의 시험까지 26개 묶음 176개가 모두 통과했습니다(1036의 시험 포함).
- 그림: 막힌 계정이 없을 때의 4장은 고치기 전과 파일까지 같습니다. 막힌 계정이 있을 때의 4장에는 모서리의 표시만 더해졌습니다.

## 접은 사용량이 보이는 곳

`SideColumn.kt`의 `SideStrip` 한 곳입니다. `usageSummaryOf`, `usageSummarySaid`, `strip.usage`, `side-usage`를 `android/` 전체에서 찾았고, 앱 코드에서는 이 파일만 씁니다. 홈 화면 위젯은 없습니다(`AppWidget`, `Glance` 검색 결과 없음). 채팅 머리와 알림은 사용량 숫자를 쓰지 않습니다.

## 바꾼 것

| 파일 | 내용 |
|---|---|
| core `Usage.kt` | `UsageReached`, `usageReachedOf(usage, nowMs)`, `usageReachedSaid(reached, nowMs, lang, zone)`. 5시간 창은 f7cfe929d의 `limitOf`와 `SESSION_SECONDS`로 찾습니다. 값이 없는 상태는 `usageGapOf`로 거릅니다. |
| core `UsageStrings.kt` | `strip.usage.reached`, `strip.usage.reached.open`. 지시한 문장 그대로입니다. |
| `Icons.kt` | `ZigIcons.TriangleAlert`. Lucide 1.96.0의 `triangle-alert` 파일과 경로가 같은 것을 확인했습니다. |
| `SideColumn.kt` | 표시, 음성 안내 문장, 초기화 시각 타이머 |
| `android/DESIGN.md` | 접은 칸 설명에 표시 문장 추가 |

- 표시는 14dp이고 타일 오른쪽 위 모서리에서 3dp 안쪽에 있습니다. 완성된 타일 위에 그리기만 하므로 새 노드가 없고 크기와 자리가 바뀌지 않습니다. 움직임은 없습니다.
- 색은 `Zig.warn`입니다. 기존 `LookContrastTest`가 이 색을 밝은 테마와 어두운 테마의 모든 바탕에서 3:1 이상으로 확인합니다.
- 타이머는 표시가 있을 때만, 가장 가까운 초기화 시각 하나를 기다립니다. 칸을 펼치거나 표시가 없어지면 함께 끝납니다. 원래 있던 30초 시계(`rememberUsageLook`)는 바꾸지 않았습니다.
- 안내 문장은 기존 문장 뒤에 마침표와 빈칸을 두고 붙습니다. 기존 문장에는 끝 마침표가 없습니다. 웹도 같은 방식인지 맞춰 봐야 합니다.
- 초기화가 다른 날이면 영어는 "It resets at Jan 2, 01:00.", 한국어는 "1월 2일 01:00에 초기화됩니다."입니다. 영어의 "at"은 날짜 앞에서 조금 어색하지만 뜻이 분명해서 지시한 문장을 그대로 두었습니다.

아이콘은 `triangle-alert`로 정해 `app/icon.txt`에 적었습니다. 앱과 웹에는 세 후보가 모두 없었습니다. 이 보고를 쓸 때 `web/icon.txt`는 아직 없었습니다.

## 돌린 시험

새 시험은 5개이고 그중 2개(40%)를 뮤테이션이 감시합니다.

- `:app:testDebugUnitTest`
  - `dev.zigmini.app.UsageReachedScreenTest` (새 파일, 3개)
  - `dev.zigmini.app.UsageGuardTest` (새 시험 2개: `anAccountIsAtItsFiveHourLimitUntilTheReset`, `theMarkOfTheFoldedColumnNamesTheAccountsAndTheirResets`)
  - 주변: `UsageScreenTest`, `UsageUnfoldScreenTest`, `SideMotionScreenTest`, `FrameScreenTest`, `LookContrastTest`, `EveryScreenCopyTest`
- `:core:test`
  - `dev.zigmini.core.UsageApiTest`, `dev.zigmini.core.StringsCoverageTest`, `dev.zigmini.core.AppDictionariesTest`
- 뮤테이션: `dev.zigmini.app.UsageMutationTest`. 새 함수 두 개는 `UsageGuardTest.kt`의 `USAGE_TARGETS`에 넣었습니다. `UsageMutationTest.kt`는 고칠 것이 없었습니다. 기본 실행은 변이 20개만 무작위로 고르므로, 새 함수의 변이를 모두 보려면 `ZGW_MUTANTS=all`로 한 번 돌려야 합니다.
- 그림: `StripCaptureTest.kt`를 `android/app/src/test/kotlin/dev/zigmini/app/`에 복사해 돌립니다. `build/strip/<ko|en>-<light|dark>-<none|reached>.png` 8장이 나옵니다. 새 이름을 쓰지 않아 f7cfe929d에서도 컴파일되도록 썼습니다. `none` 4장은 전후가 같아야 합니다.

`UsageReachedScreenTest.kt`도 새 이름을 쓰지 않으므로 f7cfe929d에 복사해 돌릴 수 있습니다. 거기서는 `whileNobodyIsAtTheFiveHourLimitTheStripIsWhatItWas`만 통과하고 나머지 두 개는 실패해야 합니다. `UsageGuardTest`의 새 시험은 새 함수를 부르므로 옛 코드에서는 컴파일되지 않습니다.

문장 시험은 `UsageGuardTest`에 두었습니다. 같은 내용을 `UsageApiTest.kt`에 또 쓰지 않아서 그 파일은 바꾸지 않았습니다.

## 확인하지 않은 것

- 실제 폰과 TalkBack 음성은 확인하지 않았습니다.
- 기기 시계를 뒤로 돌린 경우는 다루지 않았습니다. 이미 지난 것으로 본 초기화 시각은 접은 칸이 다시 그려질 때까지 지난 것으로 남습니다.

## 머지 충돌

두 작업의 지금 파일(커밋하지 않은 변경 포함)로 `git merge-file`을 임시 사본에서 돌렸습니다.

- `gpt-login-legacy-60a70beb`: `Usage.kt`, `UsageStrings.kt`, `UsageGuardTest.kt`를 함께 고치지만 충돌은 0건입니다. 그 작업이 더하는 `NotSharedAgain`도 `usageGapOf`가 값을 돌려주므로 표시에서 빠집니다.
- `easy-setup-47ca2c5d`: 이 작업이 바꾼 파일을 고치지 않습니다.
- 두 작업이 그 뒤에 더 고치면 다시 확인해야 합니다.

## CHANGELOG 제안

> - **The folded side column of the app warns of a used-up 5-hour limit (improvement 1062).** Folded, the column shows one number, the weekly limit of the default agent's account, so an account that had used all of its 5-hour limit could not be seen there. While an account of any provider is at that limit, the usage tile now has a small warning sign in its corner, and TalkBack says which account it is and when the limit resets. The sign goes away by itself at the reset. The number and its meaning are unchanged, and without such an account the column looks as before. No migration is needed.

## 다른 버그

찾지 못했습니다.
