# Android 조사 보고: 보안 확인 수명주기와 Manual 설정 통합

- 작업: 9cecda8d, 조사 전용(코드 변경·커밋·운영 조작 없음). 기준: `~/Developer/zigmini-security-9cecda8d`, 브랜치 `feat/security-inbox-allowlist-9cecda8d`, HEAD 55fd077a.
- 표기: "관찰"은 파일에서 읽은 사실입니다. "가설"은 실행으로 확인하지 않은 추정입니다. "제안"은 계약 종합 단계가 정할 항목입니다.
- 무거운 테스트, 에뮬레이터, 게이트웨이는 실행하지 않았습니다.

## 1. 현재 Android 보안검사 보류 흐름 (관찰)

| 단계 | 위치 | 현재 동작 |
| --- | --- | --- |
| 이벤트 해석 | `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:178-187` | `security-check.held`에서 `id`, `source`, `occurrences[].label/value/line/column`만 읽어 `ChatItem.Held`를 만듭니다. 같은 id는 한 번만 넣습니다. `security-check.resolved`는 `markHeld`(201-204)를 부릅니다. |
| 모델 | `Chat.kt:52-63` | `Held(key, source, values, resolved: String?)`. 상태는 "미해결" 또는 결과 문구 하나뿐입니다. 결과 문구는 sent / lost / 그 밖(=dropped) 세 가지입니다. |
| 화면 | `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:992`, `1126-1142` | 채팅 목록 안의 `HeldCard`. 버튼 "보내기"/"보내지 않기"는 `enabled = online`만 봅니다. 설명은 1135행 한 줄입니다. |
| 동작 | `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:1179-1191` | `decideHeld`가 `remote { decideHeld(id, send) }`를 부릅니다. 결과 `null`이면 "lost"로 표시합니다. 예외는 `notice`만 띄웁니다. 성공 결과는 버리고 `security-check.resolved` 이벤트에 맡깁니다. |
| HTTP | `android/core/src/main/kotlin/dev/zigmini/core/Gateway.kt:233-243` | `POST /api/security-check/held/:id {send}`. 404는 `null`, 그 밖 비성공은 `GatewayException`입니다. |
| 연결 | `MainActivity.kt:106` | `decideHeld = model::decideHeld`로 `AppActions`(Screens.kt:195)에 넘깁니다. |

백엔드 대응(관찰): 보류 항목은 메모리에만 있습니다(`src/security-check.ts:24-34`, `145-200`). `decide`는 항목을 먼저 지우고(196) 그 뒤 `send()`를 실행합니다(198). 전송 실패는 502 `send_failed`입니다(236). 보류 알림은 `publish`로만 나가고 기록에 남지 않습니다(`src/main.ts:153-155`). 해결 이벤트는 `conv: "*"`입니다(`src/main.ts:654-658`). 확인함 답이 걸리면 `src/decisions.ts:202-209`가 보류하고 422 `{error, message, held}`를 돌려줍니다(`src/decisions.ts:649-650`).

## 2. 요구사항 대비 Android 공백

관찰된 공백:
1. 즉시 잠금이 없습니다. `HeldCard` 버튼은 처리 중에도 눌립니다(Screens.kt:1137-1138). 두 번 누르면 POST가 두 번 나갑니다. 두 번째는 404가 되어 카드가 "lost" 문구로 바뀝니다(AppModel.kt:1189).
2. 실패와 미확인을 구분하지 않습니다. 502는 알림만 띄우고 카드는 미해결로 남습니다(AppModel.kt:1185-1187). 그런데 백엔드는 이미 항목을 지웠습니다(security-check.ts:196). 다시 누르면 404가 되어 "게이트웨이가 다시 시작해…" 문구(Chat.kt:61)가 나옵니다. 이 문구는 사실과 다릅니다. 응답이 없는 전송 오류도 같은 경로입니다.
3. 재연결 복원이 없습니다. 연결 시 기록·확인함만 다시 읽습니다(AppModel.kt:628-640). `GET /api/security-check/held`를 부르지 않습니다. 웹은 연결마다 부릅니다(`web/app.js:2620-2628`). 보류 이벤트는 기록에 없으므로 연결이 끊긴 동안 생긴 보류는 Android에 보이지 않습니다.
4. 확인함에 없습니다. `InboxState`(`android/core/src/main/kotlin/dev/zigmini/core/Decisions.kt:310-330`)는 `DecisionInfo`만 다룹니다. 보류 항목은 채팅 카드로만 보입니다.
5. 확인함 답 보류(422)를 보류로 인식하지 않습니다. `interpretAnswer`(Decisions.kt:274-282)는 422를 `Unavailable`로 처리합니다. 응답 본문의 `held`는 버립니다.
6. 승인 결과 설명이 없습니다. "값을 기억함", "취소는 이번 전송만 멈춤", "확인함 답 취소 시 원래 질문은 답하지 않은 상태로 남음"을 설명하지 않습니다.
7. 테스트 훅이 없습니다. `decideHeld`는 `testHooks` 분기가 없습니다. `submitDecision`은 있습니다(AppModel.kt:972). `testHooks` 정의는 AppModel.kt:265-266 근처입니다.

8. 해결 이벤트가 Android 카드에 닿지 않습니다. `ChatState.apply`는 `e.conv != conv`이면 이벤트를 버립니다(Chat.kt:120). 백엔드 해결 이벤트는 `conv: "*"`입니다(main.ts:656). Android에는 `"*"` 처리가 없습니다(AppModel.kt·Chat.kt 검색 결과 없음). 그리고 `decideHeld`는 성공 결과를 버립니다(AppModel.kt:1189). 따라서 이 기기에서 보내기·보내지 않기에 성공해도 카드가 미해결로 남고, 다른 기기의 해결도 반영되지 않습니다. 기존 `HeldCardTest.kt:23`은 해결 이벤트를 `conv:"main"`으로 만들어 이 경로를 가립니다. 실행 확인은 하지 않았습니다(코드 읽기 근거).
9. 다른 대화 소유자의 확인함 답 보류(`source:"answer"`)도 같은 필터(Chat.kt:120)로 현재 채팅에 보이지 않습니다. 웹은 `source === "answer"`면 대화와 관계없이 보입니다(app.js:2586).

## 3. 초안(draft) 동작 (관찰)

- 입력창 초안은 Compose 지역 상태입니다: `rememberSaveable(state.chat.conv)`(Screens.kt:497). `UiState`에는 없습니다.
- 전송 프레임이 나가면 초안을 비웁니다(Screens.kt:2076, 이미지 경로 AppModel.kt:1125-1164).
- 백엔드는 보류 메시지의 원문을 `draft`로 보냅니다(security-check.ts:32-33, `src/hub.ts:840-844`). Android는 이 값을 읽지 않습니다. 따라서 Android는 지금 취소·분실 시 원문을 되돌리지 않고, 더 새로운 초안을 덮어쓰지도 않습니다.
- 웹은 같은 대화의 입력창이 비어 있을 때만 되돌립니다(app.js:2550, 2599).
- 제안: Android는 "되돌리지 않음"을 유지하고 카드에서 그 사실을 설명합니다. 되돌리기를 하려면 초안을 `UiState`로 올려야 하므로 범위가 커집니다. 둘 중 하나는 계약 종합이 정합니다. 어느 쪽이든 비어 있지 않은 입력창은 바꾸지 않는다는 테스트가 필요합니다.

## 4. Manual 설정 화면 배치 (관찰)

- 목표 화면은 `PairingScreen`(Screens.kt:379)의 `gatewaysOpen` 구역(Screens.kt:459-470)입니다. 순서: `VersionCard`(461) → `VoiceStatusCard`(462-465) → "매뉴얼" 버튼(467, tag `gateways-manual`) → "닫기"(469).
- 진입: 채팅 헤더를 누르면 `setGatewaysOpen(true)`(Screens.kt:686-688)입니다.
- 하위 패널 선례: `UiState.manual`(AppModel.kt:214-215) + 경로 분기(Screens.kt:286-288) + `openManual`/`closeManual`(AppModel.kt:897-918). `setGatewaysOpen`은 `manual = null`로 닫습니다(AppModel.kt:454). 게이트웨이 전환은 600-604행에서 상태를 초기화합니다.
- 배치하면 안 되는 곳: 알림 설정은 작업 상태 패널 안에 있습니다(Screens.kt:547-553). 허용 목록은 여기에 넣지 않습니다.
- 제안 배치: 461-467 사이에 "보안검사 허용 값" 버튼(tag 예: `gateways-security-allow`)을 두고, Manual과 같은 방식의 전용 패널(`UiState.securityAllow`, 분기는 Screens.kt:289 앞)을 엽니다.

## 5. 인증·API 관례 (관찰)

- 앱은 LAN 포트로 접속합니다. LAN 포트는 `handle(req, srv, false)`(`src/main.ts:877`), 웹 포트는 `true`(875)입니다.
- 보안검사 켜기/끄기 PUT은 신뢰 포트만 허용합니다(security-check.ts:212, 403). 허용 목록 삭제·전체 삭제를 Android에서 하려면 백엔드가 기기 인증 LAN 요청을 허용해야 합니다. 이것은 계약 종합이 정할 권한 결정입니다.
- 인증 헤더: `withAuth`가 `Authorization: Bearer <기기 자격>`을 붙입니다(Gateway.kt:267-274). 설정 API 선례: `GET/PUT api/settings/notifications`(Gateway.kt:122-130). 실패는 `GatewayException(status, error)`입니다(Gateway.kt:278-282).
- 결정함 선례: 리비전 + `submissionId` 멱등(Decisions.kt:246-289), 결과 분류 `Accepted/Conflict/Rejected/Gone/Unavailable`(257-282), 무응답은 `DecisionFailure.NoReply`(292-297).

## 6. Android가 백엔드 계약에 요구하는 필드 (제안)

보류 항목(목록·이벤트·확인함 공통):
- `id`(승인 식별자 하나), `conv`, `source`(`message|answer`), `createdAt`, `revision`.
- `state`: `pending|processing|sent|cancelled|failed|unconfirmed`. 클라이언트 로컬 잠금과 별개로 서버 상태가 필요합니다.
- `occurrences[]`: `kind`, `label`, `value`, `line`, `column`. 값은 보류 전용 경로로만 받고, 일반 확인함 기록에는 불투명 참조만 둡니다(요구 6).
- 확인함 답이면 원래 결정 참조(`decisionId`)와 "원래 질문은 답하지 않은 상태로 남음" 판단 근거.
- `draft`는 `source:"message"`일 때만, 사용자 화면에만.

결정 요청·응답:
- 요청: `{send: boolean, submissionId, expectedRevision}`. 같은 `submissionId` 재시도는 같은 결과를 돌려줘야 전송이 최대 한 번입니다.
- 응답: `{id, outcome, state, registered: [{value, kind}], allowPersisted: boolean}`. 저장 실패와 전송 실패를 따로 알려야 Android가 "보냈지만 기억 못함" 같은 경우를 표시합니다.
- 오류 구분: 404(없음/재시작), 409(다른 기기가 먼저 처리, 최신 항목 포함), 502(전송 실패, 결과 상태 포함).
- 422 확인함 답 응답의 `held`는 같은 항목 구조여야 합니다.

이벤트: `security-check.held`, `security-check.resolved {id, outcome, state, revision}`. 연결 시 기준 목록은 `GET /api/security-check/held`(또는 확인함 페이지에 포함)입니다.

허용 목록:
- `GET` 항목: `id`, `value`, `kind`, `label`, `approvedAt`, 승인 출처(기기 이름 등 공개 가능한 값), 목록 `revision`.
- 개별 삭제와 전체 삭제, 각 결과에 새 목록 또는 `revision`. 변경 이벤트(예: `security-allow.updated`)는 다른 기기 반영용입니다.

## 7. Android 독립 편집 범위 (제안)

| 파일 | 변경 |
| --- | --- |
| `android/core/src/main/kotlin/dev/zigmini/core/` 새 파일(예: `SecurityHolds.kt`) | 보류 항목·허용 목록 모델, JSON 해석, 순수 상태 기계(잠금, HTTP/이벤트 병합, 리비전, 재연결 기준 목록) |
| `core/.../Chat.kt:52-63, 178-204` | 새 상태 모델로 카드 표시 연결, 결과 문구 확장(failed/unconfirmed/cancelled) |
| `core/.../Gateway.kt:233-243` 근처 | 보류 목록·결정 요청 확장, 허용 목록 GET/DELETE |
| `core/.../Decisions.kt:274-282` | 422 `held` 해석 |
| `app/.../AppModel.kt` | `decideHeld` 잠금·멱등·결과 분류, `testHooks` 항목, 재연결 시 보류 목록 로드(628-640), 허용 목록 패널 상태와 동작, 이벤트 처리(700-720 근처) |
| `app/.../ui/Screens.kt` | `HeldCard` 설명·잠금·상태 문구, 확인함 보류 항목, Manual 화면 버튼과 패널 |
| `app/.../MainActivity.kt:103-106` | 새 동작 연결 |
| `android/README.md`, `android/README.ko.md` | 바뀐 화면 설명(두 파일 함께) |

백엔드(`src`), 웹(`web`), 공용 변이 실행기와 문서는 Android 범위 밖입니다.

## 8. 결정적 테스트 계획 (기존 테스트 확인 후 제안)

기존 테스트: `android/core/src/test/kotlin/dev/zigmini/core/HeldCardTest.kt:1-34`(이벤트→카드 2건), `DecisionStateTest.kt`, `AppModelTest.kt`(testHooks), `ManualScreenTest.kt:38-50`(Robolectric + `ZigApp(UiState, AppActions)`), Guard/Mutation 쌍(`ManualGuardTest.kt:73`, `ManualMutationTest.kt:17-58`), 공용 `CodeMutator`(`WorkStatusLayoutGuardTest.kt:163`), 시드 `testSeed`(같은 파일 56).

새 테스트(시간 대기 없이 상태 변화로 판정):
1. core 상태 테스트: `conv:"*"` 해결 이벤트 반영(공백 8 회귀), 누르는 즉시 잠금, 두 번째 누름 무시, HTTP 결과와 이벤트 순서가 바뀌어도 같은 최종 상태, 낮은 리비전 무시, 다른 기기 해결, 재연결 목록에서 사라진 항목, 502/무응답/409/404 구분.
2. 422 `held` 해석, 허용 목록 JSON 해석(누락·잘못된 값).
3. AppModelTest: `testHooks.decideHeld`로 POST가 한 번만 나가는지, 응답 전 연결이 끊긴 경우 `unconfirmed`인지, 재연결 시 목록 로드.
4. Compose 화면 테스트: 선택 전 설명 문구, 처리 중 버튼 비활성, 상태별 문구, 비어 있지 않은 입력창 보존, Manual 화면에 허용 목록 버튼이 있고 작업 상태 패널에는 없음, 개별 삭제·전체 삭제 확인 문구.
5. 변이 감시: `SecurityHoldsGuardTest` + `SecurityHoldsMutationTest`(대상 `dev.zigmini.core.SecurityHoldsKt` 순수 함수). 새 테스트의 20% 이상을 감시 테스트로 지정합니다. 동등 변이는 근거와 함께 제외 목록에 둡니다.
6. 합성 값만 씁니다. 보안검사 규칙이 요구하면 조합해서 만듭니다(HeldCardTest.kt:13의 합성 내부 IP 선례).

## 9. 명령 (그대로 실행 가능)

- 집중 앱 테스트: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh app-test 'dev.zigmini.app.SecurityHold*'`
- core 테스트만 도는 집중 명령은 `build.sh`에 없습니다(관찰: android/build.sh:108-298). core는 아래 전체 명령으로 돕니다.
- 전체 Android: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy android -- ./android/build.sh test` (`:core:test :app:testDebugUnitTest :app:assembleDebug`, build.sh:155-157)
- Android 변이(새 시드, 로컬 전용): `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- ./android/build.sh mutation '' 'dev.zigmini.app.SecurityHoldsMutationTest'` (인자: 시드, 필터. build.sh:243-258. 기록은 `.omo/evidence/mutation/`. 증거 위치는 `ZGW_MUTATION_EVIDENCE_DIR`로 이 작업 폴더를 지정할 수 있음)
- 화면 렌더 캡처: `./android/build.sh screens` → `android/app/build/screenshots/*.png` (build.sh:222-225)
- APK: `./android/build.sh apk` → `android/dist/zigmini-debug.apk`

## 10. 에뮬레이터 QA 절차 (실제 폰 미사용)

선례: `.omo/evidence/turn-stats-183/android-qa.md:24-28, 55-61`. SDK 복사 방법과 해시: `.omo/evidence/turn-stats-183/android-sdk-copy.json`.
관찰: 감사된 SDK 사본은 `~/Developer/zigmini-tps-4e82ccb4/.omo/tmp/android-tps-183/sdk`에 있습니다. 이 사본은 다른 작업의 소유입니다. PATH에는 `adb`, `emulator`가 없습니다.

1. 감사된 SDK를 이 작업 폴더 `.omo/tmp/android-security-9cecda8d/sdk`로 `cp -cRp` 복사하고, android-sdk-copy.json의 하위 트리 해시와 비교합니다.
2. `export ANDROID_SDK_ROOT=~/Developer/zigmini-security-9cecda8d/.omo/tmp/android-security-9cecda8d/sdk ANDROID_AVD_HOME=~/Developer/zigmini-security-9cecda8d/.omo/tmp/android-security-9cecda8d/avd`를 설정합니다.
3. 작업 소유 AVD를 만듭니다: `"$ANDROID_SDK_ROOT/cmdline-tools/23.0/bin/avdmanager" create avd -n zgw-sec-9cecda8d -k 'system-images;android-36;google_apis;arm64-v8a'` (이미지 경로는 SDK 사본에서 확인).
4. 에뮬레이터를 띄웁니다: `"$ANDROID_SDK_ROOT/emulator/emulator" -avd zgw-sec-9cecda8d -port 5584 -no-snapshot -no-audio -no-window`.
5. 별도 adb 서버만 씁니다: `ADB="$ANDROID_SDK_ROOT/platform-tools/adb -P 15083"`, 모든 명령에 `-s emulator-5584`를 붙입니다. 운영 adb와 폰용 키는 쓰지 않습니다. `./android/build.sh install`도 쓰지 않습니다(실제 폰용).
6. 격리 게이트웨이를 합성 데이터로 띄웁니다. 기존 픽스처(`test/fixtures/inbox-ui-server.ts`, `test/fixtures/enroll-device.ts`, `test/fixtures/turn-stats-server.ts`)를 본떠 보류 항목을 만드는 픽스처가 필요합니다(가설: 기존 픽스처 중 보류를 만드는 것은 없음, 내용 미확인).
7. 설치: `$ADB -s emulator-5584 install -r android/dist/zigmini-debug.apk`. 앱의 주소·토큰 입력으로 격리 게이트웨이에 등록합니다. 토큰은 출력하지 않습니다.
8. 시나리오: 채팅 보류 카드(보내기, 보내지 않기, 두 번 누르기), 확인함 항목, 웹에서 먼저 처리(다른 클라이언트), 처리 중 게이트웨이 중단(실패/미확인), 재연결 복원, 입력창 초안 보존, Manual 화면의 허용 목록 표시·개별 삭제·전체 삭제.
9. 증거: `$ADB -s emulator-5584 exec-out screencap -p > <파일>.png`, `$ADB -s emulator-5584 shell uiautomator dump /sdcard/ui.xml` 후 `pull`. 화면에는 합성 값만 보이게 합니다.
10. 정리: `$ADB -s emulator-5584 emu kill`, `$ADB kill-server`, 격리 게이트웨이와 픽스처 종료, 포트(5584/5585, 15083, 게이트웨이 포트) 리스너 없음 확인, `.omo/tmp`의 AVD 삭제. SDK 사본 보존 여부는 정리 기록에 적습니다.

## 11. 계약 종합에 넘길 미정 항목

1. 보류 항목을 `DecisionInfo`의 한 종류로 넣을지, 별도 목록으로 확인함에 합칠지.
2. LAN 기기 인증으로 허용 목록 삭제를 허용할지(현재 PUT 설정은 신뢰 포트 전용).
3. Android 초안 정책: 되돌리지 않음 유지(권장) 또는 빈 입력창에만 되돌림.
4. 저장 실패와 전송 실패가 함께 날 때의 결과 필드와 문구.
