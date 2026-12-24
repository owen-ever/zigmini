# 버그 765 증거: 할 일을 끝내고 기다리는 작업이 「응답 없음」으로 보임

작업 f4553ba6, 브랜치 `fix/work-status-labels-f4553ba6`, 시작점 dev `22e6999f7`. 시각은 KST입니다.

## 기준과 증거

| # | 확인한 것 | 증거 |
|---|---|---|
| 1 | 작업 bdff6bd7의 실제 순서를 고치기 전 코드로 재생하면 `unresponsive`, `stall_stopped`가 되고 main이 깨어난다 | `red-before-fix.txt` |
| 1 | 고친 뒤에는 `waiting`, `merge_wait`이고 main이 깨어나지 않는다. 카드의 글이 묶음의 이름을 말한다 | `related-unit-tests.txt`, `test/unit/work-watch-merge-wait.guards.ts` |
| 2 | 기다린다는 증거가 없으면 「멈춤」이다. 글이 멈춘 때와 마지막 보고를 말하고, main은 정지 하나에 한 번 깨어난다 | 같은 시험 |
| 3 | 도는 중에 기록이 없으면 「응답 없음」이다. 글이 지난 분을 1분마다 새로 말하고, 30분에 고장이 된다 | 같은 시험 |
| 4 | waiting으로 보고하고 배경 작업이 남은 작업은 150분 뒤에도 「대기 중」이고, main은 한 번 알림을 받는다 | `red-before-fix.txt`(고치기 전), `test/unit/work-watch-stall.guards.ts` |
| 5 | git을 읽지 못함, 상대 작업이 끝남, 커밋이 지시보다 오래됨, 묶음이 이미 머지됨에서 「멈춤」이 되고 main이 깨어난다. 답이 오기 전에는 깨우지 않는다 | `test/unit/work-watch-merge-wait.guards.ts` |
| 5 | 두 브랜치의 커밋이 같으면 증거로 쓰지 않는다 | `test/unit/merge-check.guards.ts` |
| 6 | dev `22e6999f7`의 웹 코드에 새 값을 넣으면 카드가 「응답 없음」으로 남는다. 새 상태 값을 넣은 비교용 항목은 사라진다 | `old-web-reads-new-data.txt` |
| 6 | dev `22e6999f7`의 앱 파서는 값을 이름으로만 읽고 모르는 값을 무시한다. v3.0.0-beta, v3.0.2-beta, v3.1.0-beta의 파서도 같은 글이다 | 코드 흐름(`android/core/.../WorkStatus.kt` `workStatusItemOf`) |
| 6 | dev `528c8affd`의 앱 파서를 실제로 돌려 새 값을 넣으면 카드가 「응답 없음」과 글을 그대로 남긴다. 새 상태 값을 넣은 비교용 카드는 사라진다 | `old-app-reads-new-data.txt` |
| 7 | 세 상황의 웹 화면, 컴퓨터(1280x860)와 폰(390x844), 한국어와 영어 | `web-captures.txt`, `web-captures.json` |
| 7 | 세 상황의 앱 화면과 길게 눌렀을 때 나오는 까닭, 한국어와 영어 | `app-card-tests.txt`, `WorkStatusScreenTest.kt`가 카드마다 글을 확인하고 화면을 찍음 |
| 7 | 캡처에 쓴 글이 게이트웨이의 판정이 만든 글과 같다 | `notes-made-by-the-judge.json` |

## 뮤테이션(2026-12-24, 새 무작위 시드)

| 대상 | 시드 | 결과 |
|---|---|---|
| 바뀐 줄을 감시하는 시험 파일 9개, 첫 실행 | 파일마다 다름 | 8개 통과. `agent-isolation-t18`에서 1개가 살아남음(`src/work-watch.ts` 224행, 이번에 바꾸지 않은 줄) |
| `agent-isolation-t18`, 시험을 보강한 뒤 같은 시드 | 1015273835 | 36개 모두 잡음 |
| `agent-isolation-t18`, 새 시드 | 882679558 | 36개 모두 잡음 |
| 머지 대기 판정의 모든 변이(`work-watch-merge-wait`) | 1808374052 | 25개 모두 잡음, 제외 없음 |
| 웹 카드의 모든 변이(`web-card-lines`) | 505641477 | 29개 가운데 1개가 살아남음. 「멈춤」과 「응답 없음」이 서로 바뀌는 변이 |
| 웹 카드의 모든 변이, 시험을 고친 뒤 | 2007663912 | 29개 모두 잡음 |
| 앱의 작업 카드(`WorkModelMutationTest`, 「멈춤」을 읽는 키와 글 포함) | 시험마다 다름 | 12개 모두 잡음 |

기록은 `.omo/evidence/mutation/`에 있습니다. 실패한 실행의 기록도 지우지 않았습니다.

첫 실행에서 살아남은 변이는 `storedStopReceipt`(취소 영수증 찾기)의 것입니다. 다른 관찰 기록을 영수증으로 착각하는 변이였습니다. 제외하지 않고, 그 경우를 보는 확인을 시험에 더했습니다.

## 새 엔진(5.1.188)과 합친 트리

새 엔진 작업 0d5f1d7d의 커밋 `f0296f27a`를 이 브랜치에 합쳤습니다. dev `528c8affd`가 그 안에 있습니다.

| 확인한 것 | 결과 |
|---|---|
| 충돌 | 문서 네 개(CHANGELOG, 매뉴얼 두 언어, 패치 예정 노트)뿐. 양쪽의 줄을 모두 남김. 매뉴얼은 언어마다 문장 하나를 합침 |
| 형식 검사 | 통과 |
| 관련 게이트웨이 시험과 웹 카드 시험, 파일 30개 | 630개 통과, 실패 0(`merged-tree-unit-tests.txt`) |
| 뮤테이션 감시 구역 | 3632곳 검사, 못 찾은 곳 0. 도구가 확인할 수 없는 109곳은 따로 표시됨 |
| 엔진 상태(lifecycle)의 뜻 | 5.1.79와 같음. 상태를 정하는 `session-lifecycle-reducer.ts`가 두 엔진에서 같은 글이다. 5.1.188은 기다리는 배경 작업을 32개까지만 싣고 나머지 개수를 `backgroundOmitted`로 알린다. 목록이 비지 않으므로 `waiting_background` 판정과 게이트웨이의 `ownedQuiet`은 달라지지 않는다 |

엔진 상태는 두 엔진의 원본을 비교해 확인했습니다. 5.1.188을 실제로 띄워 세 상황을 만들지는 않았습니다.

## 화면 캡처

PNG 파일은 `captures/`에 있습니다. `.gitignore`가 `.omo`의 PNG를 빼므로 커밋하지 않습니다. `web-captures.json`에는 화면마다 카드의 상태 글, 색, 함께 나온 글, 위치가 있습니다.

- 웹은 `test/preview/work-status-server.ts`로 실제 `web/` 코드를 띄우고 가짜 데이터를 넣었습니다. 브라우저는 Aside CLI(`aside repl`)입니다. 이 작업이 연 탭만 썼고, 화면 크기를 되돌린 뒤 닫았습니다.
- 미리보기 화면에는 `status.title` 같은 사전 이름이 그대로 보이는 곳이 있습니다. 미리보기가 작업 상태의 사전만 읽기 때문입니다. 실제 웹에서는 보이지 않습니다.
- 「멈춤」 카드의 모양 이름(`ws-node ws-unresponsive`)과 색은 「응답 없음」 카드와 같습니다.

## 시험이 하지 않은 것

- 실제 게이트웨이 프로세스를 띄워 10분을 기다리는 확인은 하지 않았습니다. 판정 시험은 실제 저장소, 실제 머지 차례, 실제 git 저장소를 쓰고 시계만 옮깁니다.
