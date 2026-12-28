# 버그 843: 지원이 끝난 두 모델이 ChatGPT 구독의 목록에 남음

2026-12-28 KST. 작업 302f808b, 브랜치 `fix/retired-chatgpt-models-302f808b`, 기준 dev `c4bb050b0`.

결과: 엔진의 고정 목록에서 `gpt-5.5`와 `gpt-5.3-codex-spark`를 뺐습니다. 엔진은 `0.0.3-beta`(revision 4)입니다.

- 새 엔진 파일 sha256: `dbf0088abcd1258166749b8fd84ade50b0a3ece0e8359da8e8c0d08cde910074`
- 크기: 39,467,985바이트
- 공유 캐시 `zgw-engine-artifact/<sha256>.tar.gz`에 넣었습니다. 옛 파일 16개는 그대로입니다. npm과 GitHub에는 올리지 않았습니다.

## 1. 원인

- **확인됨(공식 문서):** <https://developers.openai.com/codex/models>를 2026-12-28에 읽었습니다. GPT-5.3-Codex-Spark는 2026-09-14에, GPT-5.5는 2026-10-14 19:00 UTC에 ChatGPT 로그인으로 쓰는 Codex에서 끝났습니다. API 키로 쓰는 GPT-5.5는 영향이 없습니다.
- **확인됨(코드):** 목록이 화면까지 가는 길입니다.

  | 순서 | 곳 | 하는 일 |
  | --- | --- | --- |
  | 1 | senpi `packages/ai/src/providers/data/chatgpt-subscription.json` | 엔진과 함께 묶는 고정 목록입니다. 두 모델이 여기에 있었습니다 |
  | 2 | senpi `packages/coding-agent/src/core/remote-catalog-provider.ts` | 서버에서 받은 목록을 저장하고 다시 읽습니다 |
  | 3 | senpi `packages/coding-agent/src/core/remote-catalog-merge.ts`의 `mergeRemoteCatalogModels()` | 고정 목록에 서버 목록을 더합니다. 빼는 코드는 없습니다 |
  | 4 | 엔진의 `get_available_models` | 합친 목록을 게이트웨이에 줍니다 |
  | 5 | `src/hub.ts`의 `models()`, `GET /api/model` | 받은 목록을 그대로 웹과 앱에 줍니다 |

- **확인됨(재현):** 서버 목록 11개에는 두 모델이 없었고, 엔진 `0.0.2-beta`가 준 목록에는 있었습니다(2절).

## 2. 고치기 전과 후 (확인됨, 실제 엔진)

격리된 홈, 가짜 ChatGPT 로그인, 가짜 모델로 돌렸습니다. `PI_OFFLINE=1`과 443 포트를 막는 샌드박스로 외부 호출을 막았습니다. 서버 목록은 이 맥이 받아 둔 공개 목록의 사본입니다.

```sh
bun run heavy test --clean-env -- sh .omo/evidence/retired-chatgpt-models-302f808b/probe.sh <omo 실행 파일> <폴더> <이름> <모델>...
```

| 항목 | `0.0.2-beta` | `0.0.3-beta` |
| --- | --- | --- |
| ChatGPT 구독의 모델 | 25개 | 23개 |
| 빠진 모델 | - | `gpt-5.3-codex-spark`, `gpt-5.5` |
| 더해진 모델, 바뀐 순서 | - | 없음 |
| OpenAI API 키의 모델 | 73개, `gpt-5.5` 있음 | 73개, 앞과 같음 |
| 두 모델이 든 목록 파일 | 3개 | 없음 |

- 목록 파일 3개는 번들 두 곳(`chunk-<해시>.js`, `session-worker.js`)과 `@earendil-works/pi-ai/dist/providers/data/chatgpt-subscription.json`입니다.
- 두 엔진의 다른 차이는 버전 이름, 해시, 고친 파일의 목록(`ZIGMINI-MODIFIED.md`), 꾸러미 크기, 처음 실행할 때 생기는 표시 파일 하나입니다([compare.txt](compare.txt)).
- 기록: [before-engine.json](before-engine.json), [after-engine.json](after-engine.json).

## 3. 두 모델을 가리키던 다른 곳

- **고침:** 웹 검색의 ChatGPT 경로입니다(`websearch/providers/chatgpt-subscription.ts`). 기본 모델이 `gpt-5.5`로 적혀 있었습니다. 이제 그 구독의 기본 모델(`model-resolver.ts`의 `defaultModelPerProvider`)을 씁니다.
- **목록을 고쳐서 함께 나음:** `websearch.json`에 `chatgpt-subscription`을 적은 설정은 목록에서 쓸 수 있는 첫 모델로 검색합니다. 다른 회사의 모델로 대화하는 중이면 그 첫 모델이 `gpt-5.5`였습니다. 고치지 않은 엔진 소스에서 재현했습니다([guards.txt](guards.txt)).
- **두 모델이 없음:** 하위 작업 분류의 모델 순서, 구독의 기본 모델(`gpt-6.2-sol`), 이름 별칭, 추천 모델.
- **그대로 둠:** 모델 이름만 보는 표입니다(추론 레벨, 성능 정보, GPT-5.5용 지시문). API 키로 쓰는 `gpt-5.5`가 함께 씁니다.

## 4. 두 모델을 이미 골라 둔 경우 (확인됨, 실제 엔진과 실제 게이트웨이)

엔진과 게이트웨이는 모두 켜지고 화면의 모델 목록도 나옵니다. 그래서 새 기능을 만들지 않았습니다.

| 경우 | `0.0.2-beta` | `0.0.3-beta` |
| --- | --- | --- |
| 기록이 있는 대화를 다시 엶 | `gpt-5.5`로 열리고 답을 받지 못함 | 엔진의 기본 모델로 열리고 답함. 바뀌었다는 알림은 없음 |
| 저장한 모델로 새 대화를 엶 | 열리고, 보내면 오류를 보임 | 같음 |
| 그 대화에서 다른 모델을 고름 | 바뀜 | 바뀜 |
| 두 모델을 새로 고름 | 됨 | 목록에 없음. 엔진도 거절함(`Model not found`) |
| 엔진 설정의 기본 모델이 `gpt-5.5` | 새 대화는 `gpt-6.3-astra`로 열림 | 같음 |

- 웹은 목록에 없는 현재 모델을 고를 수 없는 항목으로 보여 줍니다(`web/app.js`의 `renderModels()`).
- 기록: [before-gateway-gpt-5.5.json](before-gateway-gpt-5.5.json), [after-gateway-gpt-5.5.json](after-gateway-gpt-5.5.json). 고치기 전 엔진에 처음부터 없던 `gpt-5.4`도 같은 결과였습니다([before-gateway-gpt-5.4.json](before-gateway-gpt-5.4.json)).
- 이 시험의 오류 글은 `Unable to connect`입니다. 샌드박스가 연결을 막았기 때문입니다. 실제로는 서버의 400 `model_not_found`가 나옵니다(작업 2f89651d의 2026-12-24 기록).

## 5. 앞으로도 남을 수 있는 구조 (고치지 않음)

- 엔진은 서버가 모델을 빼도 고정 목록에서 빼지 않습니다. 그래서 다음에 끝나는 모델도 엔진을 고치기 전까지 화면에 남습니다.
- 고칠 방향(제안): ChatGPT 구독처럼 서버 목록이 완전한 곳은, 서버 목록을 새로 받았을 때 고정 목록에만 있는 모델을 숨깁니다. 받지 못했거나 비어 있으면 지금처럼 고정 목록을 씁니다. 서버 목록에는 `-fast`와 `-ultrafast` 이름이 없으므로, 바탕 모델의 이름으로 견줘야 합니다.
- 공식 문서에는 GPT-5.6 Sol과 GPT-5.6 Terra도 있습니다. 2026-12-02에 대부분의 사용자에게서 고르는 목록에서 빠졌고, 12-23부터 Codex가 GPT-6.2 Sol과 GPT-6.1 Terra로 바꿔 보냅니다. 우리 목록에는 `gpt-5.6-sol`, `gpt-5.6-sol-fast`, `gpt-5.6-terra`, `gpt-5.6-terra-fast`가 있고, 서버 목록에도 `gpt-5.6-sol`과 `gpt-5.6-terra`가 있습니다. 빼지 않았습니다.

## 6. 시험

- 새 시험: `test/engine-source/chatgpt-retired-models.test.ts` 14개. 패치가 없는 엔진에서는 재현 시험 3개가 실패합니다. 목록을 베껴 적지 않고 고치지 않은 엔진의 목록과 견줍니다.
- 뮤테이션 감시: `test/mutation/engine-source-chatgpt-retired-models.test.ts` 4개.
- 결과는 [gates.md](gates.md)에 있습니다.

## 7. 확인하지 못한 것

- 실제 ChatGPT 계정으로 새 엔진의 웹 검색을 돌리지 않았습니다. 요청에 들어가는 모델 이름까지만 확인했습니다.
- 윈도우에서 새 엔진을 돌리지 않았습니다. 엔진 파일은 맥과 같고, 바뀐 코드는 플랫폼을 가리지 않습니다.
- 업데이트 전체(`zigmini update`)를 `0.0.3-beta`로 돌리지 않았습니다. 새 번호를 다른 엔진으로 알아보는 것은 단위 시험으로, 도는 세션이 옛 엔진에서 새 엔진으로 이어지는 것은 계약 시험으로 확인했습니다([gates.md](gates.md)).
- `5.1.79`의 엔진(3.1.0-beta)에서 올라오는 것은 다시 돌리지 않았습니다. `0.0.2-beta`에서 통과했고, 그 뒤로 바뀐 것은 모델 목록과 웹 검색의 기본 모델뿐입니다.
