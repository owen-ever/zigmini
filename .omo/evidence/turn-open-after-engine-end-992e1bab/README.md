# 버그 988: 엔진이 main의 답 중간에 끝나면 알림도 이어 가기도 없음 (작업 992e1bab, 2026-12-31)

원인, 사용자가 겪는 일, 고치는 방향은 `docs/patch-notes-next.md`의 988번에 있습니다. 이 글은 결과 파일과 다시 돌리는 방법을 적습니다. 저장소의 제품 코드와 시험은 바꾸지 않았습니다.

## 시험한 것

- 코드: dev `57aac7967`. 기록을 쓴 `6db1d75f6`까지 제품 코드는 같습니다.
- 엔진: 저장소가 정한 0.0.5-beta(`src/engine/compat.json`의 5.1.188). 모델은 가짜 모델입니다.
- 진짜 게이트웨이(`src/main.ts`), 브리지, 엔진을 격리한 홈에서 띄웠습니다. 끄기 전에 그 엔진이 이 시험의 자식 프로세스인지 번호로 확인했습니다.

## 결과

`results/cases.jsonl`의 한 줄이 한 경우입니다. 시각은 끊은 순간부터의 밀리초입니다. `update.*`는 업데이트를 시작한 순간부터입니다. `web`은 게이트웨이가 뜬 순간부터입니다.

| 경우 | 한 일 | 결과 |
| --- | --- | --- |
| `main.stream`, `main.tool` | main이 답이나 도구를 쓰는 중에 `SIGKILL` | 65초 동안 `notice`와 `turn.completed`가 없음 |
| `main.both` | main은 답을, 작업은 도구를 쓰는 중에 `SIGKILL` | 작업은 4.3초에 보고함. main은 다음 메시지(65.1초)까지 그 보고로 차례를 시작하지 않음 |
| `main.stream.bridge`, `main.tool.bridge` | 브리지에 `SIGTERM`, 같은 포트로 다시 시작 | 20초 동안 `notice`와 `turn.completed`가 없음. 쓰던 글은 1.9초에 저장됨 |
| `main.stream.clean.resume` | 엔진에만 `SIGTERM` | 엔진이 스스로 멈추고 게이트웨이가 차례를 닫음. 이어 가기는 보낼 필요가 없었음 |
| `main.stream.resume`, `main.tool.resume` | `SIGKILL` 뒤 `resume_session`(`interrupted`)을 보냄 | main이 이어서 끝냄. 차례가 닫힘. 도구 실행은 1번 그대로 |
| `work.stream`, `work.tool` | 작업이 일하는 중에 `SIGKILL` | 약 4.5초에 감시자의 물음이 가고 작업이 다시 움직임 |
| `update.main.stream` | main이 답을 쓰는 중에 업데이트 | 답이 끊기지 않음 |
| `update.work.tool` | 작업이 도구를 쓰는 중에 업데이트 | 도구가 끝까지 돌고 작업이 이어짐 |
| `update.work.tool.cut` | 위에서 마감에 옛 엔진을 끝냄 | 게이트웨이의 지시로 작업이 이어짐 |
| `web` | Aside의 작업 탭에서 메시지를 보내고 `SIGKILL`, 두 번 | 아래 글 기록 |

`results/web-round-1.txt`는 65초를 기다린 뒤 다음 메시지를 보낸 것입니다. `results/web-round-2.txt`는 정지 단추, 새로 고침, 다음 메시지의 차례입니다. 각 줄에 그때의 엔진 표시, 정지 단추, 쓰는 중인 글, 커서, 마지막 줄들이 있습니다.

화면 그림은 저장소 규칙(`.gitignore`)에 따라 커밋하지 않았습니다. 이 맥의 `~/Documents/zigmini-output/bug-988-screens/`에 있습니다.

| 그림 | 언제 |
| --- | --- |
| `1-after-65s.jpg` | 엔진이 다시 뜨고 1분 뒤. 커서와 정지 단추가 남고 지그는 쉬는 모습 |
| `2-after-next-message.jpg` | 다음 메시지를 보낸 뒤. 쓰다 만 옛 글이 새 답 아래에 있음 |
| `3-after-reload.jpg` | 새로 고친 뒤. 쓰던 글은 없고 정지 단추만 남음 |

## 결과를 읽을 때 알 것

- 첫 실행의 작업 경우 네 개는 버렸습니다. 가짜 모델이 main에 보낸 시작 글을 작업의 지시로 잘못 읽어 작업이 시작되지 않았습니다. 가짜 모델을 고쳐 다시 돌린 결과만 있습니다. `main.stream`, `main.tool`, `update.main.stream`은 고치기 전 모델의 결과이고, 작업을 시작하지 않으므로 이 잘못과 상관없습니다.
- `main.stream`에서 다음 메시지의 답이 앞 글과 같은 것은 고치기 전 가짜 모델 때문입니다. 엔진은 답이 없는 앞 메시지와 다음 메시지를 한 메시지로 합쳐 모델에 보냅니다.
- 이어 가기의 첫 시도는 거절됐습니다(`session_not_attached`). 시험용 연결이 세션에 붙어 있지 않아서입니다. `attach_session` 뒤에 다시 보낸 결과만 있습니다. 게이트웨이는 이미 붙어 있으므로 그 단계가 필요 없습니다.
- `The repetitive-turns stream rule`과 `Memory is unavailable` 알림은 가짜 모델이 같은 글을 되풀이하고 기억 저장소가 없어서 나온 것입니다.

## 확인하지 않은 것

- 앱의 화면(코드로만 봄), 컴퓨터가 꺼진 경우, 진짜 모델이 끊긴 도구를 다시 부르는지.
- 브리지를 다시 시작한 뒤 이어 가기 글을 보내는 방법.
- main에 목표(자동 계속)가 켜져 있을 때.

## 다시 돌리기

1. dev에서 작업트리를 만들고 `bun install`을 합니다.
2. `repro/harness.diff`와 `repro/model.diff`를 이름이 적힌 원본의 복사본에 적용합니다. `.txt`를 뗀 시험 파일 두 개를 `test/contract/`에 둡니다. `<work>`는 임시 폴더로 바꿉니다.
3. `<work>/config.json`에 `{"cases":["main.stream"],"out":"<work>/out/a.jsonl","ctl":"<work>/ctl"}`를 씁니다.
4. `bun run heavy test --clean-env --limit 15 -- bun test --timeout 1700000 test/contract/zz992.repro.test.ts`를 실행합니다.
5. `web` 경우에는 `repro/web.sh.txt`를 먼저 띄웁니다. 게이트웨이가 뜨면 Aside 확인이 저절로 돕니다.

## 격리와 정리

- 홈, 포트, launchd 접두사, `BUN_INSTALL`을 운영과 나눴습니다. 실행마다 네 값을 출력하고, 같으면 멈추게 했습니다.
- 운영 게이트웨이, 운영 엔진, 운영 DB, 도는 작업의 세션, 윈도우 시험 컴퓨터는 건드리지 않았습니다.
- 끝난 뒤 시험용 프로세스와 시험용 홈은 0개였고, Aside의 작업 탭은 모두 닫혔습니다.
