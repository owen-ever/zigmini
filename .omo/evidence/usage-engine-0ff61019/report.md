# 개선 422 조사: `/usage`를 엔진 계정 사용량 방식으로 바꾸기

- 작업: 0ff61019 (조사·기록만, 코드 변경 없음)
- 조사 시각: 2026-11-22 08:50-09:10 KST
- 기준: 게이트웨이 dev `db50ae46`, 운영 설치 `1.2.0-beta`(세대 `1.2.0-beta-bf0bd0010fac`), 엔진 `~/.zigmini/omo/5.1.79-zgw`(senpi 2026.11.18-3), 비교 엔진 `~/.zigmini/omo/5.1.51-zgw.8`(senpi 2026.10.27-1)
- 엔진 파일 경로는 엔진 패키지 `node_modules/@code-yeongyu/senpi/` 기준입니다.
- 계정 이름, 토큰, 이메일은 적지 않습니다. 파일 이름, 키 이름, 존재 여부, 개수만 적습니다.

## 1. 운영자 요청

> "이제 senpi 업데이트 되면서 omo-usage 방식말고, 엔진 자체에서 제공하는 "/claude-account"랑 "/gpt-account"로 사용량 확인하는 방식으로 변경된것 같다. 토큰 활용 방식이 바뀐거 같은데 이거 확인해서 게이트웨이 "/usage" 명령어에 적용해야할 듯함, 먼저 조사만 진행해."

## 2. 게이트웨이 `/usage`의 현재 동작 (확인됨, 코드)

| 단계 | 하는 일 | 근거 |
| --- | --- | --- |
| 1 | 채팅에서 `/usage`만 보낸 메시지를 게이트웨이가 가로챕니다. 엔진에 보내지 않습니다. | `src/hub.ts:1614` |
| 2 | 답을 `notice`(kind `usage`, level `info`) 한 줄로 보냅니다. | `src/hub.ts:1615` |
| 3 | 에이전트 폴더(`ZGW_OMO_AGENT_DIR`, 없으면 `~/.omo/agent`)를 씁니다. | `src/main.ts:281`, `src/model-accounts.ts:8` |
| 4 | `auth.json`을 읽기 전용으로 읽고, 계정마다 `access` 토큰을 꺼냅니다(omo-usage 0.1.0 방식). | `src/usage.ts:5-10`, `:122-145`(`readAccounts`), `:356` |
| 5 | `credential-pool-state.json`에서 "최근 사용" 시각을 읽습니다. | `src/usage.ts:359` |
| 6 | 토큰으로 제공자 사용량 API를 직접 부릅니다. Claude `api.anthropic.com/api/oauth/usage`, ChatGPT `chatgpt.com/backend-api/wham/usage`, xAI, Kimi. | `src/usage.ts:56-61` |
| 7 | `access`가 없으면 "조회 실패(토큰 없음)"으로 표시합니다. | `src/usage.ts:278`, `:33` |

- 웹: `notice`를 시스템 줄 하나로 그립니다(`web/app.js:1467-1470`). `/usage` 전용 화면은 없습니다.
- Android: `notice`를 `ChatItem.System`으로 그립니다(`android/core/src/main/kotlin/dev/zigmini/core/Chat.kt:210`). 전용 화면은 없습니다.
- 운영 설치본의 `src/usage.ts`는 dev와 같습니다(`diff -q` 결과 같음, 09:05 KST).

## 3. 엔진 5.1.79의 계정 사용량 방식 (확인됨, 코드·문서)

### 3.1 사용량을 얻는 곳

| 경로 | 내용 | 근거 |
| --- | --- | --- |
| 폴러 | RPC·대화형 모드의 엔진 프로세스가 Claude 5분, ChatGPT 2.5분마다 각 계정의 사용량 API를 부릅니다. | `dist/core/subscription-limits/usage-poller.js:17-19` |
| 공유 캐시 | 폴 결과를 맥 전체 공유 파일 `<에이전트 폴더>/subscription-usage.json`에 씁니다(계정 이름, 창, 오류, 시각만). | `usage-poller.js:151`, `usage-cache.js:1-6` |
| 턴 중 갱신 | Claude 턴은 SDK의 `rate_limit_event`로, ChatGPT 턴은 응답 헤더로 같은 저장소의 창을 고칩니다. | `dist/core/extensions/builtin/anthropic-subscription/auth-attempt.js:74-81`, `limit-store.js:217` |
| 표시 | `/claude-account`와 `/gpt-account`는 둘 다 프로세스 안 저장소(`accountLimitsFor`)를 읽어 "limits: 5h N% used, resets ... (updated N min ago)"로 보여 줍니다. | `anthropic-subscription/account-list.js:35`, `gpt-account.js:46`, `subscription-limits/limit-summary.js` |
| 공식 RPC | `get_subscription_limits`가 같은 저장소를 그대로 돌려줍니다. 엔진 분류는 `observe`(부작용 없는 읽기)입니다. 계정마다 `provider`, `account`, `windows[{id,label,windowMinutes,usedPercent,resetsAt}]`, `reportedAt`, `plan`, `error`가 있습니다. | `dist/modes/rpc/connection-handler.js:1808-1809`, `method-classes.js:133`, `docs/rpc.md:4984-5006` |
| 계정 목록 RPC | `get_provider_accounts`가 계정 이름, 표시 이름, 막힘 여부·이유·시각, 고정 여부를 돌려줍니다(토큰 없음). 엔진 분류는 `device_admin`입니다. | `connection-handler.js:2002-2005`, `method-classes.js:241`, `docs/rpc.md:394-412` |

- 게이트웨이는 이미 같은 RPC 연결로 세션 없는 호스트 명령을 보냅니다(예: `list_sessions`, `src/work.ts:214`). 운영 엔진에도 실제로 보내 확인했습니다(아래 4.1, 확인됨).

### 3.2 토큰 저장 방식의 변화 (확인됨)

| 항목 | 5.1.51 (이전) | 5.1.79 (지금) | 근거 |
| --- | --- | --- | --- |
| Claude 계정 저장 | `auth.json`의 `anthropic-subscription.accounts[]`에 `access`, `refresh`, `expires`가 있음 | 계정마다 `store: "claude-cli"`, `dirId`, `profile`, `check`, `signedInAt`만 있음. `access` 없음 | 업데이트 직전 백업 `auth.json.backup-2026-11-21T23-44-02-894Z`(08:44 KST)와 지금 `auth.json`의 키 이름 비교 |
| Claude 토큰 위치 | `auth.json` | Claude Code CLI가 계정 폴더(`<에이전트 폴더>/anthropic-subscription-claude/<dirId>`)마다 따로 가짐. macOS에서는 키체인에 둠 | `anthropic-subscription/claude-cli-account-dir.js:30-43`. 이 맥의 계정 폴더 2개에 `.credentials.json` 없음 |
| 엔진 폴러의 Claude 토큰 | `auth.json` 토큰을 쓰고 만료 전에 갱신 | 계정 폴더의 `.credentials.json`만 읽음. macOS 키체인은 읽지 않음 | 5.1.51 `usage-accounts.js:66-71`, 5.1.79 `usage-accounts.js:28-36`, 5.1.79 `CHANGELOG.md:654` |
| ChatGPT 계정 | `auth.json`에 `access` 있음 | 같음(계정 2개, `access` 있음) | 두 `auth.json`의 키 이름 비교 |
| `/claude-account`, `/gpt-account` | 이미 있음 | 있음(목록 모양만 바뀜) | 5.1.51 `account-command.js:66`, 5.1.79 `gpt-account.js:147` |

- 결론(확인됨): "엔진이 사용량 명령을 새로 만든 것"이 아닙니다. 두 명령은 5.1.51에도 있었습니다. 바뀐 것은 Claude 토큰 보관 방식입니다. 5.1.79는 Claude 계정을 Claude Code CLI 로그인으로 옮겼습니다. 그래서 `auth.json`에 Claude 토큰이 없습니다. 1.2.0-beta CHANGELOG도 "첫 5.1.79 시작 때 예전 Claude 로그인을 지우고 `/login anthropic-subscription`으로 다시 로그인"이라고 씁니다.
- macOS 키체인 항목이 실제로 있는지는 열어 보지 않았습니다(금지 범위). 엔진 주석과 `.credentials.json`이 없다는 사실로 키체인에 있다고 봅니다(추정).

## 4. 예전 방식(omo-usage 방식)의 지금 상태 (확인됨, 실행)

- 2026-11-22 08:59:52 KST에 운영 설치와 같은 `src/usage.ts`의 `createUsageReport`를 운영 에이전트 폴더에 대해 읽기 전용으로 한 번 실행했습니다(깨끗한 `env -i` 환경, 출력의 계정 이름은 가림). 운영 게이트웨이 API와 운영 DB는 쓰지 않았습니다. 임시 실행 파일은 휴지통으로 옮겼습니다.

```
Account usage
· 계정1 (chatgpt-subscription): 7d remaining 0% (resets 11/23 23:55) · Last used 11/17 17:08
· 계정2 (chatgpt-subscription): 7d remaining 64% (resets 11/29 08:05) · Last used 11/22 08:58
· 계정3 (anthropic-subscription): Lookup failed (No token)
· 계정4 (anthropic-subscription): Lookup failed (No token)
```

| 제공자 | 상태 | 이유 |
| --- | --- | --- |
| ChatGPT 2개 | 동작함 | `auth.json`에 `access`가 그대로 있음 |
| Claude 2개 | 깨짐("조회 실패(토큰 없음)") | `auth.json`의 Claude 계정에 `access`가 없음(`src/usage.ts:278`) |

- 결함(확인됨, 코드와 실행): `readAccounts`(`src/usage.ts:122-145`)는 `auth.json` 계정 항목의 `access`만 토큰으로 씁니다. 5.1.79의 `claude-cli` 계정 항목에는 `access`가 없습니다. 그래서 `:278`에서 Claude 계정은 다시 로그인해도 늘 "토큰 없음"이 됩니다. 원인 조사 작업 e29ecbe7도 같은 결함을 확인했습니다(main 전달, command_seq 3).
- Claude 계정의 "최근 사용"도 나오지 않습니다. 원인은 조사하지 않았습니다(모름).
- 엔진 쪽 공유 캐시 `subscription-usage.json`의 Claude 항목 2개는 마지막 갱신이 08:40:38 KST입니다. 업데이트(08:44 KST) 전입니다. 09:00 KST 기준으로 갱신되지 않았습니다. ChatGPT 항목은 08:59:03 KST로 갱신되었습니다(확인됨, 한 시점 관찰). 엔진 코드상 macOS에서는 Claude 폴링이 토큰을 얻지 못하므로 계속 갱신되지 않습니다(확인됨, 코드 `usage-accounts.js:36`, `claude-cli-account-dir.js:38-43`).

### 4.1 엔진 RPC `get_subscription_limits` 실제 응답 (확인됨, 실행)

- main 지시(command_seq 4)로 2026-11-22 09:05:47 KST에 운영 브리지(슬롯 b, `127.0.0.1:18991`)에 연결을 하나 열었습니다. 게이트웨이와 같은 토큰 파일(`~/.zigmini/secrets/omo-ws-token`)을 읽기만 했습니다. `get_protocol_info`와 `get_subscription_limits`(`observe: true`)만 보냈습니다. `set_client_info`나 세션 명령은 보내지 않았습니다. 계정 이름은 `auth.json` 순서로 가렸습니다. 실행 파일은 끝난 뒤 휴지통으로 옮겼습니다.

```
protocol mode: multi | subscription_limits capability: true
success: true
- ChatGPT 계정 1 | reportedAt 2026-11-22 09:04:03 KST | error - | plan 있음
     codex:primary 7d used 100% resets 2026-11-23 23:55:27 KST
- ChatGPT 계정 2 | reportedAt 2026-11-22 09:04:03 KST | error - | plan 있음
     codex:primary 7d used 36% resets 2026-11-29 08:05:54 KST
- Claude 계정 1 [claude-cli] | reportedAt 2026-11-22 08:40:38 KST | error - | plan -
     claude:7d 7d used 100% resets 2026-11-25 10:00:00 KST
     claude:7d_fable 7d fable used 0% resets 2026-11-25 10:00:00 KST
- Claude 계정 2 [claude-cli] | reportedAt 2026-11-22 08:40:38 KST | error - | plan -
     claude:5h 5h used 45% resets 2026-11-22 13:00:00 KST
     claude:7d 7d used 19% resets 2026-11-26 08:00:00 KST
     claude:7d_fable 7d fable used 0% resets 2026-11-26 08:00:00 KST
```

| 제공자 | RPC 값 | 판정 |
| --- | --- | --- |
| ChatGPT 2개 | 09:04:03 KST 값(방금 폴링) | 새 값. `/usage` 직접 호출 값(08:59, 0%·64% 남음)과 거의 같음 |
| Claude 2개 | 5h·7d·7d fable 창이 있음. 그러나 읽은 시각이 08:40:38 KST(업데이트 08:44 전) | 멈춘 값. 업데이트 전 공유 캐시 값을 엔진이 그대로 넘김 |

- 계정 이름이 업데이트 전과 같아서 옛 캐시 값이 새 `claude-cli` 계정에 붙습니다(확인됨: RPC의 계정 이름이 지금 `auth.json`의 `claude-cli` 계정 이름과 맞음).
- 이 작업 세션은 Claude로 돕니다(실제 환경 `PI_PROVIDER=anthropic-subscription`, `PI_MODEL=claude-opus-5-5`, 09:06 KST 확인). 08:50 KST부터 Claude 턴이 계속 돈는데도 09:05 KST에 Claude 값은 08:40:38 그대로였습니다(확인됨, 한 시점). 턴 중 `rate_limit_event`가 오지 않았는지, 다른 프로세스 저장소에만 기록됐는지, 이 세션이 같은 호스트에서 도는지는 확인하지 않았습니다(모름).
- 결론: 이 맥에서 RPC는 Claude 5시간·7일 값을 "주기는" 하지만, 새 값이 아닙니다. 업데이트 전 값이 멈춘 채로 남습니다. 엔진 CHANGELOG `:654`(#5627)의 "macOS CLI 계정은 폴링된 Claude 사용량이 없다"와 맞습니다. 배경은 senpi#4436, PR #4515(엔진 CHANGELOG `:1025`)입니다.

## 5. 엔진 5.1.79에서 Claude 사용량이 갱신되는 길 (확인됨, 코드)

```zigmini-diagram
흐름: macOS에서 Claude 계정 사용량
1. 엔진 폴러 -> 계정 폴더 .credentials.json 찾음 -> 없음(macOS는 키체인) -> 폴링 건너뜀
2. Claude 턴 -> Claude SDK rate_limit_event -> 엔진 프로세스 안 저장소 갱신
3. /claude-account, RPC get_subscription_limits -> 프로세스 안 저장소 읽음
```

- 코드상 macOS에서 Claude 창은 Claude 턴의 `rate_limit_event`로만 새 값이 됩니다. 그 전에는 폴러가 공유 캐시의 옛 값을 그대로 넘깁니다(`usage-poller.js` `#adopt`, `#read`의 `credential === undefined` 분기). 이 맥에서는 실제로 옛 값이 넘어갔고, Claude 턴이 도는데도 값이 바뀌지 않았습니다(4.1).
- ChatGPT 창은 2.5분마다 폴링되고 턴 헤더로도 갱신됩니다.
- 엔진 폴러는 Claude와 ChatGPT만 다룹니다. xAI, Kimi는 다루지 않습니다(`usage-poller.js:17-19`, `usage-accounts.js` `listPollAccounts`).

## 6. 바꿀 방향 후보

| 후보 | 방법 | 바뀌는 파일 | 웹·Android 표시 | 엔진 패치 | 하위 호환 | 장점 | 단점·위험 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | (단독으로는 Claude 값이 멈춤, 4.1) 게이트웨이가 RPC `get_subscription_limits`로 계정별 창을 받아 남은 %와 초기화 시각, 읽은 시각("N분 전"), `error`를 보여 줌. 계정 목록·막힘 상태가 필요하면 `get_provider_accounts`도 부름 | `src/usage.ts`(토큰 읽기·제공자 호출을 RPC 결과 변환으로 바꿈), `src/main.ts:281`(폴더 대신 엔진 명령 전달), 시험, `README`·사용 설명서의 명령 설명, CHANGELOG | 바꿀 필요 없음(같은 `notice` 한 줄) | 필요 없음 | 5.1.51에도 같은 RPC 있음(`connection-handler.js:1606`, `:1717`) | 공식 경로. 게이트웨이가 토큰을 읽지 않음. `/claude-account`·`/gpt-account`와 같은 값 | macOS Claude는 턴 뒤 값만 있음(읽은 시각으로 표시해야 함). xAI·Kimi는 엔진이 다루지 않음. `get_provider_accounts`는 `device_admin` 분류 |
| B | 게이트웨이가 `subscription-usage.json`을 직접 읽음 | `src/usage.ts`, 시험, 문서 | 바꿀 필요 없음 | 필요 없음 | 파일 형식은 엔진 내부. 버전마다 바뀔 수 있음 | RPC 없이 동작 | 공개 계약이 아님. 턴 중 갱신값이 파일에 없음. macOS Claude 값은 업데이트 전 값으로 멈춤 |
| C | 게이트웨이가 macOS 키체인에서 Claude CLI 토큰을 꺼내 지금처럼 제공자 API를 부름 | `src/usage.ts`, 키체인 읽기 코드, 시험, 보안 문서 | 바꿀 필요 없음 | 필요 없음 | Claude CLI 내부 키체인 이름에 묶임 | Claude 값이 늘 새로움 | 게이트웨이가 비밀 값을 키체인에서 읽음(엔진이 일부러 피한 일). 키체인 접근 허가 창이 뜰 수 있음. 만료 토큰을 갱신하지 않음 |
| D (A의 보강) | 엔진 패치로 macOS 폴러가 Claude 사용량을 얻게 함(예: CLI에 사용량을 묻거나 키체인 읽기), 또는 상위 엔진에 요청 | 엔진 패치(`host/omo-check/patches/`), A의 파일 | 바꿀 필요 없음 | 필요 | 패치 유지 비용 | macOS에서도 턴 전 Claude 값이 새로움 | 엔진 교체마다 패치를 다시 맞춰야 함 |

## 7. 권장안 (추정, 결정 아님)

- 권장: **A를 바탕으로 하고, Claude 값은 D로 새로 얻기**. 이유는 다음과 같습니다.
  1. A는 엔진이 공식으로 주는 읽기 전용 경로입니다. 운영 엔진에서 실제로 답했습니다(4.1). 게이트웨이가 토큰을 읽지 않으므로 보안 범위가 줄어듭니다.
  2. A는 `/claude-account`, `/gpt-account`와 같은 저장소를 읽으므로 값이 서로 맞습니다. 5.1.51과 5.1.79 모두 같은 RPC를 가집니다.
  3. 그러나 이 맥에서 A의 Claude 값은 업데이트 전 값에서 멈췄습니다(4.1). A만 넣으면 "토큰 없음" 대신 틀릴 수 있는 옛 값이 보입니다. 그래서 A만 넣을 때는 줄마다 읽은 시각을 보여 주고, 오래된 값(예: 폴링 간격의 몇 배 넘게 지난 값)은 "갱신 안 됨"으로 표시해야 합니다. 초기화 시각이 지난 창은 엔진처럼 "읽은 뒤 초기화됨"으로 표시합니다(`limit-summary.js` `describeAccountLimits`).
  4. Claude의 새 값은 D(엔진 패치 또는 상위 요청)로 얻는 것을 권합니다. 토큰 처리를 Claude CLI를 이미 다루는 엔진 안에 둘 수 있기 때문입니다. C(게이트웨이가 키체인을 읽음)는 같은 효과를 게이트웨이 쪽에서 얻는 대안이지만, 비밀 값을 게이트웨이가 다루므로 두 번째로 둡니다.
  5. D를 어떻게 만들지(키체인 읽기, Claude CLI에 묻기 등)는 조사하지 않았습니다(모름).
- xAI·Kimi 계정이 생기면 그 두 제공자만 지금 방식(직접 호출)을 남길지 정해야 합니다. 이 맥의 `auth.json`에는 ChatGPT와 Claude만 있습니다(확인됨).

## 8. 결론 정리

| 구분 | 내용 |
| --- | --- |
| 확인됨 | 게이트웨이 `/usage`는 `auth.json` 토큰으로 제공자 API를 직접 부름. 5.1.79에서 Claude 계정의 `access`가 `auth.json`에서 사라져 Claude 2개가 "토큰 없음". ChatGPT 2개는 정상. 엔진은 `get_subscription_limits`(observe)로 계정별 창을 공식 제공. macOS에서 엔진 폴러는 Claude 토큰을 읽지 않음. `/claude-account`·`/gpt-account`는 5.1.51에도 있었음. |
| 확인됨(실행) | 운영 엔진의 RPC `get_subscription_limits`가 답함. ChatGPT는 새 값, Claude는 5h·7d 창이 있으나 업데이트 전(08:40:38 KST) 값에서 멈춤. Claude 턴이 도는 동안에도 바뀌지 않음(09:05 KST 한 시점). |
| 추정 | Claude 토큰은 macOS 키체인에 있음(열어 보지 않음). |
| 모름 | Claude 턴 중 `rate_limit_event`가 호스트 저장소를 바꾸지 않는 이유. D의 구현 방법. Claude 계정의 "최근 사용"이 나오지 않는 이유. `get_provider_accounts`(device_admin)를 게이트웨이 연결이 받는지. 업데이트 뒤 "Claude sign-in changed" 오류의 원인(작업 e29ecbe7이 맡음. 그 결과가 Claude 계정 상태 표시에 영향을 주면 그 결과를 참조함). |
