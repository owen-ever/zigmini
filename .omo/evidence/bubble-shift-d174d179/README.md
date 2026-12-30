# 개선 919: 내 말풍선과 ▲▼ 버튼 (작업 d174d179)

## 웹: 쓰이지 않던 줄을 지움

- 지운 줄: `web/theme.css`의 `.nav-btn { --under: light-dark(rgb(255 255 255 / 0.702), rgb(56 58 64 / 0.702)); }`와 그 주석.
- 쓰이지 않던 까닭: 같은 파일의 공통 버튼 규칙 `:is(.glass, .nav-item[aria-current], …)`은 목록에서 가장 강한 선택자의 세기를 가집니다. 그래서 그 안의 `--under: transparent`가 늘 이겼습니다. 두 줄은 같은 커밋(969ff00dd)에서 함께 들어왔습니다.
- 확인: `bun .omo/evidence/bubble-shift-d174d179/web.ts <사진 폴더> <고치기 전 작업 폴더>`. 실제 웹 화면에 지어낸 대화를 넣고 Aside의 자기 탭에서 잽니다.

| 잰 것 | 고치기 전 | 고친 뒤 |
|---|---|---|
| 보통 버튼의 바탕(라이트, 다크) | `rgba(0, 0, 0, 0)` | 같음 |
| 새 글이 있는 버튼의 바탕(라이트 / 다크) | `rgb(85, 56, 209)` / `rgb(102, 73, 224)` | 같음 |
| 저사양 모드의 바탕(라이트 / 다크) | `rgb(255, 255, 255)` / `rgb(63, 65, 73)` | 같음 |
| 위 세 상태의 바탕 그림, 그림자, 글자색, 투명도 | | 모두 같음 |
| 보통 버튼 부분의 픽셀(1440px) | | 같음 |
| 사진 전체(390px) | | 바이트까지 같음 |

- 잰 조합: 1440px과 390px, 라이트와 다크, 버튼 밑에 내 말풍선이 있을 때와 버튼 옆에 에이전트의 글이 있을 때.
- 새 테스트는 쓰지 않았습니다. 화면의 동작이 바뀌지 않았기 때문입니다.
- 뮤테이션: `bun run test:mutation --base 8735b5c40`. 바뀐 줄을 감시하는 뮤테이션 테스트가 없어 변이는 0개입니다. 뮤테이션 테스트 555개 파일의 기준 줄 5,284개는 모두 그대로 있습니다(`mutation/`의 기록).

## 앱: 내 말풍선의 자리와 버튼의 바탕

- 바꾼 곳: `ui/ChatScreen.kt`의 `MineRow`, `Bubble`, `NAV_UNDER`, `NAV_EDGE`, `ui/Hand.kt`의 `mineEnd`와 `LocalHand`, `ui/Frame.kt`의 `ZigApp`(손 설정을 화면 전체에 전함).
- 자리의 계산: 버튼의 자리 16dp + 버튼의 크기 44dp / 2 = 화면 오른쪽 끝에서 38dp. 왼손이면 전처럼 18dp.
- 작업의 대화 화면(작업 469c844d)도 `MineRow`와 `Bubble`을 쓰므로 함께 따라옵니다. 그 화면에는 ▲▼ 버튼이 없습니다.

### 2026-12-30 커밋할 때의 상태

| 확인 | 상태 |
|---|---|
| 앱 코드 컴파일(`:app:compileDebugKotlin`) | 통과(11시 46분 KST) |
| 아래 앱 테스트 | 통과. 작업 f4f8f4e3이 합친 앱 `1ded50635`에서 돌림(2026-12-30 13:45 KST에 끝남). `MyMessagePlaceTest`는 재는 방법을 고친 뒤(`a9db4e452`) 4개 통과(14:02 KST) |
| 고치기 전 코드에서 새 테스트가 실패하는지 | 아직 안 봄 |
| 뮤테이션 | `HandMutationTest` 시드 8426899580194673086, 변이 19개, 살아남은 변이 0개(`../bundle-f4f8f4e3/mutation-app/hand.txt`) |
| 앱 사진, 시안과의 비교, 40%의 픽셀 확인 | 아직 없음 |

- 11시 43분에 한 번 돌렸지만 임시 사진 테스트의 이름이 다른 테스트와 겹쳐 테스트 코드가 컴파일되지 않았습니다. 그래서 돌아간 테스트는 없습니다. 이름은 고쳤습니다.

### 돌릴 것

- 새 테스트: `MyMessagePlaceTest`(4개), `HandGuardTest.myMessageEndsAtTheMiddleOfTheScrollButtonsOnTheirSide`(뮤테이션 감시, 새 테스트 5개 가운데 1개).
- 함께 볼 기존 테스트: `HandGuardTest`, `HandScreenTest`, `ChatRowsGuardTest`, `ChatFollowScreenTest`, `OutboxScreenTest`, `MessageReferenceScreenTest`, `ChatCopyTest`, `AnswerCopyTest`, `ChatLinkTest`, `ButtonsScreenTest`, `HostRevokeScreenTest`, `SendModeScreenTest`, `ScreensTest`, `FrameScreenTest`.
- 고치기 전 코드의 실패: 이 커밋의 `MyMessagePlaceTest.kt`만 앞 커밋의 코드에 넣고 돌립니다. 오른손 테스트 3개는 실패하고 왼손 테스트 1개는 통과해야 합니다.
- 뮤테이션: `HandMutationTest`. 이번에 바뀐 줄은 `ui/Hand.kt`의 `mineEnd`입니다. 새 무작위 시드와 `ZGW_MUTANTS=all`로 돌립니다.
- 사진: `BubbleShiftShotsTest.kt`를 `android/app/src/test/kotlin/dev/zigmini/app/`에 잠시 넣고 돌립니다. 사진 25장이 `android/app/build/screenshots/bubble-shift/`에 생깁니다. 끝나면 그 파일을 지웁니다.
