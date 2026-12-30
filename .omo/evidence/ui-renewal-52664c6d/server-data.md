# 사용량 패널과 작업 상세의 서버 데이터 조사

- 기준: `~/Developer/zigmini-gateway-wt/ui-renewal-52664c6d`, HEAD `f593c8164`.
- 방법: 코드와 문서만 읽었습니다. 시험, 빌드, 게이트웨이, 네트워크, 모델 호출은 하지 않았습니다. 동작은 실행으로 확인하지 않았습니다.
- 표시: 줄 번호는 이 작업 트리 기준입니다. 코드로 입증하지 못한 것은 **추정**이라고 썼습니다.
- `host/omo-check/source/...patch:N`은 패치 파일의 N행입니다. 엔진 본체 소스는 이 트리에 없습니다.

## 1. 구독 사용량 패널

### 1.1 지금 있는 경로

- 읽는 길은 채팅 `/usage` 하나입니다. `src/hub.ts:2179-2182`가 가로채 `notice`(kind `usage`) 글 한 덩어리로 보냅니다. 구조화된 HTTP 라우트나 소켓 이벤트는 없습니다.
- 조립은 `src/main.ts:338-341`, 본체는 `src/usage.ts:519-534`(`createUsageReport`)입니다.
- 게이트웨이가 `auth.json`의 토큰(또는 Claude CLI의 키체인·자격 파일)으로 제공자 사용량 API를 **직접** 부릅니다(`src/usage.ts:75-80`, `:441-455`, `:227-239`).
- 토큰이 만료된 계정만 엔진 RPC `get_subscription_limits { look }`을 부릅니다(`src/usage.ts:413-427`, `:435-436`, `src/main.ts:340`).
- 구조화된 결과는 `collectUsage`가 돌려주는 `UsageRow[]`에 이미 있습니다(`src/usage.ts:88-101`, `:458-475`). 밖으로는 글(`formatUsageReport`, `:488-503`)만 나갑니다.

### 1.2 필드별

이 절과 1.5의 파일 이름 없는 `:N`은 `src/usage.ts`의 줄입니다.

"읽는 사람"은 모두 지금은 **채팅 글**뿐입니다(웹, 앱). "최신성"은 `/usage`를 보낼 때마다 새로 조회한 값입니다. 429 때만 메모리의 옛 값을 씁니다(`src/usage.ts:465-470`).

| 필요한 값 | 지금 원천 | 형·단위 | 빠진 것 |
|---|---|---|---|
| 제공자 | `UsageRow.provider` (`src/usage.ts:89`). id 목록 `:66-73` | 문자열. Claude는 `anthropic-subscription`·`claude-sdk-oauth`, ChatGPT는 `chatgpt-subscription`·`openai-codex` | `kind`(`claude`/`codex`)가 행에 없음. 패널은 xAI·Kimi 행을 걸러야 함 |
| 계정 슬롯 번호 | `UsageRow.slot` (`src/usage.ts:90`, 만드는 곳 `:172-188`) | 문자열. `auth.json`의 이름. 이름에 메일 모양이 있으면 "계정 N"(N=풀 안 순서) | **안정된 번호가 없음.** N은 배열 순서라 계정 삭제·순서 변경(`src/accounts/service.ts:353`, `:361`)에 따라 바뀜 |
| 고정 여부 | `UsageRow.pinned` (`:91`, `:189`) | 불리언 | 없음 |
| 창 이름 | `UsageWindow.label` (`:83`) | `5h`, `7d`, `7d <모델>`, 그 밖 `<n>d`/`<n>h` (`:266-270`, `:272-295`) | 없음 |
| 사용 % | `UsageWindow.remaining` (`:84`, `:256-259`) | **남은** %, 0~100 정수 | 사용 %는 `100 - remaining` |
| 초기화 시각 | `UsageWindow.resetsAt` (`:85`) | epoch ms 또는 `null` | 채팅 글은 게이트웨이 시간대의 `MM/DD HH:mm`(`:477-481`) |
| 창 길이(페이스 선) | ChatGPT는 `limit_window_seconds`를 읽지만 정렬에만 쓰고 버림(`:303-310`). Kimi는 `duration`×단위(`:345-349`) | 초 | **결과에 없음.** `windowSeconds`를 `UsageWindow`에 남겨야 함. Claude 응답에서 읽는 길이 값은 없어 `5h`=18000, `7d`=604800을 상수로 정해야 함(`:272`, `:290`) |
| 값을 읽은 시각 | 없음. 비슷한 값은 `lastUsedAt`(모델 요청이 마지막으로 성공한 시각, `:241-254`, `:472-473`) | epoch ms | **읽은 시각이 없음.** 429 옛 값도 언제 것인지 모름(`:468-470`) |
| 상태: 데이터 없음 | `auth.json` 없음(`:525`), 계정 0개(`:489`), `unsupported`(`:431`), `notShared`(`:434`), `noUsage`(`:450`) | 글 또는 `status` | 구조화 코드 없음 |
| 상태: 불러오는 중 | 없음 | - | 동기 조회라 클라이언트 상태로 충분 |
| 상태: 실패 | `status: "failed"`/`"expired"`/`"limited"` (`:96`, `:448`, `:453`, `:415`) | 열거 + `detail` 글 | `detail`은 번역된 문장(`:98`). 기계가 읽을 까닭 코드 없음 |
| 상태: 로그인 필요 | `look.signInNeeded`(`:416`) → `failed` + 문장 | 글 | 별도 상태 없음. 만료되지 않은 토큰의 401/403은 `failed HTTP n`일 뿐(`:448`) |

- `limited`는 **사용량 API가 429를 준 것**입니다(`src/usage.ts:93`, `:448`). 계정 한도 소진이 아닙니다. 그런데 채팅 글은 "한도 도달"로 씁니다(`:36`, `:496`). 패널은 "옛 값(조회가 잠시 막힘)"으로 보여야 합니다.
- `notShared`("Continue with ChatGPT" 로그인)는 숫자를 받을 수 없습니다(`:432-434`, `docs/patch-notes-next.md:3018-3034`). 위 네 상태 밖의 "제공 안 함" 상태가 하나 더 필요합니다.
- Claude CLI 계정의 토큰을 못 읽으면 `failed` "토큰 없음"입니다(`:437`). 로그인 필요인지는 코드로 알 수 없습니다(**추정**).

### 1.3 계정 화면 쪽에 있는 것

- `GET /api/accounts`(맥), `GET /api/app/accounts`(폰)는 제공자별 계정 목록을 줍니다(`src/accounts/api.ts:173-206`, `:284-297`).
- 계정 행: `name, pinned, source?, blocked?, blockedReason?, signedOut?, signIn?, store?, unused?, route?` (`src/accounts/types.ts:51-62`). `signedOut`은 "로그인 필요"에 쓸 수 있는 구조화 값입니다. 사용량 값은 없습니다.
- 이 조회는 엔진 계정 세션을 엽니다(`src/accounts/api.ts:242-244`의 주석, `src/accounts/service.ts:223-225`). 점검·업데이트 중에는 409 `accounts_busy`입니다(`api.ts:285-286`).

### 1.4 엔진의 사용량 저장소 (두 번째 원천)

- 엔진은 RPC·대화형 모드에서 스스로 폴링합니다. 조사 기록에 따르면 Claude 5분, ChatGPT 2.5분입니다(`.omo/evidence/usage-engine-0ff61019/report.md:35`). 이 값은 엔진 5.1.79 기준이고 지금 엔진에서는 **추정**입니다. 패치에도 "Claude는 주소가 더 엄격해 절반만 읽는다"는 주석이 있습니다(`host/omo-check/source/senpi/extra-usage-release.patch:266-267`).
- RPC 응답의 창에는 `windowMinutes`가 있고 계정에는 `reportedAt`, `error`, `plan`이 있습니다(같은 기록 `report.md:39`, 5.1.79 기준). 게이트웨이의 타입은 `label, usedPercent, resetsAt, error`만 받습니다(`src/usage.ts:373-385`).
- xAI·Kimi는 폴링하지 않습니다(`report.md:118`).
- 5.1.79의 macOS에서는 Claude 값이 옛 값으로 멈췄습니다(`report.md:101-105`). 그 뒤 패치가 키체인 읽기와 로그인 갱신을 다룹니다(`claude-login-renewal.patch:163-165`, `:236-242`). 지금 운영에서의 신선도는 확인하지 않았습니다.
- 게이트웨이는 이 값을 먼저 읽는 방식(개선 422)을 버리고 직접 조회(버그 433)로 돌아왔습니다(`CHANGELOG.md:1116`, `:1122`).

### 1.5 얼마나 자주 물어도 되는가, 비용

- **게이트웨이에는 캐시, TTL, 최소 간격이 없습니다.** `/usage`마다 모든 계정을 병렬 조회합니다(`src/usage.ts:521-532`, `:463`). `last`는 429 대비용 메모리일 뿐입니다(`:520`).
- 시간 한도: 제공자 조회 10초(`:446`), 키체인 읽기 5초(`:222`), 엔진의 `look` 20초(`claude-login-renewal.patch:228`).
- 제공자의 실제 호출 한도 수치는 코드와 문서에서 찾지 못했습니다. 429가 난 사례 때문에 옛 값 표시가 생겼습니다(`CHANGELOG.md:1397`).
- 토큰 비용: 사용량 조회는 본문 없는 GET이라 모델 요청이 아닙니다(`src/usage.ts:443-447`). Claude 로그인 갱신도 모델 요청을 하지 않습니다(`host/omo-check/source/README.md:125`). 구독 한도를 깎지 않는다는 것은 **추정**입니다.
- 엔진을 깨우는가: 토큰이 살아 있으면 엔진을 부르지 않습니다. 만료면 활성 세대에 세션 없는 호스트 명령을 보냅니다(`src/usage.ts:435-436`, `saved-token-renewal.patch:320-331`, `src/omo/generations.ts:291-297`). 모델 세션은 열지 않지만, 토큰 갱신(외부 호출)과 Claude CLI 실행이 일어날 수 있습니다(`claude-login-renewal.patch:227-228`). 엔진의 유휴 판정에 미치는 영향은 **확인하지 않았습니다**.
- 엔진 명령에는 게이트웨이 쪽 시간 한도가 없습니다(`src/omo/client.ts:156-171`). HTTP 라우트로 낼 때는 한도를 두어야 합니다.
- Docker 실행에서는 "쓸 수 없음"입니다(`src/usage.ts:522`, `src/main.ts:339`).

## 2. 작업 상세

### 2.1 지금 전달 경로

- `GET /api/work-status`(`src/main.ts:1390`), 연결 때 `state.snapshot.workStatus`(`:845`), 소켓 `work.status`(`:432-433`). 웹 포트와 앱 포트 모두 읽습니다.
- 사건이 바뀔 때만 다시 만들어 보냅니다(`src/work-status.ts:384-403`, `:434-445`).
- 목록은 열린 작업과 대화별 최근 끝난 작업(전체 10개)입니다(`src/work-status.ts:249`, `:255-256`). 더 오래된 작업은 여기 없습니다.
- 타입은 `WorkStatusItem`(`src/work-status.ts:18-56`), 만드는 곳은 `toItem`(`:313-327`), 웹 파서는 `web/workstatus.js:165-180`, 앱은 `android/core/src/main/kotlin/dev/zigmini/core/WorkStatus.kt:20-35`입니다.

### 2.2 필드별

이 절의 파일 이름 없는 `:N`은 `src/work-status.ts`의 줄입니다.

| 필요한 값 | 원천 | 형 | 최신성 | 읽는 곳 | 빠진 것 |
|---|---|---|---|---|---|
| 제목 | `title` (`work-status.ts:23`, `:317`) | 문자열 | 변경 때 | HTTP, 소켓 | 없음 |
| 상태 | `state`, `waitingFor`, `stopped` (`:24`, `:37`, `:42`, `:318-320`) | 열거(`:16`) | 감시기 판정 | HTTP, 소켓 | 없음 |
| 까닭 | `note` (`:44`, `:321`) | 한 줄 글(게이트웨이 언어) | 판정 때 | HTTP, 소켓 | 긴 까닭 `WorkItem.statusReason`(`src/store.ts:232`)과 판정 코드 `Verdict.reason`(`src/work-watch.ts:87-88`)은 안 나감. 웹은 `note`를 잘라 씀(`web/workstatus.js:173`) |
| 모델 | `model`, `currentModel`, `childModels` (`:50-54`, `:322-324`) | `{provider,id,thinkingLevel,at}` / `{provider,id,count}` | 적용 때 | HTTP, 소켓 | 기록 없는 옛 작업은 없음(`:46-48`) |
| 시작 시각 | `WorkItem.createdAt` (`src/store.ts:235`) | ISO | 고정 | 화면용 목록에는 없음 | **`WorkStatusItem`에 없음** |
| 마지막 활동 | `SessionActivityReader.lastActivityAt` (`src/engine/session-activity.ts:111`, 쓰는 곳 `src/main.ts:423`) | epoch ms | 세션 파일 | main의 작업 점검만 | **화면에 안 나감.** `updatedAt`은 마지막 활동이 아니라 **지금 상태의 근거가 시작된 시각**(`verdict.since`, `work-status.ts:318`, `work-watch.ts:91-92`) |
| 관련 대화 | `conv` = 소유 대화 (`:22`, `:317`) | 대화 id | 고정 | HTTP, 소켓 | 대화 제목은 같은 목록의 `kind:"session"` 행에서 `conv`로 찾음(`:238-247`) |
| 헤비슬롯 | `heavy.holding/waiting` (`:55`, `:58-79`, `:139-157`), 전체 `heavyCapacity` (`:81-87`) | `kind, slots, command, startedAt, expectedEndAt, position, expectedStartAt, ...` | 새로고침 때 | HTTP, 소켓 | 없음. 끝난 실행 이력은 카드에 없음(`:135`) |

### 2.3 작업 채팅 작업(5417268e)의 `WorkChatWork`

계획: `~/Developer/zigmini-gateway-wt/work-chat-5417268e/.omo/plans/work-chat-5417268e.md:29-64`. 이 절의 파일 이름 없는 `:N`은 이 계획의 줄입니다(`:27`은 예외). 그 트리에는 커밋하지 않은 `src/work-chat.ts:16-22`에 같은 타입이 있습니다. `detail()`은 같은 파일의 인터페이스 선언(`:27`)만 확인했고 채우는 구현은 확인하지 못했습니다.

| `WorkChatWork`가 주는 것 (계획 `:51-57`) | 이번 작업에서 |
|---|---|
| `id, title, state, stateNote` | 제목·상태·까닭. 다시 만들지 않음 |
| `model { provider, id, thinkingLevel }` | 모델. 다시 만들지 않음 |
| `createdAt` | 시작 시각. 다시 만들지 않음 |
| `updatedAt` | 뜻이 계획에 정의되지 않음. 마지막 활동으로 쓰려면 확인 필요 |
| `activity [{at,kind,summary}]` | 마지막 항목의 `at`이 마지막 활동 후보(**추정**. 정렬과 원천이 계획에 없음) |
| `ended, answering, canWrite, refusal, clearable, folder` | 채팅용. 상세에 그대로 쓸 수 있음 |

- **안 주는 것**: 관련 대화(`conv`), 헤비슬롯, `currentModel`, `childModels`, `waitingFor`, `stopped`. 모두 `work.status` 항목에 이미 있습니다.
- 그 계획의 전달 길은 소켓 `work.chat.open` 구독의 `work.chat.page`/`work.chat.work`입니다(`:33-38`). 앱 화면은 범위 밖입니다(`:102`). 앱 포트도 같은 `/ws`를 씁니다(`:31`).

## 3. HTTP 라우트 선언과 인증

- 프레임워크가 없습니다. `src/main.ts`의 `handle()`(`:1068`)과 `routeApi()`(`:1355`)가 `url.pathname`·`req.method`를 비교합니다. 모듈 라우터는 `handle(req, url, trusted)`이 `null`이면 넘기는 모양입니다(`:1073`, `:1213-1214`).
- 엔진을 건드리는 라우트는 `nativeRoute` 목록에 넣어 점검 중 승인을 받습니다(`src/main.ts:1308-1312`).
- 인증:
  - 두 리스너 모두 Host 검사(`src/main.ts:1553-1557`, `src/gateway-hosts.ts:153-158`).
  - 웹 포트(`trusted=true`): `/api/work-status` 같은 읽기에는 토큰이 없습니다. 맥에서만 받는 쓰기는 `macOnly`(`src/owner-guard.ts:31-40`).
  - 앱 포트(`trusted=false`): 승인된 기기 자격(`Authorization: Bearer` 또는 쿠키, `src/devices.ts:42-44`)과 `appPortGate`(`src/enroll.ts:259-264`). 401 `device_not_approved`, 403 `app_only`.
- **앱 포트는 같은 라우트를 지나는가:** 지납니다. 게이트를 통과하면 `/api/*`와 `/ws`는 같은 코드로 갑니다(`src/main.ts:1186-1200`, `:1312`). 예외: `trusted` 블록 안의 라우트는 웹 전용(`:1136-1173`), `/api/devices*`는 앱에서 403(`:1188`), 계정은 `/api/app/accounts` 접두사를 씀(`src/accounts/api.ts:220-221`).
- 예시: `GET /api/work-status`. 선언 `src/main.ts:1390`, 시험 `test/contract/work-retitle.contract.test.ts:83`(시험 시작 `:36`).
- 모듈 라우터 예시: `GET /api/accounts/status`. 선언 `src/accounts/api.ts:20`, `:209-229`, 시험 `test/unit/accounts-api.test.ts:5`와 `test/unit/accounts-api.guards.ts`.
- `/usage`의 지금 시험: `test/unit/usage-command.test.ts`(guards 파일 포함), `test/unit/usage-chatgpt-sign-in.guards.ts`, `test/contract/usage-renewal.contract.test.ts`, `test/mutation/usage-command.test.ts`.

## 4. 권장하는 가장 작은 설계

### 4.1 사용량: `GET /api/usage`, `POST /api/usage/refresh`

원천은 **지금의 `collectUsage`를 그대로** 씁니다. `/usage`와 패널이 같은 값을 보이고 네 가지 로그인 방식의 처리가 이미 있습니다. 엔진 저장소만 읽는 안은 비용이 더 싸지만, 게이트웨이가 한 번 버린 길이고 Claude 값이 멈춘 기록이 있어 고르지 않았습니다.

```ts
type UsageState = "ok" | "no_data" | "failed" | "sign_in_needed" | "unavailable";
type UsageReason = "http" | "rate_limited" | "timeout" | "connection" | "no_token"
  | "engine_unavailable" | "not_renewed" | "not_shared" | "no_usage";

interface UsageWindowView {
  label: string;                 // "5h" | "7d" | "7d <model>" | ...
  usedPercent: number;           // 0..100
  resetsAt: string | null;       // ISO
  windowSeconds: number | null;  // 모르면 null, 페이스 선 없음
}
interface UsageAccountView {
  provider: "claude" | "chatgpt";
  slot: number;                  // 제공자 안에서 안 바뀌는 번호, 1부터
  pinned: boolean;
  state: UsageState;
  reason?: UsageReason;
  httpStatus?: number;
  windows: UsageWindowView[];
  readAt: string | null;         // windows를 읽은 시각
  stale: boolean;                // 이번 조회가 실패해 앞의 값을 보임
  lastUsedAt: string | null;
}
interface UsageResponse { accounts: UsageAccountView[]; checkedAt: string }
```

- "불러오는 중"은 클라이언트 상태입니다. "계정 없음"은 `200 { accounts: [] }`입니다.
- 슬롯 번호: `{제공자 + 계정 이름의 해시 → 번호}`를 게이트웨이 설정(`store.setSetting`, `src/store.ts:3798`)에 남깁니다. 새 계정은 다음 번호, 지운 번호는 다시 쓰지 않습니다. 이름과 메일은 응답에 넣지 않습니다.
- 오류 응답:
  - 401 `{ error: "device_not_approved" }`, 403 `{ error: "app_only" }` (기존 게이트)
  - 405 `{ error: "method_not_allowed" }`
  - 503 `{ error: "usage_unavailable" }` (Docker 실행)
  - 503 `{ error: "auth_unreadable" }` (`auth.json` JSON 오류). 파일이 없으면 200 빈 목록
  - 계정별 실패는 200 안의 `state`/`reason`
- 캐시(수치는 제안이며 제공자 한도를 확인한 값이 아님):
  - 메모리 캐시 5분. 같은 때의 요청은 조회 하나를 함께 기다림.
  - `refresh`와 `/usage`는 마지막 조회에서 60초가 지나야 다시 조회. 그 전에는 캐시.
  - 429·시간 초과·연결 실패는 앞의 창과 `readAt`을 남기고 `stale: true`. 지금의 계정 주인 키(`src/usage.ts:155-166`, `:464-465`)를 그대로 씀.
  - 계정 변경 때 비움(`accountsApi.invalidate()`를 부르는 `src/main.ts:478`, `:486`, `:516`).
  - 화면이 열려 있을 때만 부름. 배경 주기 조회 없음.
- 헤더 `Cache-Control: no-store`(`src/accounts/api.ts:97-99`와 같게).
- 고칠 파일:
  - `src/usage.ts`: `windowSeconds`, 까닭 코드, `readAt`, 공용 캐시, `createUsageReport`를 그 캐시 위로. 엔진 `look`에 시간 한도.
  - 새 `src/usage-api.ts`: 라우트 두 개와 `UsageResponse` 변환, 슬롯 번호.
  - `src/main.ts`: 연결, `nativeRoute`에 추가(엔진을 부를 수 있음).
  - 시험: `test/unit/usage-command.guards.ts` 갱신, 새 `test/unit/usage-api.test.ts`와 guards, 뮤테이션 감시.
  - 문서: `docs/operator.md`·`docs/operator.ko.md`, `CHANGELOG.md`.
  - 화면(이번 조사 밖): `web/`의 새 패널 모듈과 번역, `android/core`의 파서.

### 4.2 작업 상세: 새 라우트를 만들지 않음

- 상세 = `work.status` 항목(`conv`, `heavy`, `currentModel`, `childModels`, `waitingFor`, `stopped`, `note`) + `WorkChatWork`(`createdAt`, `stateNote`, `activity`, `folder`).
- 작업 채팅 브랜치에 `lastActivityAt: string | null` 한 필드를 요청합니다. 원천은 `SessionActivityReader.lastActivityAt`입니다.
- `lastActivityAt`을 `work.status`에 넣지 않습니다. 목록이 바뀔 때마다 발행하므로(`src/work-status.ts:398-402`) 발행이 잦아집니다(**추정**).
- 그 브랜치의 dev 머지 뒤에 상세를 만듭니다.

## 5. 버그 881: 새 버전 문장과 틀린 조사

항목: `docs/patch-notes-next.md:3427-3438`. 화면은 "새 버전 3.1.0-beta이"이고 "가"가 맞습니다.

### 5.1 "새 버전"을 알리는 문장을 만드는 곳

| 곳 | 내용 | 조사 |
|---|---|---|
| `web/i18n/update.js:27` | `"update.noticeLine": "새 버전 {latest}이 나왔습니다 (현재 {current})."` | **틀림** |
| `web/update.js:33-35`, `web/app.js:5535-5538` | 위 문장을 만들고 머리 줄에 그림 | 문장은 위 |
| `android/core/src/main/kotlin/dev/zigmini/core/strings/VersionNoticeStrings.kt:5` | `"version.new"` → `"새 버전 {latest}이 나왔습니다 (지금 {current})."` | **틀림** |
| `android/app/src/main/kotlin/dev/zigmini/app/VersionNotice.kt:30-31`, `ui/Screens.kt:2722` | 위 문장을 만들고 그림 | 문장은 위 |
| `web/i18n/update.js:30`, `web/update.js:49` | `"새 버전: {version}"` | 조사 없음 |
| `web/i18n/devlog.js:47`, `web/devlog.js:95` | `"새 버전 {latest} (현재 {current})"` | 조사 없음 |
| `src/cli/doctor.ts:149` | `새 버전 ${status.latest} (지금 ${status.current})` | 조사 없음 |
| `web/i18n/update.js:7`, `:10` | 영어 문장 | 해당 없음 |

지금 문장을 그대로 기대하는 시험: `android/app/src/test/kotlin/dev/zigmini/app/VersionNoticeTest.kt:81`, `test/unit/update-web.guards.ts:36`(항목에는 앞의 것만 적혀 있음).

### 5.2 같은 모양의 문장 (`-beta`로 끝나는 버전에서 틀림)

| 곳 | 틀린 문자열 | 맞는 조사 | 항목에 있음 |
|---|---|---|---|
| `src/update/helper.ts:56` | `{to}으로 업데이트했습니다` | `로` | 예 |
| `src/update/helper.ts:60` | `설치를 {from}으로 되돌렸습니다.` | `로` | 예 |
| `src/update/helper.ts:62` | `설치를 {from}으로 되돌렸습니다.` | `로` | 예 |
| `src/update/helper.ts:63` | `{from}으로 되돌렸습니다. {lost}` | `로` | 예 |
| `src/update/target.ts:44` | `레지스트리에 {version}이 없습니다` | `가` | 예 |
| `src/update/target.ts:47` | `받은 패키지의 버전 {actual}이 {version}과 다릅니다` | `가`, `와` | 예 |
| `src/update/target.ts:40` | `ZIGMINI_UPDATE_SOURCE의 버전 {actual}이 요청 {requested}와 다릅니다` | `{actual}이`→`가` | **아니요** |
| `src/update/install-list.ts:46` | `설치된 버전 {installed}이 {spec}과 맞지 않습니다` | `가`. `{spec}`이 버전으로 끝나면 `와`(**추정**) | **아니요** |

- 항목의 `helper.ts:56, 60, 62, 63`, `target.ts:44, 47`은 맞습니다. `target.ts:40`과 `install-list.ts:46`이 빠졌습니다.
- `-beta`가 아닌 버전은 끝 숫자에 따라 조사가 달라집니다. 항목의 제안대로 버전 뒤에 조사가 오지 않는 문장이 안전합니다.
- 참고(881 밖): `src/engine/schema-guard.ts:274`, `:290`은 OMO 버전 뒤에 조사를 고정합니다. `scripts/release-publish.ts:242`(개발용 도구)는 `@${version}을`입니다.
