# 통과 기준과 증거 (작업 5417268e, 개선 883)

2026-12-30 KST. 시험의 결과는 전체 시험(커밋 `750683809`, 02:46~03:50)의 통과 기록에서 이름으로 찾았습니다.
그 뒤로 이 시험들이 읽는 제품 코드(`src/`, `web/`)는 바뀌지 않았습니다. 바뀐 것은 계약 시험 한 파일과 그 도우미이고,
고친 뒤 `work-chat.contract` 13개를 다시 돌려 모두 통과했습니다([test-all.md](test-all.md)).

## A. 다섯 상태에서 글이 한 번만 전달되고 main을 깨우지 않음

실제 엔진과 대본 모델로 돌린 계약 시험 다섯 개와, 전달 횟수와 main의 차례를 세는 단위 시험입니다.

| 시험 | 결과 |
|---|---|
| `a running work reads the message while its tool runs, once, and main hears of it on its next turn` | 통과 |
| `a waiting work answers and waits again` | 통과 |
| `a work that waits for an answer reads the message at once, and its question can still be answered` | 통과 |
| `a completed work answers and stays completed since the same time` | 통과 |
| `a cancelled work answers and stays cancelled since the same time` | 통과 |
| `a message reaches a running work once, as the user's own, however often the page sends it` | 통과 |
| `a note alone wakes nobody; main's next input carries it once, and reading that input marks it read` | 통과 |

## B. 다시 시작과 엔진 교체를 넘김, 늦은 완료 보고(버그 879)

| 시험 | 결과 |
|---|---|
| `a gateway restart loses neither the message, nor the note for main, nor sends anything twice` | 통과 |
| `a message the user sends while the work moves to the new engine is read there once, and main reads its note once` | 통과 |
| `notes and commands outlive the gateway: a new one still has them and sends the message once` | 통과 |
| `a completed report on main's older instruction leaves a work open that the user wrote to` | 통과 |
| `the wake says when a report that should end its work came too late for that` | 통과 |
| `a terminal report on an older command_seq says the work was not closed and names the latest seq; the current one closes (bug 75)` | 통과 |

## C. 안 읽은 글이 있으면 main의 지시, 닫기, 취소를 막고 그 글을 돌려줌

| 시험 | 결과 |
|---|---|
| `main's instruction, close and cancel wait until it read what the user wrote` | 통과 |
| `a call main already made is answered from the store although the user wrote since, and a wrong number is refused` | 통과 |
| `a note shows main a bounded text and the refusal the oldest notes` | 통과 |

## D. 보는 화면에만 보내고, 비밀 값과 내부 글을 보내지 않음

보지 않는 화면이 받은 것은 0건입니다. 화면이 닫은 뒤에 온 것도 0건입니다(`a screen gets the conversation of the work it shows and nothing of any other`, 고친 시험으로 통과).

| 시험 | 결과 |
|---|---|
| `home keeps the path suffix and newlines while tokens disappear` | 통과 |
| `only command text, media and command identity reach the conversation` | 통과 |
| `notices, decisions, watcher requests, cancels and private messages stay hidden` | 통과 |
| `tools redact across both cut edges and combine call and result by id` | 통과 |
| `no part of a value that is written with spaces goes out before the value is whole` | 통과 |
| `a page of another site can neither read, watch, write to nor stop a work` | 통과 |

200MiB 세션의 첫 화면([measure-session.txt](measure-session.txt)): 보통 세션은 4ms에 열리고 끝의 0.25MiB만 읽습니다. 메모리는 1MiB 늘었습니다.
보여 줄 줄이 거의 없는 세션은 파일을 모두 읽어 89ms가 걸리고, 메모리는 8.9MiB 늘었습니다.

## E. 실제 브라우저

- 연 기능 전체를 실제 엔진으로 91개, 일곱 쪽과 여닫는 움직임을 113개 확인했고 실패는 0개입니다(`750683809`, 2026-12-30 03:51~03:53). 넓은 폭과 폰 폭, 라이트와 다크입니다.
- 앞선 기록: [browser.txt](browser.txt), [browser-opened.txt](browser-opened.txt), [browser-renewed.txt](browser-renewed.txt), [mockup-v2.md](mockup-v2.md), [motion.md](motion.md)

## F. 실제 모델

네 번의 짧은 시험입니다([real-model.md](real-model.md)). 사용자의 글을 main의 뒤 지시보다 앞세웠고, 언어·범위·끝나는 시각이 달라질 때 스스로 보고했습니다. 단순한 질문에는 답만 하고 보고하지 않았습니다.
이 시험에서는 보고 도구 대신 보고를 저장하는 명령을 썼습니다. 게이트웨이를 지나는 길은 A와 B가 확인합니다.

## G. 합친 코드의 전체 확인

| 확인 | 결과 |
|---|---|
| 전체 시험 | 704개 파일, 10,684개 통과, 1개 실패. 실패는 시험의 잘못이었고 고쳤습니다([test-all.md](test-all.md)) |
| 잠긴 기능의 시험 | 41개 파일, 197개 통과, 실패 0개 |
| 바뀐 줄의 뮤테이션 | 마지막 실행에서 68개 중 68개를 잡음([mutation.md](mutation.md)) |
| 보안검사 | 커밋마다 0건 |

**남음:** 패키지에 대한 의견을 고친 뒤, 최신 dev를 합친 코드에서 전체 시험, 앱 전체 시험, 웹 화면 확인을 한 번씩 더 돌립니다. dev 머지는 그 뒤입니다.

## 확인하지 못한 것

- 실제 사파리와 파이어폭스, 윈도우
- 실제 모델이 게이트웨이의 보고 도구로 보고하는 것(위의 F에 적은 까닭)
