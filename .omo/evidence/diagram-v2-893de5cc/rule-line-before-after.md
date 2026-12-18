# Per-request rule line (assets/agent/gateway-request-rules.md)

Before (origin/dev 2441827fb):

사람은 눈으로 봐야 빨리 이해한다. 흐름(순서, 단계, 상태 변화), 구조(구성 요소와 관계), 원인과 결과를 설명할 때는 `docs/manual.md`의 `zigmini-diagram` 형식으로 도식을 함께 넣는다. 여러 항목을 같은 기준(예: 현재 상태, 문제, 해결 방향)으로 비교하거나 정리할 때는 표를 쓴다.

After:

사람은 눈으로 봐야 빨리 이해한다. 흐름(순서, 단계, 상태 변화), 구조(구성 요소와 관계), 원인과 결과를 설명할 때는 `docs/manual.md`의 `zigmini-diagram` 형식으로 도식을 함께 넣는다. 형식: `{"version":2,"title"?,"groups"?:[{"id","label"}],"nodes":[{"id","label","group"?,"changed"?:true}],"edges":[{"from","to","label"?,"bidirectional"?:true}]}`(?는 필요할 때만 쓰고, 다른 키는 쓰지 않는다). 한도(개수, 글자 수): nodes 1~16, edges 0~24, groups 0~8, title 80, groups.label 32, nodes.label 48, edges.label 24. 되돌아가는 흐름도 그릴 수 있다. 여러 항목을 같은 기준(예: 현재 상태, 문제, 해결 방향)으로 비교하거나 정리할 때는 표를 쓴다.

Length in characters: before 177, after 495.
