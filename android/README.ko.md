[English](README.md) | 한국어

# 지그미니 안드로이드 앱

게이트웨이 웹 지그와 같은 대화를 폰에서 쓰는 네이티브 앱(Kotlin + Jetpack Compose)입니다. `zigmini setup`에서 고른 외부 접속 주소로 게이트웨이의 앱 포트(기본 `8701`)에 붙습니다.

## 기능 (MVP)

- **기기 등록:** 앱이 맥의 폰 등록 QR을 찍거나 붙여 넣은 등록 글을 받아, 한 번 쓰는 토큰을 기기 자격 증명으로 바꿉니다. 발급된 기기 비밀값은 Android Keystore 키로 암호화해 폰에만 저장합니다. 맥에서 등록을 취소한 기기는 새 QR로 다시 등록해야 합니다.
- **게이트웨이 여러 개:** 앱 하나가 게이트웨이 여러 개를 두고 모든 게이트웨이의 알림을 받습니다. 알림을 누르면 그 게이트웨이로 바뀝니다.
- **업데이트:** 버전 알림이 새 게이트웨이 버전과 "업데이트" 버튼(권한 안내문이 바뀌면 맥에서 동의해야 함), 새 앱 버전과 "내려받기" 버튼을 보여 줍니다.
- **채팅:** `main` 대화의 기록, 실시간 답변, 알림과 오류를 보여 줍니다. 답변 서식(제목, 목록, **굵게**, `코드`)도 표시합니다.
- **완료 답변 통계:** 엔진이 측정한 TPS·모델 처리 시간·캐시 적중률을 별도 정보로 표시합니다. 도구 호출 전후의 모델 응답을 합친 한 응답 턴의 값이며, 처리 시간에는 도구 실행 시간이 들어가지 않습니다. 없는 값은 생략합니다. 측정한 생성 시간의 합계가 500ms보다 짧으면 TPS를 생략합니다. 재접속해도 같은 답변과 게이트웨이에만 붙입니다. 답변 복사와 알림에는 넣지 않습니다. 새 게이트웨이와 엔진이 필요하며, 게시된 작업 보고에는 다른 응답의 생성 속도를 붙이지 않습니다.
- **승인 카드와 질문 카드:** 권한 요청(승인/거절), 선택, 확인, 입력, 그리고 ask_user_question 질문 카드를 처리합니다.
- **에이전트 도구 요청:** 에이전트의 도구 요청을 "도구 사용 허가" 카드로 보여 주고 "이 도구 허용"과 "허용하지 않음" 버튼을 둡니다. 권한은 도구 단위이므로 카드는 도구만 보여 줍니다. "권한 관리"는 그 권한을 열고, "권한 회수"는 권한을 없앱니다. 범위 편집은 웹에서 합니다. 앱에는 에이전트 전체 편집 화면이 없습니다. 이 기능이 없는 앱은 "이 권한은 웹에서 확인해 주세요"를 보여 주며 일반 확인으로 답하지 않습니다. 새 게이트웨이와 앱이 필요합니다. [사용 설명서](../docs/manual.ko.md#도구-권한)의 도구 권한을 참고하세요.
- **보안 확인:** 게이트웨이가 탐지 값을 엔진에 보내기 전에 보류하고 확인함과 채팅에 같은 항목을 보여 줍니다. 보내기를 선택하면 원본을 전송하고 표시한 정확값을 해당 게이트웨이에 기억합니다. 취소는 이번 전송만 중단합니다. 확인함 답을 취소해도 원래 질문은 미답변으로 남습니다. Android는 취소한 메시지를 입력창에 되돌리지 않고 새 초안도 바꾸지 않습니다. 처리 중에는 두 선택을 잠그고 HTTP 응답과 다른 기기의 해결 이벤트로 결과를 갱신합니다. 전송 미확인은 자동 재전송하지 않습니다. 구형 앱의 일회성 보내기는 허용 값을 등록하지 않습니다.
- **허용 값:** 작업 상태 화면이 아니라 매뉴얼 버튼이 있는 게이트웨이 설정 화면에서 엽니다. 값, 종류, 승인 시각, 승인한 클라이언트를 봅니다. 개별 삭제와 전체 삭제는 다음 전송부터 해당 값을 다시 검사하게 하며 이미 승인한 전송을 취소하지 않습니다. 비공개 설치별 목록은 재시작 후에도 유지합니다. 저장에 실패하면 보내지 않습니다. 저장한 뒤 전송이 실패하면 값은 기억된 상태로 남을 수 있습니다. 저장소와 릴리스 보안검사는 바꾸지 않습니다.
- **도식:** 답변의 `zigmini-diagram` 블록을 그립니다(0.9.0-beta.1부터).
- **중단:** 작업 중일 때만 입력창 옆에 중단 버튼이 보입니다.
- **명령과 스킬:** 입력창에 `/`를 입력하면 게이트웨이의 명령·스킬 목록이 뜹니다. 항목을 고르면 입력창에 삽입되고, 전송 버튼을 눌러 실행합니다.
- **Mac 파일:** 입력창에 `@`를 입력하면 "현재 게이트웨이 Mac 파일" 시트가 열립니다. 이 시트는 폰이 아니라 게이트웨이 Mac의 파일을 보여 줍니다. 폰 이미지 선택과는 별개이며 폰 이미지 선택은 그대로 동작합니다. 등록한 기기는 폴더나 기기를 따로 설정하지 않습니다. HTML, Markdown, TXT, PDF를 파일당 10 MiB, 메시지당 문서 4개까지 첨부합니다. 파일을 선택하면 바뀌지 않는 사본을 저장하므로 이후 원래 파일을 고쳐도 영향이 없습니다. 보내기를 해야 받는 대화만 읽을 수 있습니다. "원본 저장"은 보낸 파일의 원본을 폰에 저장합니다. 모델 경로, 회수의 한계, macOS 권한은 [사용자 매뉴얼](../docs/manual.ko.md)의 '이 Mac의 파일'을 보세요. 구형 게이트웨이에 연결하면 앱은 Mac 문서를 지원하지 않는다고 표시하고 폰 이미지는 계속 쓸 수 있습니다.
- **작업 표시:** 지그 캐릭터는 작업 중 평소의 두 배 속도로 움직이고, 작업이 끝나면 원래 속도로 돌아옵니다. 시스템 애니메이션 끄기 설정을 따릅니다.
- **쪽지:** 웹 지그와 같은 쪽지를 보고 고칩니다. 텍스트와 이미지 최대 두 장을 게이트웨이 DB에 보관하고, 다른 기기의 수정도 반영합니다. 이미지 삭제는 쪽지에서만 제거하며 대화가 공유하는 업로드 파일은 지우지 않습니다.
- **질문 알림:** 보이는 웹 지그 화면이 없을 때 작업 질문을 앱 알림으로 받습니다. 일정·질문·연결 유지 알림은 소리 없이 Android 기본 알림 진동만 사용하며, 반복 상태 갱신은 다시 울리지 않습니다. 기기 설정과 방해 금지 설정은 Android가 적용합니다.
- **앱 알림 수준:** 헤더의 상태 태그를 짧게 눌러 기존 설정창을 엽니다. 매뉴얼 위에서 "확인함 알림만"(기본)과 "모든 답장 알림"(확인함 포함) 중 하나를 고릅니다. 작업 상태 화면에는 두 선택기를 표시하지 않습니다. 웹 설정도 같은 게이트웨이 저장값을 바꿉니다. 앱은 현재 게이트웨이의 값만 바꿉니다. 저장에 실패하면 마지막으로 확인된 선택을 유지하고 "다시 시도"를 표시합니다. 모든 답장은 main·작업 에이전트의 개별 완성 메시지를 뜻하며 사용자 메시지와 스트리밍 조각은 제외합니다. 재전송된 같은 답장은 다시 알리지 않습니다. 명시적 알림과 일정은 별개입니다. 답장 알림은 진동만 사용하고, 누르면 보낸 게이트웨이의 채팅을 엽니다. 새 게이트웨이와 새 앱이 필요합니다.
- **말하기:** 버튼을 누르고 있는 동안 녹음하고, 떼면 게이트웨이 STT를 거쳐 메시지로 보냅니다.
- **음성 답변:** 켜 두면 답변이 끝날 때 요약본을 읽어 줍니다. 기본값은 꺼짐입니다.
- **매뉴얼:** 게이트웨이 연결 화면(헤더의 상태 태그를 눌러 엶)의 "매뉴얼" 버튼이 연결한 게이트웨이의 사용자 매뉴얼을 보여 줍니다. 한국어가 먼저 보이고, "English" 버튼으로 언어를 바꿉니다. 매뉴얼이 없는 게이트웨이 버전(0.8.0-beta.4 이전)에는 "이 게이트웨이 버전에는 매뉴얼이 없습니다"가 보입니다.

0.9.0-beta.1(`versionCode` 27)은 도식, 정확값 허용이 있는 보안 확인함, 알림 수준 설정을 더하고 헤더에 모델 선택기 자리를 남깁니다. APK 발행은 폰에 앱을 설치하지 않습니다. 아래 절차로 직접 설치합니다. 릴리스 노트: [docs/releases/0.9.0-beta.1.ko.md](../docs/releases/0.9.0-beta.1.ko.md).

0.9.0-beta.2(`versionCode` 28)는 게이트웨이 핫픽스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/0.9.0-beta.2.ko.md](../docs/releases/0.9.0-beta.2.ko.md).

0.9.0-beta.3(`versionCode` 29)은 압축 실패를 고치는 게이트웨이 수정입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/0.9.0-beta.3.ko.md](../docs/releases/0.9.0-beta.3.ko.md).

1.0.0-beta.1(`versionCode` 30)은 설명 창이 있는 설정 스위치, 형식 검증 도구별 설치 버튼, 보안 설정의 기준 항목 목록, 화면 언어 설정, 닫기 버튼이 있는 전체 높이 쪽지를 더합니다. 릴리스 노트: [docs/releases/1.0.0-beta.1.ko.md](../docs/releases/1.0.0-beta.1.ko.md).

1.0.0-beta.2(`versionCode` 31)는 게이트웨이 핫픽스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.0.0-beta.2.ko.md](../docs/releases/1.0.0-beta.2.ko.md).

1.0.0-beta.3(`versionCode` 32)은 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.0.0-beta.3.ko.md](../docs/releases/1.0.0-beta.3.ko.md).

1.1.0-beta.1(`versionCode` 33)은 Mac 파일 선택, 에이전트 협업 카드, 알림에서 확인함 열기 수정(버그 166)을 더합니다. 릴리스 노트: [docs/releases/1.1.0-beta.1.ko.md](../docs/releases/1.1.0-beta.1.ko.md).

1.1.0-beta.2(`versionCode` 34)는 게이트웨이 핫픽스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.1.0-beta.2.ko.md](../docs/releases/1.1.0-beta.2.ko.md).

1.1.0-beta.3(`versionCode` 35)에서는 `@` Mac 파일 시트가 입력한 경로로 폴더를 탐색하고, Mac 파일 버튼이 없어지고, 도구 권한 카드가 읽기 쉬운 도구 이름을 보입니다. 릴리스 노트: [docs/releases/1.1.0-beta.3.ko.md](../docs/releases/1.1.0-beta.3.ko.md).

1.1.0-beta.4(`versionCode` 36)에서는 질문 카드를 채팅과 같은 Markdown으로 그리고, 도구 권한 카드를 도구 단위로 보입니다(동작 한 번 확인 카드와 탭 고르기 없음). 릴리스 노트: [docs/releases/1.1.0-beta.4.ko.md](../docs/releases/1.1.0-beta.4.ko.md).

1.1.0-beta.5(`versionCode` 37)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.1.0-beta.5.ko.md](../docs/releases/1.1.0-beta.5.ko.md).

1.1.0-beta.6(`versionCode` 38)은 앱 설정의 "형식 검증" 묶음을 숨깁니다(버그 377). 릴리스 노트: [docs/releases/1.1.0-beta.6.ko.md](../docs/releases/1.1.0-beta.6.ko.md).

1.1.1-beta(`versionCode` 39)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.1.1-beta.ko.md](../docs/releases/1.1.1-beta.ko.md).

1.1.2-beta(`versionCode` 40)는 "결과물 검사" 설정의 설명만 바꿉니다. 에이전트 기억 저장소는 검사하지 않는다고 알립니다(개선 398). 릴리스 노트: [docs/releases/1.1.2-beta.ko.md](../docs/releases/1.1.2-beta.ko.md).

1.1.3-beta(`versionCode` 41)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.1.3-beta.ko.md](../docs/releases/1.1.3-beta.ko.md).

1.2.0-beta(`versionCode` 42)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.2.0-beta.ko.md](../docs/releases/1.2.0-beta.ko.md).

1.2.1-beta(`versionCode` 43)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.2.1-beta.ko.md](../docs/releases/1.2.1-beta.ko.md).

1.3.0-beta(`versionCode` 44)는 질문 카드를 바꿉니다. 질문마다 고른 선택지나 직접 쓴 답 중 하나만 받습니다. "덧붙일 말 (선택)" 칸은 그대로 켜져 있습니다. 릴리스 노트: [docs/releases/1.3.0-beta.ko.md](../docs/releases/1.3.0-beta.ko.md).

1.4.0-beta(`versionCode` 45)는 작업 카드에 작업이 쓰는 모델을 보여 줍니다. 다음 릴리스는 이 모델을 맡긴 모델로 부르고, 작업 세션이 바뀐 모델("지금")과 도는 하위 작업의 모델("하위")을 더하며, 길게 누를 때의 모델 기록은 보이지 않습니다. 릴리스 노트: [docs/releases/1.4.0-beta.ko.md](../docs/releases/1.4.0-beta.ko.md).

1.4.1-beta(`versionCode` 46)는 게이트웨이 릴리스입니다. 앱 동작은 바뀌지 않습니다. 릴리스 노트: [docs/releases/1.4.1-beta.ko.md](../docs/releases/1.4.1-beta.ko.md).

## 빌드 (도커 안에서만)

```sh
./android/toolchain/setup.sh     # 한 번만: JDK·SDK·Gradle 이미지 (체크섬 고정 + ClamAV 검사)
./android/build.sh apk           # → android/dist/zigmini-debug.apk
./android/build.sh scan          # 내려받은 Gradle·Maven 라이브러리 ClamAV 검사
./android/build.sh test          # dev 머지 전 검사: CI android job과 같은 core 단위 + 앱 Robolectric + 디버그 APK 빌드
./android/build.sh test-live     # 임시 게이트웨이를 띄워 등록·채팅·쪽지 실제 연동 테스트
./android/build.sh screens       # 화면 렌더 → android/app/build/screenshots/*.png
./android/build.sh app-test [필터] # 앱 Robolectric 테스트 다시 실행 (예: 'dev.zigmini.app.ChatCopyTest', 반복 실행용)
./android/build.sh mutation [시드] # 변이 테스트(로컬 전용, dev 머지 직전) → .omo/evidence/mutation/
```

알림 설정의 집중 검사는 `bash android/build.sh notification-test`로 실행합니다.
해당 코드 변이만 검사하려면 `bash android/build.sh mutation <시드> dev.zigmini.app.NotificationSettingsMutationTest`를 실행합니다.
통합 전에는 새 무작위 시드를 쓰고, 결과를 재현할 때는 기록한 시드를 씁니다.
변이 명령은 mutation 슬롯을, 나머지 Gradle 명령은 android 슬롯을 사용합니다.
둘 다 공유 Gradle 볼륨 잠금을 유지합니다. 실행 권한이 없는 checkout에서는 `bash android/build.sh`로 실행합니다.

변이 테스트는 일반 테스트(`test`, `screens`)와 CI에서 돌지 않습니다. Gradle은 `-PzgwMutation`이 없으면 `*MutationTest`를 뺍니다. 단위 브랜치를 dev에 머지하기 직전에 `./android/build.sh mutation`을 한 번 돌립니다.

- 대상: 작업 상태 배치 코드(`WorkStatus.kt`의 `geometry`와 기본값 브리지). 실행마다 새 시드가 변이체 20개를 골라, 가드 테스트(`WorkStatusLayoutGuardTest`의 두 테스트)를 각 변이체에 돌립니다. 살아남은 변이체가 있으면 실패합니다. 변이체당 제한 시간은 2초입니다.
- 대상 2: 왼쪽 밀기 참조 규칙(`ReferenceSwipe.kt`의 `referenceSwipeAdds`·`referenceSwipeCancels`·`referenceSwipeOffset`·`referenceSwipeStarted`). 실행마다 같은 시드로 변이체 12개를 골라 `ReferenceSwipeGuardTest`의 네 가드를 돌립니다. 기록은 `android-reference-swipe-<시각>-seed<시드>.txt`입니다.
- 대상 3: 선택 끝 자동 복사 toolbar(`AutoCopy.kt`의 `AutoCopyToolbar.showTextContextMenu`). 실행마다 같은 시드로 변이체 12개를 골라 `AutoCopyGuardTest`의 네 가드를 돌립니다. 기록은 `android-auto-copy-<시각>-seed<시드>.txt`입니다.
- 재현: 출력의 `seed=`를 `./android/build.sh mutation <시드>`(또는 `ZGW_MUTATION_SEED`)로 넘기면 같은 변이체와 결과가 나옵니다. `ZGW_MUTANTS=all`은 모든 변이체를 돌립니다.
- 기록: 시드, 변이체와 결과, 제외한 동등 변이체와 이유를 `.omo/evidence/mutation/android-work-status-layout-<시각>-seed<시드>.txt`에 남깁니다.
- 도구: 작은 자체 바이트코드 변이기(ASM)입니다. PIT 1.19.5(`pl.droidsonroids.pitest` 0.2.27)도 이 도커 환경에서 같은 가드 테스트로 돌아갑니다(2026-10-09 확인, `geometry` 변이체 29개 모두 제거). 하지만 PIT에는 실행마다 시드로 일부 변이체를 무작위로 고르는 기능이 없습니다. 그래서 자체 변이기를 씁니다.

버전: `android/app/build.gradle.kts`의 `versionName`은 `package.json`의 서버 버전과 같고, `versionCode`는 운영 배포마다 1씩 올립니다. `./android/build.sh apk`는 디버그 APK를 만듭니다. npm 패키지의 APK는 `./android/build.sh release`로 만들고 릴리스 키로 서명합니다(`docs/operator.ko.md`의 "릴리스 서명 키"). 게이트웨이는 "앱 내려받기"에 자기 패키지의 APK를 내줍니다.

APK를 설치하기 전에 실제 파일에서 package, version, SHA256을 확인합니다.

Google의 aapt2가 x86_64 리눅스용만 있어서 빌드 컨테이너는 `linux/amd64`(애플 실리콘에서는 에뮬레이션)로 돕니다. 디버그 서명 키는 도커 볼륨 `zigmini-android-home`에 남아서, 다시 빌드해도 앱을 지우지 않고 덮어 설치할 수 있습니다.

## 폰에 설치

1. APK를 폰에 받습니다. 새로 설치할 때는 앱 내려받기 QR(`zigmini pair --apk` 또는 웹 설정의 "앱 내려받기")을 폰 카메라로 찍습니다. 이미 설치된 앱을 업데이트할 때는 앱의 새 앱 버전 알림에 있는 "내려받기" 버튼이나 아래 "무선 디버깅으로 업데이트 (맥의 adb)" 절차를 씁니다.
2. 폰에서 APK를 열고, "출처를 알 수 없는 앱 설치"를 허용해 설치합니다.
3. 앱 첫 화면에서 **QR로 등록**을 누르고 폰 등록 QR(`zigmini pair` 또는 웹 설정의 "기기 등록")을 찍습니다. 카메라 없이 등록하려면 **게이트웨이 주소**를 넣고 **등록 토큰 붙여 넣기**에 QR의 `zigmini://enroll?...` 글을 붙여 넣습니다.
4. 말하기 버튼을 처음 누를 때 마이크 권한을 허용합니다.

등록 QR의 주소는 `zigmini setup`에서 고른 외부 접속 주소(Tailscale, 집 Wi-Fi, 자기 도메인)입니다. 자기 도메인을 쓰면 리버스 프록시에서 WebSocket 지원을 켜 두어야 채팅이 실시간으로 옵니다.

앱 하나로 게이트웨이 여러 개를 등록할 수 있습니다. 앱의 게이트웨이 목록에서 고르거나 지웁니다. 게이트웨이가 2개 이상이면 작업 상태 화면(헤더의 지그를 눌러 엶)에도 목록이 보입니다. 항목을 누르면 채팅이 그 게이트웨이로 바뀌고 작업 상태 화면이 닫힙니다. 지금 쓰는 게이트웨이를 누르면 아무것도 바뀌지 않습니다. 게이트웨이가 1개이면 목록을 숨깁니다.

### 무선 디버깅으로 업데이트 (맥의 adb)

폰 연결과 APK 설치는 도커 컨테이너가 아니라 맥의 원래 adb로 합니다.

- adb 실행 파일: 맥에 설치한 Android SDK platform-tools의 `adb`(아래에서 `<adb 경로>`)
- adb 키: `~/.android/adbkey`
- 폰에 보이는 이름: `<맥의 사용자 이름>@<맥의 호스트 이름>`. 폰의 페어링된 기기 목록에는 `<맥의 호스트 이름>`으로 보입니다.

adb는 폰에 보낼 이름을 `adbkey.pub`가 아니라 실행 환경의 `LOGNAME@호스트 이름`으로 만듭니다. 그래서 맥에서 실행하면 `<맥의 사용자 이름>@<맥의 호스트 이름>`이 갑니다. 기본 도커 툴체인 컨테이너에서 실행하면 `@<컨테이너 ID>`가 가서 폰에 모르는 이름이 생깁니다.

지킬 것:

- 설치는 `adb install -r`만 씁니다. 앱 데이터가 유지됩니다. `adb uninstall`은 쓰지 않습니다.
- 앱의 게이트웨이 주소(HTTPS) 설정을 바꾸지 않습니다.
- `127.0.0.1` 주소나 `adb reverse` 경로는 쓰지 않습니다.
- 페어링 코드를 로그, 증거 파일, 커밋에 남기지 않습니다. 명령줄에 코드를 쓰지 말고, `adb pair`가 물을 때 입력합니다.

절차 (맥 터미널에서 저장소 루트 기준):

1. adb 경로를 변수에 넣습니다.

   ```sh
   ADB=<adb 경로>
   ```

2. 폰에서 설정 → 개발자 옵션 → 무선 디버깅 → "페어링 코드로 기기 페어링"을 엽니다. 화면에 페어링용 IP:포트와 코드가 보입니다. 이미 이 맥(`<맥의 호스트 이름>`)이 페어링되어 있으면 2~3단계를 건너뜁니다.
3. 페어링합니다. 코드는 프롬프트에 입력합니다.

   ```sh
   $ADB pair <IP>:<페어링 포트>
   ```

4. 연결 포트를 찾습니다. 페어링 포트와 연결 포트는 다릅니다. 연결 포트는 무선 디버깅을 다시 켤 때마다 바뀝니다. 무선 디버깅 화면의 "IP 주소 및 포트"에서 볼 수 있고, 맥에서 다음 명령으로도 찾습니다(각 명령은 Ctrl+C로 끝냅니다).

   ```sh
   dns-sd -B _adb-tls-connect._tcp local.                   # 서비스 이름(adb-...) 찾기
   dns-sd -L <서비스 이름> _adb-tls-connect._tcp local.     # 그 서비스의 현재 연결 포트
   ```

5. 연결하고 상태를 확인합니다. `device`가 나와야 합니다.

   ```sh
   $ADB connect <IP>:<연결 포트>
   $ADB -s <IP>:<연결 포트> get-state
   ```

6. APK를 업데이트 설치합니다.

   ```sh
   shasum -a 256 android/dist/zigmini-debug.apk
   $ADB -s <IP>:<연결 포트> install -r android/dist/zigmini-debug.apk
   ```

7. 설치된 버전을 확인합니다.

   ```sh
   $ADB -s <IP>:<연결 포트> shell dumpsys package dev.zigmini.app | grep -E 'versionName|versionCode'
   ```

이미 떠 있는 adb 서버(기본 포트 5037)로 페어링이나 연결이 `No route to host` 또는 `protocol fault`로 실패하면, 현재 셸에서 별도 포트로 서버를 띄워 3~7단계를 다시 합니다. 2026-10-03에 2026-09-26부터 떠 있던 서버는 실패했고, 현재 셸에서 띄운 포트 5038 서버는 성공했습니다. 원인은 macOS 로컬 네트워크 권한 차이로 추정하며, 확인되지 않았습니다.

```sh
ADB="<adb 경로> -P 5038"
$ADB start-server
# 3~7단계를 같은 $ADB로 실행합니다.
$ADB kill-server        # 끝나면 이 서버를 끕니다.
```

`./android/build.sh install <연결IP:포트> [<페어링IP:포트> <코드>]`는 같은 `~/.android` 키를 툴체인 컨테이너 안의 adb로 쓰는 대안입니다. 컨테이너에 `--hostname`(맥의 호스트 이름)과 `LOGNAME`(맥의 사용자 이름)을 주므로 폰에는 같은 `<맥의 호스트 이름>`으로 보입니다. 기본은 위의 맥 adb 절차입니다. 컨테이너를 따로 띄워 adb를 쓸 때도 `--hostname <맥의 호스트 이름>`과 `LOGNAME=<맥의 사용자 이름>`을 반드시 줍니다.
