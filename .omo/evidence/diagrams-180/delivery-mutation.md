# Delivery mutation evidence

- 최종 명령: `env -u ZIGMINI_HOME -u ZGW_HOME bun run heavy mutation -- bun test/fixtures/diagram-mutation.ts`
- 종료 코드: 0.
- seed: `1049048580`.
- 실제 source 복사본: `src/message-references.ts`.
- 새 계약 18개 중 exported guard 4개: 22.2%.
- unmutated control: 통과, 73ms, 변이당 상한 10,000ms.
- 변이 4개 모두 killed. survivor 0. 전체 예산 60,000ms.
- 원본 저장소 source는 수정하지 않았습니다. 기존 supervised mutation runner가 임시 복사본과 자식을 정리합니다.

| 순서 | 행 | 연산 | 실제 코드 변경 | 검출 guard |
| --- | --- | --- | --- | --- |
| 1 | 23 | equality-flip | `event.type !== "message.final"` -> `event.type === "message.final"` | canonical diagram source is unchanged in references |
| 2 | 23 | equality-flip | `event.type !== "message.user"` -> `event.type === "message.user"` | nonmessage diagram event cannot become a reference |
| 3 | 34 | canonical-source-truncation | `text: data.text` -> `text: data.text.slice(1)` | canonical diagram source is unchanged in references |
| 4 | 34 | equality-flip | `event.type === "message.user" ? "user" : "assistant"` -> `event.type !== "message.user" ? "user" : "assistant"` | canonical diagram source is unchanged in references |

```text
DIAGRAM_MUTATION seed=1049048580 count=4 guards=4 contractCases=18 boundMs=60000
MUTATION_CONTROL ms=73 limit=10000
DIAGRAM_MUTATION_RESULT seed=1049048580 survivors=0
```

재현:

```sh
cd ~/Developer/zigmini-diagrams-78cbbf36
env -u ZIGMINI_HOME -u ZGW_HOME ZGW_MUTATION_SEED=1049048580 \
  bun run heavy mutation -- bun test/fixtures/diagram-mutation.ts
```

이전 입력의 첫 실행도 seed `69288188`, 4 killed, survivor 0, 종료 코드 0이었습니다.
최종 실행은 mixed 이미지 경로를 기존 `/api/media`로 맞춘 뒤 새 seed로 수행했습니다.
