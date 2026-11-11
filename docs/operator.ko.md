[English](operator.md) | 한국어

# zigmini-gateway 운영·개발 안내

이 문서는 이 저장소의 운영자와 개발 에이전트를 위한 안내입니다. npm으로 설치한 운영 게이트웨이, 배포, 브리지, 브랜치·릴리스 규칙, 테스트를 다룹니다. npm으로 설치하는 사용자 안내는 [README](../README.ko.md)에 있습니다. 이 문서의 코드 경로(`host/...`, `src/...` 등)는 저장소 루트 기준입니다.


zigmini(자비스 역할의 개인 AI 어시스턴트)의 게이트웨이입니다. 클라이언트와 실행 코어인 엔진 사이에서 대화 라우팅, 이벤트 기록, 승인 중계, 음성 인식을 맡습니다. 설계는 `docs/design-v0.md`를 보세요.

지금 들어 있는 것:
- 게이트웨이 (Bun + TypeScript, launchd 에이전트 `com.zigmini.gateway`)
- Discord 비슷한 웹 개발용 채팅 클라이언트 (게이트웨이가 직접 제공)
- 호스트 STT 서버 (mlx-whisper, OpenAI 호환 `/v1/audio/transcriptions`)
- 엔진 브리지: 엔진을 플러그인까지 실린 네이티브 RPC 모드로 띄우고, 게이트웨이가 붙을 수 있게 토큰 인증 WebSocket으로 열어 줌 (launchd 에이전트 `com.zigmini.bridge`)
- 독립 작업 세션: 작업과 명령을 SQLite에 먼저 기록하고, main 대화와 별도로 실행·보고
- 웹·Android 확인함: 미답변 질문, 만료된 요청, 전달 확인이 필요한 답변을 대화 기록과 별도로 조회

Discord 봇은 아직 없습니다.

## 앱 알림 수준

웹 설정과 매뉴얼 버튼이 있는 Android 설정창은 게이트웨이에 저장한 값 하나를 바꿉니다.
값은 `inbox-only`(기본)와 `all-replies` 두 가지입니다.
`GET/PUT /api/settings/notifications`는 `{ "mode": "inbox-only" }` 또는
`{ "mode": "all-replies" }`를 사용합니다. 신뢰한 웹 포트와 등록된 앱이 값을 바꿀 수 있습니다.
저장에 성공하면 `notifications.updated`를 보내며, 클라이언트는 재연결 후 다시 읽습니다.
게이트웨이마다 값을 따로 저장하고 재시작 후에도 유지합니다. 폰에 별도 설정값을 두지 않습니다.
앱 헤더의 상태 태그를 짧게 누르면 이 설정창이 열립니다.
두 선택기는 매뉴얼 위에 있으며 작업 상태 화면에는 없습니다.
저장에 실패하면 마지막으로 확인된 선택을 유지하고 "다시 시도"를 표시합니다.

## 화면 언어

`GET/PUT /api/settings/language`는 게이트웨이 전체의 화면 언어 `{ "language": "en" }` 또는 `{ "language": "ko" }`를 읽고 바꿉니다. 값은 설치 마법사가 쓰는 게이트웨이 홈의 `language` 파일(`~/.zigmini/language`)에 저장합니다. 파일이 없거나 값이 잘못되면 영어입니다. 바꾸면 `ui-language.updated`를 보냅니다. 게이트웨이 서버도 사람이 읽는 고정 문구를 이 언어로 씁니다(개선 253): HTTP `message` 필드, 채팅 안내와 오류, 업데이트 진행과 결과, 알림 제목, `/version`·`/usage` 답과 슬래시 명령 설명입니다. 서버는 문구를 만들 때마다 파일을 읽으므로 재시작이 필요 없습니다. 기계가 읽는 값(`error`/`code` 필드, 이벤트 종류), 엔진에 보내는 글, 로그, 터미널 CLI 출력은 바뀌지 않습니다. 프로필 기본 이름도 언어를 따릅니다("Me"/"나", "Zig"/"지그"). 사용자가 정한 이름은 그대로 둡니다.
활성화할 때 저장된 네이티브 이력을 로컬에서 읽습니다.
이를 위해 비활성 세션을 열거나 전체 이력을 RPC로 전송하지 않습니다.
기존 답장은 다시 알리지 않고 연결이 끊긴 동안 저장된 새 답장은 복구합니다.

모든 답장은 main·작업 에이전트의 개별 완성 메시지를 포함하며 기존 확인 요청 알림도 유지합니다.
스트리밍 조각과 사용자 메시지는 알리지 않습니다.
명시적 `/api/notify`, 일정, 진동 전용 정책은 그대로입니다.
새 게이트웨이와 새 앱을 함께 사용합니다. 이 기능을 시험할 때 운영 알림을 보내지 않습니다.

## 구성

```
브라우저 (http://127.0.0.1:8700)
   │ WebSocket /ws, POST /api/voice
게이트웨이 ─────────────────────────────────┬─ omo 브리지  ws://127.0.0.1:18990 (토큰 인증) ── unix 소켓 ── omo --mode rpc (플러그인 포함)
                                              └─ STT 서버        http://127.0.0.1:8787/v1
```

## 처음 한 번 준비

1. **전역 omo에 모델 인증과 기본 모델 설정.** 게이트웨이도 평소 CLI가 쓰는 `~/.omo/agent`의 인증·모델·확장 설정을 공유합니다. 일반 omo에서 로그인하면 됩니다.
   ```sh
   omo
   ```
   `zigmini migrate`로 옮긴 설치는 대화 기록을 옛 세션 폴더에 그대로 둡니다. DB가 세션 파일의 절대 경로를 저장하기 때문입니다(`~/.zigmini/config.env`의 `ZGW_OMO_SESSION_DIR`). 게이트웨이는 세션을 열 때 `ZGW_OMO_PERMISSION_PRESET` 프리셋을 직접 지정합니다. 운영 설치는 `zigmini setup`이 `full-access`를 써 두므로 도구를 쓸 때 권한 요청 카드가 뜨지 않습니다. 엔진 5.1부터 이 프리셋이 실제로 적용되므로, `read-only`로 바꾸면 읽기 외 도구마다 권한 카드가 뜹니다.

   웹·앱에서 고른 모델은 게이트웨이 DB에 별도로 저장하고 열린 대화와 이후 생성되는 세션에 적용합니다. 새로고침·재시작·세션 교체 후에도 유지되며, 전역 omo의 기본 모델은 바꾸지 않습니다. 이를 위해 브리지가 `model-control.ts`를 실행 인자로만 로드하고 세션 전용 모델 변경 API를 사용합니다. 전역 확장 설정에는 등록하지 않습니다.

   `omo app-server`가 아니라 네이티브 RPC를 쓰는 이유: app-server 모드는 엔진 플러그인 없이 떠서 Anthropic 구독 모델을 못 쓰고, 플러그인을 붙이면 크래시합니다(엔진 5.0.0-0.beta.90).
2. **(선택) 뱅크 시스템 연결.** 전역 omo에 이미 연결했다면 같은 확장·MCP 설정을 사용합니다. 새로 연결할 때는 `zigmini integrations install --tool omo --mcp-file ~/.omo/agent/mcp.json --settings-file ~/.omo/agent/settings.json ...`를 쓰고, 브리지를 띄울 때 `ZIGMINI_HOME`, `ZIGMINI_SCOPE`, `ZIGMINI_CONNECTION`을 환경변수로 넘깁니다. 홈 경로는 심볼릭 링크가 아닌 실제 경로여야 합니다.

## 실행

운영 설치와 실행은 npm 패키지로 합니다. 설치 절차는 [README의 "설치"](../README.ko.md#설치)입니다.

```sh
zigmini start                      # 게이트웨이와 브리지를 launchd에 등록하고 시작
zigmini status                     # launchd 상태, health, 권한 동의 상태
zigmini doctor                     # 전체 점검. --fix는 이상 있는 launchd 에이전트만 다시 띄움
zigmini restart [gateway|bridge]   # 다시 시작
zigmini stop                       # 게이트웨이와 브리지 종료. 진행 중인 엔진 작업도 끝남
```

사용자 메시지 보안검사는 기본으로 켜져 있고 웹이나 앱 설정의 "엔진으로 가는 메시지 검사" 스위치로 끄고 켭니다. 결과물 검사 스위치와 형식 검증 도구 줄(스위치와 설치 버튼)은 README의 "보안검사"에 있습니다. 보류한 메시지는 게이트웨이 메모리에만 있어 재시작하면 보내지 않고 버립니다. 자세한 내용은 README의 "보안검사"입니다. 음성 서버(STT, TTS)는 웹 화면의 "음성 설치"와 "음성 켜짐/꺼짐"으로 설치하고 켜고 끕니다. 로그는 `~/.zigmini/logs`의 `gateway.log`, `bridge.log`, `updater.log`입니다. 그다음 브라우저에서 http://127.0.0.1:8700 을 엽니다.

개발 중에는 운영 홈(`~/.zigmini`)과 운영 포트를 쓰지 않습니다. 임시 홈(`ZIGMINI_HOME`)과 다른 포트로 띄웁니다. 계약 테스트 하네스(`test/contract/harness.ts`)가 그 예입니다. 운영 `ZGW_*`·`ZIGMINI_*` 변수는 테스트 셸에서 지웁니다(버그 97).

### 게이트웨이가 다시 떴을 때 작업 이어가기

게이트웨이는 엔진 세션을 `retain_on_disconnect`로 열기 때문에, 게이트웨이가 재시작돼도 엔진은 하던 작업을 계속합니다. 다시 뜬 게이트웨이는 엔진에 붙자마자 기록상 끝나지 않은 턴이 있는 대화를 같은 세션 경로로 다시 열어 이렇게 처리합니다.

- 아직 진행 중: 그 세션에 다시 붙어 이후 답을 그대로 이어 받습니다.
- 꺼져 있던 동안 끝남: 세션 기록에서 못 받은 답을 채우고 턴을 마무리합니다.
- 엔진 쪽에서도 끊김(브리지 재시작 등): "끊긴 지점부터 이어서 하라"는 지시를 자동으로 보냅니다. 한 지시당 최대 2번까지만 하고, 그래도 안 끝나면 알림을 남기고 멈춥니다.

놓친 답은 세션 항목 id 커서(`conversations.omo_cursor`)를 기준으로 찾습니다. 채팅 화면에는 회색 알림 줄로 무엇을 했는지 표시됩니다.

작업 세션의 복구는 위 main 대화의 이어하기와 구분합니다. 게이트웨이의
요청자 연결 ID는 DB에 보존하며, 브리지는 프런트 연결이 바뀌어도 기존 native
요청자 연결과 미답변 UI 요청을 유지합니다. 소유권 복구가 끝난 뒤 UI 요청을
다시 전달합니다. native 호스트 자체가 사라지면 작업과 승인 소유권을 `unknown`
또는 `needs_review`로 남기며, 이전 승인이나 이미 접수된 작업 명령을 재실행하지
않습니다.

프런트 전송에 backpressure가 걸리면 브리지는 크기 제한이 없는 pending frame
하나를 별도로 보존하고, 그 뒤의 추가 backlog만 8 MiB로 제한합니다. 따라서
8 MiB보다 큰 응답 하나는 순서를 유지한 채 전달할 수 있지만, 먼저 보류된 큰
frame이 빠지기 전에 또 다른 큰 frame이 도착하면 응답을 버리거나 제한을 늘리지
않고 `gateway_frontend_backpressure`로 연결을 끊습니다. 여러 큰 응답을 동시에
요청하면 여전히 이 제한에 걸릴 수 있습니다.

### 작업 중인 세션 유지

게이트웨이는 두 경우에 main 대화의 세션 파일을 새 파일로 바꾸고 인계 메모를 넘깁니다.
나이 교체(세션이 6시간을 넘고 대화가 20분 조용함)와 수동 교체("새 세션")입니다.
둘 다 main 턴이 도는 동안과 main의 열린 대화상자·질문이 있는 동안만 기다립니다.
브리지도 결과가 없는 도구 호출이나 살아 있는 비동기 일(하위 작업, 분리된 eval 셀,
백그라운드 터미널, monitor)이 있으면 기다립니다. 끝나지 않은 작업, 보고하지 않은 작업
결과, 받은편지함 결정은 교체를 막지 않고 새 세션으로 넘어갑니다(인계 메모,
`ZGW_WORK_STATE`, 작업 알림 한 번). 지금 교체를 막는 것은 `/api/health`의
`rotation`에 보입니다.

수동 교체는 main 차례에 남은 것이 찌꺼기뿐이면 진행합니다. 찌꺼기는 압축 미완료로
엔진이 거절한 메시지(게이트웨이가 그 입력을 닫고 다시 보내지 않음), 어떤 엔진 실행도
쓰지 않는 입력, 보내기가 끝난 작업 알림입니다. 이때도 엔진이 실행 중인 차례, 압축,
재시도, 대기 입력, 질문이 없고 소유권이 확인돼야 합니다. 찌꺼기는 `interrupted`로 닫고
다시 보내지 않습니다. 자동 교체(나이, 크기, 압축 횟수)는 지금처럼 기다립니다.

컨텍스트 정리는 엔진의 native 자동 컴팩션에 맡깁니다. 컴팩션이 한 번 실패하거나
취소되면 같은 세션을 유지하고 기존 입력을 재전송하지 않습니다. 같은 세션의 차단형
컴팩션이 2번 연속 실패하면(요청 ID마다 1번씩 셈, 성공하면 초기화, 취소는 세지도 초기화하지도
않음) 게이트웨이가 이전 세션을 기다리지 않고 새 세션을 엽니다. 이전 세션은 먼저
대화에서 떼어내므로 늦은 출력이 대화에 들어오지 않고, 중단과 닫기를 한 번씩 시도합니다.
그 파일은 디스크에 남습니다. 인계 메모에는 그 파일 경로와 최근 대화만 넣습니다. 더 필요하면
파일 끝부분만 읽습니다. 작업, 결정, 아직 보내지 않은 메시지는 넘어가고, 거절된
메시지와 과거 답·허가는 다시 실행하지 않습니다. 준비 상태를 제공하지 않는 이전 실행
환경은 유휴로 추정하지 않고 기존 세션을 유지합니다.

메인과 작업의 `open_session` 요청은 모두 기존 `promptSurface: "app"` 필드를 지정합니다. 그래서 엔진은 각 세션의 프롬프트를 터미널이 아니라 앱 화면용으로 만듭니다. 새 설정이 아니며 모델 프리셋을 바꾸지 않습니다. 응답은 웹·Android 채팅 화면에 맞춰지지만, 모든 모델 응답이 유효한 JSON 같은 요청 형식을 지킨다고 보장하지 않습니다. 압축 실패 복구, 명시적 재시도, 제공자 격리와 설정 우선순위는 아래 설명대로 유지합니다.

### 요약 모델과 실패 복구

개발 엔진 `5.1.51-zgw.4`는 엔진 카탈로그와 두 번들 런타임 카탈로그에
`chatgpt-subscription/gpt-6.1-terra`(**GPT-6.1 Terra**)를 추가합니다.
아래 요약 동작과 기본 모델, 프로필, 카테고리 배정은 바뀌지 않습니다.
`dev` push만으로 설치되지는 않으며, 이후 게이트웨이 업데이트에 포함됩니다.

1.0.0-beta.1은 OMO `5.1.51`, senpi `2026.10.27-1`, 패치 엔진 `5.1.51-zgw` 개정 3(불변 빌드 `5.1.51-zgw.3`)을 선택합니다. 0.9.0-beta.3은 `5.1.48-zgw.3`을 출하했습니다.
대화 스키마 10을 지원합니다. 후보는 게이트웨이 패치 동작 열한 개를 유지합니다.
동봉한 매니페스트가 정확한 파일을 고정합니다.
이전 0.9.0-beta.1의 `5.1.44-zgw`는 스키마 7까지만 지원하므로 기존 스키마 10 저장소에서 시작할 수 없습니다.
설치기는 원본 OMO 번호뿐 아니라 패치 매니페스트의 개정 번호도 사용합니다.
`zigmini setup`과 `zigmini update`가 해당 개정판을 설치하고 기본 동작을 확인한 뒤 선택합니다.
릴리스 발행은 설치된 게이트웨이와 엔진을 바꾸지 않습니다. 맥은 업데이트할 때까지 현재 엔진(예: 0.8.0-beta.7의 `5.1.35-zgw.8`)을 유지합니다.
가짜 제공자를 사용한 로컬 검사로 실제 제공자의 안정성을 입증하지는 않습니다.
보안검사는 제출 파일과 버그 205에서 승인한 보존 ref·HEAD·공유 이력을 검사합니다.
과거 PR 1~19 전용 이력(14922건)은 보류 상태이며 해소된 것이 아닙니다.
이번 릴리스에 한해 소유자의 작업 지시가 필수 GitHub CI를 로컬 검사로 대신합니다. 이 대체는 그대로 기록하며 CI 통과로 쓰지 않습니다.

저장 형식이 대상 엔진의 지원 범위보다 새롭다고 확인되면 설치 전에 거부합니다.
강제 실행이나 스키마 확인으로 이 거부를 우회할 수 없습니다.
설치기는 선택 링크를 바꾸기 전에도 실제 후보를 검사합니다.
새 브리지의 시작 거부는 슬롯·엔진·시작 시각을 맞춰 원인을 전달합니다.
확정된 거부를 일반적인 90초 시간 초과로 바꾸지 않습니다.
격리 smoke 결과와 대상 저장소의 호환 판정은 별도로 기록합니다.
공유 에이전트 폴더를 유지하며 새 폴더나 초기화가 필요하지 않습니다.
스키마 7 엔진으로 되돌려도 스키마 10 저장소를 읽을 수는 없습니다.
RPC 연결 생존은 저장소 정상 동작과 별개입니다.

이전 `0.8.0-beta.7` 패키지 매니페스트는 글쓰기 규칙, 압축, 턴 통계를 합친 엔진 `5.1.35-zgw.8`(OMO `5.1.35`, senpi `2026.10.16`, 대화 스키마 7)을 선택했습니다.

`compaction.model`은 선택 설정입니다. 값이 없거나 `"auto"`이면 게이트웨이에 저장된 기본 제공자가 아니라 현재 세션의 제공자 안에서 적합한 모델을 고릅니다. 기존 설정을 포함한 `provider/model` 직접 지정은 그대로 유지합니다. 다른 제공자를 직접 지정하면 요약 대상 대화를 그 제공자로 전송합니다. 직접 지정한 모델이 잘못되었거나 사용할 수 없으면 실패합니다. 제공자나 모델을 몰래 바꾸지 않습니다. 전역 → 신뢰한 프로젝트 → 실행 중 설정의 우선순위는 유지합니다. `"auto"`는 앞선 고정 설정을 덮을 수 있습니다.

Claude 구독에서 `"auto"`는 가장 새 Sonnet(지금은 Sonnet 5.5)을 먼저 씁니다. 그다음 세션의 main 모델(예: Opus 5.5), 그다음 남은 Sonnet(새 버전부터), 그다음 같은 제공자의 다른 모델을 씁니다. 요약 입력은 각 모델이 사용량 크레딧 없이 여는 창에 들어가야 합니다. 그래서 요약은 크레딧이 필요한 Sonnet 4.6의 1M 창을 요청하지 않습니다. 사용 한도나 계정 차단 기록이 있는 모델(최대 30분)은 건너뜁니다. 요약 요청이 이런 차단으로 멈추면 다음 모델로 한 번 더 시도합니다. 모든 후보가 막혔을 때만 요약이 실패합니다. 이 순서에는 엔진 `5.1.51-zgw.3` 이상이 필요합니다.

작업을 막는 요약은 요청 ID별로 시작 안내 한 개와 종료 안내·오류 한 개를 기존 웹·Android 채팅에 보냅니다. 구조화된 실패는 잘못된 모델, 로그인 없음·만료, 사용 한도, 조직 거부, 모델 사용 불가, 거절, 시간 초과, 불완전·빈 응답, 문맥 예산, 오래된 문맥과 알 수 없는 제공자 실패를 구분합니다. 이전 엔진 오류는 안전한 일반 실패로 표시합니다. 게이트웨이는 원시 SDK 문장으로 원인을 추측하지 않습니다. `account_blocked`는 제공자의 로컬 계정 묶음이 요청을 보내지 않았다는 뜻입니다. 원인이 사용 한도인지 로그인 문제인지는 확정하지 않습니다. 차단형 요약이 실패할 때마다 `gateway.log`에 `compaction_failed {...}` 한 줄을 씁니다. 필드는 `failureKind`, `provider`, `model`, `error`(제공자의 원래 오류 문장. 한 줄로 만들고 512자에서 자릅니다. 자르기 전에 저장소 보안검사가 찾는 값(토큰, 키, 인증 값, 홈 경로, 이메일, 내부 주소, 기기 식별값)을 `[redacted]`로 바꿉니다), `inputTokens`와 `inputTokensSource`(`estimate` 또는 `provider`), `requestSent`(`true`, `false`, `unknown`), 알 때의 `retryAt`입니다. 원인 문장은 남습니다. 게이트웨이의 모델 목록 캐시에 없는 제공자·모델은 `unknown`으로 씁니다. 이 캐시는 클라이언트가 모델 목록을 읽을 때 채워집니다. 그래서 게이트웨이를 다시 띄운 직후의 실패는 목록에 있는 모델도 `unknown`으로 쓸 수 있습니다. 엔진의 `errorMessage`와 대화 내용은 읽지 않습니다. 백그라운드 준비는 채팅 안내를 만들지 않습니다. 세션이 유휴 상태일 때 준비된 요약을 적용하면 시작·종료 이벤트까지 비차단 출처를 유지하므로 사용자 대기 안내를 저장하거나 보내지 않습니다. 직접 실행한 요약과 실제로 작업을 막는 요약은 시작·종료 안내와 요청별 중복 방지를 유지합니다.

실패하면 같은 세션과 이전 작업 문맥을 유지합니다. 안내에 따라 `compaction.model`을 확인하거나 요약 제공자에 다시 로그인하세요. 고정 선택을 해제하려면 `"auto"`를 쓰세요. 사용 한도 복구를 기다리거나 계정의 조직·모델 권한을 수정해야 할 수도 있습니다. 그 뒤 명시적으로 다시 시도하거나 다음 지시를 보내세요. 이전 입력을 자동으로 다시 보내지 마세요. 요약 실패 때문에 확장이 요청을 취소한 경우는 사용자 취소가 아니라 실패입니다. 작업 감시자도 같은 실패를 표시하며 새 실행에서 지웁니다. 웹소켓 버전 변경과 DB 이전은 없습니다. 이 동작에는 함께 제공하는 압축 엔진 패치가 필요합니다. 게이트웨이 안내만으로 이전 엔진의 문맥 보존을 보장할 수는 없습니다.

### CLI로 main 세션 교체

`zigmini rotate-main`은 웹의 "새 세션"과 같은 요청을 보냅니다(게이트웨이 WebSocket의 `conversation.rotate`).

```bash
zigmini rotate-main [--restart] [--wait <초>] [--foreground]
```

- 허가: 운영 게이트웨이에서 이 명령을 실행하는 것은 운영 작업입니다. 실행할 때마다 운영자(사용자)의 허가가 필요합니다. 이 명령은 그 허가를 대신하지 않습니다. 에이전트(main 세션 포함)는 먼저 허가를 묻습니다. `--restart`는 진행 중인 엔진 작업도 모두 멈춥니다. `zigmini stop`과 같은 효과입니다.
- 분리 실행: 기본으로 자기 세션을 가진 실행기를 띄우고 바로 끝납니다. 실행기 pid와 로그 경로를 출력합니다. 실행기는 명령을 부른 엔진이나 셸이 끝나도 살아 있습니다. `--foreground`는 터미널에서 실행합니다.
- 기다림: `/api/health`를 읽습니다. main 교체를 막는 원인이 `main_turn`뿐이면 기다립니다. 엔진이 준비되지 않았거나 유지보수로 묶였을 때도 기다립니다. 한도는 `--wait`입니다(기본 900초, 1~86400). 그사이 턴이 시작되어 교체가 거절되면 다시 기다립니다.
- 다른 원인: 다른 원인(예: `session_close_unknown`, 대화상자, 질문)은 로그에 쓰고 명령을 끝냅니다.
- 교체 뒤 확인: `session.rotated`를 받으면 세션 파일을 확인합니다. 이전 파일은 교체 전 main의 스레드이고 디스크에 있어야 합니다. 새 파일은 이전 파일과 다르고, 같은 폴더에 있고, 이름이 `zgw-main-`으로 시작해야 합니다.
- `--restart`: 위와 같이 main을 기다립니다. 다음 엔진에 넘길 main 세션 기록(`<에이전트 폴더>/rpc-host-daemon/*/handover-parked/*.json`)이 없는지 확인합니다. 기록이 있으면 게이트웨이를 건드리기 전에 멈춥니다. 다음에 `zigmini stop`을 실행합니다. 이 설치의 게이트웨이·브리지·엔진 프로세스가 모두 없어질 때까지 최대 60초 기다립니다. 넘길 기록을 다시 확인합니다. 이때 main 기록이 있으면 멈추고 게이트웨이를 켜지 않습니다. 운영자가 확인한 뒤 `zigmini start`를 실행합니다. 기록이 없으면 `zigmini start`를 실행하고, health 준비를 기다리고, main을 기다린 뒤 교체를 보냅니다. 멈춤이 실패하거나, 프로세스가 남거나, 시작이 실패하면 게이트웨이를 다시 켜고(한 번 재시도) 교체는 보내지 않습니다. `zigmini restart`는 쓰지 않습니다. `zigmini restart`처럼 권한 동의가 필요합니다.
- 로그: `<홈>/logs/rotate-main.log`(기본 `~/.zigmini/logs/rotate-main.log`). 단계마다 한 줄입니다. ISO 시각, `[실행기 pid]`, 단계, 결과를 씁니다.
- 결과: `ROTATED`(종료 코드 0), `FAILED`(1), `BLOCKED`(3), `TIMEOUT`(4).

### 에이전트 규칙 파일

브리지는 main 세션과 작업 세션의 패키지 공통 규칙을 두 유형으로 관리합니다. 설치별 규칙은 별도로 유지합니다(개선 117·181).

| 파일 | 내용 | 바뀌는 때 |
| --- | --- | --- |
| 패키지의 `assets/agent/gateway-rules.md` | 기본 공통 규칙. 상세 글쓰기 원칙을 포함합니다. 확장 초기화 때 읽어 역할 지시문 뒤에 붙입니다. 첫 요청만이 아니라 이후 요청에도 시스템 지시문의 바탕으로 유지합니다. | zigmini 업데이트 후 새 확장 인스턴스 |
| 패키지의 `assets/agent/gateway-request-rules.md` | 매 요청 공통 규칙. 기본 규칙과 독립 관리합니다. 모든 답변과 설명에 적용하는 ASD-STE100 지시문과, 흐름, 구조, 원인과 결과를 설명할 때 지원 도식(`zigmini-diagram`)을 함께 넣고, 여러 항목을 같은 기준으로 비교하거나 정리할 때는 표를 쓰라는 지시입니다. 확장 초기화 때 읽고 main·작업의 응답용 모델 요청마다 최종 공급자 요청 경계에서 한 번 붙입니다. | zigmini 업데이트 후 새 확장 인스턴스 |
| `~/.zigmini/rules.md` (`ZIGMINI_HOME` 기준) | 이 설치에만 쓰는 규칙(호칭, 언어, 계정, 경로 등). 패키지와 저장소에 넣지 않습니다. 두 파일이 부딪치면 이 파일이 이깁니다. | 사용자가 직접 고침 |

- 고정 규칙 ID: `rules.md` 항목에 `<!--replaces:<ID>-->`가 있으면 그 ID의 공통 항목을 통째로 대체합니다. 나머지 항목은 새 규칙으로 붙습니다. `zigmini rules`가 ID를 보여 주고, `zigmini rules check`가 매핑을 점검하며, `zigmini doctor`는 공통 규칙에 없는 ID를 경고합니다. 로그 줄에는 해당할 때 `replaced=<ID>`, `unknown_ids=<ID>`가 붙습니다.
- `zigmini setup`은 `rules.md`가 없을 때만 설명 주석만 있는 빈 파일을 만듭니다. 있는 파일은 건드리지 않습니다.
- 반영 시점: 세션이 열릴 때 확장이 규칙 파일을 읽습니다. 새 대화, 세션 교체, 브리지 재시작, 업데이트 뒤에 열리는 세션부터 바뀐 내용을 씁니다. 이미 열린 세션은 읽어 둔 내용을 유지합니다. 요청마다 파일을 다시 읽지는 않습니다. 로컬 수정을 바로 적용하려면 쉬는 때 `zigmini restart bridge`를 실행합니다.
- `<!-- -->` 주석은 붙이지 않습니다. 주석만 있는 파일, 없는 파일, 32KB보다 큰 파일, 읽을 수 없는 파일은 건너뜁니다.
- 브리지 로그(`~/.zigmini/logs/bridge.log`)에 세션마다 한 줄이 남습니다. 예: `agent rules: package=used(<경로>) install=missing`. 규칙 내용은 로그에 남기지 않습니다.

패키지 공통 규칙은 모든 사용자용 글(main 답변, 작업 보고, 프리코멘트, 확인함 질문)에 ASD-STE100의 명확한 기술 글쓰기 원칙을 적용합니다(개선 181). 에이전트는 사용자가 요청하거나 설정한 언어로 씁니다. 짧은 능동문을 쓰고 한 문장에는 사실이나 행동 하나를 담습니다. 주체와 대상을 명시하고 같은 대상에는 같은 명칭을 씁니다. 필요한 전문 용어와 약어는 뜻을 설명합니다. 절차와 선행 조건은 실행 순서대로 적습니다. 상태 보고는 완료된 일, 미완료된 일, 차단 원인과 다음 행동을 구분합니다. 사실과 추정을 나누고 누가 무엇을 허가하거나 확인하거나 바꾸었는지 적습니다. 이 안내는 정식 ASD-STE100 인증을 뜻하지 않으며, 영어 통제 어휘를 다른 언어에 그대로 적용하지 않습니다.

매 요청 규칙은 임시 지시문이며 사용자 메시지나 세션 이력 항목으로 저장하지 않습니다. 도구 후속 요청, 작업 중 새 지시와 재시도를 포함한 응답 생성 요청에 적용합니다. 스트리밍 출력 조각마다 다시 붙이지 않습니다. 압축과 다른 내부 호출에는 매 요청 규칙을 추가하지 않습니다. 기존 기본 규칙과 설치별 규칙의 로딩·이력 동작은 유지합니다.

도식 문장은 [채팅 작성 형식](manual.ko.md#흐름도와-구조도)을 가리킵니다.
흐름이나 구조 설명에 도움이 될 때만 적용합니다. 모든 답변에 도식을 요구하지 않습니다.
완성된 지원 블록은 일반 메시지 본문으로 전달합니다.
웹과 Android가 로컬에서 그리므로 외부 서비스나 엔진 리비전 변경은 필요하지 않습니다.

고정 엔진은 기존 `before_provider_request` 훅에 응답·내부 호출 구분을 전달합니다. GPT/OpenAI 어댑터는 요청의 지시문 위치에 매 요청 규칙을 받습니다. Claude 구독은 full·preset·override 모드 모두 최종 SDK `systemPrompt` 옵션에 받습니다. Claude는 이 요청 지시문에 `snapshot: false`를 지정해 SDK가 추가 문구를 지시문 스냅샷으로 기록하지 않게 합니다. 세션 동안 지시문의 바탕과 읽어 둔 규칙은 일정하며, 유지 중인 SDK 세션은 같은 옵션을 재사용합니다. 이는 모델에게 주는 안내이며 코드로 준수를 강제하는 기능은 아닙니다.

이 규칙을 포함한 릴리스를 설치하고 새 세션이 규칙을 읽은 뒤에야 모든 설치에서 쓸 수 있습니다. 소스 수정이나 dev 머지만으로 설치된 게이트웨이는 바뀌지 않습니다. 해당 릴리스를 설치하기 전에는 기존 설치별 글쓰기 원칙을 유지합니다. 설치한 뒤 운영자는 `rules.md`에서 중복된 ASD-STE100 안내만 지울 수 있습니다. 응답 언어 설정과 다른 설치별 규칙은 유지합니다. 설치별 규칙을 자동으로 고치는 절차는 필요하지 않습니다.

### 에이전트 폴더

에이전트는 `~/.zigmini/agents/`에 있습니다. 이 폴더는 게이트웨이가 관리합니다. 에이전트는 손으로 고치지 말고 웹에서 고칩니다.

- `<id>/agent.md`: 정의입니다. 앞부분 YAML에 설정을, 본문에 역할 지시문을 씁니다. 모르는 항목은 보존하고 무시합니다. 파일은 최대 32,768바이트입니다.
- `<id>/history/`: `agent.md`의 이전 판 최근 20개입니다.
- `<id>/knowledge/`: `MEMORY.md`, `source/`(올린 파일), `notes/`입니다. 에이전트의 파일 도구는 이 폴더 밖으로 나가지 못하고, 밖을 가리키는 심볼릭 링크는 거부합니다.
- `defaults.md`와 `.history/`: 공통 기본값과 그 이전 판입니다.
- `.trash/<id>-<시각>/`: 삭제한 에이전트입니다. 되살리면 폴더를 제자리로 옮기고 대화를 다시 보입니다.

설정의 정리 화면은 30일 지난 보관 폴더를 `agent-trash` 후보로 보입니다. 사용자가 골라 정리하기 전에는 지우지 않습니다. 삭제한 에이전트의 대화는 DB에 숨긴 상태로 남습니다.

### 업데이트 절차

| 대상 | 파일 | 적용 방법 | 세션 영향 |
| --- | --- | --- | --- |
| npm 설치 전체(게이트웨이·브리지·엔진) | 전역 패키지 `zigmini`, `~/.zigmini` | `zigmini update` 또는 웹 설정의 "업데이트" | 대상 버전이 `package.json` `zigmini.updateStrategies`에 `generationHandoff`를 두면 무중단 전환(개선 77)입니다. 새 실행 세대를 빈 슬롯(a·b)에서 띄우고, 게이트웨이만 다시 시작하고, 이전 세대를 배수합니다. 진행 중인 턴은 끊기지 않습니다. 그렇지 않으면 브리지와 게이트웨이를 함께 다시 시작합니다. |
| (거절) | — | 확인함에 사용자 답을 기다리는 질문(main과 작업)이 있을 때의 업데이트 요청 | 질문에 답하거나 질문을 지울 때까지 `pending_questions`로 거절합니다. `--force`로도 넘기지 못합니다. |
| 브리지만 다시 시작 | 없음 | `zigmini restart bridge` | 브리지와 엔진이 다시 뜹니다. 진행 중인 턴은 끊깁니다. |

무중단 전환의 상태는 `~/.zigmini/run/runtime-slots.json`(슬롯마다 `starting`·`active`·`draining`, 포트, 실행본 사본 `~/.zigmini/generations/<버전>-<해시>`, 엔진 폴더)과 `/api/health`의 `runtime`에 있습니다. 슬롯 b의 브리지는 launchd 라벨 `com.zigmini.bridge-b`, 로그 `logs/bridge-b.log`를 씁니다. 이 파일은 업데이트 도우미만 씁니다. 손으로 고치지 않습니다. 계획: `.omo/plans/gateway-zero-downtime-upgrade.md` 0절.

#### main 반영 규칙 (PR과 CI)

코드는 세 단계로 올라갑니다. `main`은 GitHub의 dev→main PR 머지로만 바뀝니다.

1. 단위 브랜치 → `dev`: CI를 기다리지 않습니다. 단위 브랜치의 PR은 만들지 않아도 됩니다.
   1. 단위 브랜치에 최신 `dev`를 머지합니다.
   2. 그 결과 트리에서 `bun run test:all`을 실행합니다. Android를 바꾼 경우 `./android/build.sh test`도 실행합니다. 이 명령은 CI `android` job과 같은 Gradle 작업(`:core:test :app:testDebugUnitTest :app:assembleDebug`)을 실행합니다. 실패가 0건이어야 합니다.
      `test:all`은 `test/timing-sensitive.json`에 적은 파일을 나머지와 분리해 실행합니다(버그 270, `scripts/test-split.ts`). 이 시험들은 고정 시간 한도가 있어 다른 작업이 맥에 부하를 줄 때 실패합니다. 먼저 나머지 파일 전부를 `bun test` 한 번으로 실행하고, 그 다음 목록의 파일을 한 파일씩 차례로 따로 실행합니다. 모든 파일은 한 번만 실행합니다. 재시도는 없으므로, 목록의 파일이 따로 실행해도 실패하면 `test:all`이 실패합니다. 부하 때문에 시간 한도로 실패하는 시험을 새로 찾으면 그 파일을 버그 번호와 이유와 함께 목록에 넣습니다. 통과시키려고 설계한 시간 한도를 늘리거나 시험을 빼지 않습니다. bun 기본 한도(5초)에 걸린 무거운 검사 시험은 같은 파일의 비슷한 시험과 같은 명시 한도를 줍니다(2026-11-04 운영자 결정).
      `test:all`에는 개인정보 검사가 들어 있습니다(버그 163, `test/unit/private-strings.test.ts`). git이 추적하는 모든 파일(`.omo/evidence` 포함)과, 검사 시작점(HEAD, `dev`, `origin/dev`, 태그)에서 닿는 커밋·태그·파일·ref 이름에 홈 절대경로(`/Users/<이름>/…`, `/home/<이름>/…`), 이 맥의 사용자 이름, 개인 문자열 목록의 값이 하나라도 있으면 실패합니다. 커밋하는 파일, 증거, 로그에는 홈 폴더를 `~`로 씁니다(예: `~/.zigmini`). 다른 git 폴더(예: push 전 mirror)는 `ZGW_PRIVATE_SCAN_GIT_DIR=<폴더> bun test test/unit/private-strings.test.ts`로 검사합니다.
      Git 객체 검사는 작업 브랜치와 `dev`만 봅니다. 시작점은 현재 HEAD, 로컬 `dev`, `origin/dev`(각각 있을 때)와 모든 태그입니다. 다른 로컬 브랜치, 다른 원격 추적 브랜치, PR ref와 그 밖의 ref는 다른 작업의 것이므로 검사하지 않습니다. 그곳의 발견은 이 머지를 막지 않습니다. 그런 ref와 공유하는 객체도 검사 시작점에서 닿으면 검사합니다. 검출기, 해시, 비공개 목록과 허용 항목은 바꾸지 않습니다. 기존 과거 실패 기록(14922건)은 증거로 보존합니다. ref 삭제·이력 재작성은 하지 않고, GitHub 지원 요청은 보류(ON HOLD)합니다. 최소 환경(`env -i`)에서도 실제 `USER`·`LOGNAME`과 실제 비공개 목록 경로를 유지합니다. 목록 경로가 빠지면 설치별 검사 입력이 누락되고, 계정 환경이 빠지면 대체 이름을 검사어로 잘못 쓸 수 있습니다. dev 머지 전에는 증거를 포함한 제안 파일 전부를 검사합니다. 자세한 내용은 [보안검사](security-check.md#git-객체-검사-범위)입니다. 이 검사는 런타임 정확값 허용 목록(개선 204)과 별개이며 그 목록을 읽지 않습니다.
      이 검사는 보안 기준 하나를 읽습니다(개선 232). 게이트웨이가 기준을 소유하고 `~/.zigmini/secrets/security-baseline.json`(권한 600)으로 내보냅니다. 읽기 순서는 `ZGW_SECURITY_BASELINE_FILE`, 내보낸 파일, `ZIGMINI_PRIVATE_STRINGS`, `~/.zigmini-release/private-strings`입니다. 원천이 없고 CI 선언(`ZGW_SECURITY_BASELINE=hash-only`)도 없으면 검사가 실패합니다. 게이트 실행은 합성 파일이 아니라 이 기본 순서의 실제 원천을 씁니다. 같은 검사를 어느 저장소에나 `zigmini scan <저장소>`로 돌릴 수 있습니다(종료 코드 0 깨끗함, 1 발견 있음, 2 입력·실행 오류, 3 기준 사용 불가). 자세한 내용은 [보안검사](security-check.md#보안-기준과-zigmini-scan)입니다.
      릴리스 목록을 기준으로 옮기기: 게이트웨이가 켜진 상태에서 `zigmini security import-baseline --dry-run`을 실행해 건수를 확인합니다. 그다음 `--dry-run` 없이 다시 실행합니다. 이 명령은 게이트웨이 HTTP API로만 쓰고 DB를 열지 않습니다. 가져오거나 웹 설정에서 용어를 넣기 전까지는 업데이트한 게이트웨이가 빈 기준을 내보내고 `zigmini scan`은 종료 코드 3(`baseline_empty`)입니다. 옛 목록 파일은 남겨 둡니다. 삭제 시점은 따로 정합니다.
      뮤테이션 감시 테스트가 있는 변경이면 같은 트리에서 `bun run test:mutation`도 새 무작위 시드로 실행합니다. 살아남은 변이가 0건이어야 하고, 결과 파일은 `.omo/evidence/mutation/`에 남습니다(`ZGW_MUTATION_SEED`로 같은 실행을 재현).
      `bun run test:mutation`의 시간 상한과 판정(버그 121):
      - 명령은 `scripts/mutation-run.ts`입니다. 이 스크립트는 공용 잠금 `/tmp/zgw-heavy.lock`을 잡고 시작합니다. 성공, 실패, 시간 초과, 중단(SIGINT·SIGTERM·SIGHUP) 때 모두 잠금을 지웁니다. 부모 프로세스가 이미 잠금을 잡았으면 그 잠금을 그대로 쓰고 지우지 않습니다.
      - `test/mutation`의 테스트 파일마다 별도 `bun test` 프로세스를 띄웁니다. 파일 하나의 상한은 300초(`ZGW_MUTATION_FILE_S`)이고, 전체 상한은 1800초(`ZGW_MUTATION_TOTAL_S`)입니다. 상한에 걸린 파일은 프로세스 그룹째 SIGKILL로 끝내고 `MUTATION_FILE_TIMEOUT file=<파일> limit=<초>s seed=<시드>`를 출력합니다. 전체 상한이 지나면 남은 파일을 `MUTATION_TOTAL_TIMEOUT`으로 출력하고 실행을 실패로 끝냅니다. 인자를 주면 파일 이름에 그 글자가 든 파일만 실행합니다.
      - 변이 하나의 감시 테스트는 자식 프로세스(`test/fixtures/mutation-child.ts`)에서 돕니다. 변이 하나의 상한은 기본 10초이고, 스위트가 `timeoutMs`로 바꾸거나 `ZGW_MUTATION_MUTANT_MS`로 덮어씁니다. 상한 안에 판정이 없으면 자식 프로세스 그룹을 SIGKILL로 끝내고, 그 변이를 '잡힘'으로 셉니다. 증거 JSON에는 `verdict: "timeout"`과 `killedBy: "timeout: ..."`로 따로 적습니다.
      - 모든 자식(테스트 파일, 변이 하나의 감시 테스트 자식)은 작은 perl 감독 프로세스 아래에서 돕니다(버그 133). 자식이 끝나면 감독 프로세스가 자식의 프로세스 그룹을 끝냅니다. 부모가 죽거나(감독 프로세스의 stdin 파이프가 닫힘) 감독 프로세스가 SIGINT·SIGTERM·SIGHUP을 받으면, 자식의 트리 전체를 멈춘 뒤 끝냅니다. 그다음 자식의 임시 폴더를 지웁니다. 자식의 `TMPDIR`은 그런 폴더(테스트 파일은 `zgw-mutant-run-*`, 감시 테스트 자식은 `zgw-mutant-tmp-*`)를 가리키므로, 강제로 끝난 실행도 프로세스와 임시 폴더를 남기지 않습니다.
      - 삭제 범위 제한(버그 137): 감독 프로세스(`test/fixtures/mutation-supervisor.pl`)와 `removeTemp`(`test/fixtures/mutation-safe.ts`)는 실제 경로가 `/tmp` 또는 `/var/folders` 아래의 `zgw-mutant-*` 폴더일 때만 지우고, 그 밖의 경로는 거부합니다. 변이 하나와 테스트 파일 하나가 끝날 때마다 같은 파일의 `reapTree`가 명령줄에 그 임시 폴더 경로가 든 프로세스(부모가 끝난 고아 포함)도 끝냅니다. 이 두 파일은 변이 대상이 아닙니다. 실행기 자체의 뮤테이션 스위트(`test/mutation/mutation-runner.test.ts`)는 임시 HOME·BUN_INSTALL·PATH 안에서 돌고, bun은 그 임시 폴더의 링크(`ZGW_MUTATION_BUN`)로만 띄웁니다.
      - 변이하지 않은 대조 실행은 상한의 1/10 안에 통과해야 합니다. 대조 실행이 느리거나 실패하면 그 스위트는 실패합니다(`mutation_control_slow`, `mutation_control_killed`). 느린 기계나 느린 감시 테스트가 시간 초과를 '잡힘'으로 잘못 세지 않게 하려는 조건입니다.
      - 새 스위트는 감시 모듈에서 `load(src, root)`와 감시 테스트 배열을 내보내고, `runMutant(mutant, { module: <감시 모듈 경로> })`를 부릅니다. 직접 임시 트리를 만드는 스위트는 `runGuardsInChild(SPEC, dir)`를 씁니다.
   3. 단위 브랜치를 `dev`에 `--no-ff`로 머지합니다.
   4. `dev`를 origin에 push합니다.
2. `dev` push의 CI: `dev` push에서는 CI가 돌지 않습니다(2026-10-13 사용자 결정 "dev push CI 끄기": GitHub Actions 무료 시간 월 2,000분 초과로 과금되지 않게 함). 그래서 1의 로컬 검사가 `dev`의 유일한 확인입니다. CI는 3의 dev→main PR(필수)과 수동 실행(`workflow_dispatch`)에서만 돕니다. 수동 실행도 무료 시간을 쓰므로 꼭 필요할 때만 씁니다.
3. `dev` → `main`: CI 통과가 필수입니다.
   1. `gh pr create --base main --head dev`로 PR을 만듭니다. PR에는 `dev`의 미배포 변경이 모두 들어갑니다. PR 설명에 그 목록을 씁니다. `dev`에 이번에 내보내지 않을 작업이 있을 때만 "운영 배포의 버전 번호" 3의 릴리스 브랜치 → `main` PR을 씁니다.
   2. PR의 CI job `unit`, `contract`, `android`가 모두 통과해야 합니다. 실패하면 `dev`에서 고치고 다시 push합니다.
   3. 운영 배포 허가가 있을 때 GitHub에서 merge commit으로 머지합니다(`gh pr merge <번호> --merge`). squash와 rebase는 쓰지 않습니다.
   4. main 체크아웃(`main` 브랜치의 게이트웨이 저장소 폴더)에서 `git pull --ff-only origin main`을 실행합니다.

로컬에서 `dev`를 `main`에 머지하거나 `main`을 push하지 않습니다. 핫픽스 경로는 보류 중입니다(사용자가 방식을 검토 중). 정해질 때까지 `main`에 직접 push하지 않습니다.

이 규칙은 GitHub 설정이 아니라 작업 규칙과 로컬 훅으로 지킵니다. 저장소가 private 무료 플랜이라 GitHub 브랜치 보호와 규칙셋을 쓸 수 없습니다(API가 403 `Upgrade to GitHub Pro or make this repository public`을 돌려줍니다).

- 로컬 훅: `.githooks/pre-push`가 origin의 `main`으로 가는 push, `main`·`dev`의 강제 push(빨리감기가 아닌 갱신)와 삭제를 거부합니다. 태그, `dev` 빨리감기, 그 밖의 브랜치 push는 허용합니다.
- 설치: 체크아웃마다 한 번 `git config core.hooksPath .githooks`를 실행합니다. 같은 체크아웃의 모든 worktree에 적용됩니다. main 체크아웃에는 설치되어 있습니다.
- 한계: GitHub 웹에서 직접 바꾸는 일, 훅을 설치하지 않은 다른 기기·클론, `git push --no-verify`는 막지 못합니다.

#### 운영 업데이트

1. 위 "main 반영 규칙"으로 dev→main PR을 CI 통과 뒤 머지합니다(사용자 허가). main 체크아웃을 `git pull --ff-only origin main`으로 갱신합니다.
2. 아래 "운영 배포의 버전 번호" 6으로 npm에 발행합니다(사용자 허가).
3. 설치된 게이트웨이를 업데이트합니다(사용자 허가). 웹 설정의 "업데이트"를 누르거나 `zigmini update`를 실행합니다.
4. `curl -s http://127.0.0.1:8700/api/health`에 `"omo":"ready"`와 새 버전이 있는지 확인합니다.

세션이 작업 중이어도 기다리지 않습니다. 게이트웨이는 다시 뜨면서 같은 엔진 세션에 다시 붙습니다. 유지보수 잠금, 정지 구간 확인, 전후 대조는 필요하지 않습니다.

#### 운영 배포의 버전 번호

운영 배포(`main` 머지 뒤 npm 발행과 업데이트, 또는 폰 APK 설치)마다 새 번호를 붙입니다.

1. 다음 미사용 beta 번호를 정합니다(예: `0.8.0-beta.7`). `git tag -l`, `git ls-remote --tags origin`, `gh release list`에 없는 번호여야 합니다.
2. `dev`에서 릴리스 단위 브랜치를 만들고 버전 커밋을 만듭니다. `package.json`의 `version`, `android/app/build.gradle.kts`의 `versionName`(같은 번호)과 `versionCode`(+1)를 바꿉니다. `CHANGELOG.md`의 `## Unreleased` 중 배포 항목을 `## <버전> - <날짜>` 절로 옮기고 사용자 변화, 호환성, 검증 결과, 알려진 문제를 씁니다. dev→main PR에는 `dev` 전체가 들어가므로 이때는 `## Unreleased` 항목을 모두 옮깁니다.
3. 릴리스 단위 브랜치를 "main 반영 규칙"의 1단계로 `dev`에 머지하고 push한 뒤 `dev` → `main` PR을 엽니다. `dev`에 이번에 내보내지 않을 작업이 있으면 배포할 커밋에서 만든 릴리스 브랜치 → `main` PR을 열고, 그 이유를 PR 설명에 씁니다. 릴리스 커밋은 `dev`에도 머지하고, `dev`의 미배포 항목은 `## Unreleased`에 남깁니다.
4. PR의 GitHub Actions CI가 통과하면 GitHub에서 merge commit으로 PR을 머지합니다. CI가 실패하면 머지·배포하지 않고 원인을 기록합니다. `main`에 로컬 머지하거나 직접 push하지 않습니다.
5. `main`의 머지 커밋에 `v<버전>` 태그를 붙여 push합니다(`git push origin v<버전>`, 강제 push 금지).
6. npm 패키지를 만들고 발행합니다. 이 단계는 릴리스 맥에서 사용자가 합니다.
   1. 태그 커밋의 깨끗한 체크아웃에서 릴리스 서명 변수(`ZIGMINI_ANDROID_*` 4개)를 정하고 `bun scripts/release-pack.ts`를 실행합니다. 이 스크립트는 작업 트리와 `v<버전>` 태그, 권한 안내문, Android `versionName`을 확인하고, 비밀 값을 검사하고, `./android/build.sh release`로 `assets/android/zigmini.apk`와 `zigmini.apk.json`을 만들고, `npm pack`으로 `dist/release/zigmini-<버전>.tgz`를 만듭니다. tarball을 다시 검사하고(비밀 값 0건, 파일 목록, 60MB 이하, APK sha256) 결과를 `.omo/evidence/release/<버전>/pack.json`에 씁니다. 검사가 하나라도 실패하면 tarball을 지우고 종료 코드 1로 끝납니다. 발행은 하지 않습니다.
   2. `npm whoami`로 npm 로그인을 확인합니다. 로그인하지 않았으면 `npm login`을 합니다.
   3. 스크립트가 출력한 명령 `bun scripts/release-publish.ts --publish --otp <코드>`를 실행합니다. `npm publish dist/release/zigmini-<버전>.tgz`는 실행하지 않습니다. 이 명령은 로컬 tarball 경로(홈 폴더와 맥 사용자 이름)를 공개 레지스트리 메타데이터 `_resolved`에 남깁니다(버그 222).
      - 스크립트는 tarball이 `pack.json`의 것과 같은지(sha256) 확인하고, 임시 폴더에 풀어 그 폴더를 발행합니다. 폴더 발행은 같은 바이트를 보내고 위치 필드를 보내지 않습니다.
      - 실제 발행 전에 `127.0.0.1`의 로컬 캡처 레지스트리로 한 번 발행하고, npm이 보내는 문서를 검사합니다. `_resolved`, `_from`, `_where`, `_location`이 없어야 하고, 모든 필드에 홈 경로·맥 사용자 이름·개인 문자열이 0건이어야 하고, `latest` 태그와 업로드 바이트가 검사한 tarball과 같아야 합니다. 검사가 실패하면 실제 발행 전에 종료 코드 1로 멈춥니다.
      - 발행 뒤에는 레지스트리의 `zigmini@<버전>`을 읽어(최대 10분) 같은 필드와 `dist.shasum`을 검사합니다. 결과는 `.omo/evidence/release/<버전>/publish.json`에 씁니다.
      - 발행 없이 검사만 하려면 인자 없이 `bun scripts/release-publish.ts`를 실행합니다.
   4. `npm view zigmini@<버전> version`이 새 버전을 출력하는지 확인합니다.
   5. GitHub Pre-release `v<버전>`에 같은 APK(`assets/android/zigmini.apk`)를 첨부합니다.
7. main 체크아웃을 `git pull --ff-only origin main`으로 갱신하고, 설치된 게이트웨이를 새 버전으로 업데이트합니다(6의 발행 뒤, 사용자 허가).
   - 웹 설정의 "업데이트"에서 "지금 확인"을 누르고, 새 버전이 보이면 "업데이트"를 누릅니다. 터미널에서는 `zigmini update`(버전을 비우면 latest)를 실행합니다. 두 방법 모두 DB 백업 → 새 버전 설치 → 재시작 → 상태 확인을 하고, 실패하면 이전 버전으로 되돌립니다. 대상 버전이 무중단 전환(`generationHandoff`, "업데이트 절차" 참고)을 지원하면 게이트웨이만 다시 시작하고 진행 중인 턴은 이어집니다. 연결은 몇 초 끊깁니다. 그렇지 않으면 게이트웨이와 브리지가 다시 시작하고 진행 중인 턴이 끊깁니다. 확인함에 답을 기다리는 질문이 있으면(`pending_questions`, `--force`로도 넘기지 못함) 또는 이전 세대를 아직 정리하는 중이면 업데이트를 거절합니다. 웹은 다시 연결되면 설정의 "지금 버전"과 결과 줄을 다시 보입니다.

   `/api/health`와 채팅 `/version`의 버전·빌드 커밋을 확인합니다. APK는 같은 커밋에서 `./android/build.sh apk`로 빌드해 설치합니다.
8. 머지 커밋의 `main` push CI 결과를 확인합니다. 실패하면 우회하지 않고 원인을 기록합니다.
9. GitHub Pre-release `v<버전>`을 만들고 APK를 첨부합니다. npm에 발행한 릴리스는 6의 `assets/android/zigmini.apk`를, npm 발행 전 릴리스는 `zigmini-debug.apk`를 첨부합니다.

기능 묶음이 끝났을 때 정식 버전(MINOR/PATCH)을 고르는 일은 사용자가 결정합니다. 이미 배정한 번호, 태그, 릴리스는 다시 쓰거나 고치지 않습니다.

#### 릴리스 서명 키

npm 패키지에 넣는 APK(`./android/build.sh release`)는 릴리스 키 하나로만 서명합니다. 키 회전(lineage)은 쓰지 않습니다. 인증서 SHA-256 지문은 다음과 같습니다. 공개 README의 "앱 서명 지문" 절과 같은 값입니다.

```text
F0:AB:B3:B2:DC:70:1A:45:19:85:69:7D:58:68:F5:FB:4F:AC:33:4F:D8:6A:68:DD:04:5C:53:B2:5C:94:77:8C
```

- 키 파일: 릴리스 맥의 `~/.zigmini-release/android-release.jks`(PKCS12, 별칭 `zigmini-release`, RSA 4096, 유효 기간 30년). 폴더 권한은 700, 파일 권한은 600입니다. 저장소, 증거 폴더, 로그에 복사하지 않습니다.
- 비밀번호: 무작위 32자이고 로그인 키체인의 일반 암호 항목 `zigmini-android-release`(계정 `zigmini`)에만 있습니다. 키 저장소 비밀번호와 키 비밀번호는 같습니다.
- 백업: 키 파일과 비밀번호를 맥 밖의 오프라인 저장소(예: 암호화한 USB 저장 장치)에 따로 보관합니다. 키를 잃으면 새 키로 서명한 APK는 기존 앱 위에 설치되지 않습니다. 모든 설치자가 앱을 지우고 다시 설치해야 합니다.
- 빌드할 때 비밀번호 파일은 실행하는 동안만 권한 700 임시 폴더에 만들고 끝나면 지웁니다. 비밀번호는 명령 인자나 화면에 내보내지 않습니다.

```sh
tmp=$(mktemp -d); chmod 700 "$tmp"; trap 'rm -rf "$tmp"' EXIT
(umask 077; security find-generic-password -s zigmini-android-release -w >"$tmp/store.pass")
cp "$tmp/store.pass" "$tmp/key.pass"
export ZIGMINI_ANDROID_KEYSTORE="$HOME/.zigmini-release/android-release.jks" ZIGMINI_ANDROID_KEY_ALIAS=zigmini-release
export ZIGMINI_ANDROID_STORE_PASSWORD_FILE="$tmp/store.pass" ZIGMINI_ANDROID_KEY_PASSWORD_FILE="$tmp/key.pass"
bun scripts/release-pack.ts   # 또는 ./android/build.sh release
```

키체인 항목이 없으면 `security`가 종료 코드 44로 끝나고 비밀번호 파일은 비어 있습니다. 이때는 빌드하지 않습니다. 빌드가 끝나면 `./android/build.sh release`가 출력한 `apksigner verify --print-certs`의 인증서가 하나이고 SHA-256이 위 지문과 같은지 확인합니다.

#### 브리지만 다시 시작

1. `zigmini restart bridge`를 실행합니다. 진행 중인 턴은 끊깁니다. 쉬는 때에 실행합니다.
2. `zigmini status`의 health에 `"omo":"ready"`가 있는지 확인합니다.

main이 Claude(`anthropic-subscription`) 모델이고 문맥이 크면 재시작 뒤 첫 요청이 한도를 넘을 수 있습니다. 재시작 전에 `docs/open-issues.md`를 확인합니다.

#### 엔진 버전

- 사전 검증의 기준 문서는 [임시 OMO 검증 전용 절차](../host/omo-check/patches/README.md#임시-omo-검증-전용-절차)입니다. work `ee398023`처럼 시작 시 npm 최신 버전을 고정하고, 운영과 분리한 후보의 패치·비교 테스트로 교체 가능 여부까지만 보고합니다. 향후 04:00 검증도 같은 방식입니다. 검증 완료와 운영 교체 완료를 구분합니다.
- 게이트웨이 코드·테스트 수정은 원인·영향·범위를 보고하고 **적용 전에 사용자 컨펌**을 받습니다. 엔진 패치 포팅과 제품 코드 수정은 별개입니다.
- `com.zigmini.omo-check`의 버전 변경 조건, 예약 재개 허가와 실제 활성화 상태는 [기준 문서의 예약 절](../host/omo-check/patches/README.md#예약-상태와-기존-자동-교체의-차이)을 확인합니다.
- 운영 게이트웨이가 쓰는 엔진은 `~/.zigmini/omo/current` 하나로만 정합니다. 운영 시작 설정에는 `ZGW_OMO_BIN`을 넣지 않습니다.
- 엔진 버전은 패키지에 묶여 있습니다(1.0.0-beta.1의 `src/engine/compat.json`은 엔진 5.1.51이며 설치된 릴리스는 자체 고정값을 유지합니다). 패키지의 `src/engine/compat.json`이 버전을 정하고, `zigmini setup`과 `zigmini update`가 그 버전을 `~/.zigmini/omo/<버전>`에 설치하고 `current`를 바꿉니다. 실패하면 업데이트가 이전 엔진으로 되돌립니다. 그래서 엔진 교체는 새 `compat.json`을 넣은 릴리스와 그 업데이트로 합니다.
- `check.ts`는 새 버전을 `omo/<버전>`에 설치합니다. 그 버전의 패치 매니페스트가 있으면 `omo/<버전>-zgw`를 빌드합니다(`host/omo-check/patches/README.md`). 그다음 계약 테스트와 단위 테스트를 실행합니다.
- 일반 실행 `./check-omo.sh <고정 버전>`은 검증만 합니다. 시험은 `ZIGMINI_HOME`을 임시 폴더로 바꿔 운영 홈과 분리합니다. `check-omo.sh`와 `host/omo-check/check.ts`는 checkout 전용 개발자 명령입니다(`bin`에 없고 패키지에 `test/`가 없음). `--accept`와 `--nightly`는 운영 설치를 바꾸는 데 쓰지 않습니다. 테스트 묶음이 실패하면 체크 JSON에 `processes`(bun·omo 프로세스 요약)와 `slots`(슬롯 상태)가 남습니다.

### 로그인할 때 자동 실행 (launchd)

`zigmini start`(그리고 `zigmini setup`)가 이 macOS 사용자의 LaunchAgent를 등록합니다. 게이트웨이와 브리지는 로그인할 때 뜨고, 오류로 끝나면 launchd가 다시 띄웁니다.

| 라벨 | 하는 일 | 로그 |
| --- | --- | --- |
| `com.zigmini.gateway` | 게이트웨이 | `~/.zigmini/logs/gateway.log` |
| `com.zigmini.bridge` | 브리지와 엔진 (실행 슬롯 a) | `~/.zigmini/logs/bridge.log` |
| `com.zigmini.bridge-b` | 무중단 전환 중의 다른 실행 슬롯 b | `~/.zigmini/logs/bridge-b.log` |
| `com.zigmini.updater` | 업데이트 도우미. 업데이트 때 한 번만 돕니다 | `~/.zigmini/logs/updater.log` |

- 등록 해제: `zigmini stop --uninstall`.
- 확인: `zigmini status`, 또는 `launchctl print gui/$(id -u)/com.zigmini.gateway | grep -E 'state|last exit code'`.
- 서비스 설정(`PATH`, 포트, 권한 프리셋 등)은 `~/.zigmini/config.env`에 있습니다. 고친 뒤 `zigmini restart`로 적용합니다.

## 웹 클라이언트

- 왼쪽 목록: 대화. `+`로 새 대화를 만들고, 대화마다 엔진 thread가 하나씩 붙습니다. 노란 점은 승인 대기 중인 대화입니다.
- 가운데: 메시지. 답변은 실시간으로 흘러오고, 명령 실행과 파일 변경은 회색 진행 줄로, 승인 요청은 카드(승인 / 이 대화에서 항상 승인 / 거절)로 보입니다. 거절할 때 적은 이유는 엔진에 전달됩니다.
- 마이크 버튼: 눌러서 말하고 다시 누르면 STT를 거쳐 메시지로 보냅니다. 음성으로 보낸 메시지에는 "음성" 표시와 `owner-voice` 신뢰 등급이 붙습니다.
- 오른쪽 이벤트 패널: 게이트웨이와 주고받는 원본 메시지. "이벤트" 버튼으로 숨길 수 있습니다.
- 확인함: 배지의 미결정 수와 목록을 서버 상태에 맞춰 갱신합니다. 창을 닫아도
  항목은 사라지지 않습니다. 답변 제출은 실행 완료가 아니며 실제 수신 확인과
  구분합니다. 만료된 권한 요청은 새 요청과 새 사용자 승인이 필요하고, 이전
  승인값을 재사용하지 않습니다. 동시에 제출한 답변은 revision 검사로 한 건만
  채택합니다.

### Mac 파일 첨부

웹과 등록한 Android 앱의 `@` 또는 "Mac 파일"은 게이트웨이를 실행하는 macOS 계정의 권한으로 게이트웨이 Mac의 파일을 탐색합니다. 브라우저를 켠 컴퓨터나 폰의 파일은 읽지 않습니다. 폴더나 기기 설정을 추가하지 않습니다. 사용 흐름은 사용자 매뉴얼의 '이 Mac의 파일'에 있습니다.

- **한도:** `.html`, `.htm`, `.md`, `.markdown`, `.txt`, `.pdf`를 지원합니다. 파일당 10 MiB, PDF 300쪽, 메시지당 문서 4개까지입니다. 웹·폰 클라이언트별로 보내지 않은 기록을 16개, 64 MiB까지 둘 수 있습니다. 이를 넘으면 `staging_quota_exceeded`로 선택이 실패합니다. 자리를 만들려고 파일을 지우지는 않습니다.
- **저장:** 파일을 선택하면 `<게이트웨이 홈>/attachments/` 아래에 바뀌지 않는 사본을 봉인합니다. 선택한 뒤 원래 파일을 고쳐도 영향이 없습니다. 원래 파일은 옮기거나 고치지 않습니다.
- **권한:** 보내기는 받는 대화에만 읽기 권한을 줍니다. 에이전트는 `zgw_attachment_read`로 읽습니다. 이 도구는 Mac 경로를 받지 않고, 한 번에 제한된 분량의 텍스트나 페이지 이미지 최대 2장을 돌려줍니다. 에이전트의 지식, 소스, 메모리 폴더는 건드리지 않습니다.
- **PDF 전달 경로:** 현재 세션의 공급자와 모델로 정합니다. 모델을 바꾸거나 유료 경로로 넘어가지 않습니다. PDF 입력을 지원하는 공개 `openai-responses`, `anthropic-messages` 경로에는 PDF를 직접 넣습니다. `chatgpt-subscription`, `anthropic-subscription` 경로에는 PDFKit 페이지 텍스트와 페이지 이미지를 보냅니다. 텍스트 전용 모델에는 페이지 텍스트와 모든 페이지의 로컬 Vision OCR 결과를 보냅니다.
- **회수:** 소유자가 보낸 메시지에서 파일의 **회수**를 누르고 확인합니다. 그 뒤의 읽기와 내려받기를 거절합니다. 모델이 이미 읽은 내용, 세션 맥락, 내려받은 사본, 파생 결과물은 지울 수 없습니다. 등록 기기를 취소하면 그 클라이언트는 바로 막힙니다. 이미 확정된 권한은 회수할 때까지 유지됩니다.
- **정리:** 직접 요청할 때만 진행합니다. 유효한 권한, 진행 중인 읽기, 준비 작업, 불확실한 참조가 모두 없어야 합니다. 정리는 원본과 파생 파일을 macOS 휴지통으로 옮기고 삭제 기록을 간단히 남깁니다. 시간이 지났다고 자동으로 삭제하지 않습니다.
- **`host_access_denied`:** macOS 개인정보 보호(TCC)가 그 파일이나 폴더를 거절한 것입니다. 게이트웨이를 launchd로 실행하면 Downloads, Documents, Desktop에서 자주 발생합니다. 다른 위치는 그대로 쓸 수 있습니다. 시스템 설정 > 개인정보 보호 및 보안에서 접근을 허용하면 해결됩니다. 제품은 시스템 설정을 바꾸지 않습니다.
- **버전이 섞인 경우:** 구형 게이트웨이에 연결한 클라이언트는 이 기능을 끄고 지원하지 않는다고 표시합니다. 문서만 보낸 메시지는 `[Attached: 이름]` 글자로 저장하므로 구형 클라이언트는 이 글자를 표시합니다.

기본 제공 도우미는 미리 빌드한 상태로 `assets/document-reader/`에 들어 있습니다. `manifest.json`에 대상 플랫폼, 컴파일러, SDK, 해시를 기록합니다. 설치할 때 컴파일러나 설치 스크립트를 실행하지 않습니다. `document-reader --self-test`는 이 Mac의 PDFKit과 Vision OCR 지원을 한국어·영어 인식까지 확인합니다. `bun run test:documents:native`는 저장소의 네이티브 검사입니다. Ubuntu CI가 아니라 macOS 로컬에서 실행합니다.

### 완료 턴 통계

엔진은 `zgw.turn_started`와 `zgw.turn_stats`라는 구조화 RPC 확장 이벤트를
보냅니다. 게이트웨이는 현재 등록된 세션만 받습니다. 엔진 턴·영속 세션·최종
어시스턴트 메시지 시각·턴 안의 응답 순번이 일치할 때 답변 항목 ID와 이벤트 순번을 담은
`message.stats`를 한 번 저장합니다. 응답 순번은 같은 밀리초에 발생한 응답을 구별합니다.
이력과 재접속은 같은 이벤트를 사용합니다.
다른 대화나 게이트웨이의 통계는 붙이지 않습니다. 기존 TUI 하단 알림은
별개입니다. 통계를 위해 범용 RPC UI 알림을 켜지 않습니다.

TPS는 집계한 스트리밍 출력 토큰 합계를 측정한 생성 구간 합계로 나눈 값입니다.
기존 엔진 정책대로 텍스트·사고·도구 호출 델타의 처음부터 마지막까지 측정합니다.
숨은 추론은 메시지 시작 시각부터 측정합니다. 생성 구간 합계가 500ms보다
짧으면 TPS를 표시하지 않습니다. 모델 처리 시간은 어시스턴트 처리 구간의
합계이며 도구 실행 시간은 제외합니다. 캐시 적중률은 캐시 읽기 토큰을
입력·캐시 읽기·캐시 쓰기 토큰 합계로 나눕니다. 없는 사용량은 0이 아니라
미측정입니다. 실패하거나 취소된 응답에는 성공 통계를 붙이지 않습니다.
게이트웨이가 게시한 작업 보고에는 다른 응답의 생성 속도를 붙이지 않습니다.

클라이언트는 있는 측정값만 본문·참조·복사·답장 알림과 분리해 표시합니다.
측정값이 없는 기존 답변은 그대로입니다. 새 게이트웨이·엔진·Android 앱을
함께 사용합니다. 수동 데이터 이전이나 추가 설정은 필요하지 않습니다.

## 정리

정리(Housekeeping)는 남은 작업 상태와 쓰지 않는 자원을 찾아 웹 설정의 "정리" 한 곳에 보여 줍니다. 역할은 두 가지입니다.

- **상태 정리(reconcile):** 더 끝날 수 없는 미완료 작업을 기록된 근거가 있을 때만 닫습니다. 시간 제한은 없습니다. 작업은 `failed`로 닫히고 이유는 `reconcile_session_closed`(세션이 닫혔고 보고가 오지 않음) 또는 `reconcile_cancel_unreachable`(더 실행하지 않는 작업에 취소가 닿지 않음)입니다. 근거가 분명하지 않으면 닫지 않습니다. 대신 main에 알림(`reconcile_confirm_undelivered`, `reconcile_confirm_no_report`, `reconcile_confirm_unreachable`)을 보내고, main이 운영자에게 취소할지 새 지시를 보낼지 묻습니다. 상태창과 앱은 그 이유를 안내 문구로 보여 줍니다. 닫힌 작업에 main이 새 지시를 보내면 작업이 다시 열립니다.
- **회수(gc):** 아무것도 쓰지 않는 파일, 폴더, 프로세스, Docker 이미지를 찾습니다.

### 언제 도는지

정리는 타이머가 아니라 사건이 있을 때만 돕니다.

1. 게이트웨이가 시작할 때
2. 업데이트가 끝날 때(새 게이트웨이나 되돌린 게이트웨이가 업데이트 결과를 알릴 때)
3. 웹 설정의 "정리"를 열 때
4. `zigmini doctor`를 실행할 때
5. 작업 사건이 생길 때(상태 정리만)

한 번 돌 때마다 먼저 아무것도 바꾸지 않고 후보를 찾은 뒤, 후보마다 판정합니다. 회수는 채팅 알림을 보내지 않고 감사 기록과 후보 수만 남깁니다.

### 대상

| 수집기 | 역할 | 찾는 것 | 확인 | 되돌리기 |
| --- | --- | --- | --- | --- |
| `db-backup` | 회수 | 최근 10개를 넘고 30일이 지난 DB 백업 | 운영자 | 휴지통(체크아웃 설치는 바로 지움, 아래 참고) |
| `omo-version` | 회수 | 현재·직전이 아닌 엔진 폴더 | 운영자 | 휴지통 |
| `update-file` | 회수 | 7일 지난 업데이트 로그·요청 파일 | 운영자 | 휴지통 |
| `temp-dir` | 회수 | 쓰는 프로세스가 없고 7일 지난 `zgw-*`·`zigmini-*` 임시 폴더 | 운영자 | 휴지통 |
| `agent-trash` | 회수 | 30일 지난 에이전트 보관 폴더 | 운영자 | 휴지통 |
| `rpc-daemon` | 회수 | 이전 버전 RPC 호스트 데몬(`omo/current`가 아님, 부모 PID 1, 클라이언트 없음) | 자동 | SIGTERM만 보냄, 되돌릴 것 없음 |
| `orphan-test-process` | 회수 | 부모가 PID 1이고 `zgw-`·`zigmini-` 임시 경로가 이미 없는 시험 프로세스 | 자동 | SIGTERM만 보냄, 되돌릴 것 없음 |
| `worktree` | 회수 | `dev`에 병합됐고, 변경이 없고, 안에서 도는 프로세스나 미완료 작업이 없고, `.omo/evidence`·`secrets`에 파일이 없고, 7일 지난 worktree | 운영자 | 휴지통으로 옮긴 뒤 `git worktree prune`, 브랜치는 남김 |
| `docker-image` | 회수 | 태그가 `dev`·`previous`가 아니고 쓰는 컨테이너가 없는 `zigmini-gateway` 이미지 | 운영자 | 되돌릴 수 없음 |
| `docker-build-cache` | 회수 | 다른 프로젝트와 같이 쓰는 Docker 빌드 캐시 크기 | 없음(보기만) | 건드리지 않음 |
| `reconcile-work` | 상태 정리 | 상태 정리로 닫힌 작업과 결정이 필요한 작업 | main을 거쳐 운영자 | 새 지시로 작업을 다시 엶 |

체크아웃 설치(Docker 게이트웨이)는 DB 백업만 봅니다. 엔진 폴더, 업데이트 파일, 임시 폴더, 에이전트 보관 폴더, 프로세스, worktree, Docker 수집기는 npm 설치에서 돕니다.

스스로 실행하는 수집기는 이전 RPC 데몬과 부모 없는 시험 프로세스 두 개뿐이고, SIGTERM만 보냅니다. 나머지는 운영자가 "정리"에서 고른 것만 처리합니다. 처리하기 직전에 고른 항목을 다시 판정합니다. 규칙상 이제 남겨야 하는 항목은 `POST /api/housekeeping/clean`이 별도의 `kept` 목록(`{id, why}`)으로 돌려주고, 웹 화면은 "규칙이 남긴 항목"으로 셉니다. 옛 별칭 `POST /api/gc/clean`만 이런 항목을 `kept:<이유>`와 함께 실패로 돌려줍니다.

정리는 실행 중이거나 응답 중인 작업, 열린 결정, 하위 작업, 경로를 쓰는 프로세스, 현재·직전 엔진, 병합되지 않은 브랜치, 커밋하지 않은 변경, `.omo/evidence`, `secrets`, 운영 DB를 건드리지 않습니다. SIGKILL은 쓰지 않고, 현재 게이트웨이·브리지·OMO 프로세스에는 신호를 보내지 않습니다.

### 지운 파일이 가는 곳

파일과 폴더는 macOS 휴지통으로 갑니다(`/usr/bin/trash`, 이 명령이 없으면 Finder). 휴지통에서 되살릴 수 있습니다. 되살릴 수 없는 경우는 세 가지입니다.

- 체크아웃 컨테이너에는 휴지통이 없어서 DB 백업을 바로 지웁니다. 감사 기록에는 `method: "deleted"`, `why: "no_macos_trash"`가 남습니다.
- Docker 이미지는 `docker image rm`(`-f` 없음)으로 지웁니다. 고르기 전에 화면에 "되돌릴 수 없음" 표시가 보입니다.
- worktree 폴더를 휴지통으로 옮긴 뒤 `git worktree prune`이 `.git/worktrees/` 아래 등록 항목을 지웁니다. 로컬 브랜치는 남습니다.

### 감사 기록

모든 실행과 실패는 `<home>/logs/housekeeping.jsonl`에 JSON 한 줄씩 남습니다. `gateway.log`와 같은 폴더이고, 기본 설치에서는 `~/.zigmini/logs/`입니다. 한 줄에는 `at`, `trigger`, `actor`(`auto`, `operator`, `reconcile`), `collector`, `id`, `target`, `verdict`, `evidence`, `method`, `ok`가 있고, 실패하면 `error`도 있습니다. `GET /api/housekeeping/audit?limit=N`은 마지막 N줄을 돌려줍니다(기본 100, 최대 1000). 이 파일은 아직 돌려 쓰지(rotation) 않습니다.

### 웹 화면, API, doctor

- **웹 설정 "정리":** "상태 정리"와 "회수" 두 묶음을 후보 수와 함께 보여 줍니다. 상태 정리 줄은 읽기 전용입니다. 결정이 필요한 줄에는 "main이 확인을 요청합니다", 게이트웨이가 닫은 줄에는 "근거를 확인하고 정리했습니다"가 붙습니다. 회수 줄에는 확인란이 있습니다. "전체 선택"은 고를 수 있는 줄만 고릅니다. 빌드 캐시 크기 같은 안내 줄은 고를 수 없습니다. Docker 이미지 줄에는 "되돌릴 수 없음" 표시가 붙습니다. "기록 보기"는 감사 기록 마지막 20줄을 보여 줍니다. "선택한 항목 정리"를 누르면 정리합니다.
- **API(웹 포트만):** `GET /api/housekeeping`은 두 역할을 돌려주고 검사를 한 번 돌립니다. `?trigger=doctor`는 doctor 검사를 돌리고, 다른 값은 400 `bad_trigger`입니다. `POST /api/housekeeping/clean`은 `{ids?, collectors?}`를 받습니다. 빈 선택은 400 `selection_required`, 모르는 이름은 400 `unknown_collector`입니다. 상태 정리 id는 `confirm_through_main`으로 실패해 돌아옵니다.
- **이전 API:** `GET /api/gc`와 `POST /api/gc/clean`(`{ids, kinds}`)은 출시 버전 하나 동안 이전 형식 그대로 씁니다. 이전 여섯 종류만 다루고, `GET /api/gc` 호출은 "정리"를 연 것으로 셉니다. 그 전에 스크립트를 `/api/housekeeping`으로 옮기세요.
- **`zigmini doctor`:** "정리 후보 (회수)"와 "정리 후보 (상태 정리)" 두 줄에 후보 수를 보여 줍니다. 둘 다 안내 항목입니다.

## 설정 (환경변수)

| 변수 | 기본값 | 뜻 |
|---|---|---|
| `ZGW_PORT` | 8700 | 게이트웨이 포트 |
| `ZGW_OMO_URL` | ws://127.0.0.1:18990 | 엔진 브리지 주소. 이 맥의 브리지(`ws://127.0.0.1:<ZGW_OMO_PORT>` 또는 `localhost`)이고 `~/.zigmini/run/runtime-slots.json`이 있으면, 게이트웨이는 거기 적힌 모든 세대에 연결합니다(무중단 업데이트). 다른 주소(Docker, 시험)면 한 세대만 씁니다 |
| `ZGW_OMO_AGENT_DIR` | ~/.omo/agent | 브리지가 사용하는 전역 omo 설정·인증 폴더. 별도 테스트 환경에서만 재정의 |
| `ZGW_OMO_SESSION_DIR` | ~/.zigmini/sessions | 대화별 엔진 세션 파일 경로 |
| `ZGW_OMO_PERMISSION_PRESET` | read-only (운영 설치는 `zigmini setup`이 full-access로 씀) | 세션을 열 때 쓰는 엔진 권한 프리셋 |
| `ZGW_OMO_TOKEN_FILE` | ~/.zigmini/secrets/omo-ws-token | 브리지 토큰 파일 |
| `ZGW_OMO_CWD` | $HOME | 엔진이 작업할 호스트 경로 |
| `ZGW_STT_PROVIDER` | openai-compatible | STT 제공자 어댑터 |
| `ZGW_STT_BASE_URL` | http://127.0.0.1:8787/v1 | STT 서버 주소 |
| `ZGW_STT_LANGUAGE` | ko | 인식 언어 |
| `ZGW_APPROVAL_TIMEOUT_MS` | 600000 | 실시간 요청 대기 기한. 만료는 사용자 거절이나 승인으로 간주하지 않음 |
| `ZGW_DATA_DIR` | ~/.zigmini/data | SQLite 저장 위치 |

운영 값은 `~/.zigmini/config.env`에 있고, launchd 에이전트가 시작할 때 읽습니다. 실행 중 백업은 게이트웨이 자신의 연결(SQLite `VACUUM INTO`)로 합니다. 업데이트는 시작 전에 DB를 백업합니다.

## 테스트

```sh
bun install
bun run typecheck
bun test test/unit
```

senpi/omo 계약 테스트 (인증 없이 가짜 모델로 실제 브리지와 엔진을 임시 폴더에 띄움, 약 40초):
```sh
bun run test:contract      # test/contract/*.contract.test.ts, 목록의 시간 한도 파일은 따로 실행
bun run test:all           # 타입 검사 + 단위 + 계약(둘 다 시간 한도 분리)
```

여러 작업자가 같은 맥에서 돌 때는 무거운 명령을 호스트 슬롯(개선 40, `host/heavy-slot.ts`)으로 실행합니다. 슬롯은 종류별 상한(`android` 1, `test` 2, `mutation` 1, `omo-check` 1)과 전체 상한 2를 지킵니다. 슬롯이 차 있으면 "슬롯 대기: <종류> (사용 중: <PID 목록>)"을 10초마다 출력하며 기다립니다.
```sh
bun run heavy test -- bun run test:all
bun run heavy mutation -- bun run test:mutation
```
`./android/build.sh`(apk, test, release, mutation, app-test, test-live)와 `./check-omo.sh`의 테스트 실행은 스스로 슬롯을 얻습니다. 슬롯 폴더는 실행 홈(`src/runtime/paths.ts`: `ZIGMINI_HOME` → `ZGW_HOME` → `~/.zigmini`) 아래 `heavy-slots`입니다. 슬롯 안에서 실행된 명령은 `ZGW_HEAVY_SLOT=<종류>`를 받고, 같은 종류를 다시 요청하면 슬롯을 더 얻지 않습니다(예: `bun run heavy omo-check -- ./check-omo.sh`). `ZGW_HEAVY_SLOTS=off` 또는 `CI=true`이면 슬롯 없이 바로 실행합니다. 죽은 프로세스가 쥐던 슬롯은 다음 요청이 회수합니다. 슬롯은 프로세스에 신호를 보내지 않습니다.

| 파일 | 확인하는 것 |
|---|---|
| `versions.contract.test.ts` | 설치된 omo/senpi가 마지막으로 계약 테스트를 통과한 버전(`compat.json`)과 같은지 |
| `senpi-rpc.contract.test.ts` | 게이트웨이가 쓰는 RPC: 프로토콜/기능, `open_session`(재접속 attach, worker 세션), 턴 이벤트 모양, `get_entries`, 권한 요청 카드, steer, abort |
| `omo-plugin.contract.test.ts` | `omo --version` 형식, `--mode rpc --listen`, 전역 설정 공유와 게이트웨이 세션 분리, RPC 모드의 엔진 플러그인과 도구 로드, 알림 이벤트 |

엔진이나 senpi를 올린 뒤에는 `versions` 테스트가 먼저 실패합니다. `bun run test:contract`의 나머지가 모두 통과하면 `src/engine/compat.json`의 버전을 같은 커밋에서 갱신하세요.

CI(`.github/workflows/ci.yml`)는 dev→main PR, `main` push, 수동 실행에서 세 job(`unit`·`contract`·`android`)을 동시에 돌립니다. 네 번째 job `mutation`은 수동 실행에서만 돕니다. `dev` push에서는 돌지 않습니다(2026-10-13, "main 반영 규칙" 2). 실제 모델 호출과 비밀 값은 쓰지 않습니다.

| job | 하는 일 |
|---|---|
| `unit` | `bun run typecheck`, `npm pack --dry-run` 파일 목록 검사(`bun test test/unit/package-shape.test.ts`), `bun test test/unit` |
| `contract` | `compat.json`의 엔진을 설치하고, 패치 매니페스트가 있으면 `buildPatched`로 운영과 같은 `<버전>-zgw`를 만든 뒤 `ZGW_OMO_BIN`으로 `bun run test:contract`(가짜 모델) |
| `android` | Android 빌드 도구 이미지와 같은 JDK 17·SDK 36·Gradle 8.14.5로 `:core:test :app:testDebugUnitTest :app:assembleDebug`. 로컬의 `./android/build.sh test`가 같은 작업을 실행합니다(`test/unit/android-ci-parity.test.ts`가 두 목록이 같은지 확인) |
| `mutation` | 수동 실행(`workflow_dispatch`)에서 입력 `mutation`을 켰을 때만 `bun run test:mutation`. 시드 `ZGW_MUTATION_SEED`는 커밋 SHA 앞 8자리(16진수)를 10진수로 바꾼 값이라 같은 커밋은 같은 변이를 고릅니다. 상한 15분. dev→main PR의 필수 job이 아닙니다 |

`android/build.sh test-live`(실제 엔진과 게이트웨이를 띄우는 연동 테스트)와 `test/runtime`, `test/e2e`는 CI에 넣지 않았습니다. 로컬에서 필요할 때 실행합니다. `test/mutation`(뮤테이션 테스트, `bun run test:mutation`)은 `test:all`과 자동 CI에 넣지 않습니다. CI 뮤테이션은 수동 실행 전용입니다(무료 시간 보호). dev 머지 전 로컬 실행 규칙(새 무작위 시드)은 그대로입니다([패치 예정 44·47](patch-notes-next.md)). `test/unit/ci-workflow.test.ts`가 트리거·조건·시간 상한을 확인합니다.

작업·확인함의 native 수신 계약은 `test/runtime`의 런타임 테스트가 운영 엔진 빌드
(`omo/current`)로 확인합니다. 실행 명령과 2026-10-04 결과는 `test/runtime/README.md`에 있습니다.

끝에서 끝 확인 (가짜 모델로 승인과 음성까지):
```sh
bun test/fixtures/fake-model.ts                     # 가짜 OpenAI 호환 모델 (127.0.0.1:18994)
# omo 에이전트 폴더의 models.json/settings.json이 fake 제공자를 기본으로 쓰게 한 뒤 브리지(ZGW_OMO_AGENT_DIR로 지정)와 게이트웨이를 띄우고
ZGW_URL=http://127.0.0.1:8700 ZGW_VOICE_FILE=/path/to/voice.webm bun test/e2e/smoke.ts
```

## 버전

시멘틱 버저닝(`MAJOR.MINOR.PATCH`)을 쓰되, 커밋과 릴리스 버전의 단위를 분리합니다.

- 검증한 작업은 자주 커밋하고 push합니다. 내부 태스크 완료나 문서·테스트 변경마다 버전과 태그를 자동으로 올리지 않습니다.
- MINOR는 확인함처럼 사용자에게 제공할 기능 묶음의 완성·릴리스를 기준으로 결정합니다. 같은 기능의 서버·웹·Android 태스크를 각각 다른 MINOR로 나누지 않습니다. 1.0 전의 호환성 변경도 별도 MINOR 릴리스로 관리하며 MAJOR는 올리지 않습니다.
- PATCH는 기존 제공 기능의 버그 수정 릴리스에 사용합니다.
- 개발 중간 빌드는 대상 기능 버전의 `-beta.N` 번호를 올립니다(예: `0.7.0-beta.1`, `0.7.0-beta.2`). 지금 개발은 `0.8.0-beta.N`으로 이어 갑니다. 이미 공개한 태그(`v0.7.0-beta`, `v0.7.0-beta.N`, `v0.8.0-beta.N`)는 재작성하지 않습니다.
- 버전이 바뀌는 릴리스 커밋에는 `package.json` 변경을 함께 넣고 `v<버전>` 태그를 붙여 push합니다. 커밋 전에 기존 버전·태그와 릴리스 범위를 확인하고 CI 결과를 검증합니다.
- 운영 배포마다 다음 beta 번호를 붙입니다. 절차는 "업데이트 절차"의 "운영 배포의 버전 번호"에 있습니다.

Android APK를 새로 배포할 때는 해당 빌드의 `versionName`을 릴리스 버전과 맞추고 `versionCode`를 증가시킵니다. 단위 테스트나 화면 검증만으로 앱 버전을 올리지는 않습니다.

## 세션 닫기 확인 실패의 긴급 복구

게이트웨이는 세션 닫기 확인에 실패하면 5초 간격으로 최대 3번 다시 확인합니다.
각 확인의 제한 시간은 10초입니다. 게이트웨이를 시작할 때도 확인합니다.
기존 세션이 목록에 없으면 교체를 끝냅니다. 기존 세션 ID 또는 경로가 목록에 남아 있으면
교체를 취소하고 기존 세션을 다시 사용합니다. 확인이 끝날 때까지 사용자 메시지는 대기열에 둡니다.
재시도를 모두 쓰면 화면에 오류를 표시합니다. `/api/health`의
`rotation.<conversation>.blockers`는 `kind: "session_close_unknown"`을 표시합니다.
`rotation.<conversation>.closeRecovery`는 재시도 상태와 횟수를 표시합니다.
유효한 세션 목록 안에서 대상 ID 또는 경로와 일치하지 않는 다른 항목의 형식 오류는 무시합니다.
대상이 목록에 있는지만 판단하므로 안전합니다. 세션 목록 자체가 없거나 유효하지 않으면 차단을 유지합니다.

아래 DB 절차는 **최후의 복구 수단**입니다. 일상적인 세션 교체에 쓰지 마세요.
별도 운영 터미널에서 실행하세요. 게이트웨이와 브리지를 끄면 진행 중인 엔진 작업도 끝납니다.
읽기 전용 조회라도 다른 프로세스로 실행 중인 게이트웨이 DB를 열지 마세요.

1. `zigmini stop`으로 게이트웨이와 브리지를 끕니다. `zigmini status`로 둘 다 멈췄는지 확인합니다.
2. 멈춘 DB를 백업합니다. 복구 확인이 끝날 때까지 백업을 보관합니다:
   ```sh
   db="$HOME/.zigmini/data/gateway.sqlite"
   backup="$HOME/.zigmini/data/backups/manual-close-unknown-$(date +%Y%m%dT%H%M%S).sqlite"
   mkdir -p "$(dirname "$backup")"
   sqlite3 "$db" ".backup '$backup'"
   sqlite3 "$backup" 'PRAGMA integrity_check;'
   ```
   백업 검사 결과가 `ok`일 때만 계속합니다.
3. 서비스가 멈춘 상태에서 해당 대화의 최근 확인 실패 이벤트를 조회합니다:
   ```sh
   sqlite3 "$db" "SELECT seq, conv, ts, data FROM events WHERE type = 'session.close.unknown' ORDER BY seq DESC LIMIT 10;"
   ```
   소유권 차단을 풀기 전에 기존 native 세션이 멈췄는지 확인합니다. 삭제할 이벤트의 정확한 seq를 기록합니다.
4. **그 이벤트 하나만** 삭제합니다. 아래 `<confirmed-seq>`를 3단계에서 확인한 seq로 바꿉니다:
   ```sql
   DELETE FROM events WHERE seq = <confirmed-seq> AND type = 'session.close.unknown';
   ```
   `sqlite3 "$db"`에서 이 SQL을 실행합니다. 다른 기록이나 모든 확인 실패 이벤트를 지우지 마세요.
5. `zigmini start`로 서비스를 켭니다. `zigmini status`, `/api/health`, 대기 메시지 전달을 확인합니다.

지속 terminal 감시는 나이·수동·크기 기준 세션 교체를 막지 않습니다.
기존 세션을 닫으면 해당 감시도 멈춥니다. 게이트웨이는 감시를 인계하거나 다시 걸지 않습니다.
장기 감시는 별도 OMO 프로세스에서 실행하세요.

## 보안 메모

- 브리지는 `127.0.0.1`에만 열립니다. 그래도 이 맥의 다른 프로세스는 그 포트에 닿을 수 있습니다. 브리지 토큰이 유일한 접근 통제이므로 토큰 파일은 0600으로 두고 공유하지 마세요. 엔진 네이티브 RPC 소켓 자체는 macOS에서 인증이 없으니 브리지만 쓰게 두세요.
- 게이트웨이 웹 포트는 `127.0.0.1`에만 열려 있습니다. 밖에서 쓰려면 Tailscale Serve 같은 방식으로 여세요.
- 앱 연결은 기기별 페어링 자격 증명을 사용하며, 권한을 회수하면 해당 API·소켓
  접근도 차단합니다. 실행 권한은 별도로 엔진 세션 권한 프리셋(운영: full-access)을
  따릅니다. 페어링된 기기는 게이트웨이 주인과 같은 실행 권한을 갖습니다.

## 문서 언어

- 사용자·공개용 문서는 영어 기본 파일과 같은 폴더의 한국어 파일을 둡니다: `README.md`와 `README.ko.md`, `docs/operator.md`와 `docs/operator.ko.md`, `docs/second-mac-check.md`와 `docs/second-mac-check.ko.md`, `android/README.md`와 `android/README.ko.md`. 각 파일의 첫 줄은 다른 언어 판으로 가는 링크입니다.
- 이 문서들을 바꾸는 커밋은 같은 커밋에서 영어 파일과 한국어 파일을 함께 고칩니다.
- `CHANGELOG.md`, 에이전트 규칙(`AGENTS.md`, `assets/agent/gateway-rules.md`), 내부 기록(`docs/patch-notes-next.md`, `docs/open-issues.md`, 설계 문서), `host/omo-check/patches/README.md`는 파일 하나만 둡니다.
- npm 패키지에는 `README.md`(npm 페이지에 보임)와 `README.ko.md`가 들어갑니다. 다른 한국어 판은 원본처럼 패키지에 넣지 않습니다.
