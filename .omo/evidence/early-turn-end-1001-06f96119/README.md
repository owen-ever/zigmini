# 버그 1001의 증거: main이 도구를 쓰는 중에 업데이트하면 답이 오기 전에 차례가 닫힘

작업 06f96119가 2026-12-31 KST에 모았습니다. 이 작업은 기록만 했고 코드를 바꾸지 않았습니다. 버그의 설명은 `docs/patch-notes-next.md`의 1001절에 있습니다.

## 파일

- `events.txt`: 경우마다 엔진이 보낸 이벤트, 게이트웨이가 차례를 연 줄과 닫은 줄, 웹이 받은 이벤트를 시간 순서로 적었습니다.
- `repro/`: 재현 도구입니다. 바탕은 작업 098db397의 도구입니다.
  - `hub-record.diff`: `src/hub.ts`에 넣은 기록용 줄입니다. 같은 줄에 붙여서 줄 번호가 바뀌지 않습니다.
  - `harness.diff`, `model.diff`: `test/contract/update-background.harness.ts`와 `test/fixtures/fake-model.ts`의 복사본에서 바꾼 것입니다.
  - `cases.test.ts.txt`, `config.ts.txt`: 여섯 경우와 설정입니다.

## 돌린 것

- dev `c306d62b9`에서 여섯 경우, dev에 988의 수정(`ed29ca6f6`)을 커밋 없이 합친 트리에서 세 경우입니다. 한 번에 이어서 돌렸습니다(271초와 126초).
- 진짜 게이트웨이, 브리지, 엔진 0.0.6-beta입니다. 모델은 가짜입니다.
- 홈, 포트, launchd 접두사, `BUN_INSTALL`을 운영과 나눴고, 경우마다 네 값을 출력해 확인했습니다.
- 결과는 여덟 경우 통과, 한 경우 실패입니다. 여기서 통과는 도구가 도는 중에 업데이트했고 끝까지 기록했다는 뜻입니다.
- 실패한 것은 등록 에이전트 경우(`agent.tool.update`)입니다. 시험용 에이전트가 `agent_not_ready` 경고를 내고 모델을 부르지 않았습니다. 그래서 볼 것이 없었습니다.

## 추정과 비교

작업 098db397의 추정은 맞았습니다. `settleMainTurn`이 엔진의 `agent_settled`를 차례의 끝으로 봅니다. 다시 연결한 뒤의 복구가 닫는 길도 함께 적었지만, 그 길로 닫힌 경우는 없었습니다.

## 확인하지 않은 것

- 웹과 앱의 화면, 앱 알림, 소리로 읽기는 코드로만 봤습니다.
- 진짜 모델이 새 메시지와 앞 지시를 어떤 순서로 다루는지는 보지 않았습니다.
- eval이 2분을 넘겨 끊기는 경우와 3.1.0-beta에서의 재현은 하지 않았습니다.
- 작업 세션 경우에서, 작업의 실행이 끝난 뒤(32.9초) main에 알림이 하나 갔습니다. 그 내용은 기록하지 않았습니다. 옮기는 동안에는 알림이 없었습니다.

## 다시 돌리기

1. dev에서 작업트리를 만들고 `bun install`을 합니다.
2. 원본 두 파일을 `zz1001.harness.ts`, `zz1001-model.ts`로 복사하고 두 diff를 적용합니다. `.txt`를 뗀 두 파일은 `test/contract/`에 `zz1001.repro.test.ts`, `zz1001.config.ts`로 둡니다. `hub-record.diff`는 `src/hub.ts`에 적용합니다. 이 파일들은 커밋하지 않습니다.
3. `config.ts`가 가리키는 JSON에 `{"tree":"dev","cases":["main.tool.update.base"],"out":"<결과 파일>"}`을 씁니다.
4. `bun run heavy test --clean-env --limit 25 -- bun test --timeout 180000 test/contract/zz1001.repro.test.ts`를 실행합니다.
