# 버그 370 조사: 에이전트 도식이 그려지지 않고 JSON 코드 블록으로 보임

- 작업: 7ea9f7de (명령 1, 2). 조사 기준: dev `cbb0f5e5`.
- 증상 사례: main 세션 `~/.zigmini-gateway/omo-agent/sessions/zgw-main-20261119T070121Z-48223018.jsonl` (읽기만 함), 2026-11-19 답변의 `zigmini-diagram` 블록 6개.
- 코드 수정 없음. 기록만 합니다.

## 재현 방법 (격리)

1. 작업 worktree의 `web/diagram.js`를 Bun에서 직접 import 했습니다. 운영 게이트웨이와 브라우저는 쓰지 않았습니다.
2. 같은 worktree의 `web/vendor/marked.umd.js`(웹이 쓰는 marked)를 불러 `diagramParts(답변 원문 전체, marked)`를 실행했습니다. 웹 채팅과 같은 경로입니다(`web/app.js:697-699` `renderMarkdown` → `renderDiagramMarkdown`).
3. 블록마다 `parseDiagram(본문)`도 따로 실행하고, 거절 규칙을 하나씩 대조했습니다.
4. 대조 실험: 각 블록에서 edge의 `label`만 지우고 같은 경로를 다시 실행했습니다.

## 결과

| 세션 줄 | 제목 | 노드/edge | edge `label` 수 | 웹 결과 | edge `label`만 지운 뒤 | 거절 이유 |
| --- | --- | --- | --- | --- | --- | --- |
| 50 | A안: 레벨을 정하는 흐름 | 5/4 | 0 | 도식 | 도식 | 없음 |
| 96 | 고친 뒤 레벨을 정하는 흐름 | 4/2 | 0 | 도식 | 도식 | 없음 |
| 273 | 뮤테이션 범위를 정하는 흐름 | 5/4 | 2 | 코드 블록 | 도식 | edge에 정의 밖 필드 `label` |
| 337 | TLC 검사 순서 | 7/8 | 5 | 코드 블록 | 코드 블록 | edge `label` + 순환(q→n→f→q, q→n→f→c→q) |
| 392 | 게이트웨이 형식 검증 동작 | 9/8 | 0 | 도식 | 도식 | 없음 (라벨 최대 47자, 한도 48자 안) |
| 505 | 작업 지시문 방식의 실행 위치 | 7/7 | 3 | 코드 블록 | 도식 | edge에 정의 밖 필드 `label` |

- 확인됨: 실패한 3개는 모두 edge에 `label`을 넣었습니다. 성공한 3개는 edge에 `from`·`to`만 있습니다.
- 확인됨: 펜스 줄바꿈, 들여쓰기, 노드 수, 라벨 길이, 한글은 이번 실패의 원인이 아닙니다. 성공 블록에도 한글과 47자 라벨이 있습니다.
- 확인됨: "TLC 검사 순서"는 `label`을 지워도 순환 때문에 거절됩니다. 반복 흐름을 그리면 이 형식은 그리지 못합니다.
- main 첫 관찰 목록의 "게이트웨이 형식 검증 동작"(줄 392)은 실제로는 유효하고 웹에서 도식이 됩니다.

## 렌더러 코드 근거

웹 (`web/diagram.js`, dev `cbb0f5e5`):

- `:11-15` `keys()`는 필수 키가 모두 있고, 정의 밖 키가 하나도 없을 때만 통과합니다.
- `:43-44` edge는 `keys(edge, ["from", "to"])`입니다. `label`이 있으면 `null`을 돌려줍니다.
- `:37` 노드도 `id`·`label` 밖의 키를 거부합니다. `:31` 최상위는 `title` 밖의 추가 키를 거부합니다.
- `:49`, `:54-80` 순환이 있으면 `diagramLevels`가 `null`을 돌려주고 거절합니다.
- `:113-119` `parseDiagram`이 `null`이면 토큰을 그대로 일반 Markdown 코드 블록으로 넘깁니다. 오류 표시나 기록은 없습니다.

Android (`android/app/src/main/kotlin/dev/zigmini/app/ui/DiagramParser.kt`, 코드 확인, 실행하지 않음):

- `:108` `edge.keys != setOf("from", "to")`이면 `null`입니다. 웹과 같은 규칙입니다.
- `:89` 최상위 키, `:99` 노드 키도 정확히 일치해야 합니다.
- `:128` 순환이면 `null`입니다.
- `:81` 주석: null은 원래 코드 표시를 유지한다는 뜻입니다. 그래서 Android도 같은 블록을 코드로 보여 줍니다(추정: 같은 코드 경로, 기기 실행은 안 함).

## 에이전트가 형식을 알 수 있는 경로

- 확인됨: 매 요청 규칙 `assets/agent/gateway-request-rules.md:10`은 "`docs/manual.md`의 `zigmini-diagram` 형식으로" 라고만 씁니다. 필드 목록, edge 필드 제한, 순환 금지, 한도를 적지 않습니다.
- 확인됨: 이번 main 세션은 도식을 쓰기 전에 `docs/manual.md`를 읽지 않았습니다. 세션에서 `manual.md`가 나오는 줄은 작업 지시문 인자뿐입니다(줄 316, 437, 536, 544).
- 확인됨: 매뉴얼 `docs/manual.md:124-128`(한국어 판 같은 위치)은 "Each edge has only `from` and `to`"와 순환 금지를 적습니다. 문서는 렌더러와 맞습니다. 문제는 에이전트가 이 문서를 보지 않고 형식을 짐작한다는 점입니다.
- 결론: 렌더러가 엄격한 것은 설계(계약)입니다. 원인은 계약이 에이전트에게 전달되지 않고, 어긋난 블록이 조용히 코드로 되돌아가는 구조입니다. edge 라벨은 분기 조건을 쓰려는 자연스러운 요구인데 형식에 없습니다.

## 같은 원인의 다른 경로

- 확인됨: 매뉴얼 자체의 §2.13 협업 도식(`docs/manual.md:433-435`, `docs/manual.ko.md:433-435`)도 그려지지 않습니다.
  - 펜스 줄 `:433`에 설명 문장이 붙어 있어, 웹 `web/diagram.js:114` 정규식과 Android `DiagramParser.kt:36`의 정확한 줄 비교를 통과하지 못합니다. `diagramParts`로 재현하면 일반 코드 블록이 됩니다.
  - 본문 `:434`도 순환(agent→inbox→agent, agent→asker→gateway→agent)이 있어 `parseDiagram`이 `null`입니다.
  - 매뉴얼은 웹 설정 "매뉴얼"(`web/app.js:5351-5384`, 같은 `renderMarkdown`)과 앱 매뉴얼 화면에서 보입니다. 이 줄은 커밋 `abf9af91`(2026-11-12)에서 들어왔습니다.
