# 개선 686: 노션 연동 제거 (작업 b2fc395c)

기준: origin/dev `481993b38`, 브랜치 `feat/remove-notion-b2fc395c`. 노션 API는 부르지 않았습니다. 옛 코드의 비교에는 `127.0.0.1`의 가짜 서버를 썼습니다.

## 없앤 것과 남긴 것

| 대상 | 결정 | 근거 |
| --- | --- | --- |
| `src/schedule/notion.ts`, `host/schedule/cli.ts` | 없앰 | 노션 전용 |
| `src/schedule/reminders.ts`의 일정·반복 알림 계획과 1분 읽기 | 없앰 | 자료가 노션뿐 |
| `/api/settings/notion-token`, `POST /api/routines/<id>/test` | 없앰 | 노션 토큰 설정, 노션 반복 알림 시험 보내기 |
| `ZGW_NOTION_TOKEN_FILE`, `ZGW_SCHEDULE_FILE`, `ZGW_REMIND_DEFAULT_MIN`, `ZGW_REMIND_ALLDAY_HOUR` | 없앰 | 읽는 코드가 없어짐 |
| 웹 설정의 Notion 칸, 온보딩의 Notion 단계, `zigmini setup`의 노션 단계, 도커의 토큰 연결 | 없앰 | 노션 전용 |
| 폰 `reminder` 메시지, DB의 `reminders` 표, Android 앱 | 남김 | `/api/notify`, 예약 작업 알림, 엔진 스키마 알림도 씀(`src/main.ts`) |
| 예약 작업과 시간 계산, `ZGW_REMINDER_TICK_MS` | 남김 | 노션과 관계없음 |
| 보안검사의 `notion-token` 규칙 | 남김 | 유출 방지 |

## 옛 옵션 `zigmini setup --notion-token-file`

종료 코드 2로 멈추고 이유를 알립니다. 옵션 해석(`setupCommand`의 `parseSetupArgs`)은 홈 폴더 작성, 엔진 설치, 서비스 시작보다 먼저 끝납니다. 그래서 바뀌는 것이 없습니다. 조용히 무시하면 사용자가 토큰이 저장됐다고 오해할 수 있어서 거절합니다.

## 버그 623(서머타임 날 00시대의 반복 알림이 어긋남)과 예약 작업

America/New_York, Europe/Berlin, Australia/Lord_Howe의 서머타임 시작·종료 6가지 경우를 origin/dev 코드로 계산했습니다. 예약 작업(`occurrences`, `firstLocalInstant`)은 6가지 모두 맞았습니다. 노션 알림만 쓰던 `localTimeAt`은 6가지 모두 어긋났습니다.

## 실제 게이트웨이 시험: 옛 코드와 새 코드

`test/unit/setup-page-route.guards.ts`의 같은 시험을 옛 코드(origin/dev `481993b38`)와 새 코드에 돌렸습니다.

| 시험 | 옛 코드 | 새 코드 |
| --- | --- | --- |
| `/setup` 화면 | 통과 | 통과 |
| 없앤 주소가 404로 답함(맥, 승인된 폰) | 실패: `GET /api/settings/notion-token`이 200 | 통과 |
| 옛 예약 알림을 보내지 않고 `/api/notify`는 한 번 도착함 | 실패: 연결하자마자 옛 예약 알림을 보냄 | 통과 |
| 일정 서버 요청 0건, 옛 파일의 내용·권한·수정 시각 그대로 | 실패: 요청 3건 | 통과 |
| 로그에 옛 토큰 글자와 노션이 없음 | 실패: 노션 404 오류가 로그에 있음 | 통과 |

## 커밋 전 보안검사

첫 검사는 종료 코드 1, 1건이었습니다(`high-entropy-assignment`, `test/unit/setup-page-route.guards.ts:23`). 시험용으로 지어낸 글자였습니다. 평범한 문장으로 바꾼 뒤 종료 코드 0, 0건입니다. 검사 규칙과 허용 목록은 바꾸지 않았습니다.
