# 날짜 구분선 (개선 901, 작업 b77fbcf2)

기준: `test/kit-20261229`의 `5c4acf903`. 브랜치: `feat/day-lines-b77fbcf2`. 시각은 한국 시간입니다.

## 실제 화면(웹)

- 도구: `day-lines-web.ts`. Aside CLI(`aside repl`)의 탭 하나에서 실제 페이지(`test/preview/pages-server.ts?days=1`)를 엽니다. 대화는 지어낸 것입니다.
- 명령: `bun .omo/evidence/day-lines-b77fbcf2/day-lines-web.ts <wide | phone | steps> <사진 폴더> <고치기 전 사본>`
- 사진: `~/Documents/zigmini-output/ui-renewal-feedback-20261229/day-lines/` (저장소에 넣지 않음)

| 확인 | 결과(2026-12-30 01:17) |
| --- | --- |
| 사흘의 대화, 1440과 390 폭, 한국어와 영어, 라이트와 다크 | 선 3개, 날마다 하나. 글이 가운데, 옆으로 넘치지 않음, 페이지 오류 0 |
| 고치기 전의 같은 대화 | 00:02의 도구 줄이 "어제" 아래에 있음 |
| 이전 메시지를 불러옴 | 읽던 줄의 위치 443px에서 442px(반올림) |
| ▼, ▼, ▲ | 193, 389, 193. 날짜 선 위 8px에서 멈춤 |
| 모두 골라 복사 | 메시지 글은 있고 날짜는 없음 |
| 하루 뒤에 화면으로 돌아옴 | "오늘"이 "어제"로, "어제"가 요일로 바뀜 |
| 자정 뒤에 보낸 글이 아직 가는 중 | 그 글 위에 새 날의 선 |
| 이틀의 작업 대화 | 선 2개. 새 날의 첫 도구 줄 위에 작업 이름이 다시 나옴 |

## 타입 검사와 웹 단위 시험

- 헤비슬롯(test) 하나에서 격리 홈으로 돌았습니다(2026-12-30 01:56). `bun run typecheck` 종료 코드 0. 화면 시험 69개 파일, 1381개 통과, 실패 0.
- 먼저 돈 타입 검사는 오류 2건으로 실패했습니다. 공용 시험 문서 `tour-dom.ts`에 더한 `insertBefore`를 두 시험 파일이 이미 따로 갖고 있었습니다. 하나는 지우고 하나에는 `override`를 붙였습니다.
- 바뀐 줄의 뮤테이션은 아직 돌지 않았습니다. dev에 머지하기 전에 돌립니다. 기준 줄은 시험 파일 553개에서 빠진 것이 없습니다.

## 앱

- 명령: `bash android/build.sh app-test`를 `ChatRows*`, `ScreensTest`, `OutboxScreenTest`로 세 번. android 자리 하나에서 2026-12-30 01:41부터 01:46까지 돌았습니다.
- 결과: ChatRowsGuardTest 9개, ScreensTest 62개, OutboxScreenTest 1개 통과. 실패 0.
- 사진: `app-light.png`, `app-dark.png`. `ScreensTest.aLineWithTheDateStandsAboveTheFirstRowOfEachDay`가 그렸습니다. 사흘의 대화, 게이트웨이 알림이 처음인 날, 어제 쓰고 늦게 가는 글, 보내는 중인 글이 처음인 날이 있습니다.
- 진짜 폰과 가상 폰에서는 보지 않았습니다. 앱으로 돌아올 때 "오늘"이 바뀌는 것은 코드로만 확인했습니다.

## 고치기 전에 실패하는지

새 시험을 `5c4acf903`의 `web/`에 돌렸습니다(2026-12-30 01:13). `day-lines-web`의 여섯 경우가 모두 실패했습니다. 고친 코드에서는 모두 통과합니다.
