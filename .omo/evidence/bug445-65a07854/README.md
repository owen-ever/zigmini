# 버그 445 원인과 수정 증거 (작업 65a07854, 2026-11-26 KST)

모든 시각은 한국 시간입니다. 원자료(JSON Lines)의 `at`은 UTC입니다. 원자료에는 시간, 상태 코드, 오류 코드만 있습니다. 값, 경로, 응답 본문은 없습니다.

## 한 줄 결론

결정 새로고침과 그 주변 조회가 `events` 표를 `type`(+`json_extract`)으로 찾았는데, 표에는 `(conv, seq)` 색인만 있었습니다. 그래서 조회마다 `events` 표 전체(운영 약 350MB)를 처음부터 끝까지 읽었고, 그동안 게이트웨이의 하나뿐인 스레드가 멈췄습니다. `events(type, seq)` 색인과 결정 id 색인을 더해, 같은 조회가 그 종류의 행만 읽게 고쳤습니다.

## 측정 기준

- 운영: 게이트웨이 1.2.1-beta(엔진 5.1.79-zgw.3), 07:46 뒤 측정만 씁니다. 07:37:56 업데이트 뒤 07:37~07:40 측정은 쓰지 않았습니다. 이전 세대(1.2.0-beta)는 08:37까지 배수 중이었습니다.
- 운영에 한 일: `GET /api/health`(250ms마다 새 연결)와 `/usr/bin/sample <pid> 5`(멈춤 때 최대 6번)만 했습니다. 운영 DB와 `~/.zigmini/data`는 열지 않았습니다(파일 크기만 `stat`으로 봄). 설정 변경, 재시작은 하지 않았습니다.

## 파일

| 파일 | 무엇 |
| --- | --- |
| `prod-health-121b.jsonl` | 운영 `/api/health` 지연, 07:48~08:08. 250ms마다 새 연결(`node:http`, `agent: false`), 한도 60초. 요청마다 연결·헤더·끝까지 ms. `sample` 행은 그 시각에 뜬 표본 파일 이름 |
| `prod-health-121b-first.jsonl` | 같은 측정의 첫 실행, 07:46~07:47 (`sample` 경로 문제로 표본 없음) |
| `sample-summary.json` | 운영 멈춤 표본 5개와 격리 실행 표본 2개의 메인 스레드 집계. 원본 표본은 경로가 들어 있어 넣지 않았습니다 |
| `iso-before.json`, `iso-after.json` | 격리 게이트웨이의 고치기 전·후 지연 백분위 |
| `plans-before.txt`, `plans-after.txt` | `src`의 `events` 조회 42개의 `EXPLAIN QUERY PLAN`, 고치기 전·후 |
| `repro/` | 재현 도구: `seed.ts`(합성 DB), `iso-run.ts`(격리 게이트웨이 실행과 부하), `probe.ts`(지연 프로브와 표본), `plans.ts`(실행 계획) |

## 운영에서 본 것 (확인됨, 측정)

`prod-health-121b.jsonl`: 07:48:09~08:07:40에 4,662건을 보냈습니다. 답이 온 4,623건 중 1,213건이 1초를 넘었습니다. 중앙값 145ms, 90% 9,229ms, 99% 36,135ms, 최대 41,969ms. 08:05:30~08:05:39에는 39건이 연결 단계에서 끊겼습니다(`EPIPE` 34, `ECONNRESET` 5). 그 밖의 연결은 늘 바로 됐습니다.

1초 넘는 응답이 이어진 구간(일부):

| 구간 | 1초 넘음 | 가장 늦음 |
| --- | --- | --- |
| 07:50:24~07:51:17 | 215 | 25,789ms |
| 07:51:24~07:51:37 | 55 | 11,255ms |
| 07:53:08~07:53:41 | 130 | 12,815ms |
| 08:00:55~08:01:14 | 74 | 6,939ms |
| 08:03:16~08:03:36 | 77 | 8,807ms |
| 08:04:58~08:05:30 | 128 | 41,969ms |
| 08:05:40~08:06:25 | 183 | 19,429ms |

엔진 연결 끊김(main 전달, 추정): 운영 로그에는 08:05:58에 엔진 연결 `disconnected`, 08:06:10에 다시 `connecting`이 있습니다. 이 끊김은 08:04:58~08:06:25의 거의 이어진 멈춤 안에 있습니다. 게이트웨이가 수십 초 동안 엔진 소켓에 답하지 못해 연결이 끊겼다고 봅니다. 끊김의 직접 원인 코드는 확인하지 않았습니다.

## 멈춘 동안 메인 스레드는 표 전체 읽기 중 (확인됨, 표본)

07:50:24~07:50:50에 뜬 5초 표본 5개(`sample-summary.json`):

- 메인 스레드 표본 14,000개 중 13,742개(98%)가 `sqlite3_step` 안이었습니다.
- 디스크 읽기(`pread`) 9,184개 중 8,631개는 `sqlite3VdbeExec > sqlite3BtreeNext > moveToChild > readDbPage > pread`입니다. 행 하나를 찾아가는 경로(`sqlite3VdbeFinishMoveto`)는 477개뿐입니다. 즉 색인으로 몇 행을 찾은 것이 아니라 큰 표를 차례로 끝까지 읽었습니다.
- `json_extract`(`jsonExtractFunc`)는 거의 없습니다. `type` 조건에서 대부분의 행이 걸러지기 때문입니다.
- JS 함수 이름은 표본에 나오지 않습니다(`bun` 바이너리에 기호가 없음).

## 어떤 조회가 표 전체를 읽나 (확인됨, 실행 계획)

`plans-before.txt`: `src`의 `events` 조회 42개 중 21~22개가 `SCAN events`입니다. 모두 `conv` 없이 `type`(+`json_extract`)으로 찾는 조회입니다.

- 결정: `latestDecisionOperation`(`$.decisionId`), `hasNativePermissionAsked`, 권한 기록 중복 확인, 교체 보고 확인, 답 소비 확인, 옛 카드 옮기기.
- 협업: reader·release·read.settled·result_intent 조회. reader 조회 두 개는 표 전체 읽기 안에서 다시 표 전체를 읽습니다.
- 진단: `doctorCounts`의 `message.user` 수.

`src`의 다른 큰 표 조회(`omo_entries`, `work_*`)는 모두 색인을 씁니다.

## 왜 바쁠 때 몰리나 (확인됨, 코드 흐름)

- 결정 새로고침(`DecisionService.refresh`, `src/decisions.ts`)은 작업 알림마다 돕니다(`WorkRouter.notify` → `onDecisionsChanged`). 머지 알림 하나도 `sendNotices` → `notify`로 한 번씩 부릅니다. 작업 보고, main 차례 끝, 결정 화면 열기(`GET /api/decisions`)도 부릅니다.
- 새로고침 한 번이 답한 권한 카드마다 `hasNativePermissionAsked`를, 받는 중인 카드마다 `latestDecisionOperation`을 부릅니다. main 차례 끝의 대조(`reconcileMainDecisionHistory`)는 열린 main 카드마다 `latestDecisionOperation`을 부릅니다. 이것들이 모두 표 전체 읽기였습니다.
- 그래서 멈춤 길이는 "알림 수 × 카드 수 × 표 크기"로 늘어납니다. 빈 시험 게이트웨이(버그 381 작업의 비교)는 표가 작아 멈추지 않았습니다.

추정: 07:50:13에 이 작업이 머지 알림(작업 e3080065)을 받았고, 약 10초 뒤 50초 멈춤이 시작했습니다. 같은 알림이 다른 작업에도 갔습니다. 한 번의 시각 일치라 추정으로 둡니다. 운영 표본에 JS 이름이 없어서, 그 순간 어느 함수가 표 전체 읽기를 불렀는지는 모릅니다.

## 격리 재현 (확인됨)

- 합성 DB(`repro/seed.ts`): 이벤트 162,416개(약 364MB, 운영 349MB와 비슷), 닫힌 카드 3,000개, 열린 main 질문 카드 25개, 답한 뒤 확인 중인 권한 카드 8개. 값은 모두 합성입니다.
- 격리 게이트웨이(`repro/iso-run.ts`): 격리 홈, 빈 포트 5개, 무거운 명령 슬롯(test). 2초 뒤 `GET /api/decisions?limit=50`(결정 새로고침)을 0.5초 간격으로 20번 보내고, 그동안 `/api/health`를 250ms마다 잽니다. 실행마다 같은 DB 사본을 새로 씁니다.
- 고치기 전 코드는 origin/dev `07d0de4d`, 고친 코드는 이 브랜치입니다.

| | `/api/health` 중앙값 | 90% | 99% | 최대 | 1초 넘음 | `/api/decisions` 중앙값 | 최대 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 고치기 전 (`iso-before.json`) | 2,654ms | 3,292ms | 5,368ms | 5,368ms | 37건 중 20건 | 2,691ms | 5,088ms |
| 고친 뒤 (`iso-after.json`) | 2ms | 9ms | 50ms | 50ms | 61건 중 0건 | 62ms | 82ms |

고치기 전 격리 표본도 운영과 같이 메인 스레드의 97%(2,735개 중 2,655개)가 `sqlite3_step` 안이었습니다. 고친 뒤에는 5%(4,181개 중 212개)이고 `pread`는 0개입니다(`sample-summary.json`). 격리 DB는 막 만들어 운영체제 캐시에 있으므로 `pread` 비율은 운영보다 낮습니다.

## 고친 것

- `src/store.ts`: `CREATE INDEX IF NOT EXISTS events_type ON events(type, seq)`. `type`으로 찾는 조회가 그 종류의 행만 읽습니다.
- `src/store.ts`: `CREATE INDEX IF NOT EXISTS decision_operation_decision ON events(json_extract(data, '$.decisionId'), seq) WHERE type = 'decision.operation'`. 결정마다 부르는 `latestDecisionOperation`이 결정 id로 바로 찾습니다.
- `plans-after.txt`: 42개 모두 색인을 씁니다(`SCAN events` 0개).
- 색인은 게이트웨이가 DB를 처음 열 때 한 번 만듭니다. 합성 DB(364MB)에서 1,692ms, 두 번째 열기는 7ms였습니다. 운영 업데이트 뒤 첫 시작이 그만큼 늦어집니다(추정: 운영 DB 크기가 비슷하므로 몇 초).
- 조회 문장, 결정·작업 동작, 시간 한도는 바꾸지 않았습니다. 엔진 패치도 늘리지 않았습니다.

## 시험

- 새 시험 3개는 모두 뮤테이션 감시 묶음(`test/unit/event-type-index.guards.ts`의 `GUARDS`)입니다(3/3). 일반 실행은 `test/unit/event-type-index.test.ts`입니다.
- 각 감시는 결정 경로가 실제로 보낸 SQL을 모아 SQLite의 실행 계획을 묻습니다. 고정 대기와 시간 한도 비교는 없습니다.
- 고치기 전 코드(`07d0de4d`의 `src`)에 대면 3개 모두 실패합니다(`SCAN events`, `keyed by decision id: SCAN events`). 고친 코드에서는 3개 모두 통과합니다.
- 뮤테이션(로컬, 새 무작위 시드): `bun run test:mutation event-type-index`, 시드 1804655772, 후보 5개 중 5개 모두 잡힘, 살아남은 변이 0, 동등 변이 제외 0. 증거: `.omo/evidence/mutation/2026-11-25T230709.158Z-event-type-index-seed1804655772.json`.

## 하지 않은 것

- 결정 새로고침이 알림마다 도는 구조, 열린 main 카드마다 이벤트를 읽는 `eventsAfter` 경로(운영 표본의 3%)는 그대로입니다. 측정에서 멈춤의 주된 원인이 아니었습니다.
