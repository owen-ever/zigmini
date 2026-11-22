# 개선 422 수정: `/usage`의 Claude·ChatGPT 값을 엔진 저장소에서 읽기

- 작업: c1c86f69 (command_seq 1, 2)
- 기준: dev `9a0feb62`, 단위 브랜치 `feat/usage-engine-422-c1c86f69`
- 엔진: `~/.zigmini/omo/5.1.79-zgw`. 엔진 파일 경로는 `node_modules/@code-yeongyu/senpi/` 기준입니다.
- 계정 이름은 `default` 말고는 가렸습니다(계정 A, 계정 B). 토큰, 이메일은 적지 않습니다.

## 1. 엔진 두 명령의 사용량 출처 (확인됨, 코드)

| 명령 | 값을 읽는 곳 | 근거 |
| --- | --- | --- |
| `/claude-account` | `accountLimitsFor("anthropic-subscription", account.name)` | `dist/core/extensions/builtin/anthropic-subscription/account-list.js:35` |
| `/gpt-account` | `accountLimitsFor("chatgpt-subscription", account.name)`, `describeAccountLimits` | `dist/core/extensions/builtin/gpt-account.js:46-47` |
| `accountLimitsFor` | 프로세스 안 저장소 `subscriptionLimits.snapshot()` | `dist/core/subscription-limits/limit-summary.js:36-38` |
| RPC `get_subscription_limits` | 같은 `subscriptionLimits.snapshot()`. 분류 `observe` | `dist/modes/rpc/connection-handler.js:1808-1809`, `dist/modes/rpc/method-classes.js:133` |

- `get_provider_accounts`는 세션 없이 보내면 `missing_session_id`로 거절됩니다(확인됨, 13:11:45 KST). 그래서 계정 목록은 전처럼 `auth.json`의 이름과 고정 여부로 만듭니다(main 지시 command_seq 2).

## 2. 운영 브리지 값 (확인됨, 읽기 전용, 2026-11-22 13:11:45 KST)

- 보낸 요청: `get_subscription_limits`(`observe: true`), `get_provider_accounts` 2회(둘 다 거절). 세션 명령, `set_client_info`는 보내지 않았습니다.

```
- Claude 계정 1 | reportedAt 2026-11-22 08:40:38 KST | error -
     claude:7d label=7d used=100% resets 2026-11-25 10:00:00 KST
     claude:7d_fable label=7d fable used=0% resets 2026-11-25 10:00:00 KST
- Claude 계정 2 | reportedAt 2026-11-22 09:17:55 KST | error -
     claude:5h label=5h used=99% resets 2026-11-22 13:00:00 KST
     claude:7d label=7d used=19% resets 2026-11-26 08:00:00 KST
     claude:7d_fable label=7d fable used=0% resets 2026-11-26 08:00:00 KST
- ChatGPT 계정 1 | reportedAt 2026-11-22 13:11:34 KST | error -
     codex:primary label=7d used=100% resets 2026-11-23 23:55:27 KST
- ChatGPT 계정 2 | reportedAt 2026-11-22 10:49:03 KST | error auth stale - run /login
     codex:primary label=7d used=37% resets 2026-11-29 08:05:54 KST
```

- Claude 값은 오래된 값입니다. 계정 1은 약 4시간 31분, 계정 2는 약 3시간 54분 전 값입니다. 엔진 명령도 같은 저장소를 읽으므로 같은 값과 "updated N h ago"를 보입니다(코드 근거, 명령 화면은 직접 실행하지 않음). 엔진 패치와 키체인 읽기는 하지 않았습니다.

## 3. 고치기 전 실패, 고친 뒤 통과 (확인됨)

- 커밋할 시험 `test/unit/usage-command.test.ts`의 "Claude CLI accounts of engine 5.1.79 …"를 dev `9a0feb62`의 `src/`에 돌렸습니다(임시 복사 트리).

```
-   "· work (anthropic-subscription): 5h 남음 55% (초기화 10/15 12:00) · 읽은 시각 10/15 08:55",
-   "· home (anthropic-subscription): 조회 실패 (엔진에 아직 값 없음)",
+   "· work (anthropic-subscription): 조회 실패 (토큰 없음)",
+   "· home (anthropic-subscription): 조회 실패 (토큰 없음)",
(fail) /usage command > Claude CLI accounts of engine 5.1.79 get their values from the engine instead of 'No token' (improvement 422)
 0 pass / 1 fail
```

- 고친 뒤: `bun test test/unit/usage-command.test.ts test/unit/commands.test.ts test/unit/engine-boundary.test.ts` 30 pass, 0 fail. `tsc --noEmit` 종료 0.
- xAI·Kimi 줄이 전과 같음: "Grok and Kimi slots …" 시험의 xAI, Kimi, google 기대 줄은 dev와 글자까지 같습니다. 바뀐 줄은 엔진 출처로 옮긴 `openai-codex`, `claude-sdk-oauth` 두 줄뿐입니다. 시간 초과, 읽을 수 없는 응답, 깨진 `auth.json` 시험은 고치지 않고 통과합니다.

## 4. 실제 표면 (확인됨, 2026-11-22 13:19:29 KST)

- 고친 `createUsageReport`를 운영 에이전트 폴더(`~/.omo/agent`, 읽기만)와 운영 브리지(`get_subscription_limits`, `observe: true`)에 연결해 실행했습니다. 운영 게이트웨이와 운영 DB는 쓰지 않았습니다.

```
계정 사용량
· default (chatgpt-subscription): 7d 남음 0% (초기화 11/23 23:55) · 읽은 시각 11/22 13:19 · 최근 사용 11/17 17:08
· 계정 B (chatgpt-subscription): 7d 남음 63% (초기화 11/29 08:05) · 마지막 확인 실패 (auth stale - run /login) · 읽은 시각 11/22 10:49 · 최근 사용 11/22 10:28
· default (anthropic-subscription): 7d 남음 0% (초기화 11/25 10:00) · 7d fable 남음 100% (초기화 11/25 10:00) · 읽은 시각 11/22 08:40
· 계정 A (anthropic-subscription): 5h 읽은 뒤 초기화됨 · 7d 남음 81% (초기화 11/26 08:00) · 7d fable 남음 100% (초기화 11/26 08:00) · 읽은 시각 11/22 09:17
```

## 5. 기존과 달라진 항목

| 항목 | 전 | 지금 | 이유 |
| --- | --- | --- | --- |
| Claude·ChatGPT 값 출처 | `auth.json` 토큰으로 제공자 API 직접 호출 | 엔진 `get_subscription_limits` | 운영자 결정. 5.1.79는 Claude 토큰이 `auth.json`에 없음 |
| Claude·ChatGPT 줄의 "토큰 만료", "토큰 없음", "한도 도달 (HTTP 429)" | 있음 | 없음. 대신 "마지막 확인 실패 (엔진 이유)", "조회 실패 (엔진에 아직 값 없음)" | 엔진 출처에는 토큰·HTTP 상태가 없음 |
| 엔진 값 줄의 "읽은 시각" | 없음 | 있음(추가) | 엔진 값은 오래될 수 있음 |
| 엔진 값 줄의 "읽은 뒤 초기화됨" | 없음 | 있음(추가) | 엔진 목록과 같은 표시 |
| ChatGPT 창 순서 | 창 길이순(5h, 7d) | 엔진이 준 순서 | 엔진 목록과 같게 |
| 계정 목록, [고정], 최근 사용, xAI·Kimi 줄 | 있음 | 그대로 | main 지시 command_seq 2 |

## 6. 뮤테이션 (로컬, 2026-11-22 19:53-19:54 KST)

- 명령: `env -i … bun run heavy mutation -- bun run test:mutation usage-command`. 연산자는 기본 연산자에 `RELATIONAL_FLIP`, `NUMBER_SHIFT`를 더했습니다. 대상은 `src/usage.ts`의 9개 영역입니다. 후보 89개 중 16개를 시드로 뽑습니다. 제외 목록(EQUIVALENT)은 비어 있습니다.
- 새 시험 비율: 새 감시 시험 2개(`direct-headers-and-engine-accounts-never-fetch`, `engine-windows-clamp-round-reset-boundary-and-errors`), 새 단위 시험 4개. 2/6 = 33%입니다.

| 실행 | 시드 | 결과 | 살아남은 변이 | 증거 파일 |
| --- | --- | --- | --- | --- |
| 1 (새 무작위) | 1166287088 | 15/16 잡음, 실패 | `src/usage.ts:162` number-shift: `?? 0` → `?? 1` (`lastUsed`) | `2026-11-22T105341.857Z-usage-command-seed1166287088.json` |
| 2 (같은 시드 재실행) | 1166287088 | 16/16 잡음 | 없음 | `2026-11-22T105420.512Z-usage-command-seed1166287088.json` |
| 3 (새 무작위) | 1998730618 | 16/16 잡음 | 없음 | `2026-11-22T105428.395Z-usage-command-seed1998730618.json` |

- 살아남은 변이는 동등 변이가 아닙니다. `lastSuccessAt`이 1이면 원래 코드는 최근 사용으로 기록하고, 변이는 기록하지 않습니다. 그래서 제외 목록에 넣지 않았습니다. 감시 시험 `pool-last-use-is-the-newest-positive-stamp`에 `lastSuccessAt: 1`인 계정을 넣어 고쳤습니다. 같은 시드로 다시 돌려 이 변이가 잡히는 것을 확인했습니다(실행 2).
