# 버그 716, 456: 끊기는 요청 수정

기준 커밋은 `4b36e55ee`입니다. 모든 재현은 127.0.0.1의 빈 포트에서 했습니다. 운영 게이트웨이와 엔진은 쓰지 않았습니다.

## 버그 716: 쉬는 연결을 닫는 순간에 보낸 POST가 사라짐

`src/local-request.ts`의 `localRequest()`가 요청마다 새 연결을 엽니다(`keepalive: false`). 실패한 요청은 다시 보내지 않습니다.

| 확인 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 닫는 순간에 실제 함수 `maintenanceRequest()`로 POST 250번(`repro/race.ts`, 한 번씩 실행) | 11번 도착하지 않음(`ECONNRESET`) | 0번 |
| 두 번 도착한 요청 | 0번 | 0번 |
| 서버가 재사용 연결을 닫는 고정 시험(`local-request-callers.test.ts`) | 실패 | 통과 |

같은 시험 파일이 `src/`와 `host/` 전체를 읽습니다. 공용 함수 없이 GET이 아닌 요청을 보내는 코드가 새로 생기면 실패합니다. 고치기 전 코드에서는 9개 파일을 찾았습니다(`bug716-callers-before.txt`).

## 버그 456: 답이 늦은 GET을 서버가 끊음

`src/http-answers.ts`의 `httpAnswers()`가 답을 준비하는 동안 시간 한도를 풀고, 답을 보내기 직전에 10초 한도를 다시 겁니다. `src/main.ts`의 두 수신 서버가 모두 씁니다.

| 확인 | 고치기 전 | 고친 뒤 |
| --- | --- | --- |
| 실제 게이트웨이에서 9초 걸리는 GET, 웹 포트(한도 1초) | 4.0초에 끊김 | 200 |
| 실제 게이트웨이에서 9초 걸리는 GET, 앱 포트(한도 1초) | 4.0초에 끊김 | 200 |
| 답을 보낸 뒤 쉬는 연결(한도 2초) | 4.0초에 닫힘 | 4.0초에 닫힘 |
| 처리 중 오류가 난 뒤 쉬는 연결 | 4.0초에 닫힘 | 4.0초에 닫힘 |
| 본문이 오다가 멈춘 POST | 4.0초에 닫힘 | 4.0초에 닫힘 |
| 9초 동안 쓰는 스트림 | 4.0초에 끊김 | 4.0초에 끊김 |
| 64MiB 파일, 받는 쪽이 3초 멈춤 | 모두 받음 | 모두 받음 |
| 64MiB 파일, 받는 쪽이 9초 멈춤 | 끊김 | 끊김 |

웹소켓은 HTTP 한도로 닫히지 않고, 자기 한도(시험에서는 8초)로 닫힙니다.

**지시와 다르게 한 점:** 한도는 본문이 없는 요청에서만 풉니다. 모든 요청에서 풀면 본문이 오다가 멈춘 요청이 20초 뒤에도 닫히지 않았습니다(`results.json`의 `always`). 예를 들어 폰이 업로드 중에 사라지면 그 요청이 계속 남습니다. 본문이 있는 요청은 답이 늦어도 Bun이 원래 끊지 않으므로 풀 필요가 없습니다.

긴 스트림과 오래 멈춘 다운로드가 끊기는 것은 전에도 같았습니다. 게이트웨이는 지금 스트림으로 답하지 않습니다.

## 바꾼 파일

- 새 모듈: `src/local-request.ts`, `src/http-answers.ts`
- 716 호출부: `host/omo-bridge/`의 `task-control.ts`, `git-guard.ts`, `attachment-read.ts`, `agent-collaboration.ts`, `agent-tool-permissions.ts`와 `src/maintenance.ts`, `src/update/handoff-system.ts`, `src/update/cli.ts`, `src/cli/security-import.ts`
- 456 연결: `src/main.ts`(import 한 줄과 `Bun.serve` 두 곳)
- 시험: `test/unit/local-request*`, `test/unit/http-answers*`, `test/mutation/local-request.test.ts`, `test/mutation/http-answers.test.ts`. 새 단위 시험 15개 가운데 9개가 뮤테이션 감시 시험입니다.

## 시험 결과

- 새 단위 시험 15개와 `bun run typecheck`가 통과했습니다.
- 고친 파일과 관련된 단위 시험 파일 92개를 돌렸습니다. 1762개가 통과하고 28개가 실패했습니다.
  - 26개는 격리 홈에 엔진이 없어서 실패했습니다. 고치기 전 코드에서도 같은 26개가 실패합니다.
  - 1개(`attachment-api`의 "real WS hello")는 임시 폴더 경로가 길어 소켓을 만들지 못했습니다. 고치기 전 코드와는 비교하지 않았습니다.
  - 1개(`attachment-api`의 "accepted-message dispatch")는 이 수정만 얹은 코드에서는 통과합니다. 같은 작업 폴더에서 함께 진행 중인 다른 수정에서 생긴 실패입니다.
- 뮤테이션 구역 3곳에 변이 후보가 2개, 5개, 6개 있습니다.

## 확인하지 않은 것

- 뮤테이션 시험은 돌리지 않았습니다. 후보가 있는지만 확인했습니다.
- 전체 시험과 계약 시험은 돌리지 않았습니다. 버그 456의 계약 시험 실패가 없어지는지는 확인하지 않았습니다.
- 위의 엔진이 필요한 시험 26개는 이 수정이 맞는지 보여 주지 못합니다.
- `/api/commands`가 왜 늦는지는 조사하지 않았습니다.

## 추가로 옮긴 호출부 (범위 확대)

처음에 남겨 둔 7곳도 `localRequest()`로 옮겼습니다. 이제 공용 함수 없이 로컬 서버로 보내는 GET 아닌 요청은 없습니다. `OUTSIDE`에는 보내지 않고 본문 변환에만 쓰는 `Request` 2곳만 남았습니다.

- `src/omo/generations.ts`의 `bridgeLiveness`(주입한 fetch 유지), `src/cli/pair.ts` 2곳
- `src/adapters/voice/stt.ts`, `src/adapters/voice/tts.ts`
- `host/omo-check/check.ts`, `host/omo-check/scheduler.ts`

확인한 것:

- 작은 서버로 음성 업로드, 브리지 상태 확인, 앱 내려받기 링크 요청을 보냈습니다. 음성 파일과 필드 4개가 multipart로 그대로 도착했고, 인증 헤더와 주입한 fetch도 그대로 쓰였습니다.
- 관련 단위 시험 파일 21개가 통과했습니다(391개).
- `cli-pair.guards.ts`와 `app-download.guards.ts`는 요청 옵션 전체를 비교합니다. 그래서 기대값에 `keepalive: false`를 더했습니다. 비교를 느슨하게 하지 않았고, 이제 새 연결을 쓰는지도 확인합니다.
- `check.ts`의 폰 알림은 실제로 보내 보지 않았습니다.

## 진짜 게이트웨이와 엔진에서 본 전과 후

2026-12-24 00:48~01:12 KST. 게이트웨이, 브리지, 엔진 `5.1.79-zgw.23`, 확장 도구는 모두 진짜입니다. 모델만 가짜이고 격리된 홈을 썼습니다. 고치기 전은 `4b36e55ee`입니다.

| 확인 | 고치기 전 | 고친 뒤 | 기록(`real/`) |
| --- | --- | --- | --- |
| 456: 엔진의 `get_commands` 답이 14초 늦을 때의 첫 요청 | 12.0초에 `ECONNRESET` | 14.0초에 성공 | `late-before.json`, `late-after.json` |
| 456: 답을 14초 뒤에 보낸 연결 | 답 없이 12.0초에 끊김 | 답을 보내고 10.0초 뒤에 닫힘 | 같은 파일 |
| 456: 바로 답한 뒤 조용한 연결 | 12.0초 뒤에 닫힘 | 10.0초 뒤에 닫힘 | 같은 파일 |
| 716: 게이트웨이가 쉬는 연결을 닫는 순간에 `zgw_precomment`를 600번 부름 | 47번 `The socket connection was closed unexpectedly`. 이 47개는 화면에 나오지 않음 | 600번 모두 저장되고 화면에 나옴 | `lost-before.json`, `lost-after.json` |

716의 첫 시도에서는 고치기 전 코드로 300번을 불러도 하나도 사라지지 않았습니다(`lost-before-aimed-once.json`). 닫는 순간을 처음에 한 번만 재서, 회차가 지날수록 겨눈 순간이 빗나갔기 때문입니다. 회차마다 새로 재도록 고친 뒤 재현됐습니다. 기록의 `closedMsAfterAim`은 겨눈 순간과 실제로 닫힌 순간의 차이입니다.

같은 시험을 다시 돌리려면 `GATEWAY`(게이트웨이의 `src/main.ts`)나 `TREE`(확장 코드가 있는 폴더)에 고치기 전 코드의 경로를 넣습니다.
