# 패치 예정 노트

다음 패치에서 고칠 버그와 알려진 한계를 릴리스 노트 형식으로 적습니다.

- 기준: `v0.7.0-beta.12`. 작성일 2026-10-04, 갱신일 2026-10-14. beta.12 출하 항목 50·51·52·53·54(버그)와 34·37·42·48·57(개선)은 CHANGELOG `0.7.0-beta.12` 절로 옮겼습니다. 이전 출하 항목은 CHANGELOG의 해당 버전 절에 있습니다. 26의 예약 활성화는 별도 허가 대기로 남깁니다.
- 이 문서는 "무엇을 언제 고칠지"를 적습니다. 원인 조사의 긴 기록은 [`docs/open-issues.md`](open-issues.md)에 둡니다.
- 출하된 변경은 [`CHANGELOG.md`](../CHANGELOG.md)에 적습니다. 항목을 고쳐 출하하면 이 문서에서 지우고 CHANGELOG의 해당 버전 절에 적습니다.
- 원인 표시: **확인됨**은 코드·로그로 확인한 원인입니다. **추정**은 확인하지 않은 원인입니다. **미확인**은 근거를 다시 찾지 못한 사실입니다.
- 시각은 KST로 적습니다. CI 시각만 UTC(Z)입니다.

## 다음 패치 예정 (0.7.0-beta.12 이후)

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 8 | 작업 감시자의 알려진 한계와 이전 앱 호환 | 앱 호환은 beta.9 폰 설치로 해소, 한계 2건 미착수 | 한계는 미정 | 한계는 미배정 |
| 10 | OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음 | 미착수(우회 절차만 있음) | 미정 | 미배정 |
| 11 | Opus main 압축 대책의 운영 검증 미완 | 일부 해결, 검증 대기 | 미정 | 미배정 |
| 32 | [필수 질문 대기 중 OMO가 두 번 재시작되면 질문을 다시 만들지 않음](#32-필수-질문-대기-중-omo가-두-번-재시작되면-질문을-다시-만들지-않음) | 수정 완료·배포 대기 | 다음 운영 배포(번호 미정) | 작업 250f8b1a |
| 49 | [Android 작업 상태: 공전하는 위성의 연결선이 지그 캐릭터를 가로지름](#49-android-작업-상태-공전하는-위성의-연결선이-지그-캐릭터를-가로지름) | 미착수 | 미정 | 미배정 |
| 56 | [작업 세션 모델이 보안성 콘텐츠 거부를 받으면 작업이 멈추고, 모델을 바꿀 방법이 없음](#56-작업-세션-모델이-보안성-콘텐츠-거부를-받으면-작업이-멈추고-모델을-바꿀-방법이-없음) | 미착수 | 미정 | 미배정 |
| 58 | [check-omo.sh의 연동 테스트가 같은 입력에서 간헐적으로 실패하고, 실패 출력을 남기지 않음](#58-check-omosh의-연동-테스트가-같은-입력에서-간헐적으로-실패하고-실패-출력을-남기지-않음) | 실패 출력 보존 수정 완료·배포 대기, 간헐 실패 원인 미확인(재현 안 됨) | 다음 beta | 작업 ca864f45 |
| 61 | [Android CI의 ChatCopyTest 길게 누르기 복사 테스트가 같은 코드에서 간헐적으로 실패함](#61-android-ci의-chatcopytest-길게-누르기-복사-테스트가-같은-코드에서-간헐적으로-실패함) | 수정 완료·배포 대기 | 다음 beta | 작업 12a76820 |
| 62 | [고아가 된 이전 버전 OMO RPC 호스트 데몬이 브리지 재시작과 OMO 교체 뒤에도 남아 메모리를 차지함](#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함) | 수정 완료·배포 대기 | 다음 운영 배포(번호 미정) | 작업 bd6f61a5 |
| 63 | [계약 테스트 자동 임계 압축이 같은 커밋에서 간헐적으로 "compaction did not complete"로 실패함](#63-계약-테스트-자동-임계-압축이-같은-커밋에서-간헐적으로-compaction-did-not-complete로-실패함) | 수정 완료·배포 대기 | 다음 beta(테스트만 바뀜, 운영 배포 불필요) | 작업 b2e2fd57 |
| 64 | [Android 왼쪽 밀기 참조가 미는 도중에 풀려 자주 실패함](#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함) | 수정 완료·배포 대기 | 미정(다음 beta) | 작업 1aaa2dd1 |
| 65 | [build.sh 잠금 감시 테스트가 실패하면 가짜 docker 프로세스가 테스트 뒤에도 남음](#65-buildsh-잠금-감시-테스트가-실패하면-가짜-docker-프로세스가-테스트-뒤에도-남음) | 수정 완료·배포 대기 | 다음 beta(운영 배포 불필요) | 작업 4e5fad51 |
| 67 | [build.sh가 강제 종료되면 Android 빌드 컨테이너가 호스트 잠금 밖에서 계속 돈다](#67-buildsh가-강제-종료되면-android-빌드-컨테이너가-호스트-잠금-밖에서-계속-돈다) | 수정 완료·배포 대기 | 다음 beta(개발 도구만, 운영 배포 불필요) | 작업 d3f5d165 |
| 68 | [dev 머지 전 Android 검사 `./android/build.sh test`가 CI android job의 앱 테스트를 실행하지 않음](#68-dev-머지-전-android-검사-androidbuildsh-test가-ci-android-job의-앱-테스트를-실행하지-않음) | 수정 완료·배포 대기 | 다음 beta(개발 도구만, 운영 배포 불필요) | 작업 d3f5d165 |
| 69 | [OMO가 정상 종료(SIGTERM)로 재시작되면 대기 중인 필수 질문이 첫 재시작에서 사라짐](#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐) | 수정 완료·배포 대기 | 다음 운영 배포(번호 미정) | 작업 250f8b1a |
| 72 | [main 세션이 10-01 뒤로 교체되지 않음: 끝나지 않은 작업이 교체를 막고 상태 화면은 그 작업을 보이지 않음](#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음) | 미착수(원인 조사 완료) | 미정 | 미배정 |
| 73 | [운영 OMO보다 새 OMO가 공유 thread gateway 스키마를 올리면 운영 OMO가 세션을 등록하지 못함](#73-운영-omo보다-새-omo가-공유-thread-gateway-스키마를-올리면-운영-omo가-세션을-등록하지-못함) | 감지: 수정 완료·배포 대기 / 예방: 미착수 | 다음 운영 배포(미배정) | 작업 272e885b(감지) |
| 74 | [같은 압축 기록이 100ms 안에 세션 파일에 2~3번 쓰임](#74-같은-압축-기록이-100ms-안에-세션-파일에-23번-쓰임) | 미착수 | 미정 | 미배정 |
| 75 | [작업이 이전 명령 번호로 보낸 취소·완료 보고는 작업을 끝내지 않는데, 게이트웨이는 이를 알리지 않음](#75-작업이-이전-명령-번호로-보낸-취소완료-보고는-작업을-끝내지-않는데-게이트웨이는-이를-알리지-않음) | 수정 완료·배포 대기 | 다음 beta | 작업 af418082 |
| 78 | [음성 호스트 뮤테이션 감시 테스트가 임시 파일 정리 변이를 잡지 못함](#78-음성-호스트-뮤테이션-감시-테스트가-임시-파일-정리-변이를-잡지-못함) | 수정 완료·배포 대기 | 다음 beta(테스트만 바뀜, 운영 배포 불필요) | 작업 2ad441d9 |
| 79 | [main이 바로 답하지 못하는 턴에서 프리코멘트를 보내지 않음: 규칙이 모델 판단에만 맡겨져 있음](#79-main이-바로-답하지-못하는-턴에서-프리코멘트를-보내지-않음-규칙이-모델-판단에만-맡겨져-있음) | 미착수(구조 전환 재검토) | 미정 | 미배정 |
| 80 | [Android 왼쪽 밀기 참조가 여전히 버벅임](#80-android-왼쪽-밀기-참조가-여전히-버벅임) | 미착수 | 미정 | 미배정 |
| 81 | [세션 시작 직후 MCP 도구가 늦게 등록되면 OMO가 진행 중인 압축을 취소하고 다음 프롬프트를 거부할 수 있음](#81-세션-시작-직후-mcp-도구가-늦게-등록되면-omo가-진행-중인-압축을-취소하고-다음-프롬프트를-거부할-수-있음) | 미착수(운영 영향 추정, 관찰 없음) | 미정 | 미배정 |
| 82 | [재연결 직후 채팅에서 답변이 사용자 질문보다 위에 보임](#82-재연결-직후-채팅에서-답변이-사용자-질문보다-위에-보임) | 수정 완료·배포 대기 | 다음 beta(`./deploy.sh` + APK 설치) | 작업 e05e9ba0 |
| 84 | [Android 채팅 글을 드래그해 복사하면 "복사했어요"와 "복사했습니다" 알림이 두 번 나옴](#84-android-채팅-글을-드래그해-복사하면-복사했어요와-복사했습니다-알림이-두-번-나옴) | 미착수(방향 확정: Android 13 미만에서만 앱 복사 안내) | 미정 | 미배정 |

### 8. 작업 감시자의 알려진 한계와 이전 앱 호환

- **증상과 원인(확인됨, 설계 문서에 적힘):**
  1. 게이트웨이가 다시 연결된 직후에는 다음 변경 이벤트가 올 때까지 하위 작업 수를 모릅니다. senpi-task에 목록 조회 RPC가 없기 때문입니다.
  2. 터미널 세션·터미널 모니터·DAG 실행을 기다리며 턴을 끝낸 작업은 명령마다 상태 보고 요청을 한 번 받을 수 있습니다. 이 대기원은 OMO 내부 버스의 `wake_source_state`로만 알려지고 RPC로 나오지 않습니다.
  3. 이전 앱은 새 상태(응답 없음·고장) 항목을 목록에서 뺍니다.
- **영향 범위:** 1·2는 작업 상태 표시와 작업 세션의 불필요한 요청 1회. 3은 앱을 업데이트하지 않은 휴대폰.
- **해결 방향:** 3은 2026-10-07 beta.9(versionCode 11) 폰 설치로 해소했습니다. 2의 조사 결과는 아래에 적습니다.
- **해결 방안(조사 반영):** 1·2의 해결 방안은 아래 '개선 예정'의 [14번 항목](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)에 적습니다. 조사 결과 2의 설명을 일부 바로잡습니다. 터미널 감시(`terminal_monitor_state`)와 분리 실행 eval(`wake_source_state`)은 이미 RPC로 옵니다. 내부에서만 보이는 것은 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수입니다(`.omo/ulw-research/20261004-082452/report.md` 4절).
- **근거:** `docs/work-watcher-design.md` "하위 작업 상태의 출처와 한계", `CHANGELOG.md` Unreleased("Older apps drop items in the two new states"), 작업 18d65122 보고.
- **담당:** 한계 1·2는 미배정. **예정:** 1·2는 미정. **상태:** 3은 beta.9(versionCode 11) 폰 설치 완료(2026-10-07 07:29 KST, 릴리스 작업 f81f93f2 명령 2의 운영 영수증). 1·2는 미착수입니다.

### 10. OpenAI 원격 압축 뒤 Claude로 바꾸면 맥락을 잃음

- **증상:** `chatgpt-subscription` 모델 세션을 압축한 뒤 Claude 모델로 바꾸면, Claude는 한 줄 요약과 압축 뒤 기록만 봅니다.
- **원인:** 확인됨. OpenAI 원격 압축 결과는 같은 제공자·API의 모델만 읽는 암호화 항목입니다. 다른 제공자용 변환이 없습니다.
- **영향 범위:** main 모델을 GPT에서 Claude로 바꾸는 운영 절차. 우회 절차가 있습니다.
- **근거:** `docs/open-issues.md` "OpenAI 원격 압축 뒤 Claude 모델로 바꾸면 맥락을 잃음"(2026-10-04 main 압축).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(우회 절차만 있음).

### 11. Opus main 압축 대책의 운영 검증 미완

- **증상:** 이전에는 OMO 재시작 뒤 Opus main이 `Prompt is too long`으로 멈췄습니다(2026-09-27, 2026-10-03).
- **원인:** 확인됨. `docs/open-issues.md` "Opus(Claude Agent SDK) 모델을 쓸 때 main 세션 압축"에 적혀 있습니다.
- **현재:** OMO `5.1.10-zgw`와 `compaction.model = chatgpt-subscription/gpt-6-luna`를 2026-10-04에 적용했습니다. 같은 문서의 "검증 기준" 1~3을 운영 Claude 세션에서 아직 관찰하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 일부 해결, 검증 대기.

### 32. 필수 질문 대기 중 OMO가 두 번 재시작되면 질문을 다시 만들지 않음

- **증상:** `waitForAnswer=true` 필수 질문은 beta.10부터 기한 없이 기다립니다. 대기 중 OMO 프로세스가 비정상 종료(crash)로 한 번 재시작되면 질문을 다시 만듭니다. 두 번째 재시작 뒤에는 질문을 다시 만들지 않습니다. 정상 종료(SIGTERM) 재시작은 [69번](#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐)입니다.
- **원인(확인됨, 독립 검토와 작업 250f8b1a 재현):** OMO `ask-user/resume.js`는 시작할 때 답이 없는 질문 호출을 다시 묻고 `ask-user:resumed` 기록을 남깁니다. 다음 시작 때 `resume.js:70`이 이 기록이 있는 호출을 건너뜁니다. 이 기록이 질문을 끝내는 이유는 `tool.js`의 `publish`가 `waitForAnswer: false` 질문의 결과만 `ask-user:settlement`로 남기기 때문입니다. 재개된 필수 질문이 취소되면 다른 기록이 남지 않습니다. beta.10 변경이 만든 문제가 아니라 기존 OMO 동작입니다.
- **재현(red, 작업 250f8b1a):** `test/contract/required-question-restart.contract.test.ts` 첫 테스트. 운영 OMO `5.1.30-zgw`에서 OMO RPC 호스트를 SIGKILL로 재시작하면 1회차 `pendingQuestions=[call_q]`, 2회차 `[]`입니다.
- **수정(선택지 a, OMO 패치 `omo-5.1.30-required-question-resume.patch`):**
  1. `resume.js`는 재개 기록에 `settlesDurably: true`를 남깁니다. 이 표시가 있는 재개 기록은 질문을 끝내지 않습니다. 그래서 답이 없는 필수 질문은 재시작할 때마다 다시 나옵니다.
  2. `tool.js`는 재개된 질문의 모든 결과(조용한 취소 포함)를 `ask-user:settlement`로 남깁니다. 답한 질문, 취소한 질문, 기한이 지난 선택 질문은 다시 묻지 않습니다.
  3. 표시가 없는 재개 기록(패치 전 기록)은 지금처럼 질문을 끝냅니다. 배포 뒤 이미 취소된 질문이 되살아나지 않습니다.
- **선택 이유:** 질문 상태의 출처를 OMO 세션 기록 하나로 둡니다. 선택지 b(게이트웨이·브리지가 질문을 다시 만듦)는 출처가 OMO 세션과 게이트웨이 결정 둘이 됩니다. OMO에는 끝난 도구 호출의 질문을 다시 여는 RPC도 없습니다. 다시 나온 질문은 같은 `toolCallId`를 씁니다. 게이트웨이는 기존 재발행 처리(`question-reissue.contract.test.ts`, 결정 교체)로 받는 사람에게 결정 하나만 보입니다. 받은함 UX 변경은 없습니다.
- **검증(작업 250f8b1a, 후보는 격리 `ZGW_HOME`에서 `./check-omo.sh 5.1.30`으로 빌드, `--accept` 없음):**
  1. `./check-omo.sh 5.1.30`: 연동 29건, 단위 783건 통과.
  2. 계약 테스트(후보): SIGKILL 재시작 3회 모두 `[call_q]`, 재시작마다 질문 이벤트 1개. 답한 질문, 재개 뒤 취소한 질문, 재개 뒤 기한이 지난 선택 질문은 그 다음 재시작에서 다시 나오지 않습니다.
  3. 뮤테이션 감시 테스트 `required-question-resume-guards.contract.test.ts` 16건: 후보 16건 통과, 운영 OMO 6건 실패(red). 새 테스트 18건 중 16건(89%)이 감시 테스트입니다.
  4. 뮤테이션(`bun run test:mutation`, 대상 `resume.js`·`tool.js`의 수정 영역): dev 머지 전 새 무작위 시드 1694872314에서 15/15 제거. 후보 81개 전체 실행에서 79/79 제거, 동등 변이 2건(`resume.js` 재개 경로의 새 상태 객체 `timedOut`·`unavailable`, 읽는 코드 없음)은 사유와 함께 제외 목록에 있습니다.
- **배포에 필요한 일:** `5.1.30-zgw` 재빌드와 교체, `host/omo-bridge/restart.sh`. 게이트웨이 컨테이너 변경은 없습니다. `omo/current`와 `compat.json`은 바뀌지 않습니다. 절차는 `host/omo-check/patches/README.md`의 "Deploy steps"입니다. 교체할 때의 재시작은 이전 OMO가 종료하므로, 그 순간 대기 중인 필수 질문은 한 번 더 사라집니다.
- **알려진 영향:** 운영 `5.1.30-zgw`를 교체하기 전에는 새 계약 테스트 2개 파일이 운영 OMO에서 실패합니다. 로컬 `bun run test:all`은 `ZGW_OMO_BIN`을 새 매니페스트로 빌드한 후보로 지정해 돌립니다. CI는 매니페스트로 후보를 직접 빌드합니다.
- **근거:** 개선 31 작업 e2e76554의 알려진 한계 5, CHANGELOG `0.7.0-beta.10` "Known limitations", `.omo/evidence/bug32-250f8b1a/`(red·green 로그, check-omo 로그), `.omo/evidence/mutation/*required-question-resume-seed1694872314.json`.
- **담당:** 작업 250f8b1a. **예정:** 다음 운영 배포(번호 미정). **상태:** 수정 완료·배포 대기.

### 49. Android 작업 상태: 공전하는 위성의 연결선이 지그 캐릭터를 가로지름

- **증상(main 관찰, 작업 7402f479 캡처):** main이 작업 중이어서 안쪽 고리가 도는 동안, 진행 중 작업의 위성이 카드 반대쪽(지그 뒤편)으로 돌면 그 연결선이 지그 캐릭터를 대각선으로 가로질러 보입니다. 선은 파티클 허브 아래 층에 그려지지만 파티클 사이로 뚜렷이 보입니다(캡처 `after/spinning-hub-zoom.png`의 초록·흰 점선).
- **원인(확인됨, 캡처와 코드):** `WorkStatus.kt`의 `Links`가 각 연결선을 위성(시작점)에서 카드 안쪽 모서리(끝점)까지 3차 곡선으로 그립니다. 제어점은 두 점의 가로 중간 `mx`에 둡니다. `Geo.orbiting`은 진행 중 작업의 위성만 `angle + spin`으로 옮기고 경로 모양은 바꾸지 않습니다. 그래서 위성이 카드에서 먼 쪽 반원에 있으면 곡선이 허브 중심 부근을 지납니다. 허브 파티클은 듬성해서 아래 층의 선이 비쳐 보입니다. 35번 수정 기록은 이 모습을 알려진 절충으로 적었고, 링 호를 따라 돌아 나가는 경로를 후속 선택지로 제안했습니다.
- **영향 범위:** Android 앱 작업 상태창. main이 작업 중이고 진행 중 작업 카드가 있을 때 보입니다. 웹은 35번 수정을 받지 않아 해당하지 않습니다.
- **카드 크기 변경(작업 96c08f55)과의 관계:** 카드 안쪽 모서리가 허브에서 15dp 멀어져 곡선의 중간점도 바깥으로 약 7dp 옮겨졌습니다. 교차 여부는 위성 각도로 정해지므로 교차는 그대로 남습니다(캡처 `before/spinning-hub-zoom-390x844.png`와 `after/spinning-hub-zoom-390x844.png` 비교).
- **근거:** 작업 7402f479 캡처 `SynologyDrive/zigmini-resource/20261009/gateway-patch35/after/spinning-hub-zoom.png`, 작업 96c08f55 캡처 `SynologyDrive/zigmini-resource/20261009/gateway-patch35-cards/after/spinning-hub-zoom-390x844.png`, `android/app/src/main/kotlin/dev/zigmini/app/ui/WorkStatus.kt`의 `Geo.orbiting`(158행)과 `Links`(418-432행).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(고칠지 사용자가 아직 정하지 않음).

### 55. Android 변이 테스트가 버그 51 `pairingStatusOf`의 상수 변이 하나를 잡지 못해 시드에 따라 실패함

- **증상(확인됨, 2026-10-12 작업 d9acac0b):** `./android/build.sh mutation`이 `PairingStatusMutationTest`에서 실패했습니다. 살아남은 변이는 `pairingStatusOf@ICONST_1#0:1to2` 하나입니다(시드 1436235360201962, 기록 `.omo/evidence/mutation/android-pairing-status-20261012-114235-seed1436235360201962.txt`). 후보 변이 30개 중 12개를 무작위로 고르므로, 이 변이가 뽑힌 실행만 실패합니다. 같은 실행의 다른 대상(오류 안내, 왼쪽 밀기, 작업 상태, 37번 대화 맥락)은 모두 통과했습니다.
- **원인(확인됨, 바이트코드, 작업 7c82b02c):** `javap -c`로 `ProtocolKt.pairingStatusOf`를 확인했습니다. `httpStatus !in 200..299`는 `81: sipush 200`, `85: if_icmpgt 103`, `89: sipush 300`, `92: if_icmpge 99`, `95: iconst_1`, `96: goto 104`, `99: iconst_0`, `103: iconst_0`, `104: ifne 138`로 컴파일됩니다. 95의 `iconst_1`을 읽는 명령은 104의 `ifne` 하나뿐입니다. `ifne`는 값이 0인지만 봅니다. 그래서 1을 2로 바꾸어도 같은 분기로 갑니다. 이 변이는 동등 변이입니다. `1to0`은 분기를 바꾸므로 동등 변이가 아니고, 가드 테스트가 잡습니다. `CodeMutator.equivalentStore`는 상수를 지역 변수에 저장하는 경우만 판정하므로 이 변이를 제외하지 못했습니다.
- **영향 범위:** dev 머지 전 로컬 변이 검사. 제품 동작에는 영향이 없습니다. 다른 변경의 검사가 무관한 이유로 실패할 수 있습니다.
- **수정(작업 7c82b02c, 테스트 코드만):** `CodeMutator`에 `zeroTested` 규칙을 더했습니다. 상수 다음에 실행되는 첫 명령(`goto`는 따라감)이 `IFEQ` 또는 `IFNE`이고, 원래 값과 바꾼 값이 모두 0이 아니면, 그 변이를 동등 변이로 제외합니다. 기록에는 제외 사유 `non-zero 1 and 2 take the same IFNE branch`가 남습니다. 다른 명령이 읽는 상수는 제외하지 않습니다. 예를 들어 Boolean 메서드의 `ireturn`에서는 JVM이 비트 0만 남기므로 2가 false가 됩니다(같은 기록에서 `clearsCredential@ICONST_1#0:1to2`가 잡힘). 표본 수(12개)와 다른 변이는 바꾸지 않았습니다. 제품 코드와 APK는 바뀌지 않습니다.
- **검증(작업 7c82b02c):**
  1. 가드 테스트 `CodeMutatorTest` 2건을 추가했습니다. 2건 모두 뮤테이션 감시 테스트입니다. 첫째는 fixture 함수 3개(`!in` 범위, 숫자로 쓰는 상수, Boolean 반환)의 모든 변이를 실행합니다. 그리고 변이가 제외되는 경우와 답이 원본과 같은 경우가 정확히 일치하는지 확인합니다. 둘째는 `pairingStatusOf`에서 버그 55 변이만 새로 제외되는지 확인합니다. `1to0`, `ICONST_0#1:0to1`, `ICONST_0#2:0to-1`은 제외되면 안 됩니다.
  2. 가드 민감도: 규칙을 `IRETURN`까지 넓힌 일회성 변이로 실행했습니다. 첫째 가드가 `mutatorFixtureFlag@ICONST_1#0:1to2`의 잘못된 제외를 잡아 실패했습니다. 그 뒤 원본으로 복구했습니다.
  3. 실패 시드 1436235360201962: 수정 전에는 `pairingStatusOf@ICONST_1#0:1to2 SURVIVED`로 실패했고, 수정 후에는 통과했습니다. 여섯 대상의 제외 목록을 비교했습니다. 새로 제외된 변이는 이 변이 하나뿐입니다.
  4. 새 무작위 시드 실행: 여섯 대상 모두 살아남은 변이가 0입니다(pairing-status 시드 1518779916711898).
  5. 최신 dev(`2adc893`)를 머지한 트리(`f907f60`)에서 `./android/build.sh app-test`(194건)와 `bun run test:all`(unit 783건, contract 79건)이 통과했습니다. `./android/build.sh test`(`:core:test` 83건)는 dev `9d9754b` 머지 트리에서 통과했습니다. 그 뒤 dev 변경은 core를 바꾸지 않았습니다.
- **근거:** `.omo/evidence/mutation/android-pairing-status-20261013-102820-seed1436235360201962.txt`(수정 전), `android-pairing-status-20261013-103717-seed1436235360201962.txt`(수정 후), `android-pairing-status-20261013-103821-seed1518779916711898.txt`(새 시드), `.omo/evidence/bug55-7c82b02c/`(javap 출력, 실행 로그). `android/app/src/test/kotlin/dev/zigmini/app/WorkStatusLayoutGuardTest.kt`의 `CodeMutator.zeroTested`, `android/app/src/test/kotlin/dev/zigmini/app/CodeMutatorTest.kt`.
- **담당:** 작업 7c82b02c. **예정:** 다음 릴리스(테스트 코드만, APK 설치 불필요). **상태:** 수정 완료·배포 대기.

### 56. 작업 세션 모델이 보안성 콘텐츠 거부를 받으면 작업이 멈추고, 모델을 바꿀 방법이 없음

- **증상(확인됨, 2026-10-12):** 작업 50bf78a2가 계획 Task 2 S2를 실행했습니다. 이 단계는 테스트 fixture용 macOS Seatbelt 실행 프로필을 만들고, 진단(crash) 보고서를 읽고, 기본 프로필로 비교 실행을 합니다. 이때 작업의 모델 GPT-6 Astra(chatgpt-subscription)가 "Codex error: This content was flagged for possible cybersecurity risk…" 오류를 두 번 반환했습니다(12:30 KST, 14:27 KST; 세션 로그 시각 03:30:26Z, 05:27:01Z). 두 번 모두 작업 감시자가 작업을 고장(model_error)으로 판정했습니다. main이 중립적인 QA 표현으로 지시를 다시 보냈지만, 두 번째 시도도 거부되었습니다.
- **원인(확인됨):** 작업 세션은 만들 때의 모델을 계속 씁니다. 50bf78a2는 전역 기본 모델이 GPT-6 Astra였던 2026-10-08에 만들어졌습니다. 그래서 기본 모델이 Claude Opus 5.5로 바뀐 뒤에도 Astra를 썼습니다. 2026-10-12에 만든 main과 작업은 claude-opus-5-5로 실행됩니다(세션 로그).
- **원인(확인됨, 코드):** 게이트웨이에는 기존 작업의 모델을 바꾸는 경로가 없습니다. `src/hub.ts`의 `setModel`(약 534-550행)은 설정 `MODEL_SETTING`을 저장하고, `this.runtime`의 세션에만 `zgw.set_model`을 보냅니다. `this.runtime`은 대화(conversation) id로 만드는 대화 런타임 맵입니다(`rt(conv)`, 2058행). 작업 세션은 이 맵에 없습니다. `host/omo-bridge/model-control.ts`의 `zgw.set_model` 처리기는 요청을 받은 세션 하나의 모델만 `setSessionModel`로 바꿉니다. 이 처리기를 작업 세션에 보내는 코드는 `src`·`host`에 없습니다.
- **원인(추정):** 제공자의 보안 필터가 정상적인 테스트 격리 내용(샌드박스 프로필 규칙, crash 보고서, 격리 없는 비교 실행)을 공격 작업으로 오판합니다.
- **사용한 우회:** main이 50bf78a2의 협조적 취소를 요청하고, Claude Opus로 새 작업 8caf68c4를 시작했습니다. 새 작업은 저장소 ledger와 증거에서 이어서 진행합니다.
- **영향 범위:** GPT 모델로 만든 오래 사는 작업은 보안 관련 QA 내용에서 영구히 멈출 수 있습니다. 감시자의 '고장' 판정에는 복구 행동이 없습니다. main이 수동으로 넘기지 않으면 작업 맥락을 잃습니다.
- **개선 제안(미결정):**
  1. 작업 하나의 모델(provider/modelId)을 다음 턴부터 바꾸는 main 도구 또는 명령. 작업 카드에 변경 이벤트를 남깁니다.
  2. 감시자가 제공자의 콘텐츠 차단 오류를 일반 model_error와 다른 사유로 분류하고, "모델 변경 / 작업 넘기기"를 제안합니다.
  3. 콘텐츠 차단 오류에 한해, 설정된 두 번째 모델로 한 번 자동 전환하는 선택 기능. 사용자에게 알림을 보입니다.
  4. 작업 카드에 각 작업의 모델을 표시합니다.
- **관련 잔여 사항(확인됨, 별도 미결 질문):** `~/.omo/omo.jsonc`에는 아직 `"model_profile": "chatgpt-subscription/gpt-6-astra"`(headless 기본값)가 있고, `~/.omo/agent/settings.json`의 `defaultModel`은 claude-opus-5-5입니다. 이 문서 작업에서는 바꾸지 않았습니다.
- **근거:** 50bf78a2 작업 감시자 업데이트 46fb27e5-e9a9-4b8c-bcc9-77b7382e0198, fa9128ef-768c-460b-aa29-fd9070f28ab5. 세션 로그 `~/.zigmini-gateway/omo-agent/sessions/zgw-work-516e9af383dcf1377978a3932bc434e7d00ff6652e602c46661c17c858da512e.jsonl`(차단된 내용은 이 문서에 옮기지 않음). `src/hub.ts` `setModel`, `host/omo-bridge/model-control.ts`.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 58. check-omo.sh의 연동 테스트가 같은 입력에서 간헐적으로 실패하고, 실패 출력을 남기지 않음

- **증상:** 2026-10-12 작업 db50d778에서 같은 소스(`1f3dba4`)와 같은 후보(5.1.30-zgw)로 `./check-omo.sh 5.1.30`을 세 번 실행했습니다. 1회(15:07)는 senpi-rpc "a second prompt during a running turn is refused unless it asks to steer"가 실패했습니다. 2회(15:12)는 omo-plugin 파일이 통과 0, 실패 1이었습니다. 3회(15:23)는 통과 29, 실패 0이었습니다. 같은 파일을 `bun test`로 직접 실행하면 29/0, `test:all` 계약 79/0으로 통과했습니다.
- **원인(확인됨, 출력 미보존):** `check.ts`의 `suite`는 요약 한 줄만 기록하고 실패의 전체 출력을 버렸습니다. `run`은 신호로 끝난 프로세스를 종료 코드 1로만 바꾸었습니다. 그래서 원인을 더 좁힐 수 없었습니다.
- **원인(간헐 실패, 미확인):** 아래 재현 시도에서 실패가 나오지 않았습니다. 남은 근거는 다음과 같습니다.
  1. 2회(15:12)의 체크 JSON 실패 문구는 출력의 마지막 5줄입니다. 그 끝은 파일 머리줄 `test/contract/omo-plugin.contract.test.ts:`입니다. 통과·실패 요약도 오류도 없습니다(확인됨). `beforeAll` 시간 초과나 테스트 실패라면 오류와 요약이 남습니다. 그래서 `bun test` 프로세스가 그 파일의 하네스 시작 중에 비정상 종료(신호 등)한 것으로 추정합니다.
  2. 1회(15:07)는 senpi-rpc 테스트 하나의 단언 실패입니다(28/1). 단언 문구는 남지 않았습니다. 그 시각 자원 기록(`resources.txt`)에는 다른 bun 프로세스(520MB)가 함께 있었습니다. 동시 부하가 관련 있는지는 미확인입니다.
  3. OMO 코드 문제인지 게이트웨이 테스트·하네스 문제인지는 가리지 못했습니다. 추측으로 테스트를 고치지 않았습니다.
- **수정(작업 ca864f45, 실패 출력 보존):**
  1. 새 모듈 `host/omo-check/suite-result.ts`가 `bun test` 결과를 체크 결과로 바꿉니다. 실패한 suite(종료 코드가 0이 아니거나 실패 수가 1 이상)는 체크 JSON에 `output`(출력의 마지막 64KB, `SUITE_OUTPUT_MAX_BYTES`)과 `outputBytes`(전체 크기)를 남깁니다. 자른 앞부분에 깨진 글자를 남기지 않습니다.
  2. 체크 로그(`logs/omo-check.log`)에는 요약 줄 다음에 `<이름> 실패 출력 (마지막 N바이트 / 전체 M바이트):` 블록과 `<이름> 실패 출력 끝` 줄을 씁니다. 통과한 suite는 지금처럼 요약 한 줄만 남깁니다.
  3. `bun test`가 신호로 끝나면 출력 끝에 `(bun test가 신호 SIGKILL로 끝났습니다)`처럼 신호 이름을 붙입니다(`check.ts`의 `run`, `suite`).
  4. 실제 기록 예(재현 1회차, 아래의 첫 커밋 결함으로 생긴 실패): `단위 테스트 실패 출력 (마지막 65536바이트 / 전체 101086바이트):` 다음에 `(fail) checker CLI fails closed for old even with fake passing suites` 등 실패 테스트 이름과 출력이 남았습니다.
  5. 한계: `bun test`는 실패 설명을 파일마다 바로 출력합니다. 단위 테스트처럼 출력이 64KB보다 크면 앞쪽 파일의 단언 문구가 잘릴 수 있습니다(1회차에서 확인됨). 실패 테스트 이름은 끝의 목록과 `failures`에 항상 남습니다. 연동 테스트 출력(약 30건)은 64KB 안에 들어갈 것으로 봅니다(추정).
- **재현 시도(작업 ca864f45, 2026-10-13 23:15~23:30):** 격리 `ZGW_HOME`(`/tmp/zgw-bug58-*`)에 순정 5.1.30을 복사했습니다. dev `625908f` 매니페스트(버그 32·69 패치 포함)로 만든 후보 하나로 `./check-omo.sh 5.1.30`(`--accept` 없음)을 6회 실행했습니다. 연동 테스트는 6회 모두 29/0입니다. 5회차는 다른 작업의 `check-omo.sh`가 동시에 돌 때 실행되었습니다. 1회차의 단위 테스트 실패 10건은 이 수정의 첫 커밋이 원인이었습니다(`omo-check-maintenance.test.ts`의 픽스처가 새 모듈을 복사하지 않음, `997bea3`에서 수정). 2~6회차 단위 테스트는 875/0입니다. 의심 파일만 반복하는 실행은 하지 않았습니다.
- **영향:** 릴리스의 `./check-omo.sh 5.1.30 --accept`가 간헐적으로 실패해 운영 교체가 멈출 수 있습니다. 제품 동작에는 영향이 확인되지 않았습니다. 다음에 실패하면 체크 JSON의 `output`으로 원인을 찾습니다.
- **담당:** 작업 ca864f45. **예정 버전:** 다음 beta(호스트 스크립트만, 배포·브리지 재시작 불필요). **상태:** 실패 출력 보존 수정 완료·배포 대기(커밋 `87da365`, `997bea3`, `2d53537`, dev 머지 `71ee44f`). 간헐 실패 원인은 미확인으로 남깁니다.
- **근거:** `.omo/evidence/omo-5130-db50d778/check-omo-5.1.30*.log`, 체크 JSON(`2026-10-12T06-07-44-585Z`, `06-12-16`), `resources.txt`, `integration-direct-5.1.30.log`. 작업 ca864f45: `.omo/evidence/bug58-ca864f45/`(`check-omo-run1.log`~`run6.log`, `resources.log`, 변이 실행 기록). 테스트 `test/unit/omo-check-output.test.ts`(8건, 그중 감시 테스트 5건은 `test/unit/omo-check-output.guards.ts`), 변이 `test/mutation/omo-check-output.test.ts`.

### 61. Android CI의 ChatCopyTest 길게 누르기 복사 테스트가 같은 코드에서 간헐적으로 실패함

- **증상:** dev push CI 실행 38222762599(커밋 `4893487`, 문서만 변경)의 android job이 처음에 실패했습니다. 실패 테스트는 `ChatCopyTest > longPressOnAUserMessageCopiesTheWordAndSaysSo`이고 `ChatCopyTest.kt:69`의 `AssertionError`입니다. 같은 실행의 실패 job 재실행(attempt 2)은 통과했습니다.
- **증상 2:** beta.12 릴리스 중 dev push CI 실행 38273515382(커밋 `da5ac69`)에서도 같은 테스트가 `ChatCopyTest.kt:69`에서 실패했습니다.
- **원인(확인됨):** 복사가 테스트가 기다리지 않는 스레드에서 실행됩니다.
  1. Compose foundation 1.10.0(BOM 2025.12.01)은 스마트 선택을 기본으로 켭니다(`ComposeFoundationFlags.isSmartSelectionEnabled = true`). 선택 toolbar를 열기 전에 `onShow`가 선택한 글자를 TextClassifier로 분류합니다. 분류는 `LocalTextClassifierCoroutineContext`(기본값 `Dispatchers.IO`)에서 실행됩니다(foundation 1.10.0 `PlatformSelectionBehaviors.android.kt:64`, `TextContextMenuToolbarHandlerModifier.kt:203-206`).
  2. 그 뒤 같은 코루틴이 IO 작업 스레드에서 `AutoCopyToolbar.showTextContextMenu`를 부르고, 이 함수가 클립보드에 복사합니다(`AutoCopy.kt:40-45`).
  3. 테스트는 Robolectric 주 스레드에서 `waitForIdle()` 한 번 뒤 클립보드를 읽습니다(`ChatCopyTest.kt:65-69`). `waitForIdle()`은 IO 스레드 작업을 기다리지 않습니다. 분류가 느리면 복사보다 읽기가 먼저 실행되어 실패합니다.
  4. 임시 스레드 기록으로 확인했습니다. 수정 전에는 복사가 `DefaultDispatcher-worker-1`에서, 클립보드 읽기는 `SDK 35 Main Thread`에서 실행되었습니다. CI에서 읽기가 복사보다 먼저 실행된 순서는 이 구조에서 추론한 것입니다(CI 로그에는 `AssertionError at ChatCopyTest.kt:69`만 있습니다).
  5. 제품 코드의 경쟁 상태는 아닙니다. 폰에서는 분류가 끝난 뒤 코루틴이 주 스레드로 돌아와 복사합니다. 복사는 분류 시간(최대 약 0.5초 제한)만큼 늦어질 수 있습니다.
- **수정:** `ChatCopyTest.show()`가 `LocalTextClassifierCoroutineContext`를 `Dispatchers.Unconfined`로 제공합니다. 분류와 복사가 테스트 스레드에서 `waitForIdle()`이 끝나기 전에 실행됩니다. 고정 대기나 반복 확인을 넣지 않았고, 제품 코드는 바꾸지 않았습니다. 복사 toolbar 규칙을 지키는 변이 가드 `AutoCopyGuardTest`(4개)와 로컬 전용 `AutoCopyMutationTest`를 추가했습니다. `./android/build.sh app-test [필터]`로 앱 테스트 하나를 다시 실행할 수 있습니다.
- **반복 실행(로컬, 2026-10-13 KST):** 수정한 트리에서 `./android/build.sh app-test 'dev.zigmini.app.ChatCopyTest'`를 별도 JVM으로 30번 실행했습니다. 30번 모두 3개 테스트가 통과했습니다. 로컬에서는 수정 전에도 실패가 재현되지 않았으므로, 통과 횟수보다 스레드 기록이 수정의 근거입니다.
- **영향:** 제품 동작에는 영향이 없습니다. dev push CI가 가짜 실패를 냅니다. dev→main PR의 필수 android job도 같은 이유로 실패할 수 있습니다.
- **담당:** 작업 12a76820. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기. **근거:** CI 실행 38222762599 attempt 1(실패)·attempt 2(통과), 38273515382(실패), `android/app/src/test/kotlin/dev/zigmini/app/ChatCopyTest.kt:65-69`, `android/app/src/main/kotlin/dev/zigmini/app/ui/AutoCopy.kt:40-45`, `.omo/evidence/bug61-chatcopy-12a76820/`(작업 33e5e18e·12a76820).

### 62. 고아가 된 이전 버전 OMO RPC 호스트 데몬이 브리지 재시작과 OMO 교체 뒤에도 남아 메모리를 차지함

- **증상(확인됨, main 관찰 2026-10-13 약 00:30 KST):** 운영 OMO는 `5.1.19-zgw`(브리지 자식 PID 47922)입니다. 그런데 OMO `5.1.10-zgw`의 RPC 호스트 프로세스 쌍 4개가 계속 실행 중이었습니다. 각 쌍은 `host-lifecycle.js`(부모 PID 1, 분리 실행)와 `cli-main.js --mode rpc --multi-session`입니다. 합계 약 3.3GB입니다. 6일 넘게 활동이 없었습니다. 소켓에는 호스트와 자식 사이 연결과 자식마다 확인되지 않은 상대 2개만 있었고, 연결된 클라이언트 프로세스는 보이지 않았습니다.

  | PID 쌍 | 경과 | 메모리(활동 모니터) | shard | 데몬 폴더(`~/.omo/agent/rpc-host-daemon/`) | 생성(KST) | stderr 마지막 기록(종료 전) |
  | --- | --- | --- | --- | --- | --- | --- |
  | 83808/83811 | 8일 12시간 | 약 1.65GB | `p-04a2047f52579089` | `6f2c2ca975a19ee6` | 10-04 11:59 | 10-06 23:58 |
  | 50522/50525 | 6일 10시간 | 약 0.67GB | `p-db5c7c53d3ecf8f8` | `6730dd8e0c240faf` | 10-06 13:55 | 10-06 14:12 |
  | 89756/89759 | 8일 16시간 | 약 0.62GB | `p-022f1a31b7229c3e` | `b478a69091102181` | 10-04 07:28 | 10-04 07:49 |
  | 92769/92772 | 8일 19시간 | 미기록 | `p-2e838aaeee1769b6` | `f3acbd74a5c274ea` | 10-04 05:08 | 10-04 05:18 |

  50522/50525는 삭제된 `.omo/senpi-task/logs/st_01a10f9*.jsonl` 파일을 열어 두고 있었습니다.
- **조치(확인됨):** 사용자 허가를 받아 main이 SIGTERM을 보냈습니다. 8개 프로세스가 모두 종료했습니다. `/api/health`는 계속 정상이었습니다. 각 데몬의 `stderr.log` 마지막 줄은 `senpi rpc host supervisor: signal:SIGTERM shutdown`입니다(수정 시각 10-13 00:26). 네 shard의 `.sock` 파일은 없어졌고 `.meta.json`은 남아 있습니다.
- **원인(확인됨, 파일):**
  1. shard 메타(`~/.omo/agent/rpc/shards/<shard>.meta.json`)에 따르면 네 데몬은 모두 게이트웨이 작업 세션(`zgw-work-*.jsonl`)이 소유자이고, 저장소는 `senpi-task`입니다. 생성 PID는 세 개가 88306, 하나(`p-db5c7c53d3ecf8f8`)가 86880입니다. `p-db5c7c53d3ecf8f8`의 소유 세션 id는 `01a10f90-…`이고, 열려 있던 `st_01a10f9*` 로그와 앞자리가 같습니다.
  2. 네 데몬은 모두 다음 브리지 재시작 전에 생겼고, 그 재시작들 뒤에도 남았습니다: 10-05 01:29, 10-06 23:35, 10-07 00:18(OMO `5.1.19-zgw` 교체, `omo/current` 링크 시각 10-07 00:17), 10-08 22:22(`~/.zigmini-gateway/logs/bridge-restart.log` 23-42행).
  3. `host/omo-bridge/restart.sh:43-50`은 명령줄에 `omo-bridge/bridge.ts`가 있는 프로세스(브리지)에만 SIGTERM을 보냅니다. `stop.sh:19-35`도 같습니다. 브리지는 자기가 띄운 OMO 자식(`host/omo-bridge/bridge.ts:45-64` `spawnOmo`, `--mode rpc --listen`)만 끕니다(`bridge.ts:136`, 종료 처리 `:557-568`). 부모가 PID 1인 데몬은 이 경로에 없습니다.
  4. README의 OMO 버전 교체 절차는 `./check-omo.sh <버전> --accept` 뒤 `restart.sh`입니다(`README.md:110`, `:176`). 이전 버전이나 이전 shard의 데몬을 끄는 단계가 없습니다.
  5. OMO 자신의 데몬 정리 기록(`~/.omo/agent/rpc-host-daemon/gc-last-run.json`)은 이 네 폴더를 24시간 대기(`backoffMs` 86400000)로 건너뛰었고 지운 것이 0개입니다.
- **원인(확인됨, OMO 코드와 데몬 폴더를 읽기 전용으로 확인, 작업 bd6f61a5):**
  1. 오래 남은 데몬도 유휴 종료가 켜져 있었습니다. 네 폴더(`6f2c2ca975a19ee6`, `6730dd8e0c240faf`, `b478a69091102181`, `f3acbd74a5c274ea`)의 `stderr.log` 첫 줄은 모두 `coldStart=transient, idleExitMs=900000`입니다. 07:19의 5.1.19 데몬도 같습니다. 따라서 원인은 비일시(persistent) 시작이나 `settings.json`이 아닙니다. 정책은 환경 변수 `SENPI_RPC_HOST_COLD_START`/`SENPI_RPC_HOST_IDLE_EXIT_MS`, 그다음 `settings.json`, 그다음 기본값 transient·15분 순서로 정해집니다(5.1.10 `senpi/dist/modes/rpc/host-lifecycle-policy.js:24-31`). persistent일 때만 유휴 종료가 꺼집니다(`host-lifecycle.js:447`).
  2. 유휴 종료는 15분 동안 계속 세 값이 모두 0일 때만 일어납니다. 세 값은 연결된 공개 클라이언트 수, 바쁜 세션 수, 미분류 클라이언트 수입니다(5.1.10 `host-lifecycle.js:447-451`, `IdleExitDecider` `host-lifecycle-policy.js:37-57`). 바쁜 세션 수는 세션별 `agent_start` +1과 `agent_settled` -1로 셈니다(`host-lifecycle.js` `observeHostEvent`). 관찰 연결이 끊긴 시각이 기록되지 않으면 바쁜 세션 수는 계속 1입니다(`observer-link.js:7-13`). 따라서 6~8일 동안 세 값 중 하나가 0이 아니었습니다.
  3. 5.1.10과 5.1.19에는 데몬을 띄운 OMO가 종료되면 데몬을 멈추는 소유자 종료 감지가 없습니다(두 버전의 `dist/modes/rpc`에 `OWNER_EXIT_GRACE_MS`·`hostOwnerGone`이 없음). 5.1.30에는 소유자 종료 감지가 있습니다(`host-lifecycle-activity.js` `SupervisorOwner`, `OWNER_EXIT_GRACE_MS`, senpi#3044). 2026-10-13 07:4x의 5.1.30 호스트는 `--owner-fd`를 받았고, 부모는 PID 1이 아니라 브리지의 OMO 자식(5859)이었습니다(`ps` 관찰). 5.1.30에서는 같은 누수가 줄 것으로 봅니다(추정, 운영에서 확인하지 않음).
- **추가 관찰(확인됨, main 2026-10-13 07:19 KST):** 5.1.30 교체 직전에 5.1.19-zgw 데몬 쌍 하나가 새로 생겼습니다(shard `p-9d2506634b1c3f1e`, 데몬 폴더 `28b4c1a8ba4dbea4`). main은 그 클라이언트(이전 OMO 47922)가 없어진 것을 확인한 뒤 이 데몬을 종료했습니다.
- **원인(추정):** 작업 세션이 하위 작업(senpi-task)을 쓸 때 당시 브리지의 OMO 자식(생성 PID 88306은 10-04 04:42에 시작해 10-05 01:29에 멈춘 브리지 87809의 OMO 자식, 86880은 브리지 86876의 OMO 자식으로 추정)이 소유 작업 세션별 shard RPC 호스트를 분리 실행(부모 PID 1)으로 띄웁니다. 이 데몬은 multi-session으로 설계되어 있습니다. 소유 작업이 끝나거나 띄운 OMO 프로세스가 종료되어도 멈추지 않습니다(5.1.10·5.1.19에는 소유자 종료 감지가 없음, 위 확인됨 항목). 그래서 데몬은 재시작 횟수가 아니라 하위 작업을 쓴 작업 세션마다 하나씩 남을 수 있습니다. OMO의 데몬 정리가 살아 있는 프로세스는 지우지 않는 것으로 봅니다.
  유휴 종료(15분)가 6~8일 동안 일어나지 않은 이유는 확인하지 못했습니다. 프로세스가 이미 종료되어 당시 상태를 볼 수 없습니다. 후보는 두 가지입니다. (1) 바쁜 세션 수가 0으로 돌아오지 않았을 수 있습니다. 예를 들어 브리지 재시작으로 끊긴 턴이 `agent_start`만 남기고 `agent_settled`를 남기지 않았을 수 있습니다. `6730dd8e0c240faf/stderr.log`에는 `sessions=10`이 남아 있습니다. (2) 클라이언트 연결이나 미분류 연결이 남아 있었을 수 있습니다. main은 자식마다 확인되지 않은 상대 소켓 2개를 보았습니다.
- **영향:** GB 단위의 메모리 낭비입니다. 프로세스를 점검할 때 운영 OMO와 이전 버전 데몬이 섞여 혼란을 줍니다. 기능 장애는 관찰되지 않았습니다.
- **수정(작업 bd6f61a5, dev 머지):**
  1. `host/omo-bridge/rpc-host-gc.ts`를 추가했습니다. 이 스크립트는 스크립트 경로가 `$ZGW_HOME/omo/<버전>/` 아래에 있는 `host-lifecycle.js`와 `cli-main.js --multi-session` 프로세스만 다룹니다. 호스트와 그 자식을 한 단위로 묶습니다.
  2. 한 단위는 세 조건이 모두 맞을 때만 멈춥니다. 첫째, 버전이 `omo/current`의 대상이 아닙니다. 둘째, 부모가 PID 1입니다. 셋째, 유닉스 소켓 연결의 한쪽 끝만 단위 안에 있는 연결이 없습니다(`lsof -U`, 단위 밖 클라이언트 없음). 어느 프로세스도 잡고 있지 않은 상대 소켓은 클라이언트로 보지 않습니다. `omo/current`나 `lsof`를 읽지 못하면 아무것도 멈추지 않습니다.
  3. 멈출 때는 신호 직전에 프로세스를 다시 확인합니다(PID 재사용 방지). 호스트에 SIGTERM을 보내고 최대 10초 기다립니다. 남은 자식에 SIGTERM을 보내고 다시 최대 10초 기다립니다. SIGKILL은 쓰지 않습니다. 멈춘 데몬과 남긴 데몬(이유 포함)을 출력합니다.
  4. `host/omo-bridge/restart.sh`는 게이트웨이가 `"omo":"ready"`를 다시 보고한 뒤에만 `rpc-host-gc.ts stop`을 실행합니다. 결과는 `bridge-restart.log`에 남습니다. 정리가 실패해도 재시작은 성공으로 끝납니다. OMO 교체도 이 `restart.sh`를 쓰므로 같은 정리가 적용됩니다(`README.md` 업데이트 절차). 유지보수 잠금이나 새 절차는 없습니다.
  5. `doctor.sh`는 `rpc-host-gc.ts list`로 이전 버전 데몬과 고아 데몬을 나열합니다(pid, 버전, 경과, RSS, 부모, 판정). 이 명령은 멈추지 않습니다.
  6. 제외 범위: `stop.sh`는 바꾸지 않았습니다. 현재 버전 데몬, 부모가 살아 있는 데몬, `~/.omo` CLI 데몬은 대상이 아닙니다.
- **검증:** `test/unit/rpc-host-gc.test.ts` 11건입니다. 그중 9건은 뮤테이션 감시 테스트입니다. 가짜 데몬 프로세스는 임시 폴더에서만 띄웁니다. 테스트는 유휴 구버전 쌍 중지, 호스트 없이 남은 자식 중지, 현재 버전 쌍 유지, 클라이언트가 연결된 쌍 유지, 비게이트웨이 OMO 유지, 재사용된 PID에 신호를 보내지 않음, `list`가 신호를 보내지 않음을 확인합니다. 프로세스 가드 3개는 macOS에서만 실행됩니다. CI(Linux)는 파싱·판정 가드 6개와 스크립트 검사 2개를 실행합니다. 뮤테이션 실행 결과는 `.omo/evidence/mutation/*-rpc-host-gc-seed*.json`에 있습니다.
- **적용:** 운영에 적용하려면 이 변경이 main 체크아웃에 들어간 뒤 `host/omo-bridge/restart.sh`가 한 번 실행되어야 합니다(다음 브리지 재시작). 그 재시작이 정리도 합니다. `deploy.sh`만으로는 적용되지 않습니다(`host/omo-bridge/*.ts` 해시가 바뀌므로 `deploy.sh`가 재시작 필요를 알림).
- **담당:** 작업 bd6f61a5. **예정 버전:** 다음 운영 배포(번호 미정). **상태:** 수정 완료·배포 대기.
- **근거:** main의 프로세스 관찰과 종료 기록(2026-10-13 약 00:30 KST, 작업 ce329a65 지시). `~/.omo/agent/rpc/shards/p-04a2047f52579089.meta.json`, `p-db5c7c53d3ecf8f8.meta.json`, `p-022f1a31b7229c3e.meta.json`, `p-2e838aaeee1769b6.meta.json`. `~/.omo/agent/rpc-host-daemon/{6f2c2ca975a19ee6,6730dd8e0c240faf,b478a69091102181,f3acbd74a5c274ea}/endpoint.json`·`stderr.log`, `gc-last-run.json`. `~/.zigmini-gateway/logs/bridge-restart.log` 16-42행. `host/omo-bridge/restart.sh:43-50`, `stop.sh:19-35`, `host/omo-bridge/bridge.ts:45-64`, `:136`, `README.md:110`, `:176`(dev `9f57fae` 기준).

### 63. 계약 테스트 자동 임계 압축이 같은 커밋에서 간헐적으로 "compaction did not complete"로 실패함

- **증상(확인됨):** PR #9(0.7.0-beta.12 릴리스, 커밋 `123fefa`)의 `pull_request` CI 실행 38271292467에서 `contract` job이 1건 실패했습니다. 실패한 테스트는 `test/contract/session-continuity.contract.test.ts`의 "automatic threshold compaction preserves native identity and user-entry ownership"입니다. 78건 통과, 1건 실패입니다. 큰 사용자 메시지 20개를 넣은 뒤 보낸 `prompt` 명령이 약 4.8초 만에 `Context remains above the compaction threshold because compaction did not complete` 오류로 거부되었습니다(2026-10-12T15:38:09Z). 같은 커밋의 `push` CI 실행 38271271228의 `contract` job은 통과했습니다. 같은 트리의 로컬 `bun run test:all`(격리 `5.1.30-zgw` 후보)도 79건 모두 통과했습니다.
- **원인(거부 경로는 확인됨, 압축이 끝나지 않은 이유는 미확인):**
  1. 거부는 테스트의 고정 대기가 아닙니다. 테스트는 고정 sleep 없이 이벤트를 60초 한도로 기다립니다(`session-continuity.contract.test.ts:54-75`). 실패는 그 대기가 아니라 `prompt` 명령의 오류 응답입니다(`src/omo/client.ts:208`).
  2. OMO는 프롬프트를 받기 전에 문맥이 임계를 넘으면 압축을 시도합니다. 압축이 성공하지 않고(`_checkCompaction`이 false) 대기(cooldown)·위임·다른 압축 점유도 없으면 `RequiredCompactionError`로 프롬프트를 거부합니다(fail-closed). OMO 5.1.30 `senpi/dist/core/agent-session.js:6387-6418`(`_enforceCompactionBeforeProvider`)과 5.1.19 `:6232-6264`의 이 부분은 같습니다.
  3. 5.1.30의 차이는 두 곳입니다. 압축할 것이 너무 작아 건너뛴 경우 최근 창을 0으로 한 번 더 시도합니다(`_checkCompaction`, senpi#2925). 이전에 "unsafe-retained-content"로 거부된 같은 상태면 압축을 시작하지 않습니다(`_runPrePromptCompaction` 첫 부분, `compaction/rejected-recovery.js` `isAutomaticCompactionBlocked`). 이 테스트는 새 세션이므로 두 번째 차이는 해당하지 않는 것으로 봅니다.
  4. CI 로그에는 압축 실패 이유(`compaction_end` 오류 문구, 가짜 모델 요청 기록)가 없고 CI 산출물도 없습니다. 따라서 압축이 왜 끝나지 않았는지는 확인하지 못했습니다. CI 러너의 느린 실행 시간과 관련된 것으로 추정합니다. (2026-10-13 기록. 아래 5가 이 추정을 대신합니다.)
- **원인(2026-10-14, 작업 b2e2fd57):** 압축이 끝나지 않은 이유는 **늦은 MCP 도구 등록이 압축을 취소한 것**입니다. 메커니즘은 확인됨, CI 실행에서 실제로 이 순서였는지는 추정입니다(CI에 남은 이벤트가 없음).
  5. 계약 하네스의 OMO는 MCP 서버 세 개를 띄웠습니다. OMO 플러그인이 넣는 원격 HTTP 서버 `grep_app`(`https://mcp.grep.app`)·`context7`(`https://mcp.context7.com/mcp`)과 로컬 `ast_grep`입니다(`omo-ai/plugin/extensions/omo.js`의 `builtin-mcps`). 각 서버는 연결된 뒤 세션에 도구를 등록합니다. 이 등록은 확장 바인딩이 끝난 뒤 정해지지 않은 시각에 옵니다. 로컬 측정에서 `ast_grep`은 세션 생성 뒤 약 137ms, `grep_app`은 네트워크 지연에 따라 그 뒤(로컬 시험에서는 세션이 끝날 때까지 오지 않은 경우가 많음)였습니다.
  6. 바인딩 뒤의 도구 변경은 진행 중인 압축을 취소합니다. `setActiveToolsByName`이 활성 도구가 바뀌면 `abortCompaction()`과 `_incrementMessageRevision()`을 부릅니다(5.1.30 `senpi/dist/core/agent-session.js:3155-3204`, 3196-3199행). 바인딩 중의 변경만 예외입니다(`_extensionBindingPromptReadiness`, `docs/rpc.md:1130`). 취소된 사전 압축은 `compaction_end`(`aborted: true`)로 끝나고, 대신 압축을 맡은 쪽이 없으므로(`_hasSupersedingCompactionClaim()`이 false) `_enforceCompactionBeforeProvider`가 `RequiredCompactionError`를 던집니다(`:6358-6418`).
  7. 테스트는 부트스트랩 턴이 끝난 뒤(`agent_idle`) 바로 큰 메시지 20개를 넣고 프롬프트를 보냅니다. 로컬 실행에서 사전 압축은 세션 생성 뒤 약 232ms에 시작해 11ms 동안 돕니다. `ast_grep` 등록과의 간격은 약 95ms입니다. MCP 연결이 느리거나 압축이 길어지는 러너에서는 등록이 압축 중에 와서 압축을 취소합니다. CI 실패는 테스트 전체 4.8초로 빨리 끝났습니다. 이는 느린 압축이 아니라 짧은 취소와 맞습니다.
- **재현(확인됨, 2026-10-14 KST, 로컬 맥, 5.1.30-zgw 후보):**
  - 수정 전 그대로의 테스트는 23번 모두 통과했습니다. 단독 10번, 단독 1번, CPU 부하(`yes` 14개) 아래 동시 9번, 모델 응답을 모두 3초 늦춘 가짜 모델로 3번입니다. 추적용 OMO 복제본으로 3번 더 돌렸고 모두 통과했습니다. 즉 로컬 자연 실패율은 0/26입니다.
  - 추적용 OMO 복제본(진단 전용, 배포하지 않음)에서 MCP 등록을 700ms 늦추고, 가짜 모델이 요약 요청만 1.5초 늦추게 했습니다. 이 조건에서 테스트는 CI와 같은 오류(`prompt: Context remains above the compaction threshold because compaction did not complete`, 4.5초)로 1/1 실패했습니다. 이벤트는 `compaction_start`(`pre_prompt`) 뒤 `compaction_end`(`aborted: true`)였고, 그 사이 `mcp_grep_app_searchGitHub` 등록이 `abortCompaction()`을 불렀습니다(스택 확인됨).
- **수정(작업 b2e2fd57, 테스트만 바뀜):** 계약 하네스의 OMO 설정(`settings.json`)에 `disabledBuiltinExtensions: ["mcp"]`를 넣었습니다(`test/contract/harness.ts`). 이는 senpi `docs/mcp.md`의 "Disabling MCP entirely" 공식 설정입니다. 어떤 계약 테스트도 MCP를 쓰지 않습니다. 이제 계약 실행은 MCP 서버를 띄우지 않고, 인터넷에도 연결하지 않습니다. 고정 대기, 재시도, 단언 완화는 없습니다. OMO 코드는 바꾸지 않았습니다. OMO 쪽 운영 위험은 [버그 81](#81-세션-시작-직후-mcp-도구가-늦게-등록되면-omo가-진행-중인-압축을-취소하고-다음-프롬프트를-거부할-수-있음)로 따로 적었습니다.
  - 감시 테스트(뮤테이션 감시) `test/contract/mcp-isolation.contract.test.ts`: 하네스 OMO의 `get_loaded_surfaces`가 MCP 서버를 하나도 보고하지 않아야 합니다. 수정 전 하네스에서는 실패하고, 수정 뒤에는 통과합니다.
  - 뮤테이션 실행기 `test/mutation/harness-mcp-isolation.test.ts`(`bun run test:mutation`, 로컬 전용): 하네스의 MCP 설정 줄을 4가지로 바꿉니다(줄 삭제, 빈 배열, 이름 변경, 키 변경).
- **수정 확인(확인됨, 2026-10-14 KST):** 수정 뒤 대상 파일 `session-continuity.contract.test.ts`가 30번 연속 통과했습니다(중앙값 2.6초, 최대 3.2초). 위 결정적 재현 조건(MCP 등록 지연 + 요약 지연)도 수정 뒤 1/1 통과했습니다. 바인딩 중 도구 변경 8건만 있었고, 사전 압축은 받아들여졌습니다. 뮤테이션 시드 106384318은 4/4 변이를 잡았습니다. 증거는 `.omo/evidence/bug63-b2e2fd57/`와 `.omo/evidence/mutation/`에 있습니다.
- **측정(확인됨, 2026-10-13 KST, 로컬 맥):** 격리한 임시 환경에서 CI와 같은 방식으로 만든 `5.1.30-zgw`와 `5.1.19-zgw`로 이 테스트 하나만 번갈아 20번씩 실행했습니다. 5.1.30은 20번 모두 통과했습니다(중앙값 3.1초, 최대 4.5초). 5.1.19도 20번 모두 통과했습니다(중앙값 10.1초, 최대 13.1초). 가짜 모델 서버만 썼고 유료 모델 호출은 없었습니다. 로컬에서는 재현되지 않았으므로 CI 러너에서의 빈도는 여전히 모릅니다.
- **결정(main, 2026-10-13):** 프롬프트를 거부하는 fail-closed 코드는 운영 5.1.19와 5.1.30이 같고(`agent-session.js` 6232-6264 / 6387-6418), 5.1.30은 완화(senpi#2925)와 이전 unsafe 거부에만 걸리는 좁은 차단만 더합니다. 격리 측정도 두 버전 모두 20/20 통과입니다. 따라서 5.1.30 전환은 이 위험을 늘리지 않는 것으로 보고, 기존 제품 동작으로 이 항목에서 추적합니다. 0.7.0-beta.12는 5.1.30으로 진행합니다. CI 실패 로그를 게이트웨이 CI에 남기는 진단은 사용자가 금지했습니다("게이트웨이에 ci 로그 남기는건 하지마").
- **영향:** dev→main PR의 필수 `contract` job과 dev 머지 전 `bun run test:all`이 가짜 실패를 낼 수 있었습니다. 수정 뒤에는 계약 실행에 MCP가 없으므로 이 경로가 없습니다. 운영 쪽 위험은 버그 81입니다.
- **담당:** 작업 b2e2fd57. **예정 버전:** 다음 beta(테스트만 바뀜, 운영 배포 불필요). **상태:** 수정 완료·배포 대기.
- **근거:** CI 실행 38271292467 job 114885905458(실패)과 38271271228(통과), `test/contract/session-continuity.contract.test.ts:5-105`, `src/omo/client.ts:208`의 `OmoCommandError`(작업 a23a41e3). 원인과 수정: 5.1.30 `agent-session.js:3155-3204`, `:6358-6418`, senpi `docs/rpc.md:1130`, `docs/mcp.md`("Disabling MCP entirely"), `.omo/evidence/bug63-b2e2fd57/summary.md`(작업 b2e2fd57). 수정 커밋 `767fe2e`, dev 머지 `dd582dd`.

### 64. Android 왼쪽 밀기 참조가 미는 도중에 풀려 자주 실패함

- **증상(사용자 보고, 2026-10-13 약 07:30 KST, beta.12 APK versionCode 14, SM-F971N):** "옆으로 밀어서 채팅 참조하는거 잘 안됨. 자꾸 미스나는데. 밀리긴 밀리는데 밀리는 중간에 자동으로 풀리는 느낌이야".
- **원인 1(확인됨, 코드와 재현 테스트):** 밀기 제스처는 손가락을 댓 때부터 길게 누르기 시간(Android 기본 400ms)이 지나면 제스처 전체를 취소했습니다. 손가락이 이미 옆으로 움직이는 중이어도 취소했습니다(`ReferenceSwipe.kt:12-13`의 `elapsedMs >= longPressMs`, `Screens.kt:964-965`가 모든 포인터 이벤트에서 판정, dev `da5ac69` 기준). 취소되면 `referenceSwipeOffset`이 0을 돌려주고(`ReferenceSwipe.kt:19-20`) `Screens.kt:967`이 손가락이 눌린 채로 행을 제자리로 되돌립니다. 뗄 때도 참조를 넣지 않습니다. 그래서 40.8dp를 400ms보다 천천히 미는 동작은 중간에 풀립니다. 개선 34 전에는 행이 움직이지 않아 실패만 보였고, 개선 34 뒤에는 행이 돌아가는 모습이 보입니다. 재현 테스트 `slowLeftDragPastTheLongPressTimeKeepsFollowingAndAdds`가 수정 전 코드에서 실패했습니다(손가락이 50dp 왼쪽에 있는데 행은 제자리).
- **원인 2(확인됨, 코드와 재현 테스트):** 이동 거리를 `change.position - down.position`으로 구했습니다(`Screens.kt:963`). 이 값은 행 기준 좌표입니다. 새 메시지나 답변이 오면 목록이 맨 아래로 자동 스크롤합니다(`Screens.kt:831-837`). 그러면 행이 손가락 아래에서 위로 옮겨지고, 손가락이 세로로 움직인 것처럼 보여 세로 기준(touch slop)을 넘어 취소됩니다. 재현 테스트 `aReplyThatScrollsTheListDuringTheDragStillAdds`가 수정 전 코드에서 실패했습니다.
- **원인이 아닌 것(확인됨):** 재구성으로 제스처가 다시 시작되는 문제는 없습니다. `pointerInput` 키(`seq`, `enabled`, `add`)의 `add`는 `MainActivity.kt:57`에서 한 번 만드는 `AppActions`의 값입니다. 끌기 중 새 메시지가 와도 끌기가 유지되는 테스트가 수정 전 코드에서도 통과했습니다.
- **남은 후보(추정, 고치지 않음):** 손가락이 실제로 세로로 touch slop(약 8dp)보다 많이 흔들리면 지금도 취소됩니다(기존 규칙, `diagonalSwipePastTheTouchSlopDoesNotAdd`). 폰에서 이 경우가 얼마나 자주 생기는지는 모릅니다.
- **수정:** 손가락이 길게 누르기 시간 안에 옆으로 touch slop을 넘어 움직이면 밀기가 시작된 것으로 봅니다(`referenceSwipeStarted`). 시작된 밀기는 길게 누르기 시간으로 취소하지 않습니다. 손가락을 멈춘 채 길게 누르면 이전처럼 취소합니다. 이동 거리는 손가락 이동량(`positionChangeIgnoreConsumed`)의 합으로 구해 목록 스크롤에 영향을 받지 않습니다. 1:1 따라오기, 최대 64dp, 40.8dp 기준, 180ms 복귀는 바꾸지 않았습니다.
- **영향 범위:** Android 앱 채팅의 왼쪽 밀기 참조(개선 34·48). 참조 버튼은 영향이 없습니다.
- **근거:** 개선 34(작업 b314ac51, dev `d8326e3`), 개선 48(작업 7b6649bd, dev `9b031a8`), `android/app/src/test/kotlin/dev/zigmini/app/MessageReferenceScreenTest.kt`의 버그 64 테스트, `ReferenceSwipeGuardTest.kt`.
- **담당:** 작업 1aaa2dd1. **예정:** 미정(다음 beta). **상태:** 수정 완료·배포 대기. 폰에서의 느낌은 APK 설치 뒤 확인합니다. 설치 뒤 남는 버벅임은 [버그 80](#80-android-왼쪽-밀기-참조가-여전히-버벅임)에서 확인합니다.

### 65. build.sh 잠금 감시 테스트가 실패하면 가짜 docker 프로세스가 테스트 뒤에도 남음

- **증상(확인됨, main 관찰 2026-10-13 08:4x KST):** 부모 PID가 1(launchd)이고 상태가 S인 프로세스 3개가 약 17시간 동안 남아 있었습니다. 시작 시각은 2026-10-12 15:20:55 KST(2개)와 15:21:55 KST(1개)입니다. 명령은 `/bin/sh $TMPDIR/zgw-build-lock-<임의>/bin/docker run --rm --platform linux/amd64 --memory 3584m -v $TMPDIR/zgw-build-lock-<임의>/android:/work -v zigmini-android-gradle:/gradle-home ... zigmini-android-toolchain gradle --console=plain :core:test`입니다. 임의 부분은 `fIsIK3`(2개)와 `Xzru3N`(1개)입니다. 두 임시 폴더는 이미 없었습니다. 이 프로세스에 해당하는 실제 docker 컨테이너도 없었습니다. 따라서 이 프로세스는 테스트의 가짜 `docker`입니다. main이 SIGTERM을 보냈고, 3개 모두 종료했습니다.
- **남긴 실행(확인됨, 기록):** `test:all`이 아니라 `bun run test:mutation`입니다. 작업 db50d778의 `run-final.sh`가 15:20:47 KST에 `test:all` 두 번째 실행을 끝내고, 15:20:47~15:21:57 KST에 `bun run test:mutation`을 실행했습니다(`final-status.txt`). 그 안의 `test/mutation/android-build-lock.test.ts`(시드 174401708, 변이 10개)는 62385ms 동안 실행되어 06:21:56.300Z(15:21:56 KST)에 끝났습니다. 두 시작 시각은 이 구간에 있습니다.
  - `Xzru3N`(확인됨): 변이 기록에서 `echo $$ >"$LOCK/pid"` 삭제 변이(dev `android/build.sh:53`)가 가드 1 "concurrent builds run their containers one after another"에서 `zgw-build-lock-Xzru3N/gradle.lock/pid`의 ENOENT로 잡혔습니다. 이때 빌드 A의 가짜 docker는 이미 시작해 FIFO를 기다리는 중이었습니다. 그래서 1개가 남았습니다.
  - `fIsIK3`(추정): 기록에 폴더 이름이 없습니다. 첫 변이 `negation-removal`(dev `android/build.sh:33`, `! kill -0` → `kill -0`)가 가드 1에서 B의 stdout `STARTED B`로 잡혔습니다. B가 살아 있는 A의 잠금을 오래된 잠금으로 지우고 컨테이너를 시작했습니다. 그래서 A와 B의 가짜 docker 2개가 FIFO를 기다렸습니다. 첫 변이는 대조 실행 바로 뒤이므로 15:20:55와 맞습니다.
  - 변이 기록의 행 번호(31, 51)는 db50d778 소스 `1f3dba4` 기준입니다. 위의 33, 53행은 dev `8d9be83` 기준입니다.
- **원인(확인됨, 코드, dev `8d9be83` 기준):**
  1. 가짜 docker(`test/unit/android-build-lock.guards.ts:17-24`)는 `FAKE_RELEASE`가 있으면 그 FIFO를 읽기로 엽니다(21행). 다른 프로세스가 FIFO를 쓰기로 열 때까지 이 열기가 막힙니다.
  2. `android/build.sh`는 docker를 `exec` 없이 자식 프로세스로 실행합니다(`run` 59행 → `docker_run` 65행). 그래서 가짜 docker는 테스트가 띄운 `bash build.sh`(guards.ts:43)의 자식입니다. 테스트에서 보면 손자 프로세스입니다.
  3. 가드 1(guards.ts:102-121)만 `FAKE_RELEASE`를 씁니다. 가드 1은 FIFO에 쓰기(113, 116행) 전에 검사가 실패하면 예외로 끝납니다(예: 109, 111, 112, 115행).
  4. `cleanup`(guards.ts:84-88)은 `run.proc`(bash)에만 SIGKILL을 보냅니다(85행). 그 뒤 bash의 종료만 기다리고(86행) 임시 폴더를 지웁니다(87행). SIGKILL은 자식 프로세스에 전달되지 않습니다. 그래서 가짜 docker는 PID 1의 자식으로 남습니다. FIFO 경로가 지워졌으므로 어떤 프로세스도 그 FIFO를 쓰기로 열 수 없습니다. 가짜 docker는 S 상태로 계속 기다립니다. `finish`의 시간 초과(78행)도 bash에만 신호를 보냅니다.
- **발생 조건(확인됨, 코드):** 가드 1이 FIFO를 풀기 전에 실패할 때만 남습니다. 가드 2~4는 `FAKE_RELEASE`를 쓰지 않으므로 가짜 docker가 바로 끝납니다. 통과하는 일반 실행(`bun run test:all`의 `test/unit/android-build-lock.test.ts`)은 FIFO를 모두 풀므로 남기지 않습니다. 변이 실행은 가드 1을 일부러 실패시키므로 실행할 때마다 남길 수 있습니다. `test:all`에서도 가드 1이 실제로 실패하면 남깁니다.
- **미확인:** 2026-10-12 11:28~11:35 KST(버그 53 작업)의 변이 기록 7개(`.omo/evidence/mutation/2026-10-12T0228*`~`T0235*-android-build-lock-*.json`)에도 가드 1 실패가 있습니다. main의 관찰에는 그 시각의 프로세스가 없었습니다. 이유는 확인하지 않았습니다. 그 실행을 띄운 세션이 프로세스 트리를 정리했을 가능성이 있습니다(추정).
- **영향:** 테스트가 끝난 뒤에도 테스트 프로세스가 남습니다. 이것은 테스트 프로세스와 임시 환경을 정리하는 작업 규칙(`~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위")을 어깁니다. 가짜 docker는 컨테이너나 Gradle을 띄우지 않고 CPU를 쓰지 않으므로 해는 없습니다. 하지만 변이 실행마다 쌓입니다. 프로세스를 점검할 때 실제 Android 빌드(`docker run ... zigmini-android-toolchain`)처럼 보여 혼란을 줍니다. 제품 동작에는 영향이 없습니다.
- **수정(작업 4e5fad51, 테스트 하네스만 바꿈, `android/build.sh`는 바꾸지 않음):** 처음 제안한 수정 방향 중 프로세스 그룹 방식과 정리 뒤 검사를 적용했습니다.
  1. `test/unit/android-build-lock.guards.ts`는 `bash build.sh`를 새 프로세스 그룹으로 띄웁니다(`detached: true`).
  2. `cleanup`과 `finish`의 시간 초과는 그룹 전체에 신호를 보냅니다(`process.kill(-pid, …)`). 그룹이 이미 없을 때 나는 ESRCH를 무시합니다. 그룹에 수거되지 않은 좀비만 남았을 때 macOS가 주는 EPERM도 무시합니다.
  3. `cleanup`은 bash의 종료를 기다린 뒤, 두 출력 파이프가 EOF가 될 때까지 최대 5초 기다립니다. EOF는 파이프를 물려받은 모든 프로세스(bash, 가짜 docker)가 끝났다는 뜻입니다. 5초 안에 EOF가 오지 않으면 가드가 실패합니다. 임시 폴더는 `finally`에서 지웁니다.
  4. 새 회귀 검사 `leakCheck`와 단위 테스트 "bug 65: a guard that fails before releasing its FIFO leaves no process or sandbox behind"를 더했습니다. 이 검사는 잠금 PID 줄(`echo $$ >"$LOCK/pid"`)을 지운 build.sh로 가드 1을 실패시킵니다. 그 뒤 그 실행의 임시 폴더 경로를 가진 프로세스(`pgrep -f`)와 임시 폴더가 없는지 확인합니다.
  5. 새 로컬 변이 묶음 `test/mutation/android-build-lock-cleanup.test.ts`(`bun run test:mutation`에 포함)는 하네스 정리 코드를 변이시키고 회귀 검사와 버그 53 가드 4개를 돌립니다.
- **검증(작업 4e5fad51, 2026-10-13, 증거 main 체크아웃 `.omo/evidence/bug65-build-lock-4e5fad51/`):**
  1. 회귀 검사를 이전 정리 코드 사본에서 돌렸습니다. 이 사본은 프로세스 그룹, 그룹 신호, 파이프 EOF 대기를 되돌린 코드입니다. 검사는 실패했고 가짜 docker 1개(PID 94122)가 남았습니다(`regression-red-old-cleanup.log`). 수정한 코드에서는 통과했습니다.
  2. 로컬 변이 실행을 세 번 했습니다. 1차 실행에서 두 가지를 발견했습니다. 첫째, 그룹에 수거되지 않은 좀비만 남으면 macOS가 EPERM을 줍니다. 그러면 정리가 멈추고 임시 폴더가 남았습니다. 둘째, 변이 실행기가 변이 하네스가 남긴 임시 폴더를 지우지 않았습니다. 두 가지를 모두 고쳤습니다. 동등 변이(`rmSync`의 `force` 반전)는 근거와 함께 제외 목록에 적었습니다. 최종 코드의 3차 실행 결과는 다음과 같습니다. 하네스 변이는 시드 1134004481로 7/7을 잡았습니다(제외 4개). build.sh 변이는 시드 1455421731로 10/10을 잡았습니다. 살아남은 변이는 없습니다.
  3. 3차 실행 뒤 `pgrep -fl 'zgw-build-lock-|zgw-bug65-|zgw-mutant-harness-|zgw-mutant-sh-'`는 아무것도 찾지 못했습니다(exit 1). 같은 이름의 임시 폴더도 없었습니다(`pgrep-receipt-after-run-3.txt`).
  4. 최신 dev를 머지한 트리에서 `bun run test:all`이 두 번 통과했습니다. 두 트리는 `7e4b1c7`(dev `7934464`)과 `46c1990`(dev `9d9754b`)입니다. 결과는 tsc 통과, 단위 테스트 783개와 계약 테스트 79개, 실패 0입니다. Android 파일은 바꾸지 않았으므로 `./android/build.sh test`는 돌리지 않았습니다.
- **담당:** 작업 4e5fad51. **예정 버전:** 다음 beta(테스트만 바뀌므로 운영 배포는 필요 없음). **상태:** 수정 완료·배포 대기.
- **근거:** main의 프로세스 관찰과 종료 기록(2026-10-13 08:4x KST, 작업 0076245f 지시). `.omo/evidence/omo-5130-db50d778/run-final.sh`, `final-status.txt`, `test-mutation.log`, `mutation/2026-10-12T062156.300Z-android-build-lock-seed174401708.json`(Xzru3N는 91행). `test/unit/android-build-lock.guards.ts:17-24`, `:43`, `:78`, `:84-88`, `:102-121`. `test/mutation/android-build-lock.test.ts:48-66`. `android/build.sh:33`, `:53`, `:59`, `:65`.

### 67. build.sh가 강제 종료되면 Android 빌드 컨테이너가 호스트 잠금 밖에서 계속 돈다

- **증상(확인됨, 작업 97fd18a5 관찰 2026-10-13 10시대 KST):** 에이전트 도구(`monitor`)의 감시 기본 제한 시간(300초)이 끝나 `./android/build.sh app-test ...` 프로세스(bash와 `docker run` 클라이언트)가 종료되었습니다. 그러나 두 번 모두 툴체인 컨테이너(`gifted_babbage`, `keen_meitner`)는 Gradle 실행을 계속했습니다. 두 번째에는 잠금 주인 PID가 없어졌으므로 다른 작업(7c82b02c)의 `build.sh`가 잠금을 오래된 것으로 보고 가졌고, 그 컨테이너(`agitated_bouman`)가 같은 `zigmini-android-gradle` 볼륨에서 동시에 돌았습니다. 버그 53의 잠금이 막으려는 상황입니다.
- **원인:** 확인됨: `build.sh`의 잠금은 맥의 bash PID만 기록하고, `docker run --rm` 컨테이너의 생존은 보지 않습니다(`android/build.sh` `acquire_lock`의 `kill -0`). 추정: 감시 도구가 `docker` 클라이언트를 SIGKILL로 종료해 클라이언트가 신호를 컨테이너에 전달하지 못했습니다. 어떤 신호였는지는 확인하지 않았습니다.
- **영향:** 긴 Android 빌드를 제한 시간이 있는 도구로 돌리면, 컨테이너가 잠금 없이 남고 다음 빌드와 겹칩니다. 버그 53의 Gradle 시작 실패가 다시 생길 수 있고, 남은 컨테이너는 메모리 3.5GB까지 씁니다. 이번 관찰에서는 두 컨테이너 모두 스스로 끝났습니다. 제품 동작에는 영향이 없습니다.
- **수정(작업 d3f5d165, `android/build.sh`):**
  1. `build.sh`는 잠금을 얻은 뒤에도 `docker ps -q --filter volume=zigmini-android-gradle`이 빌 때까지 기다립니다. 그래서 강제 종료된 빌드가 남긴 컨테이너나 다른 방법으로 띄운 컨테이너가 볼륨을 쓰는 동안 새 컨테이너를 띄우지 않습니다. 대기를 시작하면 컨테이너 ID를 한 번 출력합니다.
  2. 대기 시간은 잠금 대기와 같은 한도(`ZGW_ANDROID_LOCK_TIMEOUT`, 기본 1800초)를 씁니다. 한도를 넘기면 잠금을 풀고 exit 75로 끝납니다.
  3. `docker ps`가 실패하면 볼륨이 비었다고 보지 않습니다. 한도까지 기다린 뒤 컨테이너를 띄우지 않고 exit 75로 끝납니다.
  4. 컨테이너는 `--init`(PID 1이 `docker-init`, 신호 전달과 좌비 수거)과 `--label zigmini.android.build=<build.sh PID>`로 뜕니다. 라벨은 `docker ps`에서 어느 빌드의 컨테이너인지 보여 줍니다.
  5. 주인 PID 검사(버그 53)는 그대로입니다. 주인 PID가 없는 잠금은 지금처럼 지우고, 그 뒤 1의 대기가 남은 컨테이너를 기다립니다. 한 번에 한 빌드만 잠금을 가집니다.
  - 신호 trap은 넣지 않았습니다. 이번 사고의 종료(추정 SIGKILL)는 trap으로 잡을 수 없습니다. bash만 SIGTERM을 받으면 bash는 docker가 끝날 때까지 잠금을 들고 있습니다. 프로세스 그룹이 SIGINT·SIGTERM을 받으면 docker 클라이언트가 신호를 컨테이너에 전달합니다(`--init`).
- **검증(작업 d3f5d165, 2026-10-13, 기준 dev `794113d`, 증거 main 체크아웃 `.omo/evidence/bug67-68-d3f5d165/`):**
  1. 새 가드 두 개를 `test/unit/android-build-lock.guards.ts`에 더했습니다. 가짜 docker는 `docker ps --filter volume=zigmini-android-gradle`에 실행 중인 가짜 컨테이너를 돌려줍니다. 첫 가드는 빌드 A의 bash에만 SIGKILL을 보내고, 다음 빌드 B가 A의 컨테이너를 기다리는지 확인합니다. 둘째 가드는 `docker ps`가 실패할 때 컨테이너가 뜨지 않고 exit 75인지 확인합니다.
  2. 수정 전 build.sh(red): 첫 가드에서 B가 `오래된 Android 빌드 잠금을 지웠습니다`를 출력하고, A의 컨테이너가 도는 동안 `STARTED B`로 시작했습니다. 둘째 가드는 exit 0(기대 75)이었습니다(`bug67-red-old-build-sh.log`). 수정 뒤(green): 잠금 가드 7개가 모두 통과했습니다(`bug67-green-new-build-sh.log`).
  3. 실제 docker(`e2e-real-docker.sh`, `e2e-real-docker.out`): 빌드 X(`./android/build.sh test`)의 bash와 docker 클라이언트에 SIGKILL을 보냈습니다. X의 컨테이너 `d324be89e307`(라벨 `zigmini.android.build=54468`)은 계속 돌았습니다. 빌드 Y는 주인 PID 54468의 잠금을 지운 뒤 그 컨테이너를 기다렸습니다. 그 동안 볼륨을 쓴 컨테이너는 X의 것 하나뿐이었습니다. X의 컨테이너를 멈춘 뒤 Y가 시작해 통과했습니다(exit 0).
  4. 로컬 변이 실행(`bun test test/mutation/android-build-lock.test.ts test/mutation/android-build-lock-cleanup.test.ts`, 새 무작위 시드): build.sh 잠금 변이는 시드 1855863240으로 10/10을 잡았습니다(후보 23개, 제외 2개). 이 중 3개(대기 한도 비교 반전, 한도 뒤 잠금 삭제 제거, `volume=` 필터 변경)는 버그 67 코드의 변이입니다. 하네스 정리 변이는 시드 700122280으로 7/7을 잡았습니다. 살아남은 변이는 없습니다(`.omo/evidence/mutation/2026-10-13T022545.202Z-android-build-lock-seed1855863240.json`, `2026-10-13T022458.927Z-android-build-lock-cleanup-seed700122280.json`).
  5. 각 실행 뒤 `pgrep -fl 'zgw-build-lock-|zgw-bug65-|zgw-mutant-harness-|zgw-mutant-sh-'`는 아무것도 찾지 못했습니다(exit 1). 같은 이름의 임시 폴더도 0개였습니다. 실제 빌드 뒤 `docker ps --filter volume=zigmini-android-gradle`는 비었고 `/tmp/zigmini-android-gradle.lock`도 없었습니다.
  6. `bun run test:all`: tsc 통과, 단위 786개, 계약 79개, 실패 0(`test-all.log`).
  - 남은 한계(추정): bash만 SIGKILL로 끝나고 docker 클라이언트는 살아 있는 상태에서, 클라이언트가 컨테이너를 만들기 전 약 1초 안에 다음 빌드가 `docker ps`를 부르면 두 컨테이너가 겹칠 수 있습니다.
- **담당:** 작업 d3f5d165. **예정 버전:** 다음 beta(개발 도구만 바뀜, 운영 배포 불필요). **상태:** 수정 완료·배포 대기.
- **근거:** `.omo/evidence/ref-swipe-only-97fd18a5/baseline-app-test.log`, `after-app-test.log`(끝에 결과 없이 멈춤), 같은 시각의 `docker ps`·`docker inspect` 마운트 경로, `/tmp/zigmini-android-gradle.lock/pid` 값. `android/build.sh:29-60`(`acquire_lock`, `run`). 작업 7c82b02c 관찰(2026-10-13 10:30 KST): 그 작업의 `./android/build.sh app-test`가 `오래된 Android 빌드 잠금을 지웠습니다(주인 PID 88433 없음)`를 출력했습니다. 그 뒤 Gradle 시작 단계에서 `Timeout waiting to lock journal cache (/gradle-home/caches/journal-1)`로 실패했습니다. 같은 시각 컨테이너 `53e23a509788`(작업 97fd18a5의 worktree `ref-swipe-only-97fd18a5`, `--tests dev.zigmini.app.*Reference*`, 시작 01:31:02Z)이 잠금 없이 실행 중이었습니다. 맥에는 그 `build.sh`와 `docker run` 클라이언트가 없었습니다. 그 컨테이너가 01:34:16Z에 끝난 뒤 다시 실행한 빌드는 통과했습니다.

### 68. dev 머지 전 Android 검사 `./android/build.sh test`가 CI android job의 앱 테스트를 실행하지 않음

- **증상(확인됨):** `AGENTS.md`와 `README.md`는 Android를 바꾼 단위 브랜치를 dev에 머지하기 전에 `./android/build.sh test`를 요구합니다. 작업 97fd18a5(개선 33)는 이 명령을 통과한 뒤 dev `9d9754b`를 머지했습니다. 그 SHA의 dev CI(실행 38333085890, 2026-10-13T01:38Z)에서 `android` job이 실패했습니다. 실패한 테스트는 `ScreensTest > onlyTheNewestUserMessageShowsReadAndAPrecommentShowsAsANotice`입니다(192건 중 1건 실패).
- **원인(확인됨, 코드):** `./android/build.sh test`는 `gradle :core:test`만 실행했습니다. CI `android` job(`.github/workflows/ci.yml`)은 `gradle :core:test :app:testDebugUnitTest :app:assembleDebug`를 실행합니다. 그래서 앱 Robolectric 테스트(`ScreensTest` 등)와 디버그 APK 빌드는 로컬 필수 검사에 들어있지 않았습니다.
- **영향:** Android 앱 코드를 바꾼 변경이 로컬 필수 검사를 통과하고도 dev CI의 `android` job에서 실패할 수 있습니다. 제품 동작에는 영향이 없습니다.
- **수정(작업 d3f5d165):**
  1. `./android/build.sh test`는 CI `android` job과 같은 Gradle 작업 `:core:test :app:testDebugUnitTest :app:assembleDebug`를 같은 순서로 실행합니다. APK는 `android/app/build/`에만 만들고 `android/dist/`에 복사하지 않습니다(복사는 `apk` 명령입니다).
  2. 새 단위 테스트 `test/unit/android-ci-parity.test.ts`는 `ci.yml` android job의 `gradle` 작업 목록과 `build.sh test`의 작업 목록이 같은지 확인합니다. 한쪽만 바뀜면 `bun run test:all`과 CI `unit` job이 실패합니다.
  3. `AGENTS.md`, `README.md`("main 반영 규칙", CI 표), `android/README.md`의 명령 설명을 고쳤습니다. 필수 명령 이름은 그대로 `./android/build.sh test`입니다.
  4. 호환성: `test`가 느려집니다(앱 테스트와 APK 빌드를 더함). core 단위 테스트만 따로 돌리는 명령은 더는 없습니다.
- **검증(작업 d3f5d165, 2026-10-13, 기준 dev `794113d`):**
  1. CI와 로컬의 작업 목록:

     | Gradle 작업 | CI `android` job | 수정 전 `build.sh test` | 수정 뒤 `build.sh test` |
     | --- | --- | --- | --- |
     | `:core:test` | 실행 | 실행 | 실행 |
     | `:app:testDebugUnitTest` | 실행 | 안 함 | 실행 |
     | `:app:assembleDebug` | 실행 | 안 함 | 실행 |

  2. `test/unit/android-ci-parity.test.ts`는 수정 전 build.sh에서 실패하고(빠진 작업 2개, `bug68-parity-red-old-build-sh.log`), 수정 뒤에 통과했습니다.
  3. 수정한 `./android/build.sh test`를 실제 툴체인 컨테이너로 실행했습니다(버그 67 검증 3의 빌드 Y, `e2e-Y.log`). 세 작업이 모두 실행되었고 `BUILD SUCCESSFUL in 4m 29s`입니다. core 테스트는 83개(건너뜀 1개), 앱 테스트는 194개이고 실패는 0입니다.
  4. Android 코드와 Android 테스트 코드는 바꾸지 않았으므로 `./android/build.sh mutation`은 돌리지 않았습니다.
- **담당:** 작업 d3f5d165. **예정 버전:** 다음 beta(개발 도구만 바뀜, 운영 배포 불필요). **상태:** 수정 완료·배포 대기.
- **근거:** GitHub Actions 실행 38333085890(head `9d9754b`, `android` 실패 로그 "192 tests completed, 1 failed"), `.github/workflows/ci.yml`의 android job 마지막 단계, 수정 전 `android/build.sh`의 `test)` 경우(`run gradle --console=plain :core:test`).

### 69. OMO가 정상 종료(SIGTERM)로 재시작되면 대기 중인 필수 질문이 첫 재시작에서 사라짐

- **증상(확인됨, 작업 250f8b1a 계약 테스트):** 브리지가 OMO를 멈추는 방식으로 재시작하면, 대기 중인 필수 질문(`waitForAnswer=true`)이 첫 재시작에서 바로 사라집니다. 이 방식은 SIGTERM입니다. `host/omo-bridge/restart.sh`의 브리지 종료(`omo.kill()`)와 브리지 maintenance 재시작이 이 방식입니다. 버그 32(비정상 종료)와 달리 한 번도 다시 만들지 않습니다.
- **원인(확인됨, 세션 기록과 일회성 디버그 출력):** SIGTERM을 받은 RPC 호스트는 `router.dispose()`로 모든 세션을 닫습니다. `finalizeClose`가 먼저 세션 바인딩을 정리하면서 UI 질문 요청을 취소하고, 이어서 세션을 abort합니다. 도구 호출에는 `toolResult` "Tool execution aborted"(isError)가 남습니다. `resume.js:68`은 결과가 있는 필수 질문을 재개하지 않습니다. 사용자·에이전트의 `abort`와 명시적 `close_session`도 같은 결과를 남기므로, 기존 기록만으로는 구분할 수 없습니다.
- **수정(OMO 패치, 버그 32와 같은 파일 `omo-5.1.30-required-question-resume.patch`):**
  1. `multi-session-host.js`의 SIGTERM/SIGHUP 처리기가 호스트 종료 중 표시를 켭니다.
  2. 그 뒤 `session-command-router.js`의 `finalizeClose`는 바인딩을 정리하기 전에, 살아 있는 필수 질문마다 `ask-user:interrupted` 기록을 남기고 질문을 분리(detach)합니다. 그래서 종료 abort가 질문을 정산하지 않습니다.
  3. `resume.js`는 `ask-user:interrupted` 기록이 있는 호출을 결과가 있어도 다시 묻습니다. 답·취소·기한 만료 기록이 있으면 다시 묻지 않습니다.
- **구분 근거:** `ask-user:interrupted`는 호스트가 종료 신호를 받은 뒤에만 남습니다. 사용자·에이전트 abort와 명시적 `close_session`은 이 기록을 남기지 않고 지금처럼 질문을 끝냅니다. 계약 테스트에서 사용자가 abort한 필수 질문은 재시작 뒤 다시 나오지 않습니다.
- **영향 범위:** 필수 질문 대기 중 브리지 재시작·OMO 교체·maintenance 재시작을 거친 main과 작업. 선택 질문(`waitForAnswer=false`)은 바꾸지 않았습니다. 이 질문은 정상 종료 때 지금처럼 취소로 정산됩니다.
- **검증(작업 250f8b1a, 후보는 버그 32와 같음):**
  1. red: 버그 32 패치만 적용한 후보와 운영 OMO에서 SIGTERM 1회 뒤 `pendingQuestions=[]`.
  2. green: `required-question-restart.contract.test.ts` 둘째 테스트. SIGTERM 재시작 1회·2회 모두 `[call_q]`, 재시작마다 질문 1개. 답한 질문과 사용자가 abort한 질문은 다음 SIGTERM 재시작 뒤 다시 나오지 않습니다.
  3. 감시 테스트: 중단 기록이 결과를 이기는 경우, 종료 중단이 정산을 남기지 않는 경우, 재개 기록은 중단 기록으로 세지 않는 경우(뮤테이션 결과는 버그 32 항목).
- **한계:** 세션 워커 실행(`--session-runtime worker`)의 종료 경로는 패치하지 않았습니다. 브리지가 띄우는 소켓 호스트는 기본값인 in-process 세션을 씁니다. 호스트·RPC 경로(`multi-session-host.js`, `session-command-router.js`)는 뮤테이션 대상이 아니고, SIGTERM 계약 테스트가 확인합니다.
- **배포에 필요한 일:** 버그 32와 같습니다(`5.1.30-zgw` 재빌드·교체, `host/omo-bridge/restart.sh`).
- **근거:** `.omo/evidence/bug32-250f8b1a/`(`red-bug69-candidate-bug32-only.log`, `green-candidate-5.1.30-zgw.log`), OMO `dist/modes/rpc/multi-session-host.js`(`registerShutdownSignals`), `session-command-router.js`(`dispose`, `finalizeClose`), `session-teardown.js`(abort 순서).
- **담당:** 작업 250f8b1a. **예정:** 다음 운영 배포(번호 미정). **상태:** 수정 완료·배포 대기.

### 72. main 세션이 10-01 뒤로 교체되지 않음: 끝나지 않은 작업이 교체를 막고 상태 화면은 그 작업을 보이지 않음

- **발견:** 2026-10-13 사용자 질문 "왜 1개로 씀? 유휴 중에 세션 새로 바꾸는거는 이제 안하는거임?", 사용자 선택 "버그로 기록하고 원인 조사". 교체 규칙은 지금 바꾸지 않습니다. 수정 방식은 이 조사 결과로 나중에 정합니다.
- **용어:** 이 항목에서 "교체"는 게이트웨이가 main의 OMO 세션 파일을 새 파일로 바꾸고 인계 메모를 넘기는 일(`rotateSession`)입니다. "끝나지 않은 작업"은 저장 상태가 `completed`·`failed`·`cancelled`가 아닌 작업입니다.
- **증상(확인됨):**
  1. main은 세션 파일 `zgw-main-20261001T023850Z.jsonl` 하나를 10-01 11:38부터 12일 동안 씁니다. 크기는 10-13 16:17에 93.8MB입니다.
  2. 09-26~10-01에는 main 세션 파일이 약 6시간마다 바뀌었습니다. 그 기간 파일은 14개이고 크기는 0.1~21.8MB입니다(아래 "요구 사항"의 표).
  3. 게이트웨이 DB 백업 사본(`predeploy-20261013-010105.sqlite`)에서 main의 마지막 `session.rotated` 이벤트는 10-01 11:38이고 이유는 `size`입니다. `session_started_at`도 `2026-10-01T02:38:51Z`(11:38)입니다. 교체 기준 시각은 예상대로입니다. 그 뒤 교체는 0번입니다.
  4. 교체 대신 압축이 반복됐습니다. 세션 파일에는 압축 항목이 23개 있습니다(같은 압축의 중복 기록 포함, 버그 74). 같은 백업에는 main의 `session.compaction` 이벤트가 64개 있습니다(시도와 실패 포함).
  5. 10-13 14:08~16:13에 main은 턴이 없었고 사용자 메시지도 없었습니다. 상태 화면에는 실행 중 카드가 없었습니다(사용자 관찰). 그래도 교체되지 않았습니다.
- **원인(확인됨, 코드는 운영 `origin/main` = `v0.7.0-beta.12` 기준):**
  1. 10-01 반영 뒤 자동 교체 조건은 세션 나이(6시간) 하나입니다. 커밋 `54214ac`(10-01 01:57)이 크기 기준(`ZGW_SESSION_MAX_BYTES`, 기본 8MB)과 컨텍스트 초과 교체를 지웠습니다. 커밋 `33b5da8`이 나이 교체를 "입증된 유휴" 조건으로 다시 넣었습니다(`src/hub.ts:55` `RotationReason = "manual" | "age"`). 그래서 파일이 커져도 교체 조건이 생기지 않습니다.
  2. `sweepSessions`(`src/hub.ts:1112-1121`)는 5분마다 돈다(`ZGW_SESSION_SWEEP_MS`, `src/main.ts`의 `setInterval`). 이 함수는 `rotationEligible`(`src/hub.ts:1123-1135`)이 참일 때만 교체합니다. `rotationEligible`은 나이 6시간·조용한 시간 20분보다 먼저 `rotationBlocked`(`src/hub.ts:1096-1110`)를 봅니다. 그것이 참이면 거짓을 돌려줍니다.
  3. `rotationBlocked`는 main이 가진 끝나지 않은 작업이 하나라도 있으면 참입니다(`src/hub.ts:1099`). 작업은 `workSummary`(`src/hub.ts:702-709`)가 쒉니다. 이 함수는 `completed`·`failed`·`cancelled`만 빼므로 `unknown`(이유 `runtime_not_running`, `interrupt_unconfirmed` 등)도 바쁜 작업으로 쒉니다.
  4. `unknown`은 스스로 끝나지 않습니다. 취소(interrupt)를 보내면 게이트웨이는 작업을 `unknown`/`interrupt_unconfirmed`로 기록합니다(`src/work.ts:404`). 관찰로 바뀜 수 있는 상태는 `running`과 `unknown`뿐입니다(`src/store.ts`의 `observeWork`). 작업 보고나 main의 닫기 명령만 작업을 끝냅니다. 보고도 최신 명령 번호일 때만 끝냅니다([버그 75](#75-작업이-이전-명령-번호로-보낸-취소완료-보고는-작업을-끝내지-않는데-게이트웨이는-이를-알리지-않음)). 작업 세션이 죽었거나 취소를 보고하지 않으면 작업은 계속 바쁜 상태로 남고, main 교체도 계속 막힙니다.
  5. 받은편지함 결정도 교체를 막습니다. `rotationBlocked`는 main이 주인인 미해결 결정이 있으면 참입니다. 미해결은 `status IN ('pending','submitted','needs_review')`입니다(`src/store.ts:367`). `delivered`와 `closed`는 세지 않습니다. `binding_state`는 보지 않습니다. 그래서 바인딩이 `expired`여도 상태가 `pending`이면 막습니다.
- **상태 화면과 교체 판단의 불일치(확인됨):** 사용자가 보는 "유휴"와 게이트웨이가 보는 "바쁨"은 서로 다른 규칙을 씁니다.
  1. 상태 화면(`/api/work-status`, `src/work-status.ts`)은 작업 감시자의 판정을 보입니다. 취소 명령이 받아들여지고 실행이 멈추면, 감시자는 잠시 뒤 `cancelled`("취소 명령 뒤 실행이 멈췄습니다")로 판정합니다(`src/work-watch.ts:191-193`). 상태 화면은 이 작업을 끝난 작업으로 둡니다(`src/work-status.ts:66` `FINISHED`). 실행 중 카드로는 보이지 않습니다.
  2. 교체 판단(`workSummary`)은 감시자 판정이 아니라 DB의 저장 상태를 봅니다. 저장 상태는 `unknown`/`interrupt_unconfirmed` 그대로입니다.
  3. 사례: 작업 8caf68c4는 10-13 16:18 조회에서도 상태 화면에 `cancelled`로 보입니다. 같은 작업이 14:08 작업 알림의 `workSummary`에는 `unknown`/`interrupt_unconfirmed`로 들어 있습니다.
  4. 같은 종류의 틈(코드로 확인됨, 실제 사례는 미확인): 감시자가 `broken`으로 판정한 작업은 사용자가 카드를 지울 수 있습니다(`src/work-status.ts:68` `DISMISSIBLE`, `:238` `dismiss`). 지우기는 슬롯만 비우고 작업 상태는 바꾸지 않습니다. 그래서 화면에서 사라진 작업도 교체를 계속 막습니다.
  5. 받은편지함 결정은 상태 화면에 보이지 않습니다. 사용자는 상태 화면만 보고는 교체를 막는 결정을 알 수 없습니다.
  6. 게이트웨이는 교체를 건너뛸 때 아무것도 기록하지 않습니다. `sweepSessions`는 교체가 실패할 때만 `session rotation failed` 로그를 남깁니다.
- **10-13 14:08~16:13 구간(사용자가 완전 유휴로 본 구간):** 교체를 막은 조건은 작업 8caf68c4 하나입니다.

  | `rotationBlocked` 조건 | 그 구간의 값 | 판정 |
  | --- | --- | --- |
  | 나이 6시간·조용한 시간 20분(`rotationEligible`) | 세션 나이 12일. main 마지막 응답 14:08:34, 다음 사용자 메시지 16:12:47. 그 사이 세션 파일에 사용자·어시스턴트 항목이 없음 | 충족(14:28부터). 확인됨 |
  | main 턴 실행·열기·입력 수신·깨우기·끝나지 않은 턴 | 위와 같이 턴 없음. 마지막 턴은 응답으로 끝남 | 막지 않음. 추정(턴 내부 상태는 로그가 없음) |
  | 끝나지 않은 작업(`workSummary`) | 14:08:27 작업 알림의 목록이 `[8caf68c4 unknown interrupt_unconfirmed]` 하나. 12:02 main 취소 뒤 그대로. 이 상태를 끝내는 관찰 경로는 없음. main이 16:15에 `zgw_work_list`로 아직 `interrupt_unconfirmed`인 것을 봄 | **막음. 확인됨** |
  | 미보고 작업 업데이트 | 14:08:27 알림의 업데이트(작업 fed1d1af 완료)는 main이 14:08에 게시함(상태 화면 `reported` 값 있음). 그 뒤 새 작업 알림이 없음. 미보고 업데이트가 있었다면 `notifyWorkUpdates`가 main을 깨웠을 것임 | 막지 않음. 추정(강함) |
  | 열린 대화상자·네이티브 질문 | main의 질문 3개(13:42, 13:43, 14:01)는 모두 14:04:33 전에 답함(세션 파일 `ask-user:settlement answered`) | 막지 않음. 확인됨 |
  | main 주인의 미해결 결정 | "상태창 증상" 결정 619bcce8은 10:22:11에 `closed`(사용자가 닫음, main 조회). 16:18 `GET /api/decisions` 미해결 0건 | 막지 않음. 확인됨 |
  | 교체 검사 실행 여부 | OMO는 07:20:51부터 `ready`이고 그 뒤 끊김이 없음(컨테이너 로그 `zgw.native_lifecycle`). maintenance 잠금 로그가 없음. 현재 컨테이너(10-13 01:01 시작) 로그에 `session rotation failed`가 0줄 | 검사는 5분마다 돌고 차단으로 건너뛴 것으로 봄. 추정(강함). 건너뛸 때 로그가 없어 직접 증거는 없음 |

- **날짜별 차단 조건(10-01~10-13):** 끝나지 않은 작업은 세션 파일의 작업 알림(`zgw.work_update`) 1,451건에 담긴 `workSummary`와 백업 사본의 `work_items`로 셈습니다. 결정은 백업 사본 `decisions`의 생성·변경 시각으로 셈습니다(변경 시각을 해결 시각으로 봄, 추정). 미보고 업데이트와 턴 상태는 잠깐 생기는 조건이고 기록이 없어 날짜별로 세지 않았습니다.

  | 날짜(KST) | 교체를 막은 조건 | 끝나지 않은 작업(오래 남은 것 / 그 밖의 것) | 60분 넘게 열린 결정(그날 생성) |
  | --- | --- | --- | --- |
  | 10-01 11:38~17:38 | 없음. 세션 나이가 6시간 미만 | — | — |
  | 10-01 17:38~10-02 01:45 | 미해결 결정 6개. e5df52b6·ba626064(09-29 생성), c451290d·fb7a9826·e2bcf071·dafdc349(10-01 생성). 6개는 10-02 01:45에 함께 닫힘. 이 시간 대부분은 사용자 대화도 이어짐 | 0 / 0(01:37부터 실행) | 4 |
  | 10-02 | 02:52~09:50은 미해결 결정 4f718a85(02:01~09:50)·eda4ee70(02:10~07:59). 나머지는 끝나지 않은 작업. 11:00부터 320ae4df가 끝나지 않은 채 남기 시작 | 1 / 11 | 2 |
  | 10-03 | 끝나지 않은 작업. 320ae4df·0679f605·9f1a5700이 `unknown`/`runtime_not_running`으로 남음 | 3 / 7 | 2 |
  | 10-04 | 끝나지 않은 작업. 11:49~12:00부터 d6540a89·b99a1652·f2108d5c가 `unknown`/`interrupt_unconfirmed`로 남음 | 6 / 25 | 9 |
  | 10-05 | 끝나지 않은 작업 | 6 / 13 | 3 |
  | 10-06 | 끝나지 않은 작업 | 6 / 12 | 1 |
  | 10-07 | 끝나지 않은 작업 | 6 / 16 | 0 |
  | 10-08 | 끝나지 않은 작업 | 6 / 11 | 0 |
  | 10-09 | 끝나지 않은 작업 | 6 / 11 | 0 |
  | 10-10 | 끝나지 않은 작업 | 6 / 4 | 1 |
  | 10-11 | 끝나지 않은 작업 | 6 / 5 | 1 |
  | 10-12 | 끝나지 않은 작업. 14:53부터 8caf68c4 | 6 / 10 | 3 |
  | 10-13 00:00~10:21 | 끝나지 않은 작업. main이 10:17~10:21에 오래 남은 6개를 닫음 | 6 / 여러 개 | 0 |
  | 10-13 10:21~14:08 | 끝나지 않은 작업(위임 작업이 이어짐). 12:02부터 8caf68c4가 `interrupt_unconfirmed` | 1 / 18 | 0 |
  | 10-13 14:08~16:13 | 8caf68c4 하나(위 표) | 1 / 0 | 0 |
  | 10-13 16:13~ | 8caf68c4, 다시 열린 작업 80a18f82(명령 7), 이 조사 작업 6931d082. 16:38 main의 협조 취소(명령 48) 뒤에도 8caf68c4는 `unknown`/`runtime_not_running`으로 남음(버그 75) | 1 / 2 | 0 |

  - 10-03 뒤로는 작업 알림의 목록이 한 번도 비지 않았습니다(10-02에만 빈 목록 4번).
  - 오래 남은 6개는 백업 사본(10-13 01:01)에서도 `unknown`입니다. 마지막 변경 시각은 10-04 02:49~03:00Z와 10-03 17:13~17:49Z입니다. 그래서 10-04 낙부터 10-13 10:21까지는 이 6개만으로도 모든 교체 검사가 막혔습니다(확인됨).
  - d6540a89·b99a1652·f2108d5c는 8caf68c4와 같은 `interrupt_unconfirmed`입니다. 이 상태가 9일 동안 스스로 풀리지 않았습니다.
- **영향:**
  1. main 세션 하나가 12일 동안 이어졌습니다. 인계 메모(handoff)를 쓰는 새 세션이 한 번도 생기지 않았습니다.
  2. 압축이 반복됐습니다. 압축할 때마다 오래된 대화의 세부 내용이 요약으로 바뀝니다.
  3. 압축이 실패하면 컨텍스트 초과로 main이 멈출 위험이 있습니다. 컨텍스트 초과 교체도 10-01에 지웠습니다(버그 10·11 참고).
  4. 세션 파일을 다시 열 때 읽을 양이 커집니다(아래 측정값).
- **요구 사항 (사용자, 2026-10-13):** "세션 파일 크기가 몇 부터 교체를 권장하냐? 권장 교체 기준을 만들어서 해당 기준을 충족할 때는 진행중인 작업을 중단해서라도 교체해서 세션 히스토리 관리가 원활하게끔 구성해야겠음. 세션 파일 1개가 너무 커지는건 문제다."
  1. 크기 기준 강제 교체를 둡니다. 기준을 넘으면 작업이나 질문이 열려 있어도 main 세션을 교체합니다.
  2. **기준값: 측정 뒤 결정.** 사용자 답 "기존 파일 사이즈별 실제 토큰 사용 효율을 측정해서 기준을 정하면 좋겠음." 측정은 별도 읽기 전용 작업 822ae448이 했습니다(세션 파일 크기별 턴당 토큰 사용). 측정 뒤 사용자가 아래 4번 기준을 확정했습니다("두 기준 모두 확정").
  3. 측정 결과(작업 822ae448, `.omo/evidence/session-token-efficiency-20261013/report.md`, main 체크아웃):
     - (확인됨) 모델 토큰 비용은 파일 크기가 아니라 압축 상태를 따릅니다. 컨텍스트 토큰은 마지막 압축 뒤 쌓인 바이트와 함께 늘고(R² 0.36~0.43), 파일 크기와는 약하게만 연관됩니다(R² 0.04~0.18).
     - (확인됨) 캐시 적중률은 모든 파일 크기 구간에서 96~98%입니다.
     - (확인됨) 파일 크기는 메모리(약 5배, Bun에서 93.9MB 파일이 RSS 483MB), 파싱 시간(136ms), 디스크를 키웁니다. 비용 곡선에 꺾이는 지점은 없습니다.
     - (확인됨) Claude 세션은 컨텍스트 780k~1.38M 토큰에서야 압축합니다. gpt 세션은 450k~600k에서 압축합니다.
  4. **기준(사용자 확정 2026-10-13, 측정 기반):**
     - 압축 시작: 컨텍스트가 약 400k 토큰에 닿으면 압축합니다. 이것은 OMO/senpi 압축 설정이고 Claude와 GPT 세션에 같이 적용합니다. 세션 교체와 별개입니다.
     - 세션 교체(새 main 세션 파일): 파일이 50MB에 닿거나 연속 update 압축이 10회가 되면, 먼저 오는 쪽에서 교체합니다. 이 기준을 넘으면 작업이나 질문이 열려 있어도 다음 main 턴 사이의 안전 지점에서 교체하고, 아래 "설계 메모"의 소유 인계를 합니다. 50MB는 측정값이 아니라 메모리(약 260MB)를 본 운영 판단입니다.
     - 제외: 이전 main 예시의 20MB soft 기준과 48시간 기준은 쓰지 않습니다. 측정 보고서(6.2절)는 이 두 기준의 근거를 찾지 못했습니다.
     - 구현은 아직 허가되지 않았습니다. 사용자가 따로 지시합니다.
  5. 참고 자료(확인됨): 6시간 교체 때(09-26~10-01) main 세션 파일 크기입니다. 당시 크기 기준은 8MB였고, 유휴일 때만 검사해서 8MB를 넘은 파일도 있습니다.

     | 파일 | MB | 파일 | MB |
     | --- | --- | --- | --- |
     | `zgw-main.jsonl`(09-27 00:19까지) | 18.0 | `zgw-main-20260928T100031Z` | 7.3 |
     | `zgw-main-20260926T154816Z` | 0.5 | `zgw-main-20260928T203252Z` | 1.2 |
     | `zgw-main-20260926T214827Z` | 0.1 | `zgw-main-20260929T023355Z` | 0.2 |
     | `zgw-main-20260927T061828Z` | 3.1 | `zgw-main-20260929T083356Z` | 8.5 |
     | `zgw-main-20260927T121913Z` | 5.4 | `zgw-main-20260929T164356Z` | 8.4 |
     | `zgw-main-20260927T181939Z` | 0.4 | `zgw-main-20260930T062509Z` | 12.2 |
     | `zgw-main-20260928T035530Z` | 0.7 | `zgw-main-20260930T115358Z` | 21.8 |

  6. 현재 파일의 날짜별 증가량(확인됨, 항목 시각 기준 바이트 합). 단위는 MB이고 괄호는 누적입니다. 10-01 22.6(22.6), 10-02 7.1(29.6), 10-03 23.6(53.2), 10-04 10.6(63.8), 10-05 4.6(68.5), 10-06 4.1(72.6), 10-07 2.9(75.5), 10-08 4.4(79.9), 10-09 3.9(83.8), 10-10 2.2(86.0), 10-11 0.8(86.7), 10-12 2.5(89.2), 10-13 4.6(93.8). 하루 평균은 약 7.2MB이고, 10-05 뒤로는 약 3MB입니다.
  7. 재시작 때 다시 열기(확인됨, 10-13 07:20 브리지 재시작, 약 89MB 파일): 브리지 종료 07:20:45.25 → OMO `ready` 07:20:51.40 → 첫 `open_session` 요청 07:20:54.36, 응답 07:20:55.52(1.16초) → main 기록 읽기. 첫 `open_session`이 main 세션인지는 경로가 해시라 확인하지 못했습니다(추정). 같은 시작에서 RPC 호스트가 "event loop blocked 591ms (heap=+219MB)"를 남겼습니다(`logs/bridge.log`). 이 멈춤과 파일 크기의 관계는 미확인입니다.
- **수정 제안(2와 5는 수정 완료·배포 대기, 나머지는 결정하지 않음):**
  1. 끝나지 않은 작업의 차단 범위: 살아 있는 작업 세션 없이 N시간 넘게 `unknown`인 작업은 교체 판단에서 빼거나, [개선 66](#66-게이트웨이-리소스-정리gc) GC가 닫거나 표시합니다.
  2. 판정 하나로 통일: 감시자가 `cancel_stopped`로 판정한 작업은 저장 상태도 `cancelled`로 바꾸거나, 교체 판단이 감시자 판정을 씁니다. 그러면 상태 화면의 유휴와 교체 판단이 같아집니다. `broken` 카드 지우기도 같은 규칙을 따릅니다.
     - **수정 완료(커밋 `28dfe37`, 작업 b7aaf91d, 배포 대기):** 감시자가 `cancel_stopped`로 판정하면 게이트웨이가 저장 상태를 `cancelled`(`status_reason` `cancel_stopped`)로 바꿉니다(`src/work-watch.ts` `evaluate`, `src/store.ts` `closeStoppedCancel`). 조건은 세 가지입니다. 작업이 끝나지 않았습니다. 최신 명령이 받아들여진 취소입니다. 감시자가 실행 멈춤을 직접 봤습니다. 바꿀 때 관찰 기록 하나를 남깁니다. 이 기록은 main을 깨우지 않습니다. 작업이 뒤에 취소 명령 번호로 보고하면 그 보고가 최종 상태를 정합니다. 그래서 `workSummary`, `zgw_work_list`, 교체 판단, 상태 화면이 같은 상태를 봅니다. 이미 `unknown`으로 남은 예전 작업은 감시자가 다음 판정에서 `cancel_stopped`에 닿을 때만 바뀝니다. 운영 DB의 작업 기록은 이 수정이 직접 고치거나 지우지 않습니다.
     - **`broken` 카드 지우기는 바꾸지 않음:** `broken`은 실행이 아직 살아 있을 수 있는 판정입니다(예: `isStreaming=true`인 채 활동 없음, 모델 오류 뒤 세션 유지). 그래서 지우기로 작업을 끝내면 살아 있는 작업을 닫을 수 있습니다. 지우기는 지금처럼 슬롯만 비웁니다. 이 작업은 제안 1([개선 66](#66-게이트웨이-리소스-정리gc) GC 정책)과 함께 정합니다.
  3. 결정: 결정의 주인은 세션이 아니라 conv `main`입니다. 인계가 열린 결정을 넘기면 결정이 교체를 막을 필요가 없을 수 있습니다. 최소한 바인딩이 `expired`인 `pending` 결정은 오래 막지 않게 합니다.
  4. 크기 기준 강제 교체(위 요구 사항). 기준값은 사용자가 확정했습니다(위 "요구 사항" 4번). 압축 시작 400k 설정도 같이 바꿉니다.
  5. 차단 이유 표시: 교체를 막는 조건(끝나지 않은 작업, 미보고 업데이트, 열린 결정, 끝나지 않은 턴)을 `./doctor.sh`·`/api/health`·상태 화면 중 한 곳에 보입니다. 차단이 N시간 이어지면 로그를 한 줄 남깁니다. [개선 66](#66-게이트웨이-리소스-정리gc) 2번, [개선 14](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)(작업 감시자)과 이어집니다.
     - **수정 완료(커밋 `28dfe37`, 작업 b7aaf91d, 배포 대기):** `/api/health`에 `rotation` 필드를 더했습니다(`src/main.ts`, `src/hub.ts` `rotationStatus`). 교체할 수 있는 대화(세션 파일 경로가 있는 대화)마다 `blocked`, `blockedSince`, `blockers`를 보입니다. `blockers` 항목의 `kind`는 `session_close_unknown`, `main_turn`(`running`·`opening`·`admitting`·`waking`·`unfinished_turn`), `work`(작업 ID·상태·이유), `work_update`(업데이트 ID·작업 ID·종류), `dialog`, `question`, `decision`(결정 ID·상태)입니다. 교체 판단(`rotationBlocked`)도 같은 목록을 씁니다. 예: `"rotation":{"main":{"blocked":true,"blockedSince":"2026-10-13T05:08:00.000Z","blockers":[{"kind":"work","id":"8caf68c4-…","state":"unknown","reason":"interrupt_unconfirmed"}]}}`. 5분 교체 검사가 같은 대화의 차단을 6시간(`ROTATION_HELD_LOG_MS`) 동안 계속 보면, 게이트웨이 로그에 한 줄을 남깁니다. 예: `session rotation held 6h (main): work:8caf68c4-…:unknown:interrupt_unconfirmed`. 차단이 풀리면 기록을 지웁니다. 다음 차단은 다시 6시간을 셉니다. `blockedSince`는 이 게이트웨이 실행에서 처음 본 시각입니다. 게이트웨이를 다시 시작하면 다시 셉니다. `./doctor.sh`는 바꾸지 않았습니다.
- **설계 메모(제안):** 강제 교체도 작업 자체를 멈출 필요는 없습니다.
  1. 작업은 자기 세션에서 돕니다. 작업·결정·업데이트의 주인은 conv `main`이고, 교체는 conv가 아니라 세션 파일만 바꿉니다. 그래서 답과 보고는 교체 뒤에도 conv `main`으로 갑니다.
  2. 새 main 세션은 인계로 살아 있는 작업 목록, 열린 결정, 미보고 업데이트를 받습니다. 작업 목록은 이미 인계에 들어갑니다(`src/hub.ts` `ZGW_WORK_STATE`). 열린 결정과 미보고 업데이트는 더해야 합니다.
  3. 안전 지점이 필요한 것은 진행 중인 main 턴 하나입니다. 강제 교체는 main 턴이 끝난 뒤, 다음 입력 전에 합니다.
  4. 2026-09-30 조사가 찾은 위험과 인계가 다뤄야 할 일(커밋 `904dd90`·`54214ac`·`33b5da8`, `.omo/evidence/session-continuity/`):
     - 열린 승인·질문이 세션을 닫을 때 취소됩니다. 인계는 열린 결정을 SQLite 결정으로 남기고, 새 세션에서 다시 묻거나 답을 후속 명령(`follow_up_command`)으로 전달해야 합니다. 네이티브 필수 질문은 버그 32·69의 재개 방식과 같이 중단 기록을 남겨야 합니다.
     - 닫는 중에 들어온 입력이 엇갈립니다. 교체 중에는 입력을 받지 않고(지금도 `rt.rotating`이면 입력 수신은 `session_rotating`으로 거절됨), 대기한 사용자 입력은 새 세션에 한 번만 전달해야 합니다. 닫기 결과가 불확실하면 지금처럼 `session.close.unknown`으로 멈춥니다.
- **관련 항목:** [개선 66](#66-게이트웨이-리소스-정리gc)(GC, 끝나지 않은 작업 정리와 바쁨 판정 표시), [개선 14](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)(작업 감시자), [10번](#10-openai-원격-압축-뒤-claude로-바꾸면-맥락을-잃음)·[11번](#11-opus-main-압축-대책의-운영-검증-미완)(압축), [버그 32](#32-필수-질문-대기-중-omo가-두-번-재시작되면-질문을-다시-만들지-않음)·[69](#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐)(질문 재개).
- **담당:** 제안 2·5는 작업 b7aaf91d, 나머지는 미배정. **예정 버전:** 미정. **상태:** 제안 2·5 수정 완료·배포 대기(커밋 `28dfe37`). 제안 1·3·4는 미착수(사용자 결정 대기). 원인 조사는 작업 6931d082가 완료했습니다.
- **근거:** `src/hub.ts:55,702-709,1096-1135`, `src/store.ts:367`, `src/work.ts:404`, `src/work-watch.ts:191-193`, `src/work-status.ts:66,68,238`(모두 `origin/main` 214e50c). 커밋 `54214ac`, `33b5da8`. main 세션 파일의 `zgw.work_update` 1,451건(읽기 전용). 백업 사본 `predeploy-20261013-010105.sqlite`를 임시 폴더에 복사해 조회(`conversations`, `events`, `work_items`, `decisions`, `work_updates`). 컨테이너 로그(10-13 01:01 이후), `logs/bridge.log`, `logs/bridge-restart.log`. 16:18 `GET /api/work-status`·`GET /api/decisions`.

### 73. 운영 OMO보다 새 OMO가 공유 thread gateway 스키마를 올리면 운영 OMO가 세션을 등록하지 못함

- **발견:** 2026-10-13 버그 72 조사 중 `logs/bridge.log`에서 찾음(작업 6931d082).
- **용어:** thread gateway는 OMO가 에이전트 폴더(`~/.omo/agent`)에 두는 세션 등록·메일함·완료 알림 저장소입니다.
- **증상(확인됨):**
  1. 10-12 09:49 무렵부터 10-13 07:20 브리지 재시작까지 운영 OMO(`5.1.19-zgw`)가 경고를 404줄 남겼습니다(`logs/bridge.log` 3187~3593행). 내용은 "Gateway schema 7 is newer than this binary's supported version 6"입니다.
  2. 경고 종류: control endpoint teardown failed, legacy thread mailbox not imported, pending completion arms not read, "the session incarnation for <id> could not be recorded, so the session is not registered". 등록하지 못한 세션에는 main 세션(01a0f554)도 있습니다.
  3. 07:20에 `omo/current`를 `5.1.30-zgw`로 바꾼 뒤에는 이 경고가 없습니다(`bridge.log` 마지막 기록 10:40까지).
- **원인:**
  1. (확인됨) 브리지가 띄우는 운영 OMO는 에이전트 폴더 `~/.omo/agent`를 씁니다(`bridge.log` "agent dir /Users/janos/.omo/agent"). 이 맥의 전역 OMO(`~/.bun/install/global/node_modules/omo-ai`)는 지금 `5.1.32`이고 운영(`5.1.30-zgw`)보다 새 버전입니다. 그 `package.json`은 10-13 16:21에 바뀌었습니다.
  2. (추정) 운영보다 새 OMO가 같은 폴더의 thread gateway 스키마를 7로 올렸고, 스키마 6까지만 아는 `5.1.19-zgw`가 세션을 등록하지 못했습니다. 10-12 09:49에 어느 프로세스가 올렸는지는 미확인입니다.
- **영향(추정):** 그 기간 운영 OMO 세션은 thread gateway에 등록되지 않았습니다. thread gateway 기능(메일함, 완료 알림)이 운영 세션에서 동작하지 않았을 수 있습니다. 사용자에게 보인 증상은 미확인입니다. 전역 OMO가 운영보다 새 버전이므로, 새 버전이 스키마를 다시 올리면 재발할 수 있습니다.
- **제안(결정하지 않음):** `./doctor.sh`나 OMO 검증(`check-omo.sh`)에서 thread gateway 스키마와 운영 OMO의 지원 버전을 비교합니다. 또는 운영 OMO 전용 에이전트 폴더를 씁니다. 브리지 로그의 이 경고를 doctor 경고로 올리는 것도 선택지입니다.
- **스키마 버전의 위치(확인됨, OMO 설치본을 읽어 확인):**
  1. 저장소는 `<에이전트 폴더>/gateway/gateway.sqlite`(WAL)입니다. 스키마 버전은 이 파일의 SQLite `PRAGMA user_version`입니다. OMO는 마이그레이션을 하나 적용할 때마다 `PRAGMA user_version = n+1`을 씁니다.
  2. OMO가 아는 최대 버전은 `omo-ai/plugin/extensions/gateway-store-worker.mjs`의 마이그레이션 배열 길이입니다. 파일은 한 줄로 묶여 있습니다(2행). 5.1.30에서는 `function je(e){let t=Number(..."SELECT user_version FROM pragma_user_version()"...);if(t>Le.length)throw new Ne(t,Le.length);return t}`이고, 오류 문구는 `class Ne ... super(\`${i} schema ${e} is newer than this binary's supported version ${t}.\`)`(`code="gateway_schema_too_new"`)입니다. 5.1.19에서는 배열 이름이 `ke`입니다.
  3. 설치본에서 읽은 값: `5.1.19-zgw` 6, `5.1.30-zgw` 7, 전역 `~/.bun/install/global`(5.1.32) 7, `5.1.10-zgw`는 파일 없음(thread gateway 없음). 2026-10-14 `~/.omo/agent` 저장소는 7입니다. 따라서 지금은 운영과 저장소가 같습니다.
- **감지 구현(작업 272e885b, 2026-10-14, 브랜치 `fix/bug73-schema-detect-272e885b`, 커밋 `e267841`, `27b487e`):** main이 제안 중 감지·경고만 골랐습니다.
  1. `host/omo-check/thread-gateway-schema.ts`가 두 값을 읽습니다. 저장소는 운영 OMO가 쓰는 중이므로 원본을 SQLite로 열지 않습니다. `gateway.sqlite`와 `-wal`을 임시 폴더에 바이트로 복사하고 복사본만 엽니다. 원본에는 잠금·체크포인트·`-shm` 쓰기가 생기지 않습니다. 임시 폴더는 항상 지웁니다. 지원 버전은 위 2의 비교문에서 배열 이름을 찾고 그 배열의 요소 수를 셉니다. 모양이 다르면 `읽지 못함(이유)`로 보입니다.
  2. `./doctor.sh`에 "thread gateway 스키마 (버그 73)" 절이 생겼습니다. 저장소 스키마, 운영 OMO(`omo/current`) 지원 최대, 비교 결과를 보여 줍니다. 저장소가 더 새면 `[경고]`입니다. 마지막 브리지 시작(`omo bridge: using ` 줄) 뒤 `logs/bridge.log`에 "is newer than this binary's supported version" 줄이 있어도 `[경고]`입니다. 경고는 이상 판정과 `--fix`에 넣지 않습니다(다시 띄워도 고쳐지지 않음). 종료 코드는 그대로입니다. 에이전트 폴더는 브리지와 같은 규칙(`ZGW_OMO_AGENT_DIR`, 없으면 `~/.omo/agent`)으로 정합니다.
  3. `./check-omo.sh`는 후보를 설치·패치한 뒤 한 줄로 저장소·후보·운영 지원 버전을 남기고, 저장소가 후보나 운영보다 새면 `경고:`, 후보가 운영보다 높은 스키마를 알면 `주의:` 줄을 남깁니다. check JSON에 `threadGatewaySchema`가 들어갑니다. 통과·실패 판정은 바꾸지 않습니다.
  4. 재현: 10-13 07:20 재시작 전의 `bridge.log` 사본(1~3593행)에서 경고 404줄을 셉니다. 운영을 `5.1.19-zgw`로 두면 `[경고] ... 저장소 스키마 7 > 운영 OMO 5.1.19-zgw 지원 6`입니다.
  5. 배포: 호스트 스크립트만 바뀝니다. dev→main 머지 뒤 main 체크아웃 `git pull --ff-only`로 적용됩니다. `./deploy.sh`와 브리지 재시작은 필요하지 않습니다.
- **남은 제안(미착수, 결정하지 않음):** (1) 운영 OMO 전용 에이전트 폴더(브리지 `ZGW_OMO_AGENT_DIR`; 인증·세션·메모리 이전 방법이 필요). (2) 스키마 내리기(다운그레이드) 도구. (3) 전역 OMO를 운영과 같은 버전으로 맞추기. 감지는 재발을 막지 못하고 알리기만 합니다.
- **담당:** 작업 272e885b(감지). 남은 제안은 미배정. **예정 버전:** 다음 운영 배포(미배정). **상태:** 감지 수정 완료·배포 대기, 남은 제안 미착수.
- **근거:** `~/.zigmini-gateway/omo/5.1.30-zgw/node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs:2`(`je`, `Ne`, 마이그레이션 배열 `Le`), 같은 파일 5.1.19-zgw판(`ke`), `host/omo-bridge/bridge.ts:9,51`, `.omo/evidence/bug73-272e885b/`(doctor 출력, 격리 check-omo 5.1.30, 후보 OMO `test:all` unit 898·contract 97 통과, `test:mutation` 버그 73 시드 1739212156 12/12). `~/.zigmini-gateway/logs/bridge.log` 3170~3600행(경고 404줄), `logs/bridge-restart.log`(10-13 07:20 재시작), `~/.zigmini-gateway/omo/current -> 5.1.30-zgw`(10-13 07:20), `logs/omo-check.log`(10-13 01:03 이전 운영 `5.1.19-zgw`), `~/.bun/install/global/node_modules/omo-ai/package.json` `5.1.32`.

### 74. 같은 압축 기록이 100ms 안에 세션 파일에 2~3번 쓰임

- **발견:** 2026-10-13 측정 작업 822ae448(`.omo/evidence/session-token-efficiency-20261013/report.md` 7절). 기록은 작업 6931d082.
- **위치:** 게이트웨이가 쓰는 OMO/senpi의 세션 파일 쓰기입니다. 게이트웨이 코드가 아닙니다.
- **증상(확인됨):**
  1. `zgw-main-20261001T023850Z.jsonl`의 2026-10-02T20:55:29.087Z, .136Z, .181Z에 압축 기록이 3건 있습니다. id는 다르고 parentId가 차례로 이어집니다. `firstKeptEntryId`(35fa24f0), `tokensBefore`(455,666), 요약 내용은 같습니다.
  2. 작업 세션 `zgw-work-14ded567...`의 2026-10-06T15:36:12.358Z, .381Z에도 같은 압축 기록이 2건 있습니다.
- **원인(추정):** 압축 훅(`fromHook=true`)이 결과 하나를 여러 번 저장합니다. 코드는 확인하지 않았습니다.
- **영향:** 중복 한 건마다 파일이 약 3만 자 늘어납니다(확인됨). 압축 횟수 집계와 세션 트리 읽기가 틀릴 수 있습니다(추정). 버그 72의 압축 항목 23개에도 중복이 들어 있습니다. 모델 비용 영향은 보이지 않았습니다.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 위 두 세션 파일의 해당 시각 항목, `.omo/evidence/session-token-efficiency-20261013/compactions_dedup.csv`.

### 75. 작업이 이전 명령 번호로 보낸 취소·완료 보고는 작업을 끝내지 않는데, 게이트웨이는 이를 알리지 않음

- **발견:** 2026-10-13 main 관찰(명령 48 뒤 8caf68c4가 계속 `unknown`). 원인 확인과 기록은 작업 6931d082.
- **버그 72와의 관계:** 다른 결함입니다. 버그 72는 끝나지 않은 작업이 교체를 막는 것이고, 이 버그는 작업을 끝내려는 보고가 조용히 무시되는 것입니다. 이 버그 때문에 버그 72의 차단이 더 오래 남습니다.
- **증상(확인됨, 작업 8caf68c4 세션 파일과 main 관찰):**
  1. 16:38:43 main이 협조 취소(명령 48)를 보냈습니다. 작업 세션은 16:38:44에 한 사용자 입력에서 명령 봉투 4개를 차례로 받았습니다. 순서는 48, 44, 45, 46입니다. 44·45·46은 이전에 보냈던 명령입니다(46은 12:02의 중단 취소).
  2. 작업은 16:38:57에 `zgw_work_report`를 `command_seq: 46`, `kind: "cancelled"`로 보냈습니다. 정리 증거(프로세스 0개, 임시 root 0개)도 넣었습니다.
  3. 게이트웨이는 오류 없이 보고를 저장하고 `{update, decisions}`를 돌려줬습니다. 결과에는 "이 보고는 작업을 끝내지 않음"이라는 표시가 없습니다.
  4. 16:39:13.515에 작업은 `unknown`/`runtime_not_running`이 됐습니다. 16:39:28 main의 `zgw_work_list`에도 그렇게 보입니다. 그래서 main 세션 교체는 계속 막힙니다.
- **원인(확인됨, 코드 `origin/main` 214e50c):**
  1. `recordWorkUpdate`는 보고의 명령이 최신일 때만(`current`) 상태를 바꿉니다(`src/store.ts:1235`, `:1258`). 최신 명령은 48이고 보고는 46이라서 `current`가 거짓입니다. 보고는 저장되지만 상태는 그대로입니다. 이 경우 오류나 표시를 돌려주지 않습니다.
  2. 보고 전 16:38:44의 `agent_start`가 상태를 `running`으로 바꿨습니다(`src/work.ts:644`). 턴이 끝난 뒤 점검(`reconcile`)이 실행이 멈춘 것을 보고 `unknown`/`runtime_not_running`으로 기록했습니다(`src/work.ts:602`). 관찰은 끝난 작업만 바꾸지 않습니다(`src/store.ts:1054`). 상태가 끝나지 않았으므로 이 관찰이 적용됐습니다.
  3. 명령 봉투의 보고 규칙은 "the command_seq of the most recent ZGW_WORK_COMMAND you received"입니다(`src/work.ts:66`). 봉투가 번호 순서와 다르게 도착하면 "가장 최근에 받은 것"(46)과 "번호가 가장 큰 것"(48)이 다릅니다. 작업은 46을 골랐습니다.
- **원인(추정):** 44·45·46은 이전 턴에 steer로 보낸 봉투입니다. 세션을 다시 열 때(`pi-rules.scan reason: resume`, 16:38:43) 새 명령 뒤에 다시 들어왔을 것으로 봅니다. 재전달 경로는 확인하지 않았습니다.
- **영향:** 작업은 취소·완료를 보고했다고 믿고 멈춥니다. 게이트웨이에서는 작업이 끝나지 않은 채 남고, main 세션 교체를 막습니다(버그 72). main은 다시 닫기를 시도해야 합니다. 같은 일은 완료 보고에도 생길 수 있습니다(추정, 같은 `current` 조건).
- **제안(결정하지 않음):**
  1. 이전 명령 번호의 종료 보고는 결과에 "작업을 끝내지 않음, 최신 명령은 N"을 돌려줍니다. 또는 오류로 거절해서 작업이 최신 번호로 다시 보고하게 합니다.
  2. 보고 규칙을 "받은 명령 중 번호가 가장 큰 것"으로 바꿉니다.
  3. 취소 명령에 대한 `cancelled` 보고는 그 뒤에 새 지시가 없으면 최신으로 봅니다(예: 더 새 명령도 취소일 때).
- **수정(main 선택: 제안 1과 2, 작업 af418082, 커밋 `8923d97`, dev 머지 `c353989`):**
  1. 제안 1: 이전 명령 번호의 종료 보고(`completed`·`failed`·`cancelled`)는 지금처럼 저장만 되고 작업을 끝내지 않습니다. 이제 `zgw_work_report` 결과에 `work_not_closed: { reason: "stale_command_seq", report_command_seq, latest_command_seq }`와 짧은 영어 안내 `notice`("... the work was NOT closed. Report again with command_seq N ...")가 붙습니다. `latest_command_seq`는 그 작업 명령 중 가장 큰 번호입니다. 판정은 저장소의 `current` 규칙(`src/store.ts:1260`, dev 머지 트리 기준)과 같습니다. 더 새 명령이 감시자 상태 요청뿐이면 이전 번호도 최신으로 봅니다. 함수는 `src/work.ts:70-79` `staleTerminalReport`, 결과 연결은 `src/work.ts:245-246`입니다. 어떤 보고가 작업을 끝내는지는 바꾸지 않았습니다. 최신 번호 보고에는 두 필드가 없습니다.
  2. 제안 2: 명령 봉투의 보고 규칙을 "Report completed or failed with the highest command_seq of the ZGW_WORK_COMMAND envelopes you received."로 바꿨습니다(`src/work.ts:80`).
  3. 제안 3(취소 명령 뒤 `cancelled` 보고를 최신으로 보기)은 구현하지 않았습니다. 작업을 끝내는 규칙을 바꾸는 일이라 이번 범위(알림)에서 자연스럽게 나오지 않습니다.
  4. 브리지는 게이트웨이 응답을 그대로 도구 결과로 돌려줍니다(`host/omo-bridge/task-control.ts:230`). 그래서 배포는 `./deploy.sh`만 필요하고 브리지 재시작은 필요 없습니다. 이미 실행 중인 작업 세션은 다음 명령 봉투부터 새 규칙 문장을 받습니다.
  5. 테스트: `test/unit/stale-report.test.ts`(감시 테스트 5개, `test/unit/stale-report.guards.ts`), `test/unit/work.test.ts:717`(HTTP 보고: 이전 번호는 안내와 함께 열린 상태, 최신 번호는 안내 없이 닫힘), `:742`(봉투 규칙 문장). 뮤테이션: `test/mutation/stale-report.test.ts`.
- **담당:** 작업 af418082. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기.
- **근거:** 작업 8caf68c4 세션 파일 `zgw-work-33aea238...jsonl`(2026-10-13T07:38:43~07:39:13Z 항목, 보고 호출 `toolu_01JVUCAPVzotM5arCBeu5o6K`), main의 07:39:28Z `zgw_work_list` 결과(main 전달), `src/store.ts:1054,1235,1258`, `src/work.ts:66,602,644`.

### 78. 음성 호스트 뮤테이션 감시 테스트가 임시 파일 정리 변이를 잡지 못함

- **발견:** 2026-10-13 작업 af418082(버그 75)의 dev 머지 전 `bun run test:mutation` 실행. 버그 75 변경과는 관계없습니다. 버그 75는 `host/voice/`를 바꾸지 않았습니다.
- **증상(확인됨):** 시드 1234579131로 `test/mutation/voice-host.test.ts`(개선 71)를 돌리면 변이 12개 중 1개가 살아남고 테스트가 실패합니다. 같은 시드로 다시 돌려도 같은 결과(11/12)입니다. 살아남은 변이: `host/voice/lib.sh:47` `[ -n "$tmp" ] && rm -f "$tmp"` → `[ -z "$tmp" ] && rm -f "$tmp"`(`voice_atomic_write`의 실패 경로 정리). 다른 시드는 이 변이를 뽑지 않으면 통과합니다.
- **원인(추정):** 감시 테스트(`test/unit/voice-host.guards.ts`)에 임시 파일을 만든 뒤 쓰기나 `mv`가 실패하는 경우가 없습니다. 그래서 실패 뒤 임시 파일을 지우지 않는 변이가 살아남습니다. 동등 변이가 아닙니다. 변이된 코드는 실패 때 `.voice-setting.XXXXXX` 임시 파일을 남깁니다.
- **영향:** 운영 동작에는 영향이 없습니다(현재 코드는 올바름). 이 시드가 나오면 dev 머지 전 `bun run test:mutation`이 실패합니다. 후보 35개 중 12개를 뽑으므로 대략 3번 중 1번 정도입니다(추정).
- **제안(결정하지 않음):** 감시 테스트에 쓰기 실패 경우를 더합니다(예: 대상 경로가 폴더라서 `mv`가 실패하면 함수가 1을 돌려주고 임시 파일이 남지 않음을 확인).
- **수정(작업 2ad441d9):** 감시 테스트 `only-off-reads-as-off-and-writes-are-atomic`에 경우를 더했습니다(`test/unit/voice-host.guards.ts:208-219`). 대상 경로를 쓰기 금지(555) 폴더로 만들면 `mktemp`는 성공하고 `mv`는 실패합니다. 이때 `voice_write_setting`이 0이 아닌 값을 돌려주고 `.voice-setting.XXXXXX` 임시 파일이 남지 않는지 확인합니다. 테스트만 바뀌었습니다. `host/voice/lib.sh`는 바꾸지 않았고 운영 배포가 필요하지 않습니다. 커밋 `9a50e4b`.
- **확인:** 시드 1234579131 변이 12/12 잡힘(47행 변이는 새 검사가 잡음). 후보 35개 전체(시드 78035) 35/35 잡힘, 동등 변이 5개는 기존 제외 목록 그대로. 버그 32/69 수정 OMO 후보로 `bun run test:all` 통과(unit 868, contract 97).
- **담당:** 작업 2ad441d9. **예정 버전:** 다음 beta(운영 배포 불필요). **상태:** 수정 완료·배포 대기.
- **근거:** `.omo/evidence/bug78-2ad441d9/`(시드별 로그와 JSON, `test-all.log`), `.omo/evidence/bug75-af418082/test-mutation.log`(첫 실행), `voice-host-replay-seed1234579131.log`(재현), `.omo/evidence/mutation/2026-10-13T132036.115Z-voice-host-seed1234579131.json`, `host/voice/lib.sh:43-49`.

### 79. main이 바로 답하지 못하는 턴에서 프리코멘트를 보내지 않음: 규칙이 모델 판단에만 맡겨져 있음

- **발견:** 2026-10-14 00시 무렵(KST) 사용자 지적. 원문: "근데 말 안하니까 또 프리코멘트 안나오네? 운영 규칙에 있다고 했는데 왜 프리코멘트는 동작이 제대로 안돼는거냐? 이거 버그로 내용 추가해둬라." 코드 확인과 기록은 작업 e0969650.
- **관련:** 개선 38(프리코멘트, `zgw_precomment`)은 배포됐습니다(`CHANGELOG.md`의 `0.7.0-beta.11` 절). 이 버그는 기능이 없는 것이 아닙니다. main이 기능을 쓰지 않는 것입니다.
- **증상(확인됨, main 전달):**
  1. 사용자가 밤샘 작업을 요청했습니다. main은 도구 호출 여러 개를 수십 초 동안 실행했습니다(`~/.openclaw` 위치를 찾는 eval 1회, `zgw_work_start` 2회). main은 `zgw_precomment`를 호출하지 않았습니다. 사용자는 마지막 답까지 아무 내용도 보지 못했습니다.
  2. 같은 날 다른 여러 턴(폰 502 조사, Radar 확인 등 도구 호출이 많은 조사)에서도 같은 일이 생겼습니다.
- **원인(확인됨):**
  1. main(모델)이 도구를 호출하지 않았습니다. 프리코멘트 규칙은 main 시스템 프롬프트의 문장으로만 있습니다: "When you cannot answer the user immediately, first call zgw_precomment once with one line saying what you are doing now; skip it when you can answer right away …"(`host/omo-bridge/task-control.ts:160`, `before_agent_start` 훅 `:157-162`). 도구 설명도 같은 조건을 말합니다(`host/omo-bridge/task-control.ts:86-89`). "바로 답할 수 있는지"는 모델이 판단합니다.
  2. 브리지 도구 `zgw_precomment`(`host/omo-bridge/task-control.ts:165-181`)는 호출되면 한 줄을 게이트웨이에 보내기만 합니다. 게이트웨이는 `message.precomment` 이벤트를 저장하고 화면에 보냅니다(`src/work.ts:259-265`). 호출이 없는 턴을 찾거나 모델에게 다시 요구하는 코드는 브리지와 게이트웨이 어디에도 없습니다. `src/`, `host/`에서 `precomment`가 나오는 곳은 이 경로뿐입니다(dev `e6ce703`, `test/` 제외 검색).
  3. 게이트웨이에는 "main 턴이 N초 동안 글 없이 도구만 실행하면 한 줄을 보이는" 타이머가 없습니다. `src/`의 `setTimeout`·`setInterval`은 승인·결정·질문 유예·작업 알림 확인·작업 감시자·음성 설정 등에만 쓰입니다(`src/hub.ts:797-803`, `:904-914`, `:2052`, `src/work-watch.ts:468`, `src/main.ts:660`, `:666` 등). 턴 상태와 연결된 타이머는 없습니다.
- **이미 있는 '작업 중' 표시(확인됨):** 내용 없는 일반 표시만 있습니다. 무엇을 하는지는 보이지 않습니다.
  1. 게이트웨이는 main 턴이 시작되면 `turn.started`를 한 번 보냅니다(`src/hub.ts:836-841`). 활동 상태는 main 턴이 돌면 `busy`입니다(`src/hub.ts:373-385`).
  2. 웹은 `turn.started`에서 시스템 줄 "zigmini가 작업을 시작했습니다."를 보이고(`web/app.js:955-957`), 중단 버튼을 보이고(`web/app.js:1281-1283`, `:63-64`), 머리 아바타에 `busy` 표시를 합니다(`web/app.js:67-68`).
  3. Android는 `turn.started`에서 `running`을 켜고(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`), 활동이 `Busy`이면 바쁨 표시를 합니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:567`).
  4. 사용자는 이 표시가 있어도 프리코멘트가 없다고 지적했습니다. 일반 표시는 "메시지를 받았고 무엇을 하는 중인지"를 알려 주지 못합니다(추정: 시스템 줄이 짧은 답 턴에도 매번 나와서 눈에 띄지 않음).
- **영향:** 사용자는 main이 메시지를 받았는지, 무엇을 하는지 알 수 없습니다. 같은 불만이 여러 번 나왔습니다.
- **제약(사용자 성향):** 사용자는 반복되는 일상 알림을 싫어합니다. 대체 표시는 한 턴에 최대 한 줄이어야 하고, 바로 끝나는 짧은 답에는 나오면 안 됩니다.
- **2026-10-14 사용자 요청: 구조 전환 방향으로 재검토.** 원문: "버그 79 내용도 기능 자체의 구조를 전환하는 빙향으로 재검토하도록 내용 수정해둬". 지금 설계(개선 38: 모델이 `zgw_precomment`를 불러야 하고, 규칙은 main 프롬프트의 문장 하나) 위에 보정을 덧붙이지 않습니다. 기능 구조 자체를 바꾸는 방향으로 다시 검토합니다. 아래 "이전 제안"은 기록으로만 남깁니다.
- **2026-10-14 사용자 요구(확정): 프리코멘트는 main이 말하는 일반 메시지로 보입니다.** 원문: "지그야 프리코멘트를 시스템 알림처럼 띄우지말고 너가 그냥 말하는 메시지로 보내 ㅋㅋㅋㅋ". 뜻: 웹과 앱은 "받았음 / 작업 중" 줄을 main(지그)의 답과 같은 모양의 일반 채팅 메시지로 보입니다. 시스템 알림·안내 줄 모양으로 보이지 않습니다. 이 요구는 개선 38의 표시 방식도 바꿉니다. 개선 38은 출하되어 이 문서에 절이 없으므로, 개선 38의 변경 요구도 이 항목에 기록합니다. 아래 모든 안에 이 요구를 적용합니다.
  - **지금 시스템 안내처럼 보이는 곳(확인됨, dev `3616589`):**
    1. 웹: `message.precomment`를 "안내" 태그가 붙은 행으로 만들고 `precomment` 클래스를 붙입니다(`web/app.js:902-908`). 이 클래스는 본문을 흐리고 작게 보입니다(`web/style.css:123`, `opacity: 0.72; font-size: 0.9em`).
    2. Android: 프리코멘트 항목을 "안내" 태그가 붙은 행으로 만들고 본문을 `Zig.muted` 색, 13sp로 보입니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:865-866`). 답은 15sp 마크다운입니다(`Screens.kt:867-870`). 항목 정의는 `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:39-40`, 사건 변환은 `Chat.kt:96`입니다.
    3. 두 화면 모두 프리코멘트를 참조(왼쪽 밀기) 대상에서 뺍니다(웹은 `markReferenceable`를 부르지 않음, Android는 `reference`를 넘기지 않음). 일반 메시지로 바꿀 때 참조 대상으로 할지도 정해야 합니다.
  - **개선 38의 읽음 표시(확인됨):** 읽음 표시는 프리코멘트와 따로 동작합니다. 게이트웨이가 저장한 마지막 사용자 메시지에 모델 없이 붙습니다(웹 `web/app.js:476-487`, Android `Screens.kt:856-860`의 `readKey`). 이 요구와 충돌하지 않으므로 그대로 유효합니다.
- **재검토 방향(결정하지 않음):** "받았음 / 작업 중" 신호는 모델이 아니라 게이트웨이·브리지가 main 턴의 진행 사건으로 만듭니다. 진행 사건은 턴 시작, 첫 도구 호출, 글 없이 지난 시간입니다. 모델이 쓰는 프리코멘트는 선택적 보충 내용이 되거나 없어집니다.
  - 확인 필요: 게이트웨이가 지금 받는 턴 사건은 `turn.started`와 턴 종료뿐인지, 브리지가 도구 호출 시작 사건을 게이트웨이에 보내는지 아직 확인하지 않았습니다. A와 B는 이 사건이 없으면 브리지에 사건 전달을 추가해야 합니다.
  - 모든 안의 공통 조건(확정 요구): 어느 안이 줄을 만들든, 웹과 앱은 그 줄을 main 답과 같은 모양의 main 메시지로 보입니다. "안내" 태그, 흐린 색, 작은 글꼴, 시스템 줄을 쓰지 않습니다.
  - **안 A. 게이트웨이가 만드는 main 메시지(채팅 기록에 남음):** main 턴이 N초 동안 보이는 글 없이 돌면 게이트웨이가 한 줄을 main 메시지로 저장하고 보냅니다(예: "확인하고 있어요. 도구 2개 실행 중"). 턴당 한 줄입니다. 장점: 모델과 관계없이 항상 나옵니다. 단점: 내용이 일반적입니다(도구 이름·시간 정도). main이 말하지 않은 문장이 main의 말처럼 보입니다. 채팅 기록에 줄이 쌓입니다. 기존 시작 줄 "zigmini가 작업을 시작했습니다."(`web/app.js:955-957`)와 겹치므로 둘 중 하나를 없애야 합니다.
  - **안 B. 임시 main 메시지(답이 오면 대체):** N초 지연 뒤 웹·앱이 main 답 자리에 main 메시지 모양의 임시 줄을 보입니다(예: "확인하고 있어요 · 12초"). 답 글이 시작되면 같은 자리가 답으로 바뀝니다. 기록에는 남기지 않거나 답에 합칩니다. 바로 끝나는 답에는 나오지 않습니다. 장점: 기록과 알림이 시끄럽지 않습니다. 단점: 웹과 Android를 모두 바꿔야 하고 이전 앱에는 보이지 않습니다. "무엇을 하는지"는 도구 이름 정도만 보입니다. 아바타 `busy` 표시(`web/app.js:67-68`, Android `Screens.kt:567`)와 작업 상태 화면의 표시와 역할이 겹치지 않게 정해야 합니다. 이전 제안의 "채팅 메시지가 아닌 표시"는 확정 요구와 맞지 않아 이 형태로 바꿨습니다.
  - **안 C. 도구는 유지하고 브리지가 강제:** 한 턴의 두 번째 도구 호출 전에 `zgw_precomment`가 없으면 브리지가 그 호출을 막고 프리코멘트를 먼저 요구합니다. 화면에는 main 메시지로 보입니다. 장점: 모델이 쓴 구체적인 문장이 나옵니다. 단점: 여전히 모델에 기댑니다. 턴이 한 번 더 돌아 늦어집니다. 구조 전환이 아니라 지금 설계의 보정입니다.
  - 섞는 안: B(또는 A)를 기본 신호로 두고, 모델이 `zgw_precomment`를 부르면 그 문장으로 같은 main 메시지의 내용을 바꿉니다(별도 안내 줄을 만들지 않음).
  - 추천(사용자 결정 전 제안): B와 선택적 모델 보충을 섞는 안. 모델 판단에 기대지 않고, main이 말하는 모양을 지키고, 기록과 알림을 늘리지 않으며, 바로 끝나는 답에는 아무것도 나오지 않습니다.
- **기존 표시와의 관계:** 웹 시작 시스템 줄(`web/app.js:955-957`), 아바타 `busy` 표시, Android `running`(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`), 작업 상태 화면의 작업 표시, 개선 38의 읽음 표시와 안내(프리코멘트) 메시지를 함께 정리합니다. 개선 38의 설계(모델 도구 + 읽음 표시)도 이 항목에서 함께 재검토합니다. 개선 38은 출하되어 이 문서에 절이 없습니다. 기록은 `CHANGELOG.md`의 `0.7.0-beta.11` 절에 있습니다.
- **사용자가 정할 것:**
  1. 안 A·B·C·섞는 안 중 어느 것을 쓸지.
  2. `zgw_precomment` 도구를 유지할지, 보충 내용으로만 쓸지, 없앨지. (표시 모양은 main 메시지로 확정됨.)
  3. 표시를 띄우기 전 지연 시간 N초(예: 8초).
  4. 웹 시작 줄 "zigmini가 작업을 시작했습니다."를 유지할지.
  5. 표시에 도구 이름·지난 시간·도구 수를 보일지.
  6. 개선 38의 읽음 표시를 지금처럼 따로 둘지.
  7. main 메시지로 보이는 프리코멘트를 참조(왼쪽 밀기) 대상으로 할지.
- **이전 제안(2026-10-14 기록, 구조 전환 재검토로 대체):**
  1. 게이트웨이나 브리지가 모델과 관계없이 대체 표시를 합니다. main 턴이 N초(예: 8초) 넘게 돌았고, 도구 실행이 있었고, 보이는 글과 프리코멘트가 아직 없으면 짧은 시스템 줄 하나를 보내거나 웹·앱에 진행 표시를 띄웁니다. 턴당 한 번만 보냅니다.
  2. 브리지가 모델을 재촉합니다(두 번째 도구 호출 전에 프리코멘트 요구).
  3. 프리코멘트 없이 오래 돈 턴 수를 `/api/health`나 로그에 셉니다(측정만 함).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수(구조 전환 재검토).
- **근거:** 사용자 요청(2026-10-14 00시 무렵 KST)과 main 전달 사실(작업 e0969650 명령 1), `host/omo-bridge/task-control.ts:86-89,157-162,165-181`, `src/work.ts:259-265`, `src/hub.ts:373-385,836-841`, `web/app.js:63-68,955-957,1281-1283`, `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:107`, `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:567`(모두 dev `e6ce703`).

### 80. Android 왼쪽 밀기 참조가 여전히 버벅임

- **증상(사용자 보고만 있음, 재현하지 않음):** 2026-10-14 KST. 원문: "밀어서 참조 기능 아직도 버벅이는 이슈 있음. 패치 예정으로 등록해두고". 폰은 `0.7.0-beta.12` APK(versionCode 14)를 씁니다. 이 APK는 2026-10-13 07:26 KST에 작업 34496ece가 설치했습니다(main 알림 기준).
- **폰에 있는 변경(확인됨, git):** `git merge-base --is-ancestor <커밋> v0.7.0-beta.12`로 확인했습니다. 태그 `v0.7.0-beta.12`는 `214e50c`(2026-10-13 00:59 KST)입니다.
  - 개선 34(메시지 행이 손가락을 따라감, dev `d8326e3`, 2026-10-11): beta.12에 들어 있습니다.
  - 개선 48(인식 거리 40.8dp, dev `9b031a8`, 2026-10-10): beta.12에 들어 있습니다.
  - [버그 64](#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함) 수정(dev `6960750`, 2026-10-13 07:53): beta.12에 **들어 있지 않습니다**. dev에만 있습니다. 따라서 폰에는 버그 64 수정이 없습니다.
- **원인:** 미확인. 아래 후보는 모두 **추정**입니다. 코드 위치는 dev `3616589` 기준입니다.
  1. 버그 64가 일부 원인일 수 있습니다. 폰의 beta.12에서는 400ms보다 천천히 밀거나, 밀기 중 새 메시지·스트리밍 답으로 목록이 자동 스크롤되면 밀기가 취소되고 행이 손가락이 눌린 채 제자리로 돌아갑니다. 사용자에게는 이것이 버벅임으로 보일 수 있습니다. 다음 APK 설치 뒤 다시 확인해야 합니다.
  2. 손가락이 움직일 때마다 `MessageRow` 전체가 재구성될 수 있습니다. `dragX`는 상태 값이고, 구성 단계에서 `animateFloatAsState(dragX, ...)`의 목표로 읽힙니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:927-929`). 그래서 포인터 이벤트마다 머리 줄과 `body()` 호출이 다시 실행될 수 있습니다. 답 메시지의 본문은 `SelectionContainer`(`AutoCopy.kt:28-37`) 안의 마크다운(`Tables.kt:34`, `Images.kt:146`)입니다. 본문이 건너뛰어지지 않으면 프레임마다 마크다운을 다시 그릴 수 있습니다. 오프셋 읽기 자체는 레이아웃 단계(`Screens.kt:933`의 `offset { }`)에서 합니다.
  3. 행이 손가락보다 한 프레임 늦을 수 있습니다. 밀기 중에도 `animateFloatAsState`가 `snap()` 명세로 목표 변경마다 애니메이션을 새로 시작합니다(`Screens.kt:929`). 이벤트는 `PointerEventPass.Final`에서 읽습니다(`Screens.kt:956`, `:964`).
  4. 스트리밍 답이 오는 동안 목록이 같이 움직일 수 있습니다. 마지막 답의 글 길이가 바뀔 때마다 목록을 맨 아래로 스크롤합니다(`Screens.kt:830`, `:835-841`). 이때 항목이 다시 구성되고 행이 손가락 아래에서 움직입니다.
  5. 제스처끼리 부딪힐 수 있습니다. 손가락이 세로로 touch slop(약 8dp)보다 많이 움직이면 밀기가 취소되고 행이 180ms 동안 돌아갑니다(`ReferenceSwipe.kt:20-22`, `Screens.kt:929`). `LazyColumn` 스크롤(`Screens.kt:857`)이 이벤트를 소비해도 취소됩니다. 본문의 `SelectionContainer` 길게 누르기 선택도 같은 손가락 이벤트를 받습니다(`AutoCopy.kt:35`).
- **영향 범위:** Android 앱 채팅의 왼쪽 밀기 참조(개선 33·34·48, 버그 64). 웹과 TalkBack "참조" 동작은 영향이 없습니다(추정).
- **확인 제안(하지 않음):**
  1. 버그 64 수정이 들어간 다음 APK를 폰에 설치합니다.
  2. 사용자가 같은 동작으로 버벅임이 남는지 확인합니다.
  3. 맥의 adb로 `adb shell dumpsys gfxinfo dev.zigmini.app reset`을 실행합니다.
  4. 조용한 채팅과 스트리밍 답이 오는 채팅에서 각각 왼쪽 밀기를 여러 번 합니다.
  5. `adb shell dumpsys gfxinfo dev.zigmini.app framestats`로 프레임 시간과 느린 프레임 비율을 기록합니다.
  6. 가능하면 Robolectric·Compose 테스트로 밀기 중 `MessageRow` 본문의 재구성 횟수를 셉니다.
- **관련:** 개선 34·48(출하, `CHANGELOG.md`의 `0.7.0-beta.12` 절), [버그 64](#64-android-왼쪽-밀기-참조가-미는-도중에-풀려-자주-실패함), [개선 33](#33-android-참조-버튼-제거와-왼쪽-밀기-전용-참조).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 사용자 보고(2026-10-14 KST, 작업 58b06227), `git merge-base --is-ancestor` 결과(위), `Screens.kt:830,835-841,857,927-933,952-976`, `ReferenceSwipe.kt:20-22`, `AutoCopy.kt:28-37`(모두 dev `3616589`).

### 81. 세션 시작 직후 MCP 도구가 늦게 등록되면 OMO가 진행 중인 압축을 취소하고 다음 프롬프트를 거부할 수 있음

- **발견:** 2026-10-14 KST, 작업 b2e2fd57이 [버그 63](#63-계약-테스트-자동-임계-압축이-같은-커밋에서-간헐적으로-compaction-did-not-complete로-실패함)을 조사하다 찾았습니다. 사용자에게 알리지 않은 새 항목입니다.
- **증상(운영에서는 관찰되지 않음):** 문맥이 압축 임계를 넘은 세션에 프롬프트를 보낼 때, OMO가 프롬프트 전 압축을 시작합니다. 그 압축 중에 MCP 서버가 도구를 등록하면 압축이 취소되고 프롬프트가 `Context remains above the compaction threshold because compaction did not complete` 오류로 거부됩니다.
- **원인(메커니즘은 확인됨):** OMO 5.1.30 `senpi/dist/core/agent-session.js`의 `setActiveToolsByName`(3155-3204행)은 확장 바인딩이 끝난 뒤 활성 도구가 바뀌면 `abortCompaction()`을 부릅니다(3196-3199행). MCP 서버는 연결된 뒤 도구를 등록하므로 이 경로를 탑니다(`mcp/expose/tier-b.js`, `mcp/active-set.js`). 취소된 프롬프트 전 압축에는 대신 맡은 쪽이 없으므로 `_enforceCompactionBeforeProvider`가 프롬프트를 거부합니다(6358-6418행). 운영 OMO도 OMO 플러그인의 원격 MCP `grep_app`·`context7`과 로컬 `ast_grep`을 띄웁니다. 버그 63의 결정적 재현(MCP 등록 700ms 지연 + 요약 1.5초 지연)에서 이 순서로 프롬프트가 거부되었습니다.
- **영향 범위(추정):** 브리지·OMO 재시작 뒤 다시 연 큰 세션(main 세션 등)의 첫 프롬프트처럼, 세션이 열리고 몇 초 안에 프롬프트 전 압축이 도는 경우입니다. MCP 서버가 실행 중에 도구 목록을 바꾸는 경우에도 같은 취소가 생길 수 있습니다(확인하지 않음). 거부되면 게이트웨이는 main 채팅에 오류 줄을 보이고 입력을 다시 보내지 않습니다(`src/hub.ts:1292`, `continuityError`). 작업(work) 명령은 `rejected`로 기록됩니다(`src/work.ts:418`).
- **운영 발생 여부(2026-10-14 KST, 작업 b400e657, 확인됨): 0건.** 파일만 읽었고 운영 DB는 열지 않았습니다.
  1. 운영 OMO 로그 `~/.omo/agent/logs/session.log`·`session.log.1`(2026-09-25T14:00Z~2026-10-14, 운영 세션 파일과 sessionId가 맞음)의 `compaction_decision` 120건 중 `reason: pre_prompt`는 17건입니다. 9건은 `committed`, 8건은 `rejected`(`external-owner`, "the Claude Agent SDK owns compaction", 2026-09-25~10-03, 다른 원인)입니다. `aborted`(취소)된 프롬프트 전 압축은 0건입니다.
  2. 전체 기간의 `disposition: aborted`는 1건뿐입니다. 2026-10-04 04:42:21~22 KST의 `reason: extension` 압축입니다. 브리지 재시작(04:42:18 이전 브리지 종료, 04:42:22 새 브리지 시작, `logs/bridge-restart.log`)과 같은 순간이고, 새 브리지의 세션 재개(04:42:30~)보다 앞섭니다. 그러므로 종료로 끊긴 압축이며 도구 변경 취소가 아닙니다(추정, 근거는 시각).
  3. 브리지 재시작 8번(2026-09-28~2026-10-13 07:20) 뒤 10분 안의 압축 결정은 위 1건 외에 2건이고 모두 `committed`입니다(10-06 23:35 +501초, 10-10 10:51 +85초 main 세션 `threshold`). 2026-10-13 07:20 재시작 뒤에는 압축 결정이 없습니다.
  4. 문구 "compaction did not complete"·"above the compaction threshold"는 `logs/bridge.log`·`bridge-restart*.log`에 0건입니다. 운영 세션 파일(`omo-agent/sessions/`)의 일치 줄은 모두 도구 결과·대화·작업 보고 안의 인용입니다(버그 63 조사 등). 게이트웨이 컨테이너 로그(2026-10-13 01:01 KST 시작 뒤)에도 0건입니다.
  5. 한계: 게이트웨이 DB의 main `error` 이벤트와 작업 명령 `rejected` 기록은 직접 세지 않았습니다(운영 DB 접근 금지). OMO 로그에 프롬프트 전 압축 취소가 0건이므로 이 원인의 거부도 없었던 것으로 봅니다.
- **완화 결정(작업 b400e657):** 발생 0건이므로 코드와 운영 설정을 바꾸지 않고 기록만 합니다. 후보와 판단은 다음과 같습니다.
  - (a) 브리지·게이트웨이가 OMO 시작 뒤 MCP 등록이 끝날 때까지 첫 프롬프트를 늦추기: 원격 `grep_app`은 등록이 오지 않는 경우도 있어(버그 63 측정) 끝난 시점을 정할 수 없고, 고정 대기는 규칙 위반입니다. 하지 않음.
  - (b) 이 오류로 거부된 프롬프트를 한 번 다시 보내기: 거부가 사용자 메시지 저장 전인지(멱등인지) 확인되지 않았고, 게이트웨이는 중복 실행을 피하려고 자동 재전송을 하지 않는 정책입니다. 하지 않음.
  - (c) zgw OMO 패치(바인딩 뒤 MCP 등록이 압축을 취소하지 않게): OMO 교체가 필요하고 0건에 비해 비용이 큽니다. 업스트림 보고가 더 맞습니다.
  - (d) 운영 OMO의 원격 MCP(`grep_app`·`context7`) 끄기: 가장 싸지만 main·작업이 쓰는 문서 조회(`context7`) 기능이 없어지고 운영 설정을 바꿉니다. 0건이므로 권하지 않습니다.
  - 다시 볼 조건: OMO 로그에 `"reason":"pre_prompt"`와 `"disposition":"aborted"`가 함께 있는 `compaction_decision`이 생기거나, 채팅에 "compaction did not complete" 오류가 보이면 (d) 또는 (c)를 사용자에게 묻습니다.
- **담당:** 작업 b400e657(조사). **예정 버전:** 없음(코드 변경 없음). **상태:** 운영 0건 확인·관찰 유지. 배포·브리지 재시작·OMO 교체 불필요.
- **근거:** 5.1.30 `agent-session.js:3155-3204`, `:6290-6310`, `:6358-6418`, senpi `docs/rpc.md:1130`(바인딩 중 도구 변경만 예외), `omo-ai/plugin/extensions/omo.js`(`builtin-mcps`), `.omo/evidence/bug63-b2e2fd57/summary.md`(작업 b2e2fd57), `.omo/evidence/bug81-b400e657/summary.md`(작업 b400e657, 로컬 증거).

### 82. 재연결 직후 채팅에서 답변이 사용자 질문보다 위에 보임

- **증상(사용자 보고):** 2026-10-14 17:14 KST. 원문: "메시지 답변 순서가 왜 이러냐? 내 질문 보다 위에 어떻게 답변이 있음?" 사용자 답(작업 ceeb2ac0의 질문): 화면은 **Android 앱**, 대화는 **15:06 메모리 질문**(1만 4,808자 붙여넣기 질문)입니다. 사용자는 밖에 있어 웹은 확인하지 못했습니다.
- **게이트웨이 기록 순서(확인됨):** 운영 DB를 열지 않고 게이트웨이 WebSocket `history.get`(127.0.0.1:8700)으로 읽었습니다. 순서 번호(seq)와 저장 시각이 모두 맞는 순서입니다.
  - 15:06 턴: `message.user` 47629(06:06:59.483Z) → `turn.started` 47635(06:07:00.164Z) → `message.precomment` 47639(06:07:11.289Z) → `message.final` 47643(06:07:37.075Z, itemId `mmv7pjprw10a1`) → `turn.completed` 47645.
  - 14:51 턴: `message.user` 47612(05:51:01.596Z) → `action.request` 47621 → `message.final` 47623(05:51:11.412Z).
  - 14:35 턴: `turn.started` 47601 → `message.precomment` 47605 → `message.final` 47609.
  - main OMO 세션 파일의 순서도 맞습니다(main 전달). 그러므로 게이트웨이의 seq 할당과 저장은 원인이 아닙니다. seq는 `events` 테이블의 자동 증가 값이고(`src/store.ts:915-918`), 사용자 메시지는 OMO에 보내기 전에 저장됩니다(`src/store.ts:922-927`, `src/hub.ts:694-698`). 프리코멘트(`src/work.ts:263`)와 답(`src/store.ts:915-918` 경유)도 같은 자동 증가 값을 받습니다.
- **웹을 새로 연 화면(확인됨):** Aside 백그라운드 탭에서 `http://127.0.0.1:8700/`을 새로 열어 행 위치를 읽었습니다. 15:06 사용자 행(top 144556px, 높이 3600px) → 15:07 안내 행(148180px) → 15:07 답 행(148228px) 순서입니다. 처음부터 이력을 그리면 순서가 맞습니다.
- **원인(코드상 확인됨, 이번 사례에 맞는지는 추정):** 재연결할 때 클라이언트가 "놓친 이벤트" 이력 응답보다 먼저 도착한 실시간 이벤트를 먼저 그립니다. 그 뒤에 온 이력 응답의 이벤트를 목록 끝에 붙입니다. 실시간 이벤트와 이력 응답의 순서를 seq로 다시 맞추는 단계가 없습니다. 코드 위치는 dev `1ec6b0e` 기준입니다.
  1. 게이트웨이는 스트리밍 글(`message.delta`, `thinking.delta`)을 저장하지 않고 seq 없이 보냅니다(`src/hub.ts:1401`, `:2152`). 소켓이 열리면 바로 받습니다.
  2. Android 앱은 소켓이 다시 열리면 `history.get after=<마지막 seq>`를 보냅니다(`android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:392`). 응답이 오기 전에 seq 없는 `message.delta`가 오면 스트리밍 답 행을 목록 **끝**에 만듭니다(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:81-85`, `:117`).
  3. 이력 응답이 오면 놓친 이벤트(사용자 메시지 47629, 프리코멘트 47639 등)를 그 스트리밍 행 **뒤**에 붙입니다(`AppModel.kt:533-534`, 접기 적용 `:536-537`).
  4. `message.final`은 같은 itemId의 기존 행을 제자리에서 바꿉니다(`Chat.kt:88-93`). 그래서 답 행이 사용자 질문 위에 남습니다. 결과 순서: 답(15:07) → 사용자 질문(15:06) → 안내(15:07). 사용자가 본 증상과 같습니다.
  5. 같은 경쟁에서 seq가 있는 실시간 이벤트(예: `progress.update`, `thinking.final`)가 먼저 오면 `newest`가 올라갑니다(`AppModel.kt:457-458`). 그러면 이력 응답에서 그보다 작은 seq의 이벤트가 걸러져 사용자 메시지가 **빠질** 수 있습니다(`AppModel.kt:533`). 같은 원인의 다른 증상입니다(관찰되지 않음).
  6. 웹도 구조가 같습니다(추정, 관찰되지 않음). 재연결 때 `after`로 이력을 요청하고(`web/app.js:1073`), 실시간 이벤트는 받는 즉시 그리고 `hist.newest`를 올립니다(`web/app.js:1189`, `trackSeq`). seq 없는 delta가 행을 끝에 만들고(`web/app.js:512`), 이력 응답의 놓친 이벤트는 그 뒤에 붙습니다(`web/app.js:1113`). `message.final`은 기존 행을 채웁니다(`web/app.js:925-926`). 처음 열 때(`resume` 아님, `web/app.js:1077`)도 이력 응답 전에 delta가 오면 답 행이 이력 전체보다 위에 생길 수 있습니다.
- **이번 사례가 이 경로인지(추정):** 사용자는 밖에서 폰 앱(공개 주소 경유)으로 15:06에 긴 글을 보냈습니다. 보낸 뒤 앱이 백그라운드로 가거나 네트워크가 끊겨 사용자 메시지의 echo를 받지 못했고, 답 스트리밍 중(06:07:11~06:07:37Z 무렵) 다시 연결되었다면 위 순서가 그대로 나옵니다. 게이트웨이 로그에는 WebSocket 연결·끊김 기록이 없어 재연결 시각은 확인하지 못했습니다. 격리 게이트웨이 재현은 하지 않았습니다.
- **영향 범위:** Android 앱(확인된 사용자 화면)과 웹(같은 구조, 추정). 화면 표시만 틀립니다. 게이트웨이 기록, OMO 세션, 참조 대상 seq는 바뀌지 않습니다. 앱을 다시 시작하거나 대화를 다시 불러오면 이력 전체를 seq 순서로 다시 그리므로(`Chat.kt:56-60`) 순서가 맞게 보일 것입니다(추정, 확인 방법: 앱을 완전히 닫았다 열고 15:06 대화를 봅니다).
- **수정 제안(결정하지 않음):**
  1. 클라이언트: 재연결 뒤 이력 응답이 올 때까지 실시간 이벤트를 모아 두고, 이력을 먼저 적용한 다음 모아 둔 이벤트를 적용합니다(seq 중복은 버림). 웹과 Android 모두 바꿉니다.
  2. 클라이언트: 목록을 seq 기준으로 정렬합니다. seq 없는 스트리밍 행은 마지막 seq 행 뒤에 두고, `message.final`이 seq를 주면 그 위치로 옮깁니다.
  3. 게이트웨이: delta 봉투에 그 시점의 마지막 저장 seq를 넣어 클라이언트가 위치를 정할 수 있게 합니다(1·2와 함께 씀).
  4. 회귀 테스트: Android `ChatState`·`AppModel`과 웹에 "재연결 → delta 먼저 → after 이력 응답" 순서의 테스트를 둡니다.
- **관련:** [버그 79](#79-main이-바로-답하지-못하는-턴에서-프리코멘트를-보내지-않음-규칙이-모델-판단에만-맡겨져-있음)(프리코멘트 구조 재검토). 이 버그의 원인은 프리코멘트가 아닙니다. 다만 버그 79의 안 B(답 자리에 임시 main 메시지)를 만들 때 같은 행 위치 규칙을 써야 합니다.
- **수정(작업 e05e9ba0, 제안 2 적용):** 웹과 Android가 채팅 행을 게이트웨이 seq 순서로 둡니다. 게이트웨이 API는 바꾸지 않았습니다. 제안 3(delta 봉투에 seq 추가)은 필요하지 않습니다. seq 없는 스트리밍 행은 항상 목록 끝에 두면 되기 때문입니다.
  1. 저장된 이벤트의 행은 그 seq 위치에 들어갑니다. 놓친 이벤트 이력 응답이 늦게 와도 사용자 질문은 먼저 그려진 스트리밍 답 위에 들어갑니다.
  2. seq 없는 스트리밍 답 행은 목록 끝에 있습니다. `message.final`이 오면 그 행이 final의 seq 위치로 옮겨집니다. 행은 하나만 남습니다.
  3. seq 없는 다른 행(seq 없는 알림 등)은 그때까지 받은 가장 큰 seq 뒤에 놓입니다. final 없이 `turn.completed`가 온 스트리밍 행은 그 seq 위치에 고정됩니다.
  4. 중복 판정은 "가장 큰 seq 이하"가 아니라 "이미 받은 seq"로 바꿨습니다. 그래서 실시간 이벤트가 먼저 와서 가장 큰 seq가 올라가도 이력 응답의 더 작은 seq 이벤트(원인 5)가 빠지지 않습니다. 같은 이력이 다시 와도 행이 늘지 않습니다.
  5. 음성으로 읽는 마지막 답(웹 `tts.lastText`, Android `ChatState.lastAnswer`)은 seq가 더 큰 final로만 바뀝니다. 늦게 온 더 오래된 final은 화면에만 들어갑니다. 4에서 놓친 이벤트를 더는 버리지 않게 되었기 때문에 필요합니다. 기존 테스트 `AppModelTest.missingNamedReportLoadsHistoryBeforeVoiceAndNeverFallsBack`의 마지막 기대값을 바꿨습니다. 이전에는 놓친 보고 final(seq 41)이 버려져 다음 일반 턴이 그 전 답(seq 30)을 읽었습니다. 이제는 다시 불러온 화면과 같이 가장 최근 답(보고, seq 41)을 읽습니다.
  - 웹: 새 모듈 `web/chatorder.js`(`placeRow`, `unseenEvents`), `web/app.js`의 `out`·`ensureLiveItem`·`renderEvent`(`message.final`, `turn.completed`)·`trackSeq`·`applyHistoryPage`·`prependOlder`·`onServerEvent`.
  - Android: `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt`(`chatOrderIndex`, `ChatState.apply`·`add`), `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt`(실시간 이벤트 중복 판정과 `after` 이력 응답).
  - 프리코멘트 처리(별도 행, 답이 아님)는 바꾸지 않았습니다(버그 79는 별도).
- **담당:** 작업 e05e9ba0. **예정 버전:** 다음 beta. **상태:** 수정 완료·배포 대기(수정 커밋 `0fe1470`, 브랜치 `fix/chat-order-e05e9ba0`). 대상 테스트 통과: 웹 단위 905건, 계약 98건(버그 32·69 수정 OMO 후보), Android core 87건(건너뜀 1)·app 208건. 변이 테스트: 웹 시드 480547336(12/12)·1485249456(15/15 전체), Android 시드 1077845566(`chatOrderIndex` 10/10 전체). 기록은 `.omo/evidence/bug82/`. 반영에는 `./deploy.sh`(웹)와 APK 설치(Android)가 모두 필요합니다.
- **근거:** 사용자 보고와 답(2026-10-14 17:14 KST 이후, 작업 ceeb2ac0), 게이트웨이 `history.get` 결과(위 seq·시각), Aside 탭 행 위치(위), `src/store.ts:915-927`, `src/hub.ts:694-698,1401,2152`, `src/work.ts:263`, `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:392,457-458,533-537`, `android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:56-60,81-93,117`, `web/app.js:512,925-926,1073,1077,1113,1189`(모두 dev `1ec6b0e`).

### 83. main 턴이 끝난 직후 main 세션이 주차되면 결정 정리(decision reconciliation)가 `unknown_session`으로 실패함

- **발견:** 2026-10-14 KST, 작업 b400e657이 버그 81을 조사하다 게이트웨이 컨테이너 로그에서 찾았습니다. 사용자에게 알리지 않은 새 항목입니다.
- **증상(확인됨):** 게이트웨이 로그에 `main decision reconciliation: ... error: get_entries: unknown_session`과 바로 뒤 `error: session_history_unavailable`이 2번 있습니다(2026-10-13 13:15:38 KST, 19:25:51 KST). 두 번 모두 몇십 ms 전에 `zgw.native_lifecycle` `session_parked`(main 세션 `rpc-1`, `rpc-165`)가 있습니다.
- **원인(추정):** `agent_settled`에서 게이트웨이가 `reconcileDecisionMain(conv)`을 비동기로 부릅니다(`src/hub.ts:1502-1504`). 그 사이 OMO가 main 세션을 주차하면 `get_entries`가 `unknown_session`을 돌려주고 이력 읽기가 실패합니다(`reconcileDecisionMain` `src/hub.ts:318`, `session_history_unavailable` `src/hub.ts:1919`; 컨테이너 스택의 행 번호는 운영 main 기준이라 다릅니다). 실패하면 `.then(() => this.decisions?.settled(owner.scope))`도 건너뜁니다.
- **영향(추정):** 그 턴의 결정(decision) 정리와 `settled` 알림이 한 번 빠질 수 있습니다. 사용자에게 보인 증상은 보고되지 않았습니다. 다음 턴에서 다시 정리되는지는 확인하지 않았습니다.
- **할 수 있는 일(결정하지 않음):** 주차된 세션이면 정리를 건너뛰고 다시 열린 뒤 정리하거나, `unknown_session`일 때 세션을 다시 열어 읽기.
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** `docker compose logs gateway`(2026-10-13T04:15:38.877Z, 10:25:51.891Z), `src/hub.ts:318`, `:1502-1504`, `:1919`(dev `d3cd252`).

### 84. Android 채팅 글을 드래그해 복사하면 "복사했어요"와 "복사했습니다" 알림이 두 번 나옴

- **증상(사용자 보고):** 2026-10-14 KST. 폰 앱 `0.7.0-beta.12`(versionCode 14). 사용자가 채팅 글을 길게 눌러 드래그하면 글이 복사됩니다. 그 뒤 알림이 연달아 두 번 나옵니다. 첫 알림은 "복사했어요"입니다. 두 번째 알림은 지그미니 앱 아이콘과 함께 "복사했습니다"입니다. 원문: "야 앱에서 텍스트 드래그해서 복사하면, 복사했어요. 복사했습니다. 멘트가 이렇게 2번 나옴 버그임 2번째 복사했습니다라고 하면서 지그미니 아이콘 같이 나오는거 남겨두고 정리하는 방향으로 써둬"
- **사용자 결정(확정, 2026-10-14 KST):** 앱은 OS가 클립보드 복사 확인 알림을 보이지 않을 때만 자체 복사 안내를 보입니다. 원문: "카톡에서도 동일한거 뜨네 그럼 시스템 메시지 안뜰때만 보이개 수정해야겠다"
  1. Android 13(API 33, `Build.VERSION_CODES.TIRAMISU`) 미만: 앱이 자체 Toast를 보입니다(지금과 같음).
  2. Android 13 이상: 앱은 자체 Toast를 보이지 않습니다. OS 알림 하나만 나옵니다.
  3. 이 규칙은 Android 공식 권장 방식입니다.
  4. 자체 안내를 보이는 모든 앱 복사 경로에 같은 규칙을 적용합니다. 대상은 채팅 드래그 자동 복사(`AutoCopy.kt:19,32,45`)와 개선 76의 "ID 복사" Toast(`ui/WorkStatus.kt:609,627-628`)입니다.
- **철회한 이전 방향:** "앱 안내(두 번째 알림)만 남기고 OS 안내(첫 알림)를 없앤다"는 방향은 철회했습니다. 앱은 OS 알림을 숨길 수 없기 때문입니다(아래 "기술적 제약").
- **두 번째 알림의 출처(확인됨):** 앱의 채팅 자동 복사(개선 13) Toast입니다. 문구는 `COPIED_TOAST = "복사했습니다"`입니다(`android/app/src/main/kotlin/dev/zigmini/app/ui/AutoCopy.kt:19`). 선택이 끝나면 `AutoCopyToolbar`가 Compose의 복사 항목을 실행해 클립보드에 넣습니다(`AutoCopy.kt:43-44`). 그 다음 `onCopied()`가 주 스레드에 Toast를 올립니다(`AutoCopy.kt:45`, `:32`). Android 12 이상에서 Toast는 앱 아이콘을 함께 보입니다. 채팅 메시지는 `CopyOnSelect`로 감쌉니다(`ui/Screens.kt:863`, `:868`).
- **첫 알림의 출처(확인됨, 2026-10-14 KST 사용자 기기 확인):** Android 13 이상(One UI) OS가 보이는 클립보드 복사 확인 알림입니다. 사용자가 카카오톡에서 복사했을 때도 같은 "복사했어요" 알림이 나왔습니다. 따라서 이 알림은 앱이 아니라 OS가 보입니다. 처음 기록(작업 a130d0e7)의 추정 근거는 아래와 같습니다.
  1. 앱 코드에 "복사했어요" 문구가 없습니다(dev `3924bce`의 `android/`, `web/` 검색, 확인됨). 앱의 다른 Toast·Snackbar도 채팅 복사 경로에 없습니다(확인됨).
  2. 앱이 클립보드에 쓰면(`AutoCopy.kt:44`) OS가 바로 확인 알림을 보입니다. 앱 Toast는 그 뒤 `main.post`로 나옵니다(`AutoCopy.kt:32`). 그래서 OS 알림이 먼저, 앱 Toast가 다음에 나옵니다. 사용자가 본 순서와 같습니다.
  3. "복사했어요"는 Samsung One UI 한국어 말투로 보입니다. 폰 기종과 One UI 버전은 확인하지 않았습니다.
- **기술적 제약:** 앱만 바꿔서는 첫 알림(OS 알림)을 끌 수 없습니다(Android 공개 API 기준).
  1. Android 13 이상은 앱이 클립보드에 쓸 때마다 OS 확인 알림을 보입니다. 앱이 이 알림을 끄는 공개 API는 없습니다.
  2. `ClipDescription.EXTRA_IS_SENSITIVE`를 붙이면 OS 알림의 내용 미리보기만 가려집니다. 알림 자체는 나옵니다.
  3. Android 안내는 "13 이상에서는 앱이 자체 복사 알림을 빼라"입니다. 확정한 사용자 결정은 이 안내를 따릅니다.
  4. 클립보드를 쓰지 않으면 OS 알림은 나오지 않지만, 다른 앱에 붙여넣을 수 없습니다. 복사 기능이 아닙니다.
- **같은 이중 알림이 나오는 다른 경로:**
  - 개선 76의 Android "ID 복사" 버튼(dev에 있음, 폰에는 아직 설치되지 않음): 클립보드에 쓴 뒤 Toast "ID 복사함"을 보입니다(`ui/WorkStatus.kt:609`, `:627-628`). 지금 코드대로 APK를 만들면 Android 13 이상에서 OS 알림과 "ID 복사함" Toast가 두 번 나옵니다. 확정한 규칙을 이 경로에도 적용합니다.
  - 쪽지 "복사" 버튼: Toast가 없고 버튼 글자만 "복사됨"으로 바뀝니다(`ui/Screens.kt:1785-1793`). 자체 Toast가 없으므로 이 규칙의 대상이 아닙니다. Android 13 이상에서는 OS 알림 하나만 나올 것입니다(추정).
  - 웹(개선 13, 브라우저): 웹 Toast "복사했습니다"를 보입니다. 폰 브라우저에서 쓰면 OS 알림도 나올 수 있습니다(추정, 확인하지 않음).
- **영향 범위:** Android 앱의 채팅 복사(Android 13 이상 폰). 복사 결과는 맞습니다. 알림만 중복됩니다.
- **구현 메모(나중 작업용, 지금 하지 않음):**
  1. 각 Toast 호출을 SDK 검사로 감쌉니다. `Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU`일 때만 Toast를 보입니다. 클립보드 쓰기는 모든 버전에서 그대로 합니다.
  2. Robolectric 테스트를 SDK 32(Toast 나옴)와 SDK 33 이상(Toast 안 나옴, 클립보드에는 글이 들어감)에서 실행합니다. 대상은 채팅 자동 복사와 "ID 복사" 두 경로입니다.
  3. 새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정합니다(예: SDK 비교 연산자 변경, 조건 반전, Toast 호출 삭제).
  4. 전체 Android 테스트(`./android/build.sh test`)를 통과시킵니다.
  5. 반영에는 APK 설치가 필요합니다. 설치 뒤 폰(Android 13 이상)에서 채팅 복사와 "ID 복사"의 알림이 OS 알림 하나인지 확인합니다.
- **관련:** 개선 13(채팅 자동 복사, CHANGELOG `0.7.0-beta.9` 출하), [버그 61](#61-android-ci의-chatcopytest-길게-누르기-복사-테스트가-같은-코드에서-간헐적으로-실패함)(같은 `AutoCopy.kt` 경로의 테스트), [개선 76](#76-웹앱-작업-상태창의-작업-카드에서-작업-id-복사)(ID 복사 Toast).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수(방향 확정).
- **근거:** 사용자 보고(2026-10-14 KST, 작업 a130d0e7), 사용자 기기 확인과 결정(2026-10-14 KST, 작업 efada833), `android/app/src/main/kotlin/dev/zigmini/app/ui/AutoCopy.kt:19,32,43-45`, `ui/Screens.kt:863,868,1785-1793`, `ui/WorkStatus.kt:609,627-628`(모두 dev `3924bce`).

## 개선 예정

버그가 아닌 개선 항목입니다. 번호는 위 목록에 이어서 붙입니다.

| 번호 | 제목 | 상태 | 예정 버전 | 담당 |
| --- | --- | --- | --- | --- |
| 14 | 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영) | 미착수(사용자가 구현 보류) | 미정 | 미배정 |
| 26 | OMO 검증 전용 예약 활성화 | 코드 beta.9 출하·예약 disabled/미등록 유지 | 활성화 미정(별도 허가) | 활성화 미배정 |
| 30 | [웹·앱 채팅의 '/' 명령으로 OMO 로그인 계정 사용량 표시 (게이트웨이 컨테이너 안에서 omo-usage 방식 차용)](#30-웹앱-채팅의--명령으로-omo-로그인-계정-사용량-표시-게이트웨이-컨테이너-안에서-omo-usage-방식-차용) | 미착수 | 미정 | 미배정 |
| 33 | [Android 참조 버튼 제거와 왼쪽 밀기 전용 참조](#33-android-참조-버튼-제거와-왼쪽-밀기-전용-참조) | 구현 완료·배포 대기(APK 설치 필요) | 다음 beta | 작업 97fd18a5 |
| 36 | [Android 지그 파티클의 흰 점 소폭 축소와 선명도 개선](#36-android-지그-파티클의-흰-점-소폭-축소와-선명도-개선) | 미착수 | 미정 | 미배정 |
| 39 | [작업 완료 보고의 기계 확인 신호와 게이트웨이 재확인](#39-작업-완료-보고의-기계-확인-신호와-게이트웨이-재확인) | 미착수 | 미정 | 미배정 |
| 40 | [무거운 명령의 호스트 실행 슬롯](#40-무거운-명령의-호스트-실행-슬롯) | 미착수 | 미정 | 미배정 |
| 41 | [웹·앱 채팅 안 지도 표시 (카카오맵·구글 지도, 1단계 마커)](#41-웹앱-채팅-안-지도-표시-카카오맵구글-지도-1단계-마커) | 미착수 | 미정 | 미배정 |
| 44 | [새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정하고 실행마다 무작위 코드 변이로 검증](#44-새-테스트의-20-이상을-뮤테이션-감시-테스트로-지정하고-실행마다-무작위-코드-변이로-검증) | 일부 적용(43번 테스트) | 미정 | 미배정 |
| 47 | [CI 뮤테이션 테스트 적용](#47-ci-뮤테이션-테스트-적용) | 미착수 | 미정 | 미배정 |
| 59 | [웹 프로필 영역에 에이전트(main) 프로필 추가, 기본 이름 '지그'와 main 정체성 연결](#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결) | 구현 완료·배포 대기 | 미정 | 작업 ea210de4 |
| 60 | [에이전트(지그) 프로필 아이콘 편집](#60-에이전트지그-프로필-아이콘-편집) | 구현 완료·배포 대기 | 다음 beta | 작업 764f6d24 |
| 66 | [게이트웨이 리소스 정리(GC)](#66-게이트웨이-리소스-정리gc) | 미착수 | 미정 | 미배정 |
| 70 | [게이트웨이별 Android 앱 빌드와 QR 코드 내려받기 (한 폰에 앱 두 개)](#70-게이트웨이별-android-앱-빌드와-qr-코드-내려받기-한-폰에-앱-두-개) | 미착수 | 미정 | 미배정 |
| 71 | [음성 서버(MLX·STT·TTS) 없이 게이트웨이 실행 옵션과 웹·앱 음성 기능 끄기](#71-음성-서버mlxstttts-없이-게이트웨이-실행-옵션과-웹앱-음성-기능-끄기) | 구현 완료·배포 대기 | 다음 beta | 작업 bbbd1dbb |
| 76 | [웹·앱 작업 상태창의 작업 카드에서 작업 ID 복사](#76-웹앱-작업-상태창의-작업-카드에서-작업-id-복사) | 미착수 | 미정 | 미배정 |
| 77 | [게이트웨이 무중단 버전 업그레이드 (실행 세대 2개와 세션 이관)](#77-게이트웨이-무중단-버전-업그레이드-실행-세대-2개와-세션-이관) | 미착수(계획 작성) | 0.8.0 (첫 릴리스 0.8.0-beta.1) | 미배정 |

### 14. 작업 감시자 개선: 대기 원인·하위 작업 수 복구·상태 표시 보강 (Herdr·DAG 조사 반영)

- **배경:** 8번 항목의 감시자 한계 1·2를 푸는 방안입니다. 조사는 omo-herdr-dag 확장을 그대로 설치해도 두 한계가 풀리지 않는다고 결론 내렸습니다. 이 확장은 Herdr 환경 변수가 있는 세션에서만 켜지고, 게이트웨이의 RPC 작업 세션에는 그 환경 변수가 없습니다. 권장안은 범위를 좁힌 '아이디어 차용'(가)입니다. 감시자는 OMO가 이미 RPC로 보내는 데이터를 읽습니다(report.md 1절).
- **개선 내용:**
  1. **재연결 직후 하위 작업 수 복구**
     - 지금 감시자는 재연결 때 하위 작업 관측값을 비웁니다. 판정 함수는 모르는 수를 계산상 0으로 다룹니다(state-checkpoints.md 7절).
     - 수를 모르는 동안에는 '하위 작업 수 미확인'으로 두고, 0으로 판정하지 않습니다.
     - 호스트 브리지가 `.omo/senpi-task/tasks/*.json`을 부모 세션 ID로 걸러 pending·running 기록 수를 게이트웨이에 줍니다. 게이트웨이 컨테이너는 이 파일을 읽지 못합니다. 이 수는 실시간 수가 아니라 '저장 기록 기준 수'이므로 기록 시각과 함께 표시합니다.
     - DAG에 연결된 작업은 OMO의 `omo.dag.list`·`omo.dag.snapshot` 요청으로 복구합니다. 목록은 기본 100개, 최대 256개이고, 스냅샷 요청에는 run ID가 필요합니다.
     - senpi-task의 `activeCount`(대기 원인 수)로 하위 작업 수를 대신하지 않습니다. 이 값은 백그라운드 작업과 팀원만 세고, 감시자는 pending·running인 모든 작업을 셉니다.
     - 근거: report.md 1절 권장안 2~4, 3절 매핑표, 4절 한계 1.
  2. **대기 원인 읽기**
     - 이미 RPC로 오는 채널을 감시자가 읽게 합니다: 터미널 감시(`terminal_monitor_state`, 일시정지된 감시도 수에 들어감), 분리 실행 eval(`wake_source_state`), DAG(`omo.dag.updated`).
     - DAG는 끝나지 않은 run으로 대기를 판단할 수 있습니다. 단, 멈춘(paused) run은 스스로 깨어나지 않을 수 있습니다.
     - 백그라운드 작업·팀원·백그라운드 bash 세션의 대기 수는 OMO 내부에서만 보입니다. 브리지가 다시 보내야 합니다.
     - 하위 작업 수와 대기 원인 수는 따로 셉니다. 같은 작업을 두 채널에서 이중으로 세지 않습니다.
     - 근거: report.md 1절 권장안 1·2, 4절 한계 2의 표.
  3. **상태 표시 보강(표시만 바꿈, 고장 판정은 바꾸지 않음)**
     - 실패 원인 코드를 표시합니다. 코드는 task_error, task_interrupted, task_lost, task_cancelled, depth_denied, plan_unresolved, start_failed, residency_denied, resume_task_missing, resume_task_orphaned입니다. 작업·노드 실패, 저장된 작업 실패, 감시자의 고장을 나눠 보입니다.
     - 예약됨(scheduled)과 실행 중(running)을 구분합니다. 명령을 보낸 것만으로는 예약 신호가 아닙니다.
     - 활동 단계(첫 토큰 대기, 텍스트·생각, 도구 인자, 도구 실행, 재시도)와 정지 의심 경고를 덧붙입니다. 참고 기준은 omo-herdr-dag의 토큰 무응답 30초, 첫 토큰 대기 90초입니다. 도구 실행·재시도 단계에는 시간만으로 경고하지 않습니다.
     - 건너뛴 하위 단계(skipped)와 그 이유를 표시합니다.
     - 웹·앱 표시는 기존 카드 설명(`note`) 칸으로 요약을 보내는 방식부터 씁니다. 새 `waitingFor` 값, APK 배포, 전체 DAG 화면은 필수 조건이 아닙니다.
     - 근거: state-checkpoints.md 2절(실패 원인 코드), 6절(정지 의심·활동 단계), 7절(빌려 쓸 판정 근거), report.md 1절.
  4. **빌리지 않을 것**
     - 진행 중이 아닌 run을 모두 '완료 그룹'으로 묶는 규칙. running 노드가 없는 pending·paused·failed·cancelled run도 완료처럼 보입니다.
     - skipped를 대기(waiting)로 세는 요약 집계 규칙.
     - 연결 표시(`connected`)를 건강 상태로 쓰기. 이 표시는 소켓이나 모델 상태를 검사하지 않습니다.
     - 정지 의심을 실패로 바꾸기.
     - omo-herdr-dag의 `TaskData`를 권위 있는 하위 작업 목록으로 쓰기. 이 코드는 빈 스냅샷을 받아도 실행 중 작업을 지우지 않습니다(실행 반례 P1).
     - 근거: state-checkpoints.md 6절·7절, report.md 1절 권장안 5, 3절.
  5. **참고 사실(OMO 5.1.10 DAG 엔진)**
     - 노드 상태는 8종입니다: pending, blocked, scheduled, running, completed, failed, cancelled, skipped. paused는 노드 상태가 아니라 run 상태입니다.
     - 노드 상태의 판정 근거는 의존 노드의 결과와 하위 작업(task)의 결과뿐입니다.
     - 시간 제한으로 노드 상태를 바꾸는 규칙은 없습니다.
     - 근거: state-checkpoints.md 1절, 2절.
  6. **비용과 위험**
     - 핵심 작업량은 5~8.5일, 전체는 7~12.5일입니다. 항목별 값은 추정(ASSUMED)이고 측정값이 없습니다. 반론 검토는 활용안 사이의 작업량 순위가 근거 없다고 판정했습니다.
     - 브리지 확장(`host/omo-bridge/task-control.ts`)을 바꾸면 `restart.sh`로 브리지를 다시 시작해야 합니다. 이때 진행 중인 턴과 브리지 소유 OMO가 중단됩니다.
     - 새 `zgw.*` 계약이 생기고, OMO 업그레이드 때 이벤트 형태가 바뀔 위험이 있습니다.
     - 근거: report.md 5절.
- **확인하지 못한 것(report.md 7절):** 재연결 직후 각 채널의 초기 상태 복구를 실행하지 않았습니다. 작업 세션에서 `omo.dag.list`를 실제로 호출하지 않았고 코드만 읽었습니다. `activeCount`와 감시자의 pending·running 수가 같은지 확인하지 않았습니다.
- **사용자 결정이 필요한 것(report.md 7절):** 목표 순서, 브리지 재시작 시점, 수를 모를 때 상태 요청을 보류할지, 새 `waitingFor` 값과 APK 배포를 같은 묶음에 넣을지.
- **근거 문서:** `.omo/ulw-research/20261004-082452/report.md`(omo-herdr-dag 상태 추적 활용 조사, 1·3·4·5·7절), `.omo/ulw-research/20261004-082452/state-checkpoints.md`(OMO DAG 상태 판정 근거, 1·2·6·7절). 두 문서는 저장소에 커밋하지 않은 로컬 조사 파일입니다(main 체크아웃 `~/Developer/zigmini-gateway`).
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수(사용자가 구현을 보류함).

### 26. OMO 임시 검증 전용 절차와 예약 재개 경계

- **요청:** 앞으로 04:00 버전 검증이 필요할 때도 ee398023처럼 패치와 교체 가능 여부까지만 검증합니다.
- **증상과 원인(확인됨):** 기존 `check.ts --nightly`는 테스트 통과 후 `applyVersion`에서 운영 링크와 `compat.json`을 바꾸고 native OMO를 재시작합니다. 검증 전용 요청과 기존 예약의 실행 범위가 다릅니다.
- **절차:** 상세 기준은 [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차) 한 곳에 둡니다. 게이트웨이 코드·테스트 수정은 적용 전 사용자 컨펌이 필요합니다.
- **영향 범위:** 호스트 검증 엔트리와 게이트웨이의 예약 작업 생성·보고·질문 전달 계약. 버전·운영 OMO 변경은 없습니다. 예약은 비활성으로 유지합니다.
- **담당:** 작업 02e31b40(기존 문서), 작업 14bc7a50(검증 전용 예약 자동화).
- **예정 버전:** 검증 전용 코드는 0.7.0-beta.9. 예약 활성화 시점은 미정(별도 허가).
- **상태:** 기능 `a41b13a`와 native 알림 수정 `574b6c1`은 beta.9 출하 범위로 CHANGELOG에 기록했습니다. 이번 배포 허가는 서버 코드 배포만 포함하며 plist 교체·enable·bootstrap은 제외합니다. `com.zigmini.omo-check`는 disabled·미등록을 유지합니다. 남은 일은 별도 허가 뒤 검증 전용 plist를 적용하고 예약을 활성화하는 것입니다.
- **추가 조건:** 04:00 최신 조회 결과를 마지막 검증 시도 버전과 비교합니다. 최초 기준은 기존 증거의 5.1.19입니다. 같은 버전 또는 조회 실패이면 새 검증을 시작하지 않습니다. 같은 버전의 실패·컨펌 대기는 기존 작업에서 처리합니다. 상세 알림·운영 변경 경계는 기준 문서에 둡니다.
- **근거:** work 02e31b40 사용자 확정 지시, work 788baa8c 예약 비활성 보고, beta.9 배포 work 95306d41 명령 1, `host/omo-check/check.ts`의 `main`·`applyVersion`·`installNightly`, CHANGELOG beta.9의 항목 25·26.

### 30. 웹·앱 채팅의 '/' 명령으로 OMO 로그인 계정 사용량 표시 (게이트웨이 컨테이너 안에서 omo-usage 방식 차용)

- **요청:** "그리고 게이트웨이에서 '/' 명령어로 사용량 볼 수 있는거 기능 예정에 추가해. 위치나 권한은 게이트웨이(도커) 안에서 진행하고 omo-usage 방식을 차용할 것임(auth.json 체크하는 방식)"(사용자). 원문의 '장식'은 '방식'의 오타로 보고 고쳐 적었습니다.
- **현재 불편:** OMO에 로그인한 계정의 남은 사용량을 웹·앱 채팅에서 볼 수 없습니다. 지금은 Mac 터미널에서 `omo-usage`를 따로 실행해야 합니다.
- **원인(요청):** 사용자 개선 요청입니다. 기능 결함이 아닙니다.
- **확정 요구:**
  1. 웹·앱 채팅에서 '/' 명령을 입력하면 OMO에 로그인한 계정의 사용량을 시스템 알림처럼 보여 줍니다. `/version`과 같은 방식입니다. 게이트웨이가 답하고, 명령은 OMO로 보내지 않습니다(`src/version.ts`, `src/hub.ts`의 `/version` 처리).
  2. 실행 위치와 권한은 게이트웨이 도커 컨테이너 안입니다. 호스트 브리지나 Mac 프로세스에서 실행하지 않습니다.
  3. 계정 확인 방식은 Mac에 설치된 `omo-usage`처럼 `auth.json`을 읽어 계정을 확인하는 방식을 차용합니다.
  4. **보안 조건(필수):** 토큰과 계정 식별자(이메일, 계정 ID 등)를 로그, API 응답, 알림, 문서에 노출하지 않습니다. `auth.json`과 credential pool 파일에 쓰지 않습니다.
- **참고: omo-usage 구현(코드만 조사, 비밀 값 파일은 열지 않음):** `@orientpine/omo-usage` 0.1.0(Bun TUI, `~/.bun/bin/omo-usage`, 저장소 github.com/orientpine/omo-usage).
  - `~/.omo/agent/auth.json`(`src/credentials.ts:4`)의 슬롯을 계정 한 줄씩으로 펼칩니다(`src/auth.ts`). `~/.omo/agent/credential-pool-state.json`(`src/pool.ts:6`)도 읽습니다. 두 파일에는 쓰지 않습니다(`src/pool.ts:5` 주석).
  - 계정마다 제공자 사용량 API를 병렬로 부릅니다(`src/collect.ts:7-13`, `:145`): Claude `api.anthropic.com/api/oauth/usage`, ChatGPT `chatgpt.com/backend-api/wham/usage`, Grok `cli-chat-proxy.grok.com/v1/billing`, Kimi `api.kimi.com/coding/v1/usages`. 한 계정이 실패해도 나머지는 표시합니다.
- **현행 마운트(확인됨, dev `c03ff9e` `compose.yaml`):** 게이트웨이 컨테이너에는 `~/.omo/agent/auth.json`이 마운트되어 있지 않습니다. 마운트는 `gateway-data`(`/data`), `omo-ws-token`·`notion-token`(읽기 전용 비밀 파일), OMO 세션 폴더(읽기 전용)뿐입니다. 지금 상태로는 컨테이너가 `auth.json`을 읽을 수 없습니다.
- **미정:**
  1. 명령 이름(예: `/usage`).
  2. 표시 항목(제공자별 남은 비율, 초기화 시각, 고정(pinned) 슬롯 표시 등)과 계정 구분 방법(식별자 대신 슬롯 이름 사용 여부).
  3. 컨테이너가 `auth.json`을 읽는 방법(읽기 전용 마운트 추가, 또는 다른 전달 방법). 컨테이너가 제공자 API로 직접 나가는 네트워크 경로도 함께 확인합니다.
  4. Claude 계정을 오래 쓰지 않으면 `omo-usage`에 보이지 않는 동작. 사용자 제공 정보이며 확인하지 않았습니다(미확인). 원인(토큰 만료 등)도 추정하지 않았습니다.
  5. Android 앱 표시 여부와 방식.
- **관련 항목:** 이 문서와 `docs/open-issues.md`, CHANGELOG에서 이전 '계정 관리자' 보류 아이디어와 다른 사용량 항목을 찾지 못했습니다. 중복 항목이 없어 새 번호로 추가합니다.
- **영향 범위:** 게이트웨이(명령 처리, `compose.yaml` 마운트), 웹(알림 표시, 슬래시 메뉴), 앱(표시 여부 미정). 브리지 변경은 필요 없을 것으로 봅니다(추정).
- **기록 범위:** 패치 예정 문서에 요청만 추가합니다. 구현 지시나 특정 버전 포함 확정이 아닙니다.
- **근거:** 2026-10-07 사용자 요청(작업 9e32417e, 명령 1). `compose.yaml` `volumes`, `src/version.ts:3-7`, omo-usage 0.1.0 `src/credentials.ts:4`·`src/pool.ts:5-6`·`src/collect.ts:7-13`.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 33. Android 참조 버튼 제거와 왼쪽 밀기 전용 참조

- **증상·현재 불편:** Android 메시지에 명시적인 '참조' 버튼이 있습니다. 사용자는 Discord처럼 메시지를 오른쪽에서 왼쪽으로 미는 방식만으로 참조를 추가하고 싶다고 요청했습니다.
- **원인:** 확인됨(현재 구현). `MessageRow`는 왼쪽 밀기 처리와 별도로 '참조' 버튼을 표시합니다. 충돌·크래시 보고가 아니라 참조 조작 방식을 바꾸는 개선 요청입니다. 별도 결함 원인은 추정하지 않습니다.
- **개선 내용:** Android의 명시적인 메시지 참조 버튼을 없애고, 참조 추가는 오른쪽에서 왼쪽으로 미는 방식만 사용하게 합니다. 참조 태그 표시와 태그 제거 기능은 유지합니다. 웹의 오른쪽 클릭·참조 버튼은 바꾸지 않습니다.
- **관련 항목:** 34번(같은 제스처의 시각 효과)은 0.7.0-beta.12에 출하했습니다(CHANGELOG `0.7.0-beta.12` 절).
- **영향 범위:** Android 채팅의 메시지 참조 추가 조작. 웹과 참조 태그 표시·제거는 변경 대상이 아닙니다.
- **근거:** 2026-10-08 사용자 요청(작업 `549a776e`, 명령 1) "앱에서 참조 버튼 없애 앱에서는 참조 방식이 디스코드처럼 왼쪽으로 밀기 하는 기능으로만 참조되게 할래." dev `36d41a4`의 `android/app/src/main/kotlin/dev/zigmini/app/ui/Screens.kt:910-940`(`MessageRow`의 제스처·참조 버튼), `:969-980`(`ReferenceTag` 표시·제거).
- **구현(작업 97fd18a5):** `MessageRow`의 '참조' 버튼(`reference-add-<seq>`)을 지웠습니다. 참조 추가는 왼쪽 밀기만 씁니다. 밀기 규칙(1:1 따라오기, 최대 64dp, 40.8dp 추가 거리, 180ms 복귀, 버그 64의 시작·취소 규칙)은 바꾸지 않았습니다. 참조 태그 표시와 '제거' 버튼은 그대로입니다. 웹은 바꾸지 않았습니다.
- **접근성:** TalkBack은 밀기 제스처를 앱에 넘기지 않으므로, 버튼을 지우면 화면 낭독기로 참조를 추가할 방법이 없어집니다. 그래서 메시지 머리줄(이름·시각·표시)을 한 낭독 항목으로 묶고, 보이지 않는 사용자 지정 접근성 동작 '참조'를 붙였습니다(`referenceSwipeActions`, `ReferenceSwipe.kt`). 이미지 업로드 중처럼 참조를 추가할 수 없을 때는 이 동작이 없습니다.
- **담당:** 작업 97fd18a5. **예정:** 다음 beta. **상태:** 구현 완료·배포 대기(폰에 APK 설치 필요).
- **검증:** `MessageReferenceScreenTest`(버튼 없음, 왼쪽 밀기 추가·중복 무시, TalkBack 동작 추가, 업로드 중 동작 없음), `ReferenceSwipeGuardTest`의 감시 테스트 5(`guardSwipeAction`), `./android/build.sh mutation`의 `ReferenceSwipeMutationTest`. 기록: `.omo/evidence/ref-swipe-only-97fd18a5/`.

### 36. Android 지그 파티클의 흰 점 소폭 축소와 선명도 개선

- **증상·현재 불편(사용자 관찰):** 앱 작업 상태창의 지그 파티클에 흰 점이 너무 많아 보입니다. 사용자는 흰 점을 아주 조금만 줄이면 지그가 더 선명하게 느껴질 것 같다며 세부 표현을 다듬어 달라고 요청했습니다. 이 작업에서 실기기나 스크린샷으로 재현하지 않았습니다.
- **원인:** 미확인. 어떤 파티클 층이 흰 점이 많다는 인상을 만드는지 확인하지 않았습니다. `ParticleHub.kt`의 공전 파티클과 캐릭터 점 그리기 코드를 읽었지만, 사용자 관찰의 원인을 입증하지는 않습니다. 별도 원인 추정은 하지 않습니다.
- **개선 내용:** 지그를 더 선명하게 보이도록 흰 점을 **아주 조금만** 줄이고 세부 표현을 다듬습니다. 알아볼 수 있는 기존 지그 캐릭터와 공전·움직임, 전체 디자인은 보존합니다.
- **실행 방식(사용자 확정):** 향후 이 항목을 구현할 때는 기존 **피드백 모드** 스킬을 참고합니다. 사용자가 실시간으로 볼 수 있는 시각적 미리보기를 제공하고, 흰 점의 밀도와 세부 표현을 짧은 확인·수정 단계로 함께 조정합니다. 사용자의 시각적 확인을 받은 뒤에만 구현 변경을 dev에 통합합니다. 이 조건은 36번의 향후 구현에만 적용하며, 현재 문서 기록 작업에서 미리보기나 UI 구현을 시작하지 않습니다.
- **미정:** 정확한 감소량과 조정할 파티클 층은 피드백 과정에서 정합니다. 감소 비율이나 개수는 지금 지정하지 않습니다.
- **관련 항목:** [35번](../CHANGELOG.md#070-beta11---2026-10-10)의 공전 파티클 위치로 연결 끝점을 옮기는 작업과 별도 개선입니다. 흰 점을 줄이는 요청을 위성 연결 기준점 수를 줄이는 요청으로 해석하지 않습니다.
- **영향 범위:** Android 작업 상태창의 지그 파티클 세부 표현과 흰 점 밀도. 웹과 연결 끝점 배치는 이 항목의 변경 대상이 아닙니다.
- **근거:** 2026-10-08 사용자 요청(작업 `549a776e`, 명령 3) "패치 추가할거 또 있다. 앱에 작업 상태창 지그 파티클을 좀 더 디테일하게 다듬어줘. 지금 흰 점이 너무 많은거 같아서 아주 조금만 흰 점을 줄이면 더 선명하게 느껴질거 같음." 같은 작업 명령 4의 피드백 모드 선택: "그 작업 할 때는 나랑 그 보면서 작업하는 모드 그거 뭐였지? 그걸로 진행하자". 코드 참고: dev `36d41a4`의 `android/app/src/main/kotlin/dev/zigmini/app/ui/ParticleHub.kt:232-296`(공전 파티클·캐릭터 점 그리기).
- **기록 범위:** 요청과 향후 실행 방식만 기록합니다. 구현하지 않았으며 beta.10 출하 변경에 포함하지 않습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 39. 작업 완료 보고의 기계 확인 신호와 게이트웨이 재확인

- **필요(확인됨, 소스):** `completed`는 작업 보고 종류의 하나일 뿐입니다(`src/work.ts:9`). 게이트웨이는 이 보고를 받으면 다시 확인하지 않고 작업을 완료로 표시합니다. 완료 확인은 작업 안의 에이전트와 main의 판단에만 있습니다.
- **원인:** 확인됨(현재 설계). 게이트웨이에 완료 조건을 기계로 다시 확인하는 경로가 없습니다.
- **개선 내용(제안, 미구현):** `completed` 보고에 선택 항목 `done_signals`를 둡니다. 예: commit SHA가 origin/dev에 있음, 그 SHA의 CI 실행 결론, 파일 해시, 헬스 URL 상태, 명령 종료 코드 0. 게이트웨이가 이 신호를 직접 다시 확인하고, 작업 카드에 '검증됨' 또는 '미검증'을 표시합니다.
- **경계:** 자동 종료, 자동 취소, worktree 삭제는 하지 않습니다. 작업 감시자의 '자동 취소 없음' 원칙을 유지합니다. 신호가 없는 보고는 지금처럼 처리합니다.
- **영향 범위:** 게이트웨이 작업 보고 처리(`src/work.ts`), 작업 카드 표시(웹·앱), 보고 도구 설명.
- **근거:** `src/work.ts:9`. 참고: Dori `signals.ts:113-151`, `done-flow.ts:91-118`(REPORT.md 6.3·6.4·9.1절).
- **기록 범위:** 요청만 기록합니다. 구현하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 40. 무거운 명령의 호스트 실행 슬롯

- **필요(확인됨, 2026-10-09 grep):** 게이트웨이와 브리지에는 여러 작업의 무거운 명령 동시 실행을 제한하는 장치가 없습니다. `src/work-status.ts`의 `WORK_SLOTS`는 작업 카드의 화면 배치일 뿐이며 실행을 제한하지 않습니다. 지금의 보호는 작업자 프롬프트 규칙(fseventsd 사고 뒤 규칙)뿐이며, 에이전트가 따르지 않을 수 있습니다.
- **원인:** 확인됨(현재 설계). 실행 제한이 프롬프트 규칙에만 있습니다.
- **개선 내용(제안, 미구현):** 호스트 수준의 무거운 명령 슬롯을 둡니다. 대상 예: `bun run test:all`, Android 빌드, zigmini 전체 테스트. 작업은 이 명령을 실행하기 전에 슬롯을 얻어야 합니다. 슬롯이 비어 있고 호스트 부하가 기준보다 낮을 때만 시작합니다. 소유자가 죽은 슬롯은 회수합니다.
- **미정:** 슬롯 수, 부하 기준, 대상 명령 목록, 슬롯을 얻는 위치(브리지 도구 또는 스크립트 래퍼).
- **영향 범위:** 호스트 브리지 또는 스크립트, 작업자 지침, 테스트·빌드 실행 시간.
- **근거:** `src/work-status.ts`의 `WORK_SLOTS`. 참고: Dori `heavy-slot.ts:16-68`(mkdir 원자 잠금, 죽은 PID 회수), MIT. 코드를 다시 쓰면 저작권 고지를 유지합니다.
- **기록 범위:** 요청만 기록합니다. 구현하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 41. 웹·앱 채팅 안 지도 표시 (카카오맵·구글 지도, 1단계 마커)

- **필요:** 채팅 답변 안에 지도를 넣어 바로 봅니다. 지금 마크다운 표와 코드 블록이 채팅 안에 보이는 것과 같은 방식입니다. 웹 채팅과 Android 앱에서 같게 보여야 합니다.
- **원인:** 해당 없음(새 기능 요청).
- **사용자 결정(2026-10-09):**
  - 채팅 메시지 안에 지도를 내장합니다. 웹과 앱이 같습니다.
  - 지도 제공자는 2개입니다. 국내는 카카오맵, 해외(해외 여행 때 사용)는 구글 지도입니다.
  - 정적 이미지가 아니라 움직이는 지도(이동·확대/축소)입니다.
  - 1단계는 마커만 표시합니다. 경로·길찾기는 하지 않습니다.
- **제안(미결정):**
  - 형식: 코드 펜스 ` ```map ` 블록에 JSON `{center, zoom, markers:[{lat,lng,label}]}`를 넣습니다. 선택 항목 `"provider"`를 둡니다.
  - `provider`가 없으면 위치로 고릅니다. 한국 안은 카카오맵, 한국 밖은 구글 지도입니다.
  - 블록을 해석하지 못하면 원문 텍스트를 그대로 보여 줍니다.
  - 좌표는 모델의 기억이 아니라 지오코딩 도구에서 얻습니다. 국내는 Kakao Local API, 해외는 Google Geocoding/Places를 씁니다.
  - 선택 기능: 지도를 누르면 카카오맵 또는 구글 지도 앱으로 엽니다.
- **제약(구현 때 확인 필요, 가격·한도는 기록하지 않음):**
  - 두 제공자 모두 사용자가 등록한 API 키가 필요합니다. 웹 도메인 `dm.zigmini.com`과 Android 패키지·서명 키를 등록해야 합니다.
  - Google Maps Platform은 결제 계정이 필요하고 사용량으로 과금합니다. 켜기 전에 현재 가격과 무료 사용량을 확인합니다.
  - 한국 안에서 구글 지도 데이터는 제한됩니다. 그래서 국내는 카카오맵을 씁니다.
  - 지도 타일·검색 요청은 본 장소를 제공자에게 보냅니다(개인정보).
  - 지도 SDK는 APK 크기를 늘립니다.
  - API 키는 커밋하지 않습니다. 배포 비밀 값으로 둡니다.
- **영향 범위:** 웹 채팅 마크다운 표시, Android 채팅 마크다운 표시, main 지침과 지오코딩 도구, 배포 비밀 값 설정.
- **근거:** 사용자 요청(2026-10-09) "게이트웨이에 지도도 내장되서 볼 수 있으면 좋을듯. 지금 md 양식으로 보이는 텍스트처럼 지도를 내장하는거지 앱에서도 동일하게!", main 제안 뒤 "구글, 카카오맵 2개와 움직이는 지도, 1단계 마커민 가능? 구글은 해외가서 쓰게".
- **기록 범위:** 요청만 기록합니다. 구현하지 않았습니다.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 44. 새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정하고 실행마다 무작위 코드 변이로 검증
- **요청:** 사용자 최종 결정(2026-10-09) "그럼 진짜 뮤테이션 테스팅 방식으로 가고, 비중을 20%로 변경하자." 앞선 요청은 "테스트 케이스나 테스크 코드 같은거 준비할 때 뮤테이션 테스팅을 반드시 케이스 별로 30% 이상을 사용해라. 현재 관리중인 프로젝트 모든곳에 패치 예정으로 내용 추가해둬"였고, 비율과 정의는 최종 결정으로 바뀌었습니다.
- **원인:** 해당 없음(새 운영 규칙의 적용 요청).
- **규칙(전역 규칙 `~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위"의 뮤테이션 테스팅 항목):**
  1. 새로 작성하는 테스트 케이스의 20% 이상을 뮤테이션 감시 테스트로 지정합니다. 예: 100개를 쓰면 20개 이상입니다.
  2. 테스트를 실행할 때마다 새 무작위 시드로 대상 코드(변경한 파일 위주)의 변이를 정해진 수만큼 만듭니다. 변이는 코드 자체를 바꿉니다(비교 연산자 변경, 조건 반전, 문장 삭제, 반환값 변경 등).
  3. 감시 테스트가 잡지 못한 변이(살아남은 변이)가 있으면 실패로 처리합니다. 동작이 바뀌지 않는 동등 변이는 근거와 함께 제외 목록에 기록합니다.
  4. 시드와 만든 변이를 결과에 출력합니다. 같은 시드로 같은 변이와 같은 결과를 재현해야 합니다. 실행마다 변이 수와 시간에 상한을 둡니다.
  5. 도구는 프로젝트별 변이 도구(TS Stryker, Kotlin PIT, Python mutmut)를 쓰고, 실행 환경에서 동작하지 않으면 작은 변이 실행기를 만듭니다.
  6. 입력값만 무작위로 바꾸는 속성 기반 테스트는 뮤테이션 테스팅이 아니며 20% 기준에 넣지 않습니다.
- **실행 장소(사용자 결정 2026-10-09 "우선은 ci에서 빼고 로컬에서 dev 머지 전에 뮤테이션 테스트를 하도록 구성하자"):** 뮤테이션 테스트는 CI에서 돌리지 않습니다. CI와 기본 테스트 명령(`bun run test:all`, `bun test test/unit`, `./android/build.sh test`)은 일반 테스트만 돌립니다. 뮤테이션 테스트는 별도 명령 `bun run test:mutation`으로 두고, 단위 브랜치를 dev에 머지하기 전에 머지 결과 트리에서 로컬로 새 무작위 시드로 실행합니다. 시드는 `ZGW_MUTATION_SEED`로 밖에서 줄 수 있습니다. 시드, 만든 변이, 살아남은 변이는 `.omo/evidence/mutation/`에 남깁니다(`ZGW_MUTATION_EVIDENCE_DIR`로 바꿀 수 있음). CI 적용은 [47번](#47-ci-뮤테이션-테스트-적용)에서 다루며, 47번이 배포되기 전까지는 이 로컬 실행 규칙만 적용합니다.
- **기존 테스트 규칙과의 관계:** 시드가 정해지면 고른 변이와 결과가 정해집니다. 그래서 한 시드의 실행은 결정적이며, 시간 운에 기대는 통과는 생기지 않습니다. 실패한 시드는 그 시드로 다시 실행해 원인을 고칩니다.
- **현재 상태(확인됨):**
  - 작업 30e48d36 전(dev `57c0604`)에는 변이 도구가 없었습니다. `package.json` 개발 의존성은 `@types/bun`, `typescript`, `typescript-language-server`뿐이었고, CI job `unit`·`contract`·`android`에 변이 단계가 없었습니다. Android Gradle 설정에도 변이 도구(PIT)가 없었습니다.
  - StrykerJS(설정 문서 기준, 실행하지 않음): 기본 테스트 실행기는 명령 실행기이고 공식 실행기는 mocha·jasmine·karma·jest·vitest입니다. Bun용은 커뮤니티 플러그인만 있습니다. 실행마다 시드로 변이 일부를 고르는 설정이 없고 `mutate` 범위의 변이를 모두 돌립니다. 그래서 위 규칙 2·4를 그대로 맞출 수 없습니다.
  - 선택: 작은 자체 변이 실행기 `test/fixtures/mutation.ts`를 만들었습니다(작업 30e48d36). 대상 범위의 줄에 연산자 변경, 논리 연산 변경, 부정 제거, 불리언 반전, 상태 문자열 교체, 반환값 변경, 문장 삭제를 적용합니다. 시드로 정해진 수만 고르고, 변이마다 `src/` 사본을 만들어 감시 테스트를 그 사본의 모듈로 실행합니다. 사본은 항상 지웁니다. 무변경 사본으로 감시 테스트가 통과하는지 먼저 확인합니다(대조 실행).
  - 첫 적용: [43번](../CHANGELOG.md#070-beta11---2026-10-10) 수정의 테스트. 감시 테스트 8개, 후보 변이 74개, 실행당 12개(`ZGW_MUTATION_COUNT`), 시간 상한 60초, 동등 변이 제외 0개입니다. 명령은 `bun run test:mutation`입니다. 속성 기반 테스트(fast-check)는 별도이며 비율에 넣지 않습니다.
  - Android: PIT의 Android Gradle·Robolectric 호환성은 확인하지 않았습니다. 적용할 때 먼저 확인하고, 동작하지 않으면 같은 방식의 작은 실행기를 만듭니다.
- **남은 일:** 다른 변경의 새 테스트에 같은 방식을 적용합니다. 실행기를 여러 대상에서 같이 쓰도록 정리할지, CI 시간 상한을 어떻게 둘지는 미정입니다.
- **영향 범위:** 게이트웨이·브리지·호스트 스크립트와 Android의 새 테스트, 테스트 실행 시간.
- **근거:** 2026-10-09 사용자 요청과 최종 결정(작업 `30e48d36` 명령 1·6·7), 전역 규칙 `~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위", StrykerJS 설정 문서(https://stryker-mutator.io/docs/stryker-js/configuration/), `package.json`, `.github/workflows/ci.yml`.
- **담당:** 미배정(첫 적용은 작업 30e48d36). **예정:** 미정. **상태:** 일부 적용(43번 테스트), 그 밖은 미착수.
### 47. CI 뮤테이션 테스트 적용
- **요청:** "패치 예정으로 ci에 뮤테이션 테스트 적용하는 걸 넣어두고 운영 규칙도 그렇게 수정하고"(2026-10-09 사용자, 작업 `30e48d36` 명령 8).
- **현재:** 뮤테이션 테스트는 [44번](#44-새-테스트의-20-이상을-뮤테이션-감시-테스트로-지정하고-실행마다-무작위-코드-변이로-검증) 규칙에 따라 dev 머지 전에 로컬에서만 실행합니다(`bun run test:mutation`). CI(`.github/workflows/ci.yml`)의 job `unit`·`contract`·`android`는 뮤테이션 테스트를 돌리지 않습니다.
- **원인:** 해당 없음(개선 요청).
- **제안 설계(미결정):**
  1. 시드는 커밋 SHA에서 정합니다. 같은 SHA를 다시 돌리면 같은 변이와 같은 결과가 나와, 같은 SHA의 CI 결과로 릴리스를 확인하는 규칙과 맞습니다.
  2. 실행마다 변이 수와 시간에 상한을 둡니다. 계약 테스트 job이 이미 5분 넘게 걸리고, private 무료 플랜의 Actions 사용 시간에는 한도가 있습니다. 구체적인 상한과 사용 가능 시간은 확인하지 않았습니다.
  3. dev→main PR에서 필수 job으로 둡니다. `dev` push에서는 CI가 돌지 않습니다(2026-10-13 사용자 결정 "dev push CI 끄기", Actions 무료 시간 과금 방지).
  4. 게이트웨이 로그를 CI 산출물로 올리지 않습니다.
- **영향 범위:** CI 설정, CI 실행 시간, dev→main PR의 필수 job 목록, 44번의 실행 장소 규칙(이 항목이 배포되면 함께 고침).
- **근거:** 작업 `30e48d36` 명령 7·8, 전역 규칙 `~/.omo/agent/AGENTS.md` "작업 계획과 테스트 범위"의 실행 장소 문구.
- **담당:** 미배정. **예정:** 미정. **상태:** 미착수.

### 59. 웹 프로필 영역에 에이전트(main) 프로필 추가, 기본 이름 '지그'와 main 정체성 연결

- **요청:** 2026-10-12 사용자 요청. "지금 웹에서 왼쪽 하단에 프로필 클릭해서 사용자 이름을 변경할 수 있잖아, 이것처럼 너의 프로필도 사용자 프로필 영역을 왼쪽 반으로 축소하고 오른쪽에 너의 프로필을 동일한 ui로 추가해서 너의 정체성이 되는 지금 설정 할 수 있게 기능 추가하고 싶음. 너는 지금 내가 지그라고 부르니까 기본 프로필값을 지그로 만들도록 항목 추가해둬."
- **웹 UI:** 웹 왼쪽 하단 프로필 영역을 둘로 나눕니다. 왼쪽 반은 사용자 프로필입니다. 오른쪽 반은 에이전트(게이트웨이 main) 프로필입니다. 에이전트 프로필은 사용자 프로필과 같은 UI를 씁니다. 클릭하면 이름을 고칩니다. Enter 또는 영역 이탈은 저장하고 Esc는 취소합니다. 에이전트 이름의 기본값은 "지그"입니다.
- **이름 길이(2026-10-12 사용자 결정):** 한글은 최대 10자, 영문은 최대 20자입니다. 바이트 수가 아니라 표시 폭으로 제한합니다. 한글·CJK·전각 문자는 2, ASCII·반각 문자는 1로 셈니다. 최대값은 20입니다. UTF-8 바이트는 쓰지 않습니다. 한글 한 글자가 3바이트여서 한글 10자가 30바이트가 되기 때문입니다. 예: "지그" = 4, "Zig" = 3, "지그Zig" = 7. 서버 API와 웹 입력 둘 다 검사합니다. 앞뒤 공백은 지웁니다. 빈 값은 기본값 "지그"입니다.
- **배경(확인됨):** 사용자 닉네임은 게이트웨이 설정 키 `profile.nickname`에 저장합니다(`src/profile.ts:5`). API는 `GET/PUT /api/profile`이고 이벤트는 `profile.updated`입니다(`web/app.js:67-78`, `web/app.js:231`, `web/DESIGN.md:46`). Android도 이 값을 받아 표시합니다(`android/.../AppModel.kt:131-132`, `:408`).
- **저장:** 사용자 닉네임과 나란히 새 게이트웨이 설정 키(예: `profile.agentName`)와 API를 둡니다. `/api/profile`에 필드를 더할지, 별도 엔드포인트를 둘지는 설계 결정입니다. 변경 때 `profile.updated`와 같은 갱신 이벤트를 보냅니다.
- **정체성 연결(확인됨):** 저장소 `AGENTS.md`에는 에이전트 정체성이나 "지그"라는 이름이 없습니다. 개발·릴리스 규칙만 있습니다. main의 역할 문장은 브리지에 하드코딩되어 있고 이름이 없습니다(`host/omo-bridge/task-control.ts:135`, "You are the gateway main assistant. ..."). 연결 방식은 2026-10-12 사용자가 결정했습니다. 브리지가 게이트웨이 설정에서 에이전트 이름을 읽습니다. 브리지는 이 역할 문장에 "Your name is <이름>. The user calls you <이름>."을 넣습니다. 브리지 코드 변경은 배포 때 `host/omo-bridge/restart.sh`로 브리지 재시작이 필요합니다.
- **하드코딩 이름 교체(확인됨):** `src/hub.ts:1152`는 대화 인계 줄의 화자 이름을 "자노"/"지그"로 고정합니다. 이 "지그"를 설정값으로 바꿉니다. 웹·Android에서 에이전트 이름을 고정 표시하는 곳도 설정값으로 바꿉니다. 호출어("헤이 지그", `web/wake.js:1`)와 앱 이름 "지그미니"는 정체성 이름 표시가 아니므로 범위에서 뺄지 설계 때 정합니다.
- **대안(채택 안 함):** OMO 메모리의 선택적 정체성 카드(에이전트 메모리 저장소의 `system/identity.md`)에 이름을 둘 수 있습니다. 현재 이 파일은 없습니다. 이 방식은 게이트웨이 설정과 따로 관리되므로 대안으로만 적습니다.
- **범위 밖(2026-10-12 사용자 결정):** 에이전트 프로필은 이름만 둡니다. 아이콘 편집은 범위 밖, 별도 항목 [60번](#60-에이전트지그-프로필-아이콘-편집)입니다.
- **열린 설계 질문의 결정(main 결정, 사용자 변경 가능, 2026-10-13):**
  1. 적용 시점: 다음 main 턴부터 적용합니다. 브리지는 main 턴을 시작할 때마다 게이트웨이 `GET /api/profile`에서 이름을 읽습니다. 세션 재시작은 필요 없습니다. 이미 진행 중인 턴은 이전 이름을 씁니다. 게이트웨이가 1초 안에 답하지 않거나 200이 아니면 마지막으로 읽은 이름(처음에는 "지그")을 씁니다.
  2. Android: 표시만 맞춥니다. 확인 결과 앱에는 에이전트 이름을 글자로 보여 주는 곳이 없습니다. "지그미니"(앱 이름, 연결 유지 알림 제목)와 파티클 아이콘만 있습니다. 그래서 Android 코드는 바꾸지 않았고 APK도 필요 없습니다. 앱은 `profile.updated`의 `nickname`만 읽으므로 새 `agentName` 필드와 호환됩니다.
  3. 사용자 닉네임: 기존 규칙(공백 정리, 최대 20자)을 그대로 둡니다.
- **구현(작업 ea210de4, 2026-10-13):**
  - 서버: 설정 키 `profile.agentName`, 기본값 "지그"(`src/profile.ts`). `GET /api/profile`은 `{ nickname, agentName }`을 돌려줍니다. `PUT /api/profile`은 `nickname`, `agentName` 중 하나 또는 둘을 받고, 모두 유효할 때만 저장하고, 전체 프로필을 돌려주고 `profile.updated`(전체 프로필)를 보냅니다. 오류: 문자열이 아닌 `agentName`은 400 `agent_name_required`, 폭 20 초과는 400 `agent_name_too_long`, 두 필드가 모두 없으면 기존과 같은 400 `nickname_required`입니다. 기존 `PUT { nickname }` 요청은 그대로 동작합니다.
  - 폭 규칙: 한글·한글 자모·CJK·전각 문자와 넓은 이모지는 2, 그 밖은 1입니다. 공백 연속은 한 칸으로 줄이고 앞뒤 공백은 지운 뒤 폭을 셉니다(사용자 닉네임과 같은 공백 처리). 빈 값은 "지그"입니다. 저장된 값이 규칙에 맞지 않으면 읽을 때 "지그"를 씁니다.
  - 브리지: `host/omo-bridge/task-control.ts`의 main 역할 문장 앞에 "Your name is <이름>. The user calls you <이름>."을 넣습니다. 작업(work) 세션의 역할 문장은 바뀌지 않습니다.
  - 허브: 세션 교체 인계 줄의 에이전트 화자 이름을 설정값으로 씁니다(`src/hub.ts` `buildHandoff`).
  - 웹: 왼쪽 하단 프로필 영역을 반으로 나눴습니다. 왼쪽은 사용자, 오른쪽은 에이전트(지그 아이콘, 이름, "에이전트")입니다. 사용자 프로필과 같이 더블클릭으로 고칩니다. Enter 또는 영역 이탈은 저장하고 Esc는 취소합니다. 폭 20을 넘는 이름은 입력칸이 빨간 테두리가 되고, Enter로 저장되지 않고, 영역을 벗어나면 이전 이름을 두고 안내 줄을 보입니다. WebGL이 없을 때 작업 상태 허브의 "ZIG" 글자 대신 에이전트 이름을 보입니다.
  - 범위에서 뺀 것: 호출어("헤이 지그"), 앱 이름 "지그미니", 웹 채팅의 봇 메시지 이름 "zigmini"와 아바타 글자 "Z"는 바꾸지 않았습니다. 인계 줄의 사용자 화자 이름 "자노"도 닉네임 설정과 연결하지 않았습니다(이번 요청 범위 밖, 필요하면 후속 항목).
- **배포:** 게이트웨이 컨테이너 `./deploy.sh`와 브리지 재시작(`host/omo-bridge/restart.sh`)이 필요합니다. 브리지를 재시작하기 전에는 main이 이름을 받지 못합니다(웹·허브 표시는 `./deploy.sh`만으로 적용). APK 설치는 필요 없습니다. DB 마이그레이션은 없습니다.
- **담당:** 작업 ea210de4. **예정 버전:** 미정. **상태:** 구현 완료·배포 대기(dev 머지). **근거:** `src/profile.ts`, `src/main.ts` `/api/profile`, `host/omo-bridge/task-control.ts` `readAgentName`, `src/hub.ts` `buildHandoff`, `web/profile.js`, `web/app.js`, 테스트 `test/unit/agent-name.test.ts`, `test/mutation/agent-name.test.ts`.

### 60. 에이전트(지그) 프로필 아이콘 편집

- **요청:** 2026-10-12 사용자 결정. "아이콘은 추가 예정에 따로 추가해두고 지금은 추가하지마". 사용자가 같은 프로필 영역에서 에이전트의 프로필 아이콘을 바꿉니다.
- **선행 항목:** [59번](#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결)의 에이전트 프로필 영역이 먼저 있어야 합니다.
- **제약(추정, main 전달):** 웹 허브는 지그 아이콘을 파티클 대형으로 그립니다. 새 아이콘 원본은 이 파티클 표시에서도 동작해야 합니다.
- **설계(작업 764f6d24에서 정함, main 지시 기준):**
  1. 웹만 바꿉니다. Android는 바꾸지 않습니다. 이전 앱은 영향이 없습니다(`/api/profile`과 `profile.updated`에 `agentIcon` 필드만 늘어남).
  2. 웹: 사이드바 프로필의 에이전트 아바타를 더블클릭하면 아이콘 편집 창이 열립니다. "이미지 선택"으로 PNG/JPEG/WebP(1MB 이하)를 고르면 가운데 정사각형을 256px PNG로 잘라 미리 보입니다. "저장"은 게이트웨이에 저장하고, "기본 아이콘"은 기본 지그 아이콘으로 되돌립니다. Esc와 "취소"는 바꾸지 않고 닫습니다. 다른 형식이나 1MB 초과 파일은 편집 창에 오류 문구를 보입니다.
  3. 게이트웨이: 이미지를 데이터 폴더(`gateway-data/profile-icon`, 저장소 밖)에 파일 하나로 둡니다. API는 `GET /api/profile/icon`(두 포트, 없으면 404), `PUT /api/profile/icon`(본문은 이미지 바이트, 웹 포트만), `DELETE /api/profile/icon`(웹 포트만)입니다. 형식은 content-type이 아니라 파일 앞 바이트로 판정합니다. 1MB 초과는 413 `icon_too_large`, 빈 파일과 다른 형식은 415 `icon_empty`/`icon_type`입니다. `GET/PUT /api/profile`과 이벤트 `profile.updated`에 `agentIcon`(내용 해시 버전, 없으면 null)이 붙습니다. 저장과 초기화는 `profile.updated`를 보내 열린 웹 화면이 새로고침 없이 바뀝니다.
  4. 표시 위치: 사이드바 에이전트 아바타, 채팅 머리의 지그, 작업 상태 화면의 뒤로 가기 버튼, 작업 상태 허브의 파티클 대형.
  5. 파티클: 사용자 아이콘도 기본 아이콘과 같은 방법(불투명 픽셀 위치와 밝기)으로 파티클 대형을 만듭니다. 사용자 아이콘은 먼저 원으로 잘라 둥근 대형이 됩니다. 아이콘이 바뀌면 파티클이 다시 모입니다.
- **한계:** (확인됨) 휴대폰 폭(640px 이하)에서는 사이드바 프로필이 숨겨져 편집 창을 열 수 없습니다(59번 이름 편집과 같음). 휴대폰 폭에서는 머리 아이콘과 허브에만 보입니다. 파티클은 허브의 청백색을 유지하고, 이미지의 색은 쓰지 않습니다(모양과 밝기만 씀).
- **검증:** 단위 테스트 14개(이 중 뮤테이션 감시 9개), `bun run test:mutation` 새 시드 1184684274에서 16/16 제거(동등 변이 1개 제외 목록에 기록), 전체 후보 59개 일괄 실행 59/59 제거, 격리 게이트웨이 실제 화면 QA(`.omo/evidence/improvement-60/qa-summary.md`, 데스크톱과 모바일 스크린샷).
- **담당:** 작업 764f6d24. **예정 버전:** 다음 beta. **상태:** 구현 완료·배포 대기. **근거:** 2026-10-12 사용자 결정(작업 33e5e18e command 3), 커밋 8dbc96e.

### 66. 게이트웨이 리소스 정리(GC)

- **요청:** 2026-10-13 사용자 요청. "게이트웨이에 gc같은 개념을 도입해야할 것 같은데, 방금 처럼 실행 중이 아닌 카드, 게이트웨이 업데이트 되면서 남은 불필요 프로세스 같은 리소스 정리가 되야할 듯함. 예정 작업에 추가해"
- **용어:** 이 항목에서 GC(garbage collection)는 더 쓰지 않는 리소스를 찾아 목록으로 보이거나 정리하는 기능입니다.
- **현재 상태(확인됨):**
  1. 게이트웨이에는 리소스를 주기적으로 검사하거나 정리하는 기능이 없습니다. 지금은 main이나 사용자가 발견할 때 손으로 정리합니다.
  2. 자동 정리는 버그 62의 `host/omo-bridge/rpc-host-gc.ts` 하나입니다. 이 스크립트는 `host/omo-bridge/restart.sh`가 브리지를 재시작할 때만 실행됩니다. 이 변경은 dev에만 있고 운영에는 아직 없습니다(버그 62 상태: 수정 완료·배포 대기).
  3. 상태 화면에서 사용자는 끝난 작업 카드만 지울 수 있습니다. `unknown`(확인 중) 카드는 지울 수 없습니다(`POST /api/work-status/dismiss`, CHANGELOG `0.7.0-beta.6`의 work-status 항목).
  4. `deploy.sh`는 배포마다 DB 백업(`gateway-data/backups/predeploy-<시각>.sqlite`)을 만들고 지우지 않습니다(`deploy.sh:80-90`).
- **오늘 관찰한 누적(2026-10-13 KST):**
  1. 실행 중이 아닌 작업 카드:
     - (확인됨, main 관찰) 작업 6개(320ae4df, 0679f605, 9f1a5700, d6540a89, b99a1652, f2108d5c)는 10-02~10-04에 시작한 작업입니다. 실행 중인 세션이 없는데 9~11일 동안 상태 화면에 `unknown`(이유 `runtime_not_running` 또는 `interrupt_unconfirmed`)으로 남았습니다. 사용자 결정에 따라 main이 취소 명령을 보낸 뒤에야 닫혔습니다.
     - (확인됨, `/api/work-status` 10:2x KST 조회) 5개는 `cancelled`이고 320ae4df는 `completed`입니다. 마지막 변경 시각은 10:21 KST입니다.
     - (확인됨, main 관찰) 릴리스 작업 a23a41e3은 beta.12 출하가 끝난 뒤 약 9시간 동안 "대기 중"으로 남았습니다. main이 브리지 전환을 직접 실행하고 이 작업에 알리지 않았기 때문입니다. 같은 조회에서 10:16 KST에 `completed`입니다.
  2. 업데이트와 테스트 뒤 남은 프로세스:
     - (확인됨, 버그 62) 10-13 00:30 KST에 OMO `5.1.10-zgw` RPC 호스트 데몬 쌍 4개(약 3.3GB)가 6~8일 동안 남아 있었습니다. 07:19 KST에 `5.1.19-zgw` 쌍 1개가 더 생겼습니다. main이 손으로 멈췄습니다. 정리 코드는 다음 브리지 재시작 때만 실행되고, 주기적으로 실행되는 정리는 없습니다.
     - (확인됨, 10:2x KST `ps` 조회) 지금 `host-lifecycle.js` 프로세스는 9개이고 모두 `5.1.30-zgw`입니다. 부모는 브리지의 OMO 자식(PID 5859)이고, 부모가 PID 1인 데몬은 없습니다. 프로세스마다 RSS는 약 38MB입니다. `~/.omo/agent/rpc/shards/`에는 `.meta.json` 143개와 `.sock` 9개가 있습니다. 메타 파일은 데몬이 끝나도 남습니다(크기는 작음).
     - (확인됨, 버그 65) 10-13 08:4x KST에 테스트의 가짜 `docker` 프로세스 3개가 약 17시간 동안 남아 있었고, main이 멈췄습니다. 10:2x KST 조회에서 남은 가짜 `docker`는 0개입니다.
  3. 그 밖의 누적(확인됨, 10:2x KST 읽기 전용 조회, 크기는 `du`와 `docker system df -v`):

     | 대상 | 개수 | 크기 | 비고 |
     | --- | --- | --- | --- |
     | worktree `~/Developer/zigmini-gateway-wt/` | 폴더 87개, git 등록 worktree 86개(브랜치 82, detached 4) | 6.6GB | 브랜치 82개 중 65개가 `origin/dev`에 병합됨(그중 64개는 `origin/main`에도). 17개는 dev에 병합되지 않음. 6개는 추적 파일에 커밋하지 않은 변경이 있음. 로컬 브랜치는 131개이고 그중 113개가 dev에 병합됨 |
     | 임시 폴더 `$TMPDIR/zgw*` | 26개(`zgw-contract` 11, `zgw-inbox-server` 4 등) | 131MB | `/tmp/zgw*` 32개는 따로 있음. `$TMPDIR` 전체는 2174개, 1.6GB이고 7일 넘은 항목이 905개(다른 프로그램 포함) |
     | OMO 버전 폴더 `~/.zigmini-gateway/omo/` | 9개(`5.0.1`, `5.1.10`, `5.1.10-zgw`, `5.1.13`, `5.1.17`, `5.1.19`, `5.1.19-zgw`, `5.1.30`, `5.1.30-zgw`)와 `.prior-beta10-f81f93f2` | 폴더마다 약 490~520MB, 합계 약 4.5GB | `current`는 `5.1.30-zgw`. `5.1.19-zgw`는 롤백용으로 유지(CHANGELOG `0.7.0-beta.12`) |
     | DB 백업 `~/.zigmini-gateway/gateway-data/backups/` | 63개(2026-09-26~2026-10-13) | 716MB | 최근 백업은 약 48MB. 보존 개수 규칙 없음 |
     | Docker 볼륨(Android 빌드) | `zigmini-android-gradle`, `zigmini-android-home`, `zigmini-android-m2` | 1.45GB, 259MB, 201MB | 빌드 캐시. `~/.gradle`은 없음(Android 빌드는 이 볼륨을 씀) |
     | Docker 이미지(게이트웨이) | `zigmini-gateway:dev`, `:previous`, `:continuity-60451b4`, `:work-inbox-qa` | 각각 약 370MB | 뒤의 두 태그는 12일 전 테스트용 이미지로 봄(추정). 태그 없는 이미지는 호스트 전체에 11개 |
     | Docker 빌드 캐시 | 682개 | 35.3GB(회수 가능 21.2GB) | 호스트 전체 값. 다른 프로젝트(zigmini-rader 등)를 포함하고 게이트웨이 몫은 미확인 |
     | `.omo/`(main 체크아웃) | `evidence` 항목 47개 | 203MB | 증거이므로 정리 대상이 아님 |

- **제안(결정하지 않음):** 게이트웨이에 GC 구성요소를 둡니다.
  1. 주기 검사: 읽기 전용으로 후보를 찾습니다. 후보마다 종류, 대상, 이유, 경과 시간, 크기를 적습니다.
  2. 종류별 안전 규칙: 모든 조건이 맞는 대상만 후보로 봅니다.
     - 작업 카드: 살아 있는 세션이 없음, 처리되지 않은 명령이 없음, 답을 기다리는 결정이 없음, 마지막 변경 뒤 N일이 지남. 카드 판정은 게이트웨이 프로세스 안에서 합니다(운영 DB를 다른 프로세스로 열지 않음).
     - 교체를 막는 끝나지 않은 작업(2026-10-13 사용자 요청 "이런 요소도 아까 작업 예정으로 추가한 gc 기능에 넣어야될듯하다"): 살아 있는 세션 없이 끝나지 않은 상태(`unknown`)로 남은 작업도 GC 후보입니다. 예는 확인되지 않은 취소 뒤 `interrupt_unconfirmed`로 남은 8caf68c4입니다. 이 작업은 main 세션 교체도 막습니다([버그 72](#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음)). GC는 이 작업을 닫거나 표시해서 바쁜 작업으로 세지 않게 합니다(방식은 아래 결정 7).
     - OMO 프로세스: 버그 62 `rpc-host-gc.ts`의 규칙을 다시 씁니다. 버전이 `omo/current`가 아님, 부모가 PID 1, 단위 밖 클라이언트가 없음. 신호는 SIGTERM만 씁니다.
     - 테스트 잔여 프로세스(버그 65 유형): 부모가 PID 1이고, 명령줄이 이미 없는 `$TMPDIR/zgw-*` 경로를 가리킴.
     - worktree: 브랜치가 `dev` 또는 `main`에 병합됨, 커밋하지 않은 변경이 없음(추적·미추적 파일 모두), 그 경로를 쓰는 작업이나 프로세스가 없음, N일이 지남. 정리는 `git worktree remove`(force 없음)와 `git branch -d`만 씁니다.
     - 임시 폴더: `zgw-*` 접두사, 여는 프로세스가 없음, N일이 지남.
     - OMO 버전 폴더: `current`가 아님, 롤백 대상이 아님, 그 버전의 프로세스가 없음.
     - DB 백업: 최근 N개 또는 N일 안의 백업은 유지함.
     - Docker: 게이트웨이 이미지 중 `dev`·`previous`가 아닌 태그. 다른 프로젝트와 같이 쓰는 빌드 캐시는 목록에만 보임.
  3. 동작 모드: 보고만 하기, 사용자 확인 뒤 실행, 자동 실행 중 하나를 종류별로 정합니다.
  4. 표시 위치: `./doctor.sh`, 상태 화면(예: 정리 후보 수), 이벤트 로그. 채팅 알림은 만들지 않습니다(사용자는 일상적인 알림을 원하지 않음).
  5. 바쁨 판정 표시: GC(또는 그 보고)는 게이트웨이가 세션 교체에서 "바쁨"으로 보는 것을 모두 보입니다. 끝나지 않은 작업, 미보고 업데이트, 열린 결정, 끝나지 않은 턴입니다. 그러면 사용자가 상태 화면에서 보는 유휴와 게이트웨이의 판단이 같아집니다. 지금은 상태 화면이 감시자 판정을, 교체 판단이 저장 상태를 써서 둘이 다릅니다([버그 72](#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음)).
  6. 절대 지우지 않는 것: 코드, 병합되지 않은 커밋이 있는 브랜치, 커밋하지 않은 변경이 있는 worktree, `.omo/evidence`, 운영 데이터(`gateway-data`의 운영 DB 등), 현재·롤백 OMO, 비밀 값. 현재 버전 프로세스에는 신호를 보내지 않고, SIGKILL은 쓰지 않습니다.
- **사용자 결정 필요(결정하지 않음):**
  1. 자동 정리와 보고 뒤 확인 중 어느 방식을 쓸지(종류별로 다를 수 있음).
  2. 유휴 기준: 작업 카드, worktree, 임시 폴더의 N일과 DB 백업·OMO 버전 폴더의 보존 수.
  3. 확인 중(`unknown`) 카드를 GC가 자동으로 닫아도 되는지. 2026-10-03 사용자 결정은 확인 중 카드를 손으로 지우지 못하게 하는 것입니다("지금처럼 못 비우게", CHANGELOG `0.7.0-beta.6`의 "which still cannot be cleared"). 자동 닫기는 이 결정과 충돌할 수 있습니다. 오늘 main처럼 취소 명령을 보내 닫는 방식도 선택지입니다.
  4. worktree 정리 범위: 병합된 브랜치만 정리할지, dev에 병합되지 않은 17개와 브랜치 삭제를 어떻게 다룰지.
  5. 실행 일정과 주기. 밤에는 알림을 보내지 않습니다(사용자 규칙, main 전달).
  6. Docker 빌드 캐시처럼 다른 프로젝트와 같이 쓰는 리소스를 대상에 넣을지.
  7. 확인되지 않은 취소 작업(`interrupt_unconfirmed`, 감시자 판정 "취소 명령 뒤 실행이 멈췄습니다")을 GC가 어떻게 다룰지. 3번은 확인 중 카드 전체의 자동 닫기를 묻고, 이 질문은 취소를 보낸 작업만 묻습니다.
     - (가) 자동으로 `cancelled`로 닫음: 세션 교체 차단이 바로 풀립니다. 작업 세션이 실제로 아직 무언가를 돌리면 그 결과를 놓칠 수 있습니다.
     - (나) 후보로만 보이고 사용자가 확인한 뒤 닫음: 작업 기록은 안전합니다. 확인 전까지 교체 차단이 남습니다.
     - (다) 닫지 않고 교체 판단에서만 빼기: 작업 기록은 `unknown`으로 남고 교체는 됩니다. 상태와 판단이 다른 문제는 남습니다.
- **관련 항목:** [버그 72](#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음)(끝나지 않은 작업이 main 세션 교체를 막음), [버그 62](#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함)(이전 버전 OMO 데몬, 정리 규칙의 출처), [버그 65](#65-buildsh-잠금-감시-테스트가-실패하면-가짜-docker-프로세스가-테스트-뒤에도-남음)(테스트 잔여 프로세스), 버그 16(대기 중으로 남는 카드, `0.7.0-beta.8`에서 수정, [CHANGELOG](../CHANGELOG.md#070-beta8---2026-10-05)), [개선 14](#14-작업-감시자-개선-대기-원인하위-작업-수-복구상태-표시-보강-herdrdag-조사-반영)(작업 감시자 개선), [8번](#8-작업-감시자의-알려진-한계와-이전-앱-호환)(작업 감시자 한계).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 2026-10-13 사용자 요청(작업 8cf2c0ef command 1). 2026-10-13 10:2x KST 읽기 전용 조회: `GET /api/work-status`, `ps -axo pid,ppid,etime,rss,command`, `git worktree list --porcelain`과 `git merge-base --is-ancestor`, `du -sh`, `docker system df -v`, `docker images`. `deploy.sh:80-90`. 작업 카드 6개와 a23a41e3의 경과 시간은 main 관찰입니다.

### 70. 게이트웨이별 Android 앱 빌드와 QR 코드 내려받기 (한 폰에 앱 두 개)

- **요청:** 2026-10-13 사용자 요청. "게이트웨이에서 지그 너 프로필로 이름 지정할 수 있게 할거잖아. 그럼 그 이름으로 앱 빌드해서 게이트웨이에서 qr코드 같은걸로 앱 다운받게 구성할 수 있냐? 내가 맥북 2개라서 다른 맥북에도 지금 게이트웨이 환경 세팅하고, 지그미니 테스트 환경으로 써먹으면서 게이트웨이 연결 앱을 폰에 설치하려고 하는데, 그럼 지그미니 앱이 2개가 되는거라서 물어보는거임"
- **사용자 결정(2026-10-13):** main의 질문 "앱 2개 설치"에 사용자는 "게이트웨이별 앱 + QR로 기록 (Recommended)"을 골랐습니다. 이 항목은 기록이며, 아래 세부 설계는 결정하지 않았습니다.
- **목표:** 폰 한 대에 게이트웨이 앱 두 개를 나란히 설치합니다. 한 앱은 이 맥의 운영 게이트웨이에 연결합니다. 다른 앱은 다른 맥북의 테스트 게이트웨이에 연결합니다.
- **현재 상태(확인됨, `origin/dev` 794113d):**
  1. 앱 ID가 고정입니다. `android/app/build.gradle.kts:14`는 `applicationId = "dev.zigmini.app"`입니다. 그래서 두 번째 빌드를 설치하면 첫 번째 앱을 덮어씁니다. 빌드별 ID 접미사(`applicationIdSuffix`)나 변형(flavor)은 없습니다.
  2. 런처 이름이 고정입니다. `android/app/src/main/AndroidManifest.xml:15`는 `android:label="지그미니"`입니다.
  3. 서버 주소는 앱 안 설정입니다. 기본값은 `DEFAULT_SERVER = "http://172.30.1.75:8701"`입니다(`android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:64`). 앱은 저장된 주소 하나를 씁니다(`AppModel.kt:71-72` `serverUrl`, `:77` `UiState.serverUrl`). 앱 하나는 게이트웨이 하나에만 연결합니다.
  4. 게이트웨이에는 APK 내려받기나 QR 코드 기능이 없습니다(`src`, `web`에서 해당 코드 없음). APK는 GitHub Pre-release에 첨부합니다(`README.md:156`). 폰 설치는 맥의 adb로 `adb install -r`만 씁니다(`android/README.md:72`).
  5. 앱 빌드는 맥 호스트에서 `./android/build.sh`로 합니다. 이 스크립트는 툴체인 이미지 `zigmini-android-toolchain`으로 `docker run`을 실행합니다(`android/build.sh:21`, `:65`). 게이트웨이 컨테이너(`Dockerfile:1` `FROM oven/bun:1`)에는 Android 빌드 도구가 없습니다.
  6. LAN 포트(`https://dm.zigmini.com`으로도 공개)는 Android 앱만 받습니다. `Origin` 헤더가 있거나 앱 User-Agent(`zigmini-android/`, `src/devices.ts:65`)가 아니면 403 `app_only`입니다(`src/main.ts:472-475`). 폰 브라우저는 이 포트에서 파일을 내려받을 수 없습니다. 웹 UI 포트는 맥의 `127.0.0.1:8700`에만 열려 있습니다(`compose.yaml:9-10`, `src/main.ts:666-668`). 그래서 폰은 웹 UI 포트에도 접속하지 못합니다.
- **제안(세부 미결정):**
  1. 빌드 매개변수를 게이트웨이마다 둡니다: 앱 ID 접미사, 런처 이름(그 게이트웨이의 에이전트 이름, [개선 59](#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결)), 기본 서버 주소, 선택적 아이콘 색.
  2. 빌드는 그 게이트웨이의 맥 호스트에서 `./android/build.sh`로 합니다. 시점은 릴리스 때 또는 요청 때입니다.
  3. 게이트웨이 웹이 QR 코드를 보입니다. QR 코드는 짧은 시간만 유효한 일회용 내려받기 링크입니다. 링크는 LAN에서만 씁니다.
  4. 첫 설치에는 폰에서 "출처를 알 수 없는 앱 설치" 허가가 필요합니다.
  5. 페어링은 지금처럼 앱마다 따로 합니다.
- **제약:**
  1. 런처 이름은 빌드 때 정해집니다. 에이전트 이름을 바꾸면 런처 이름을 맞추려고 다시 빌드하고 다시 설치해야 합니다. 앱 안의 표시는 `/api/profile`을 따르면 재설치 없이 바뀝니다.
  2. 현재 규칙은 게이트웨이 경로에 대한 외부 브라우저 접근을 막습니다(앱 전용, `src/main.ts:472-475`). 내려받기 링크에는 LAN 전용 예외가 명시적으로 필요합니다. 이 예외는 사용자 결정입니다.
  3. 두 앱의 앱 ID가 다르면 같은 서명 키를 다시 써도 됩니다.
- **사용자 결정 필요(결정하지 않음):**
  1. 앱 ID와 런처 이름의 명명 방식.
  2. 내려받기를 LAN 전용으로 할지, 외부에서도 허용할지.
  3. 빌드를 릴리스 때 할지, 요청 때 할지.
  4. 다른 맥북의 테스트 게이트웨이가 자기 페어링과 폰 알림을 따로 가질지.
  5. 두 앱 아이콘의 구별 방법.
- **관련 항목:** [개선 59](#59-웹-프로필-영역에-에이전트main-프로필-추가-기본-이름-지그와-main-정체성-연결)(에이전트 이름), [개선 60](#60-에이전트지그-프로필-아이콘-편집)(에이전트 아이콘), 다른 맥북에 지그미니 테스트 환경을 두는 방향(2026-10-13 사용자 요청).
- **담당:** 미배정. **예정 버전:** 미정. **상태:** 미착수.
- **근거:** 2026-10-13 사용자 요청과 결정(작업 1f9c8238 command 1). `origin/dev` 794113d의 `android/app/build.gradle.kts:14`, `android/app/src/main/AndroidManifest.xml:15`, `AppModel.kt:64`, `:71-72`, `:77`, `src/main.ts:472-475`, `:666-668`, `compose.yaml:9-10`, `src/devices.ts:65`, `README.md:156`, `android/README.md:72`, `android/build.sh:21`, `:65`, `Dockerfile:1`.

### 71. 음성 서버(MLX·STT·TTS) 없이 게이트웨이 실행 옵션과 웹·앱 음성 기능 끄기

- **요청:** 2026-10-13 사용자 요청. "게이트웨이 작업 예정에 추가할거 또 있다. 다른 환경에서 mlx나 stt, tts 서버 활성화 안하는 옵션 추가해야됨. 비활성 시에는 호출어, 박수 감지, 음성 답변 다 비활성 시키게 해야됨, 앱도."
- **배경:** 사용자는 다른 맥북에 두 번째 게이트웨이 환경(테스트 환경)을 둡니다([개선 70](#70-게이트웨이별-android-앱-빌드와-qr-코드-내려받기-한-폰에-앱-두-개)). 그 환경은 로컬 MLX 모델 서버, STT 서버, TTS 서버 없이 실행해야 합니다.
- **현재 상태(확인됨, `origin/dev` ea1132d, 코드 읽기만 함):**
  1. **서버 시작.** launchd `com.zigmini.gateway`는 로그인할 때 `start.sh`를 실행합니다(`~/Library/LaunchAgents/com.zigmini.gateway.plist`, `RunAtLoad`). `start.sh`는 세 음성 서버를 항상 띄웁니다. 끄는 옵션은 없습니다.
     - STT 서버(mlx-whisper, `host/stt-server/server.py`, 포트 8787): `start.sh:50-57`. 최대 300초 기다리고, 준비되지 않으면 `wait_for`가 1을 돌려줍니다. `set -euo pipefail`(`start.sh:19`) 때문에 그때 `start.sh`는 멈추고 브리지와 게이트웨이를 띄우지 않습니다(추정: 코드 읽기로 판단, 실행하지 않음).
     - mlx-serve(MLX Core 앱 번들, 포트 23244): `start.sh:59-73`. 바이너리가 없으면 건너뜁니다(`start.sh:62-63`). 운영 게이트웨이는 이 서버를 부르지 않습니다. `compose.yaml:24`이 TTS 주소를 23245로 정하기 때문입니다. `src/config.ts:63`의 기본값 23244는 compose 밖 실행에만 씁니다. `stop.sh:10`은 Hermes도 이 서버를 쓴다고 적습니다.
     - 지그 음성 서버(TTS, mlx-audio, `host/tts-server/server.py`, 포트 23245): `start.sh:74-81`. STT와 같이 300초를 기다리고, 실패하면 `start.sh`가 멈춥니다(추정, 위와 같은 근거).
     - `./doctor.sh:42-52`는 세 포트가 모두 응답해야 한다고 봅니다. 서버가 없으면 "실행 중 아님"을 문제로 보고합니다.
  2. **게이트웨이 설정.** `compose.yaml:20-27`이 `ZGW_STT_*`, `ZGW_TTS_*`를 정합니다. `src/config.ts:58-68`이 이 값을 읽습니다. 제공자는 `openai-compatible` 하나뿐입니다(`src/adapters/voice/stt.ts:36-43`, `tts.ts:50-57`). "사용 안 함" 값은 없습니다. `src/main.ts:51-59`는 시작할 때 서버 상태를 확인하지 않고 어댑터만 만듭니다.
  3. **음성 API.** `src/main.ts`의 `POST /api/tts`(:590-600), `/api/transcribe`(:601-614), `/api/voice`(:615-627)는 서버가 없으면 502와 오류 문자열(예: fetch 실패, `stt_failed:<상태>`)을 돌려줍니다. 어댑터는 다시 시도하지 않습니다(`stt.ts:28-29`, `tts.ts:44-45`). `/api/voice`는 `hub.sendVoice`(`src/hub.ts:1237-1248`)로 STT를 부른 뒤 글을 main에 보냅니다. `/api/tts/summary`(:575-584)는 음성 서버가 아니라 OMO 모델로 요약합니다(`src/config.ts:68`, `src/speech-summary.ts`). `/api/tts/chunks`(:585-589)는 문장만 나눕니다.
  4. **능력 알림.** `/api/health`(`src/main.ts:501-509`)는 `stt`, `tts`에 제공자 이름만 담습니다. 서버가 살아 있는지는 담지 않습니다. `/api/version`이나 능력(capability) 엔드포인트는 없습니다. 웹과 Android는 음성 기능을 보일지 정하려고 게이트웨이에 묻지 않습니다(`web/*.js`, Android 코드에 `/api/health` 호출 없음).
  5. **웹.** 상단에 버튼 세 개가 있습니다: 박수 감지, 호출어, 음성 답변(`web/index.html:63-65`). `/tts`, `/wake`, `/clap` 슬래시 명령도 있습니다(`web/slash.js:2-8`). 각 상태는 브라우저 `localStorage`에만 저장합니다.
     - 음성 답변: 기본 꺼짐(`web/app.js:1256-1258`). 켜면 `/api/tts/summary`와 `/api/tts`를 부릅니다. 합성이 실패하면 답변마다 채팅에 오류 줄을 보입니다(`web/app.js:1329-1336` `postJson`, `:1383-1391`).
     - 호출어("헤이 지그"): 브라우저 안 VAD(음성 구간 감지, `web/vendor/`)가 말 구간을 잡고, 매 구간을 `/api/transcribe`로 보내 받아 적은 글에서 호출어를 찾습니다(`web/app.js:2050-2057`, `:2121-2150`, `web/wake.js:1`). 그래서 호출어는 STT 서버가 꼭 필요합니다. 실패하면 구간마다 "호출어 인식 실패" 오류 줄을 보입니다(`web/app.js:2125-2126`).
     - 박수 감지: 브라우저 안에서만 동작합니다(`web/clap.js`, `web/clap-worklet.js`). 서버가 필요 없습니다. 하지만 박수 두 번의 동작은 호출어 대기를 켜고 끄는 것뿐입니다(`web/app.js:2196-2200`). 마이크가 있으면 기본 켜짐입니다(`web/app.js:2241-2253`, `localStorage`가 "0"이 아니면 시작).
     - 마이크 버튼(누르고 말하기): `/api/voice`를 부릅니다. 실패하면 "음성 인식 실패" 오류 줄을 보입니다(`web/app.js:2004-2010`).
     - 숨김 방식의 선례: 브라우저에 마이크가 없으면 `no-mic` 클래스로 마이크·호출어·박수 버튼을 숨깁니다(`web/app.js:2243-2244`, `web/style.css:180`). 음성 답변 버튼에는 이런 숨김이 없습니다.
  6. **Android.** 앱에는 호출어와 박수 감지가 없습니다(`android/app/src/main`에서 `wake`, `clap`, `호출어`, `박수` 검색 결과 없음). 음성 기능은 두 가지입니다.
     - 음성 답변: 스피커 토글(`ui/Screens.kt:584`, `:653-660`), 기본 꺼짐(`AppModel.kt:177`, `KEY_TTS`). 켜면 답변마다 `ttsSummary`와 `tts`를 부릅니다(`AppModel.kt:1048-1068`). 실패하면 `io()`가 오류 안내를 보입니다(`AppModel.kt:206-220`).
     - 누르고 말하기: 녹음 뒤 `/api/voice`를 부릅니다(`AppModel.kt:1070-1088`, `ui/Screens.kt:1933`). 실패하면 같은 오류 안내를 보입니다.
  7. **서버가 없을 때의 결과(요약).** 게이트웨이 컨테이너 자체는 음성 서버 없이 뜩니다(추정: 시작 코드에 연결 확인이 없음, 실행하지 않음). 하지만 `start.sh`는 STT·지그 음성 서버를 띄우려고 기다리며, `doctor.sh`는 문제로 보고합니다. 웹과 앱은 기능 버튼을 그대로 보이고, 쓸 때마다 502 오류 안내를 냅니다. 자동 재시도는 없습니다.
- **사용자 결정(2026-10-13):**
  1. 설정 하나로 세 서버(mlx-serve, STT 서버, 지그 음성 서버)를 함께 끕니다. 서버별 설정은 두지 않습니다(작업 3f1a8371 command 3, main의 질문 "설정 개수"에 대한 답 "설정 1개로 세 서버를 같이 끔").
  2. 설정이 꺼지면 웹과 앱은 호출어, 박수 감지, 음성 답변(TTS), 마이크 입력(STT)을 모두 끕니다. 사용자 원문: "stt도 비활성이면 마이크 입력도 당연히 비활성이지"(command 2).
  3. 웹과 앱은 꺼진 기능의 버튼과 조작을 숨깁니다. 흐리게 표시하지 않습니다. 사용자 원문: "앱에서는 버튼 숨겨."(command 2).
  4. 기술적으로 가능하면 게이트웨이 재시작 없이 설정을 적용합니다. 사용자 원문: "게이트웨이 재시작 안하고 적용할 수 있으면 그렇게 적용해."(command 2). 가능한 범위는 아래 "재시작 없는 적용"에 적습니다.
- **제안(구현 설계, 세부 미결정):**
  1. 게이트웨이 설정 하나를 둡니다(예: 음성 `on`/`off`, 기본값 `on`). 기본값 때문에 이 맥의 운영 게이트웨이 동작은 바뀌지 않습니다.
  2. 설정 값은 호스트 스크립트와 게이트웨이 컨테이너가 모두 읽을 수 있는 곳에 둡니다. 예: `~/.zigmini-gateway/gateway-data/`의 작은 파일. 이 폴더는 컨테이너의 `/data`입니다(`compose.yaml:29`). 게이트웨이 DB 설정(`src/store.ts:961-965` `getSetting`/`setSetting`)에만 두면 `start.sh`가 읽을 수 없습니다. AGENTS.md 규칙에 따라 다른 프로세스는 운영 DB를 열 수 없습니다. 또 `start.sh`는 게이트웨이보다 먼저 음성 서버를 띄우므로(`start.sh:50-94`) 게이트웨이 API로도 물을 수 없습니다.
  3. 값이 `off`이면 `start.sh`는 세 서버를 띄우지 않고 기다리지도 않습니다. `doctor.sh`는 세 서버를 "꺼짐(설정)"으로 표시하고 문제로 세지 않습니다.
  4. 값이 `off`이면 게이트웨이는 STT·TTS 서버를 부르지 않습니다. 음성 API(`/api/tts`, `/api/tts/summary`, `/api/transcribe`, `/api/voice`)는 고정된 "꺼짐" 응답(예: 503 `voice_disabled`)을 줍니다. 서버 호출, 재시도, 오류 로그는 없습니다.
  5. 게이트웨이는 음성 사용 여부를 알립니다. 웹과 앱은 연결할 때 값을 읽습니다(예: `/api/health`의 `voice` 필드, 또는 `/api/profile`과 같은 방식의 새 GET). 값이 바뀌면 게이트웨이는 모든 클라이언트에 이벤트를 보냅니다. 기존 선례는 `profile.updated`입니다(`web/app.js:1208`, `AppModel.kt:408`).
  6. 값이 `off`이면 웹은 마이크, 호출어, 박수 감지, 음성 답변 버튼(`web/index.html:63-65`)을 숨깁니다. 관련 슬래시 명령(`web/slash.js:2-8`)도 목록에서 뺍니다. 마이크를 열지 않고, 실행 중인 호출어 대기와 박수 감지는 멈춥니다. 기존 `no-mic` 숨김 방식(`web/style.css:180`)을 넓혀 쓸 수 있습니다. Android는 음성 답변 토글과 누르고 말하기 버튼을 숨깁니다. 저장된 켜짐 상태(웹 `localStorage`, 앱 `KEY_TTS`)가 있어도 서버를 부르지 않습니다. 저장된 값은 지우지 않으므로, 다시 켜면 사용자의 이전 선택이 돌아옵니다.
  7. 음성 사용 여부를 모르는 이전 앱은 지금처럼 버튼을 보입니다. 이전 앱으로 꺼진 게이트웨이에서 음성 기능을 쓰면 오류 안내를 받습니다.
- **재시작 없는 적용(가능 범위):**
  1. 게이트웨이, 웹, 앱 부분은 재시작 없이 적용할 수 있습니다(추정: 설계 판단). 게이트웨이가 요청마다 설정 값을 읽고, 바뀌면 이벤트를 보내면 됩니다. 지금 게이트웨이는 STT·TTS 어댑터를 시작할 때 한 번 만듭니다(`src/main.ts:51-59`). 그래서 이 부분은 코드 변경이 필요합니다(확인됨).
  2. 호스트의 음성 서버를 켜고 끄는 일은 게이트웨이 컨테이너가 할 수 없습니다(확인됨: 세 서버는 `start.sh`가 호스트에서 띄운 프로세스입니다(`start.sh:54`, `:67-70`, `:78`). 컨테이너는 `host.docker.internal`로 HTTP만 부릅니다(`compose.yaml:21`, `:24`)). 그래서 서버 프로세스의 시작과 정지는 호스트 쪽 동작이 필요합니다. 예: `start.sh`의 다음 실행, 또는 새 호스트 명령. `stop.sh`는 omo 브리지도 끄므로(`AGENTS.md`) 이 용도로 쓸 수 없습니다.
  3. 실행 중에 `off`로 바꾸면 게이트웨이는 바로 서버 호출을 멈춥니다. 이미 떠 있는 서버 프로세스는 호스트 동작 전까지 남습니다. 실행 중에 `on`으로 바꾸면 서버가 뜨기 전까지 음성 호출은 지금처럼 실패합니다(추정).
- **사용자 결정(2026-10-13, 2차):** 위 두 질문에 대한 답입니다(main의 필수 질문, 작업 bbbd1dbb에 전달).
  1. 설정을 바꾸는 곳: "웹 화면에서도". 호스트 명령과 웹 설정 둘 다 둡니다.
  2. 실행 중에 끌 때: "바로 정지". 떠 있는 세 서버를 바로 멈추고, 켜면 다시 띄웁니다. 게이트웨이와 브리지는 다시 띄우지 않습니다.
- **구현(작업 bbbd1dbb, 설계 메모 `.omo/evidence/improvement-71/design.md`):**
  1. **설정 파일.** `~/.zigmini-gateway/gateway-data/voice-setting` 한 줄(`on`/`off`). 컨테이너에서는 `/data/voice-setting`입니다. 파일이 없거나 다른 값이면 `on`입니다. 그래서 이 맥의 운영 동작은 바뀌지 않습니다. 쓰는 쪽은 임시 파일을 쓰고 이름을 바꿉니다.
  2. **게이트웨이.** 요청마다 파일을 읽습니다(재시작 없음, `src/voice-setting.ts`). `off`이면 `POST /api/tts`, `/api/tts/summary`, `/api/transcribe`, `/api/voice`가 STT·TTS를 부르지 않고 503 `{"error":"voice_disabled"}`를 줍니다(`src/voice-api.ts`). `GET /api/settings/voice`는 `{"enabled":...}`를 줍니다. `PUT /api/settings/voice`는 웹 포트에서만 됩니다(LAN 포트는 403). 값이 바뀌면 모든 클라이언트에 `voice.updated`를 보냅니다. 호스트에서 바뀐 값은 2초마다 확인해 같은 이벤트를 보냅니다. `/api/health`에 `voice: "on"|"off"`가 생겼습니다.
  3. **호스트.** `host/voice/lib.sh`가 세 서버의 시작·정지를 맡습니다. `start.sh`는 `off`이면 세 서버를 띄우지 않고 기다리지 않습니다("꺼짐(설정)"). `doctor.sh`는 `off`이면 세 서버를 "[꺼짐(설정)]"으로 보이고 이상으로 세지 않습니다. `--fix`도 건드리지 않습니다. `./voice.sh on|off|status`는 설정을 쓰고 세 서버를 바로 띄우거나 멈춥니다. mlx-serve는 Hermes도 쓰지만 `off`이면 함께 멈춥니다(설정 1개 결정).
  4. **웹 토글을 호스트에 적용하는 주체.** `host/voice/watch.sh`(2초 폴링 bash 루프)를 launchd 에이전트 `com.zigmini.voice-watch`(KeepAlive)가 띄웁니다. 설치 스크립트는 `host/launchd/install-voice-watch.sh`입니다. 브리지 방식은 쓰지 않았습니다. 브리지 재시작·OMO 교체에 음성 서버 수명이 묶이기 때문입니다. 파일 이벤트 감시(WatchPaths)도 쓰지 않았습니다. 도커 공유 폴더와 이름 바꾸기에서 검증되지 않았고, fseventsd 부하 이력이 있기 때문입니다. 감시자가 없으면 웹 토글은 게이트웨이·웹·앱에 바로 적용되지만, 호스트 서버는 `./voice.sh`나 다음 `start.sh`까지 그대로입니다.
  5. **웹.** `off`이면 마이크, 호출어, 박수 감지, 음성 답변 버튼을 숨기고 `/tts`, `/wake`, `/clap`, `/read`를 목록에서 뺍니다. 실행 중인 호출어·박수 감지·녹음·음성 재생을 멈춥니다. `localStorage` 값은 지우지 않으므로 다시 켜면 이전 선택이 돌아옵니다. 상단에 늘 보이는 "음성 켜짐/꺼짐" 토글과 `/voice on|off` 명령이 생겼습니다(`web/voice.js`).
  6. **Android.** 연결할 때 `GET /api/settings/voice`를 읽고 `voice.updated`를 바로 반영합니다. `off`이면 음성 답변 토글과 누르고 말하기 버튼을 숨기고, `KEY_TTS`가 켜져 있어도 음성 API를 부르지 않습니다. 읽기에 실패하거나 이전 게이트웨이이면 지금처럼 켜짐으로 봅니다. 이전 앱은 지금처럼 버튼을 보이고, 꺼진 게이트웨이에서 쓰면 오류 안내를 받습니다.
- **다음 배포에 필요한 일(이번 작업에서 하지 않음):**
  1. dev→main PR을 CI 통과 뒤 머지하고, main 체크아웃에서 `git pull --ff-only`를 합니다.
  2. `./deploy.sh`를 실행합니다. 게이트웨이 API와 웹 화면이 바뀝니다. DB 이전은 없습니다.
  3. 브리지 재시작(`host/omo-bridge/restart.sh`)은 필요 없습니다. 브리지 코드는 바뀌지 않았습니다.
  4. `start.sh`, `doctor.sh`, `voice.sh`는 main 체크아웃의 파일로 다음 실행부터 적용됩니다. 별도 조치는 없습니다.
  5. 웹 토글로 호스트 서버까지 멈추고 띄우려면 그 맥에서 `host/launchd/install-voice-watch.sh`를 한 번 실행합니다(launchd 에이전트 설치, 사용자 허가 필요). 이 맥은 설정이 기본값 `on`이라 설치하지 않아도 동작이 같습니다.
  6. Android 변경은 다음 APK 설치부터 적용됩니다(릴리스 때 `versionCode` +1).
- **관련 항목:** [개선 70](#70-게이트웨이별-android-앱-빌드와-qr-코드-내려받기-한-폰에-앱-두-개)(게이트웨이별 앱), 다른 맥북에 지그미니 테스트 환경을 두는 방향(2026-10-13 사용자 요청), 사용자의 기존 박수 감지·호출어·음성 답변 설정(웹 `localStorage`, 앱 `KEY_TTS`).
- **담당:** 작업 bbbd1dbb. **예정 버전:** 다음 beta. **상태:** 구현 완료·배포 대기.
- **근거:** 2026-10-13 사용자 요청(작업 3f1a8371 command 1)과 사용자 결정(command 2, 3, 작업 bbbd1dbb command 1). 구현 검증 증거: `.omo/evidence/improvement-71/`(test-all.log, android-test-summary.txt, qa-summary.md), `.omo/evidence/mutation/*voice*`. `origin/dev` ea1132d의 `start.sh:19`, `:50-94`, `compose.yaml:29`, `src/store.ts:961-965`, `web/app.js:1208`, `AppModel.kt:408`, `stop.sh:10`, `doctor.sh:42-52`, `compose.yaml:20-27`, `src/config.ts:58-68`, `src/main.ts:51-59`, `:501-509`, `:575-627`, `src/hub.ts:1237-1248`, `src/adapters/voice/stt.ts:28-43`, `src/adapters/voice/tts.ts:44-57`, `web/index.html:63-65`, `web/slash.js:2-8`, `web/app.js:1256-1258`, `:1329-1336`, `:1383-1391`, `:2004-2010`, `:2050-2057`, `:2121-2150`, `:2196-2200`, `:2241-2253`, `web/style.css:180`, `android/app/src/main/kotlin/dev/zigmini/app/AppModel.kt:177`, `:206-220`, `:1048-1088`, `ui/Screens.kt:584`, `:653-660`, `:1933`. 이 맥의 리슨 포트(2026-10-13 `lsof`): 23244 `mlx-serve`, 23245·8787 python.

### 76. 웹·앱 작업 상태창의 작업 카드에서 작업 ID 복사

- **요청:** 2026-10-13 사용자 요청. "게이트웨이 기능 추가하자. 웹이랑 앱에서 작성 상태창에 있는 작업 카드들 id값을 얻는 기능을 추가하고 싶은데, 지금 웹에서는 우클릭 시키면 되고, 앱은 어떻게 추가하면 좋을지 고민해봐". "작성 상태창"은 작업 상태창을 뜻합니다.
- **사용자 결정(2026-10-13, main의 질문에 대한 답):**
  1. 앱 방식: "이름 표시에 ID 복사 버튼 (Recommended)".
  2. 시점: "패치 예정에 기록만". 구현은 나중에 별도 지시로 합니다.
- **복사할 ID:** 게이트웨이 작업 ID(UUID 전체)입니다. main이 작업 도구에서 쓰는 ID와 같습니다. 작업 상태의 작업 항목은 이 값을 `id`로 보냅니다(`src/work-status.ts:184`, `id: work.id`). 화면에 줄인 ID가 아니라 전체 값을 복사합니다.
- **현재 상태(확인됨, `origin/dev` a01b415, 코드 읽기만 함):**
  1. **웹 작업 카드.** 작업 상태 영역은 `web/app.js:138-256`이 관리합니다. 카드는 `#work-status-graph` 안의 SVG `g.ws-node`입니다(`web/index.html:30`, `web/workstatus.js:512-534`). `#work-status-list`는 화면 낭독기 전용 목록입니다(`web/index.html:33`, `class="sr-only"`). 카드에는 마우스 올림·포커스 때 이름 풍선(`:522-525`)이 있습니다. 끝난 작업 카드는 클릭과 Enter·Space로 칸을 비웁니다(`:526-533`, `web/app.js:149-163`). 카드에 `contextmenu` 처리는 없습니다. 그래서 지금 우클릭하면 브라우저 기본 메뉴가 열립니다. 카드 요소에는 작업 ID 속성이 없고, `data-key`(`work:<ID>`)만 있습니다(`web/workstatus.js:513`).
  2. **웹 선례.** 채팅 메시지는 `contextmenu`에서 기본 메뉴를 막고 참조를 추가합니다(`web/app.js:1558-1563`).
  3. **Android 작업 칩.** `ui/WorkStatus.kt`의 칩은 `combinedClickable`을 씁니다(`:558-565`). 누르기는 끝난 작업의 칸을 비웁니다("칸 비우기", `:385`, `:564`). 길게 누르기는 이름 풍선을 켜고 끕니다("이름 보기", `:386`, `:564`). 이름 풍선(`NameBubble`, `:602-623`)은 제목과 메모만 보입니다. 풍선을 누르면 풍선이 닫힙니다(`:614`). 풍선에 작업 ID와 버튼은 없습니다.
  4. **Android 복사 선례.** 채팅 복사는 `LocalClipboard`와 `ClipEntry`를 씁니다(`ui/Screens.kt:1781-1792`).
- **제안(사용자 결정 범위):**
  1. **웹.** 작업 상태 화면에서 작업 카드를 우클릭하면 전체 작업 ID를 클립보드에 복사합니다. 복사 뒤 짧은 "복사함" 안내를 보입니다. 카드 위에서는 브라우저 기본 메뉴를 열지 않습니다.
  2. **Android.** 지금의 누르기(칸 비우기)와 길게 누르기(이름 보기)는 그대로 둡니다. 이름 풍선의 이름 옆에 "ID 복사" 버튼을 더합니다. 버튼을 누르면 전체 작업 ID를 복사하고 안내를 보입니다. TalkBack은 이 버튼을 동작으로 알립니다.
  3. **이전 앱.** 이전 앱은 바뀌지 않습니다. 게이트웨이 API 변경은 필요 없습니다(추정: 작업 ID가 이미 작업 상태 항목에 있음).
- **미정(사용자 결정 없음, 구현 지시 때 정함):**
  1. 웹 파티클 허브(`web/workstatus-gl.js`)나 다른 그래프 요소도 우클릭에 반응할지, 작업 카드만 반응할지.
  2. 웹에서 우클릭이 없는 경우(키보드, 터치 폰 화면)의 복사 방법.
  3. 웹 안내의 위치와 표시 시간, Android 안내의 형태(스낵바 등).
  4. 웹 클립보드 API(`navigator.clipboard`)는 보안 연결(HTTPS 또는 localhost)에서만 동작합니다. 일반 HTTP 주소로 열었을 때의 대체 방법(추정: 접속 경로에 따라 필요).
  5. 이름 풍선 안에 전체 ID 글자를 보일지, 버튼만 둘지.
- **테스트 계획(나중 구현용 초안):** 웹 단위 테스트로 카드 우클릭 때 기본 메뉴를 막고 전체 ID를 복사하는지 확인합니다. Android Robolectric 테스트로 이름 풍선의 "ID 복사" 버튼, 클립보드 값, TalkBack 동작을 확인합니다. 새 테스트의 20% 이상을 뮤테이션 감시 테스트로 지정합니다([개선 44](#44-새-테스트의-20-이상을-뮤테이션-감시-테스트로-지정하고-실행마다-무작위-코드-변이로-검증)).
- **구현(작업 3737b255, 2026-10-13, 브랜치 `feat/work-id-copy-3737b255`):** 미정 항목은 main의 선택대로 정했습니다.
  1. **웹 반응 범위.** 작업 카드(`g.ws-node`, `data-key`가 `work:<ID>`)만 우클릭에 반응합니다. 지그 허브, 사용자 카드, 빈 칸과 파티클 허브는 브라우저 기본 메뉴를 그대로 엽니다. 카드에서는 기본 메뉴를 막고 전체 ID를 복사합니다. 처리는 `web/workid.js`의 `setupWorkIdCopy`가 `#work-status-graph`에서 한 번 받습니다(`web/app.js`).
  2. **키보드.** 포커스된 카드에서 ContextMenu 키나 Shift+F10이 만드는 `contextmenu` 이벤트도 같은 복사를 합니다.
  3. **웹 안내.** 기존 복사 안내 자리(화면 아래 가운데, `.copy-toast`)에 "ID 복사함"을 1.5초 보입니다.
  4. **클립보드.** `navigator.clipboard.writeText`를 먼저 씁니다. 없거나 실패하면(일반 HTTP 주소) 숨긴 textarea와 `document.execCommand("copy")`로 복사합니다. 둘 다 실패하면 "복사 실패: <ID>"를 8초 보입니다. 이 안내는 마우스로 ID를 선택할 수 있습니다.
  5. **Android.** 누르기(칸 비우기)와 길게 누르기(이름 보기)는 그대로입니다. 이름 풍선의 이름 옆에 "ID 복사" 버튼을 더했습니다. 풍선에는 전체 ID 글자를 보이지 않습니다. 버튼은 `LocalClipboard`와 `ClipEntry`로 복사하고 Toast "ID 복사함"을 보입니다(채팅 자동 복사와 같은 Toast 방식). 풍선은 열린 채로 둡니다. TalkBack은 버튼(Role.Button)과 동작 이름 "작업 ID 복사"를 읽습니다(`ui/WorkStatus.kt` `CopyIdButton`). 버튼 높이는 제목 한 줄 높이(약 20dp)입니다. 48dp로 하면 좁은 화면(320x640)에서 풍선이 아래 카드를 덮어 그 카드의 길게 누르기를 막았습니다(기존 `WorkStatusScreenTest.watcherNotesStayInsideTheNarrowScreen` 실패로 확인).
  6. **게이트웨이 API.** 바꾸지 않았습니다. 작업 상태 항목의 `id`(`src/work-status.ts:184`)를 그대로 씁니다. 이전 앱은 바뀌지 않습니다.
  7. **한계.** 웹을 터치 폰 화면으로 열면 우클릭이 없어 복사 방법이 없습니다(이번 범위에서 새 제스처를 만들지 않음). 실제 키보드의 ContextMenu 키·Shift+F10 입력은 macOS headless Chrome에서 이벤트를 만들지 않아, 시각 QA에서는 포커스된 카드에 `contextmenu` 이벤트를 보내 확인했습니다.
  8. **검증.** 웹 단위 테스트 `test/unit/work-id-copy-web.test.ts`(10개, 그중 감시 테스트 7개는 `work-id-copy-web.guards.ts`), 뮤테이션 `test/mutation/work-id-copy-web.test.ts`(`web/workid.js` 후보 23개). Android Robolectric `WorkStatusScreenTest`에 2개를 더했습니다. 시각 QA 스크린샷은 `.omo/evidence/improvement-76/`에 있습니다. dev 머지 전 결과(최신 `origin/dev` c10d405를 머지한 트리 2778253): `bun run test:all` 통과(단위 886, 연동 97, 타입 검사; `ZGW_OMO_BIN`은 `./check-omo.sh 5.1.30`으로 만든 격리 후보 5.1.30-zgw). `bun run test:mutation` 20개 파일 통과(개선 76 시드 621418996, 12/12). `./android/build.sh test` 통과(core 83, app 204, 건너뜀 1; 그 뒤 머지로 바뀐 Android 파일 없음). 기능 커밋 6170d18.
- **담당:** 작업 3737b255. **예정 버전:** 다음 운영 배포(미배정). **상태:** 구현 완료·배포 대기(`./deploy.sh`와 APK 설치 필요).
- **근거:** 2026-10-13 사용자 요청과 결정(작업 9cd1eab3 command 1). `origin/dev` a01b415의 `src/work-status.ts:184`, `web/index.html:30`, `:33`, `web/app.js:138-256`, `:1558-1563`, `web/workstatus.js:464-534`, `android/app/src/main/kotlin/dev/zigmini/app/ui/WorkStatus.kt:384-390`, `:558-565`, `:602-623`, `ui/Screens.kt:1781-1792`.

### 77. 게이트웨이 무중단 버전 업그레이드 (실행 세대 2개와 세션 이관)

- **요청:** 2026-10-13 사용자 요청. "그리고 가장 중요한 게이트웨이 무중단 버전 업그레이드 어떻게 적용할지 계획 세워봐라. 지난번 내 아이디어는 브리지인지 게이트웨이를 2개 띄워서 세션을 관리하는걸 새 버전으로 이관한뒤 이전 버전을 종료시키는 방법을 이야기 했었다."
- **현재 문제(확인됨):** 브리지 코드나 OMO 버전을 바꾸려면 `host/omo-bridge/restart.sh`로 브리지와 OMO를 함께 다시 뛰웁니다. 이때 진행 중인 OMO 턴과 하위 작업이 모두 끊깁니다. 대기 중인 필수 질문도 사라집니다(버그 69, 수정은 배포 대기). 10-13 07:20 재시작 전에 main이 작업을 멈추고 뒤에 다시 시작했습니다.
- **계획:** [`.omo/plans/gateway-zero-downtime-upgrade.md`](../.omo/plans/gateway-zero-downtime-upgrade.md).
- **권장안(계획 1·4절):** 브리지+OMO 쌍(실행 세대)을 다른 포트에 하나 더 뛰웁니다. 게이트웨이는 두 세대에 붙고, 새 세션은 새 세대에 엽니다. 기존 세션은 턴과 턴 사이(안전 지점)에서 닫고 같은 세션 파일을 새 세대에서 다시 엽니다. 모두 옮기면 이전 세대를 끕니다. 게이트웨이 컨테이너 2개안은 SQLite 단일 기록자 규칙 때문에 권장하지 않습니다.
- **단계(계획 6절):** 0 실험과 선행 배포(버그 32·69·62), 1 컨테이너 교체 끊김 줄이기, 2 슬롯 구조, 3 게이트웨이 다중 세대 연결, 4 세션 이관, 5 `upgrade.sh`와 배수 종료.
- **사용자 결정(2026-10-13, 작업 f3f6b2fe command 2):**
  1. 방식: "실행 세대 2개 방식 (Recommended)".
  2. 1단계 순서: "먼저 따로 (Recommended)". 컨테이너 교체 개선을 먼저 따로 출하합니다.
  3. 겹침 시간: "상황 따라 다르게 적용해야함, 리소스가 충분할 때는 6시간, 아닌 경우 1시간". "충분" 판정(메모리 압박 단계, 쓸 수 있는 메모리, 두 세대 RSS 합, 스왑 증가)은 계획 5.9절에 있습니다. 상태: 사용자 확정 (2026-10-13, "제안 기준 그대로 (Recommended)"); 0단계 실험 4의 메모리 실측 뒤 수치를 다시 맞춤.
  4. 필수 질문: "질문이 게이트웨이의 db로 적재되지 않나? 바로 이관 시킨뒤에 그걸 활용하는 방법은 없음?" 답: 가능합니다(계획 5.8절). 기본 처리를 "바로 이관 + DB 기록으로 재연결"로 바꿉니다. OMO 패치(`close_session`이 필수 질문에 중단 기록을 남김)와 게이트웨이의 이관 중 답 보관·재연결이 더 필요합니다.
- **남은 결정(계획 9절):** `check-omo.sh --accept`의 뜻, 자동 되돌리기 기준.
- **관련 항목:** [버그 32](#32-필수-질문-대기-중-omo가-두-번-재시작되면-질문을-다시-만들지-않음)·[69](#69-omo가-정상-종료sigterm로-재시작되면-대기-중인-필수-질문이-첫-재시작에서-사라짐)(선행 조건), [62](#62-고아가-된-이전-버전-omo-rpc-호스트-데몬이-브리지-재시작과-omo-교체-뒤에도-남아-메모리를-차지함)·[개선 66](#66-게이트웨이-리소스-정리gc)(이전 세대 정리, 겹침 중 GC 제외 규칙), [72](#72-main-세션이-10-01-뒤로-교체되지-않음-끝나지-않은-작업이-교체를-막고-상태-화면은-그-작업을-보이지-않음)(이관은 끝나지 않은 작업에 막히지 않음), [73](#73-운영-omo보다-새-omo가-공유-thread-gateway-스키마를-올리면-운영-omo가-세션을-등록하지-못함)(겹침의 위험 요인), [개선 71](#71-음성-서버mlxstttts-없이-게이트웨이-실행-옵션과-웹앱-음성-기능-끄기)(`start.sh` 변경 순서).
- **예정 버전(사용자 결정 2026-10-13, 작업 f3f6b2fe command 3):** "무중단 업데이트 기능 추가했을 때 0.8.0의 베타로 버전 올리자".
  1. 무중단 업그레이드가 들어가는 첫 릴리스는 `0.8.0-beta.1`입니다.
  2. 그 전 릴리스는 `0.7.0-beta.N`을 유지합니다. 다음 미사용 번호는 `0.7.0-beta.13`입니다.
  3. Android `versionCode`는 버전과 관계없이 릴리스마다 계속 +1 합니다.
  4. 이 변경은 사용자가 정한 MINOR 올림(0.7 → 0.8)입니다. 1.0이 아닙니다.
- **담당:** 미배정. **예정 버전:** 0.8.0 (첫 릴리스 0.8.0-beta.1). **상태:** 미착수(계획 작성, 구현은 별도 지시 필요).
- **근거:** 작업 f3f6b2fe command 1. 계획 문서 10절의 `origin/dev` c588b3b 파일·행과 설치본 OMO `5.1.30-zgw`의 `dist/modes/rpc/host-handoff.js`, `multi-session-host.js`, `session-drain.js`.

## 운영 메모 (제품 버그 아님)

### 맥 adb 서버(포트 5037)로 무선 페어링·연결이 실패함

- **증상:** 맥에서 2026-09-26부터 떠 있는 adb 서버(포트 5037)는 휴대폰 무선 페어링·연결에서 `No route to host` 또는 `protocol fault`로 실패합니다. 작업 셸에서 띄운 별도 서버(`adb -P 5038`)는 성공합니다.
- **원인:** 추정. macOS 로컬 네트워크 권한(미확인).
- **현재 우회:** `android/README.md`의 별도 포트 adb 서버 절차(`adb -P 5038`)를 씁니다. 쓴 5038 서버는 작업 뒤 끕니다.
- **근거:** 배포 작업 837b46be, 릴리스 작업 2eb14a0d, 앱 설치 작업 9368a061 보고.
