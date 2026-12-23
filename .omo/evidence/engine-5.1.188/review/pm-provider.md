# 패치 이식 지도: 제공자, 계정, 모델 패치 8개

- 배정 패치: provider-port, provider-failover, account-hold-recheck, fallback-restore, extra-usage-release, opus-5-6, sonnet-5-6, table-model-missing
- 제외: provider-port의 `omo-ai/bin/lib/package-paths.js`, table-model-missing의 `omo-ai/plugin/extensions/omo-task.js`. 이 보고서는 두 파일을 판정하지 않습니다.
- 대상: senpi-188 (senpi v2026.12.23-4). 옛 기준: senpi-old (senpi v2026.11.18-3).
- 근거 자료: `host/omo-check/patches/omo-5.1.79-<이름>.patch`, 같은 폴더의 `README.md`, `SCRATCH/src/senpi.git`의 두 태그 비교, `SCRATCH/dl/senpi-CHANGELOG-2026.12.23-4.md`, omo-188의 `packages/senpi-task`.
- 표의 위치와 코드 변화는 두 소스를 직접 읽고 비교해 확인됨입니다. 확인하지 않은 동작은 추정이라고 적었습니다. 시험은 실행하지 않았습니다.
- 판정 기준: 작은 함수는 함수 전체를 비교했습니다. `_prompt`와 `_enqueuePreparedInput`처럼 큰 메서드는 고치는 문장 블록을 비교했습니다. 같은 함수 안의 다른 줄만 바뀌어도 `충돌 예상`으로 적었습니다. 이때 겹침이 작으면 "쉬움"을 붙였습니다.
- 대상 줄은 고칠 줄입니다. 새 함수를 넣는 묶음은 바로 옆에 있는 기준 함수의 줄을 적었습니다.

## provider-port

- 목적: 구독 인증, 계정 저장소, Claude SDK 요청, 턴 통계를 게이트웨이와 연결합니다(README 780행의 이식 기록).
- 패치 판정: 충돌 예상. `stream.ts`의 `buildOptions`와 요청 훅이 크게 바뀌었습니다.
- 상태별 행 수: 그대로 옮김 17, 충돌 예상 5, 흡수 후보 2, 새로 써야 함 0. 합계 24.
- `.d.ts` 3개(`auth-lane.d.ts`, `agent.d.ts`, `types.d.ts`)는 같은 `.ts` 소스에 들어 있습니다. `types.d.ts`는 짝이 되는 JS 수정이 없어 아래에서 `types.ts`로 적었습니다.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/auth-storage.js | `AuthStorage`의 `data` 필드를 공유 getter와 setter로 변경 | senpi-old:packages/coding-agent/src/core/auth-storage.ts:528 | senpi-188:packages/coding-agent/src/core/auth-storage.ts:692 | 필드 선언이 같습니다 | 그대로 옮김 |
| senpi/dist/core/auth-storage.js | `AuthStorage` 생성자 | senpi-old:packages/coding-agent/src/core/auth-storage.ts:572 | senpi-188:packages/coding-agent/src/core/auth-storage.ts:741 | 생성자 앞부분에 `seenNotices` 초기화가 생겼습니다. 지울 줄은 같습니다(쉬움) | 충돌 예상 |
| senpi/dist/core/auth-storage.js | `updateReadState` | senpi-old:packages/coding-agent/src/core/auth-storage.ts:664 | senpi-188:packages/coding-agent/src/core/auth-storage.ts:859 | 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/auth-storage.js | `adoptReadState` | senpi-old:packages/coding-agent/src/core/auth-storage.ts:675 | senpi-188:packages/coding-agent/src/core/auth-storage.ts:870 | 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/credential-accounts.js | `getCredentialAccounts` | senpi-old:packages/coding-agent/src/core/credential-accounts.ts:335 | senpi-188:packages/coding-agent/src/core/credential-accounts.ts:348 | 함수가 같습니다. `storage.list()` 선행 호출은 여전히 없습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/auth-lane.d.ts | `AuthenticatedQueryInput` 타입의 `buildOptions` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:66 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:75 | 같은 타입에 `turnKey`가 생겼습니다. 고칠 줄은 같습니다(쉬움) | 충돌 예상 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/auth-lane.js | `queryWithAuthLane` 안의 `buildOptions` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:244 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:282 | 안쪽 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/auth-lane.js | `ambientAttempt` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:291 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:327 | 안쪽 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/auth-lane.js | `runAttempt` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:352 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/auth-lane.ts:396 | `prepareClaudeCliSlot`이 비동기가 되었고 `options`를 받습니다 | 충돌 예상 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/cold-seed-images.js | `coldSeedImageText`에 `userAnswered` 추가 | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:38 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:38 | 상수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/cold-seed-images.js | `isAnsweredToolImage` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:177 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:177 | 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/cold-seed-images.js | `replayHistoryImages` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:249 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/cold-seed-images.ts:347 | 함수가 같습니다. 다만 이제 flat 경로에서만 씁니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/errors.js | `classifySdkError`와 거절 함수 import | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/errors.ts:136 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/errors.ts:137 | 함수가 같습니다. 부를 이름은 `sdkRefusalOf`로 바꿉니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/refusal.js | `isClaudeSdkRefusal`, `getClaudeSdkRefusal` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/refusal.ts:36 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/refusal.ts:37 | 대상의 `sdkRefusalOf`가 `.original` 안의 거절도 찾습니다. 한 겹만 찾습니다 | 흡수 후보 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/stream.js | `buildOptions`의 `onPayload` 호출 | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:141 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:188 | frames 시드가 생겼고, 107행에서 `onPayload`를 이미 한 번 부릅니다 | 충돌 예상 |
| senpi/dist/core/extensions/builtin/anthropic-subscription/stream.js | `streamAnthropicSubscription`의 catch 블록과 import | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:336 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:442 | 442행과 443행이 거절을 찾아 `stopDetails`를 채웁니다 | 흡수 후보 |
| senpi/dist/core/extensions/builtin/tps.js | 확장 기본 함수의 상태 변수 | senpi-old:packages/coding-agent/src/core/extensions/builtin/tps.ts:34 | senpi-188:packages/coding-agent/src/core/extensions/builtin/tps.ts:35 | 선언이 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/tps.js | `agent_start` 처리기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/tps.ts:56 | senpi-188:packages/coding-agent/src/core/extensions/builtin/tps.ts:57 | 처리기가 같습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/tps.js | `message_end` 처리기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/tps.ts:92 | senpi-188:packages/coding-agent/src/core/extensions/builtin/tps.ts:94 | 주석만 바뀌었습니다 | 그대로 옮김 |
| senpi/dist/core/extensions/builtin/tps.js | `agent_end` 처리기 | senpi-old:packages/coding-agent/src/core/extensions/builtin/tps.ts:107 | senpi-188:packages/coding-agent/src/core/extensions/builtin/tps.ts:109 | 처리기가 같습니다 | 그대로 옮김 |
| senpi/dist/core/model-runtime.js | `withPayloadRequestMetadata` | senpi-old:packages/coding-agent/src/core/model-runtime.ts:259 | senpi-188:packages/coding-agent/src/core/model-runtime.ts:278 | 함수가 같습니다 | 그대로 옮김 |
| pi-agent-core/dist/agent.js, agent.d.ts | 새 메서드 `continueQueuedInput` (`continueWithQueuedMessages` 옆) | senpi-old:packages/agent/src/agent.ts:574 | senpi-188:packages/agent/src/agent.ts:644 | 기준 메서드가 같습니다. 새 메서드가 부르는 `runQueuedMessages`는 바뀌었습니다 | 그대로 옮김 |
| pi-ai/dist/types.d.ts | `ProviderRequestMetadata` 타입 | senpi-old:packages/ai/src/types.ts:184 | senpi-188:packages/ai/src/types.ts:187 | 타입이 같습니다 | 그대로 옮김 |
| pi-ai/dist/types.d.ts | `UserMessage` 타입 | senpi-old:packages/ai/src/types.ts:739 | senpi-188:packages/ai/src/types.ts:775 | `details`와 `promptCacheBreakpoint`가 생겼고 `content` 타입이 바뀌었습니다(쉬움) | 충돌 예상 |

옮길 때 주의:

- 요청 훅이 두 번 불릴 수 있습니다. 대상은 `onPayload`를 먼저 부르고 반환값을 버립니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:107). 우리 훅은 최종 SDK 옵션을 받고 반환값을 씁니다. `compaction-original-payload`와 함께 한 번의 계약으로 다시 정해야 합니다.
- 콜드 시드 기본값이 `frames`입니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/settings.ts:25). 이 경로는 `frameHistoryImages`를 쓰고, 답한 사용자 이미지도 다시 보냅니다(같은 폴더 cold-seed-images.ts:224). 세 이미지 묶음은 flat 경로만 고칩니다. frames에서 이미지 파일이 다시 쌓이는지는 확인하지 않았습니다. 시험으로 먼저 봐야 합니다.
- `continueQueuedInput`은 `queue.messages[0]`을 읽습니다. 대상에서 이 필드는 `private`입니다(senpi-188:packages/agent/src/agent.ts:227). TypeScript로 옮길 때 첫 항목을 읽는 메서드가 필요합니다. `clientInputId`는 `rpc-port`, 호출하는 쪽은 `compaction-port`에 있습니다.
- `auth-storage.ts`와 `credential-accounts.ts`는 `rpc-login`도 고칩니다. 두 패치를 이어서 옮겨야 합니다.
- 증명할 시험: 거절 뒤 계정 전환 없음, 훅 호출 횟수와 반환값 적용, 두 `AuthStorage` 인스턴스의 최신 값 공유, `zgw.turn_started`와 `zgw.turn_stats` 이벤트.

## provider-failover

- 목적: 1M 창 사용 권한 오류와 계정 한도를 구분하고, 요약 요청의 한도를 해당 세션에만 묶습니다(README 1168행).
- 패치 판정: 충돌 예상. 두 함수가 모두 바뀌었습니다.
- 상태별 행 수: 그대로 옮김 0, 충돌 예상 2, 흡수 후보 0, 새로 써야 함 0. 합계 2.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/extensions/builtin/anthropic-subscription/errors.js | `classifyErrorKind` | senpi-old:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/errors.ts:146 | senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/errors.ts:147 | 아래쪽에 `context_overflow` 분류가 생겼습니다. 고칠 조건문은 같습니다(쉬움) | 충돌 예상 |
| senpi/dist/core/extensions/builtin/compaction/speculative-summary.js | `generateSummaryMessage`와 `uuidv7` import | senpi-old:packages/coding-agent/src/core/extensions/builtin/compaction/speculative-summary.ts:246 | senpi-188:packages/coding-agent/src/core/extensions/builtin/compaction/speculative-summary.ts:312 | 이제 호출 세션의 `sessionId`를 그대로 넘깁니다. 새 요청 ID와 `affinitySessionId`는 없습니다 | 충돌 예상 |

옮길 때 주의:

- 세션 묶기는 일부 흡수로 보입니다. Claude 구독 경로는 `affinitySessionId`가 없으면 `sessionId`를 씁니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/anthropic-subscription/stream.ts:116).
- 남은 차이는 요청마다 새 ID를 쓰는 부분입니다. 대상의 `completeSummarization`은 지금도 새 ID와 affinity를 나눕니다(senpi-188:packages/coding-agent/src/core/compaction/compaction.ts:935). 같은 규칙을 권합니다. upstream의 `sessionId` 줄은 우리 두 필드로 바꿔야 합니다.
- "usage credits required for 1M context" 문구는 대상의 조건문에 없습니다. 그래서 첫 묶음은 계속 필요합니다.
- `speculative-summary.ts`는 `compaction-port`, `runtime-compat`, `compaction-recovery`, `agent-isolation-t09`도 고칩니다. 압축 패치들을 먼저 옮겨야 합니다.
- 증명할 시험: 1M 권한 문구의 분류, 요약 요청의 새 ID, 요약 한도가 다른 세션을 막지 않는지 확인.

## account-hold-recheck

- 목적: `originalInput`이 있는 게이트웨이 입력도 사람의 턴처럼 막힌 계정을 다시 확인합니다(README 614행, 버그 354).
- 패치 판정: 충돌 예상. 계정 보류 검사가 `_prompt`에서 별도 메서드로 나갔습니다.
- 상태별 행 수: 그대로 옮김 1, 충돌 예상 1, 흡수 후보 0, 새로 써야 함 0. 합계 2.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/agent-session.js | 새 도우미 `rechecksHeldAccount` (`attributionOf` 옆) | senpi-old:packages/coding-agent/src/core/agent-session.ts:1249 | senpi-188:packages/coding-agent/src/core/agent-session.ts:1408 | 기준 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/agent-session.js | `_prompt`의 계정 보류 조건 4개 | senpi-old:packages/coding-agent/src/core/agent-session.ts:6441 | senpi-188:packages/coding-agent/src/core/agent-session.ts:7634 | 조건들이 `_guardAccountHolds`와 `_guardHeldAccount`로 나갔고 `attribution` 인자를 받습니다 | 충돌 예상 |

옮길 때 주의:

- 네 조건을 따로 고칠 필요가 없습니다. 7634행에서 `rechecksHeldAccount(options)`가 참이면 보류 검사에만 `"user"`를 넘기면 됩니다. 입력 이벤트의 출처는 그대로 `agent`로 둡니다.
- 네 조건은 이제 senpi-188:packages/coding-agent/src/core/agent-session.ts의 10708, 10715, 10726, 10748행에 있습니다. 미리 거르는 조건은 10681행과 10686행에 있습니다.
- 새 경로가 있습니다. `_queuedInputUsageHold`는 대기 입력을 항상 `"agent"`로 검사합니다(같은 파일 10634행). 대기 중인 원본 입력은 이 패치만으로는 다시 확인되지 않습니다. 실제로 거부되는지는 추정입니다.
- `originalInput`은 대상 소스에 없습니다. `rpc-port`를 먼저 옮겨야 합니다.
- 증명할 시험: `account-hold-recovery` 계약 시험. 여기에 대기 입력 사례를 더해야 합니다.

## fallback-restore

- 목적: 폴백 중에도 세션의 사고 수준을 지키고, 다시 로그인하면 원래 모델로 돌아갑니다(README 268행, 버그 641).
- 패치 판정: 충돌 예상. 사고 수준 묶음은 필요하고, 로그인 복귀 묶음은 새 기본 정책이 대신합니다.
- 상태별 행 수: 그대로 옮김 0, 충돌 예상 1, 흡수 후보 1, 새로 써야 함 0. 합계 2.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/agent-session.js | `_getThinkingForModelSwitch` | senpi-old:packages/coding-agent/src/core/agent-session.ts:10311 | senpi-188:packages/coding-agent/src/core/agent-session.ts:12297 | `ephemeral` 인자가 `priority?: "fallback" / "explicit"`로 바뀌었습니다 | 충돌 예상 |
| senpi/dist/core/retry-fallback/credential-recovery.js | `releaseOnCredentialChange` | senpi-old:packages/coding-agent/src/core/retry-fallback/credential-recovery.ts:25 | senpi-188:packages/coding-agent/src/core/retry-fallback/credential-recovery.ts:24 | 기본 `turn` 정책은 매 턴 원래 모델로 돌아갑니다(senpi-188:packages/coding-agent/src/core/retry-fallback/controller.ts:245). 이 함수는 부르지 않습니다 | 흡수 후보 |

옮길 때 주의:

- 새 기본값은 `turn`입니다(senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:150). 원래 모델의 대기 시간과 회로 상태를 보지 않고 복귀합니다. 우리 소스와 설정 자산에는 이 정책을 정하는 값이 없습니다.
- `cooldown-expiry`를 고르면 흡수되지 않습니다. 이때는 고정이 없는 폴백에서 24행이 여전히 바로 끝납니다. 이 정책을 지원하려면 둘째 묶음을 유지해야 합니다.
- 세션 수준 우선은 `priority === "fallback"`에만 적용해야 합니다. `"explicit"`까지 바꾸면 사용자가 고른 수준을 덮습니다.
- `thinking-scope`가 먼저 필요합니다. `_scopedThinkingLevel`과 `isThinkingSessionScoped`는 대상 소스에 없습니다. Opus 5.6과 5.5의 기본 체인에는 `claude-fable-5-2:medium`이 남아 있습니다.
- 증명할 시험: 폴백 중 사고 수준 유지, 다음 턴 복귀, 두 계정이 모두 막힌 뒤 로그인했을 때의 복귀.

## extra-usage-release

- 목적: 추가 사용량을 켜면 이전 한도 차단을 풀고, 게이트웨이 원본 입력에도 계정 풀 재확인을 줍니다(README 110행, 버그 678).
- 패치 판정: 충돌 예상. 대상 소스에는 `extra_usage` 처리가 없고, 사용량 저장 코드 대부분이 바뀌었습니다.
- 상태별 행 수: 그대로 옮김 5, 충돌 예상 8, 흡수 후보 0, 새로 써야 함 0. 합계 13.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/subscription-limits/usage-endpoints.js | `readUsage` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-endpoints.ts:61 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-endpoints.ts:64 | 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/subscription-limits/usage-endpoints.js | 새 함수 `claudeExtraUsage` (`claudeWindowsFromUsage` 옆) | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-endpoints.ts:104 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-endpoints.ts:107 | 기준 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/subscription-limits/usage-poller.js | `#adopt` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-poller.ts:113 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-poller.ts:146 | `codexPlanAllowed`와 만료 토큰 보고가 생겼습니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/usage-poller.js | `#read`와 새 도우미 `withExtraUsageSince` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-poller.ts:133 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-poller.ts:182 | 키체인과 만료 토큰 분기가 생겼습니다. 성공 반환 줄은 같습니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/usage-cache.js | `withResults` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-cache.ts:80 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-cache.ts:101 | 함수가 같습니다 | 그대로 옮김 |
| senpi/dist/core/subscription-limits/usage-cache.js | `sanitize`와 새 도우미 `sanitizeExtraUsage` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-cache.ts:155 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-cache.ts:177 | 검사할 새 필드 3개가 생겼습니다(쉬움) | 충돌 예상 |
| senpi/dist/core/subscription-limits/limit-store.js | `record` | senpi-old:packages/coding-agent/src/core/subscription-limits/limit-store.ts:66 | senpi-188:packages/coding-agent/src/core/subscription-limits/limit-store.ts:82 | 모델 한도만 온 응답을 계정 시각과 따로 처리합니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/limit-store.js | `report` | senpi-old:packages/coding-agent/src/core/subscription-limits/limit-store.ts:103 | senpi-188:packages/coding-agent/src/core/subscription-limits/limit-store.ts:127 | 오래된 보고에서 모델 창만 받고, 창별 시각을 기록합니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/limit-store.js | `combineConcurrent` | senpi-old:packages/coding-agent/src/core/subscription-limits/limit-store.ts:232 | senpi-188:packages/coding-agent/src/core/subscription-limits/limit-store.ts:299 | 마지막 인자 자리에 `codexPlanAllowed`가 생겼습니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/limit-store.js | `concurrentRecord` | senpi-old:packages/coding-agent/src/core/subscription-limits/limit-store.ts:253 | senpi-188:packages/coding-agent/src/core/subscription-limits/limit-store.ts:333 | 여섯째 인자로 `codexPlanAllowed`를 받습니다 | 충돌 예상 |
| senpi/dist/core/subscription-limits/usage-capacity.js | `usageShowsCapacity`와 새 도우미 `extraUsageOpenedSince` | senpi-old:packages/coding-agent/src/core/subscription-limits/usage-capacity.ts:10 | senpi-188:packages/coding-agent/src/core/subscription-limits/usage-capacity.ts:18 | `accountWindowsSince`로 나뉘었고 계정 창과 Codex 판정만 봅니다 | 충돌 예상 |
| senpi/dist/core/agent-session.js | `_prompt`의 `markInputTurnOrigin` 문장 | senpi-old:packages/coding-agent/src/core/agent-session.ts:6807 | senpi-188:packages/coding-agent/src/core/agent-session.ts:7900 | 문장이 같습니다 | 그대로 옮김 |
| senpi/dist/core/agent-session.js | `_enqueuePreparedInput`의 `markInputTurnOrigin` 문장 | senpi-old:packages/coding-agent/src/core/agent-session.ts:7404 | senpi-188:packages/coding-agent/src/core/agent-session.ts:8529 | 문장이 같습니다 | 그대로 옮김 |

옮길 때 주의:

- `account-hold-recheck`를 먼저 옮겨야 합니다. 마지막 두 묶음이 `rechecksHeldAccount`를 씁니다.
- 추가 사용량 검사는 `usageShowsCapacity`의 첫 줄에 두어야 합니다. 계정 창이 없거나 100%여도 풀어야 하기 때문입니다.
- 영향 범위가 넓어졌습니다. 새 `usageLiftsPoolBlock`도 이 함수를 부릅니다(senpi-188:packages/coding-agent/src/core/credential-pool/usage-lift.ts:22). Claude 경로의 `isLimitLiftedEarly`는 계속 이 함수를 씁니다.
- `concurrentRecord`에 `extraUsage`를 더할 때 인자 순서를 섞으면 안 됩니다. TypeScript에서는 `UsageReading`, `CachedReading`, `AccountLimits` 타입도 고쳐야 합니다. 응답에는 `enabled`만 있고, 캐시와 저장소에는 `since`도 있습니다.
- 증명할 시험: 차단 뒤 켜진 추가 사용량만 차단 해제, 모델 한도만 온 턴 뒤 상태 유지, 실패한 조회 뒤 `since` 유지, 두 저장소의 병합.

## opus-5-6

- 목적: Claude Opus 5.6의 목록 항목, 프롬프트, 폴백, 도구 선택 규칙을 더합니다(README 228행).
- 패치 판정: 흡수 후보. 네 파일의 묶음이 모두 대상에 있습니다.
- 상태별 행 수: 그대로 옮김 0, 충돌 예상 0, 흡수 후보 4, 새로 써야 함 0. 합계 4.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| pi-ai/dist/providers/data/anthropic.json | `chat:claude-opus-5-6` 항목 | senpi-old:packages/ai/src/providers/data/anthropic.json:1 | senpi-188:packages/ai/src/providers/data/anthropic.json:1 | 같은 항목이 있습니다. 허용 폴백에 Opus 5.5가 하나 더 있고 나머지 값은 같습니다 | 흡수 후보 |
| senpi/dist/core/retry-fallback/settings.js | `DEFAULT_FALLBACK_CHAINS` | senpi-old:packages/coding-agent/src/core/retry-fallback/settings.ts:58 | senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:85 | 우리 값과 같은 Opus 5.6 체인이 있습니다 | 흡수 후보 |
| senpi/dist/core/extensions/builtin/prompt-preset/matchers.js | Opus 5.5 표시 상수 `CLAUDE_OPUS_55_MARKERS` | senpi-old:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:267 | senpi-188:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:291 | 별도 `CLAUDE_OPUS_56_MARKERS`가 전용 5.6 프롬프트를 고릅니다 | 흡수 후보 |
| pi-ai/dist/utils/prompt-cache-ttl.js | `FORCED_TOOL_CHOICE_REJECTING_MODEL_ID` | senpi-old:packages/ai/src/utils/prompt-cache-ttl.ts:71 | senpi-188:packages/ai/src/utils/prompt-cache-ttl.ts:73 | 정규식 `[56]`이 Opus 5.6을 포함합니다 | 흡수 후보 |

옮길 때 주의:

- 5.6을 5.5 표시 상수에 더하지 않아야 합니다. 대상은 5.6 판정을 먼저 합니다(senpi-188:packages/coding-agent/src/core/extensions/builtin/prompt-preset/contract.ts:86). 우리 수정은 필요 없고 의미도 흐려집니다.
- 동작 차이가 있습니다. 우리 패치는 5.5 프롬프트를 쓰고, 대상은 5.6 전용 프롬프트를 씁니다.
- 기본 모델도 바뀝니다. `anthropic`과 `anthropic-subscription`의 기본값이 Opus 5.6입니다(senpi-188:packages/coding-agent/src/core/model-resolver.ts:46).
- Fable 폴백 체인도 이제 Opus 5.6부터 시작합니다. 우리 패치에는 없던 변화입니다.
- 증명할 시험: 기존 가드의 목록, 체인, 강제 도구 선택 검사를 재사용합니다. 프롬프트 기대값만 전용 5.6 프롬프트로 바꿉니다.

## sonnet-5-6

- 목적: Claude Sonnet 5.6의 목록 항목, 프롬프트, 도구 선택 규칙을 더합니다(README 191행).
- 패치 판정: 그대로 옮김. 세 묶음 중 두 묶음은 흡수 후보이고, 프롬프트 한 줄만 남습니다.
- 상태별 행 수: 그대로 옮김 1, 충돌 예상 0, 흡수 후보 2, 새로 써야 함 0. 합계 3.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| pi-ai/dist/providers/data/anthropic.json | `chat:claude-sonnet-5-6` 항목 | senpi-old:packages/ai/src/providers/data/anthropic.json:1 | senpi-188:packages/ai/src/providers/data/anthropic.json:1 | 같은 항목이 있습니다. Sonnet 5.5 허용 폴백이 더 있고 나머지 값은 같습니다 | 흡수 후보 |
| senpi/dist/core/extensions/builtin/prompt-preset/matchers.js | Sonnet 5.5 표시 상수 `CLAUDE_SONNET_55_MARKERS` | senpi-old:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:279 | senpi-188:packages/coding-agent/src/core/extensions/builtin/prompt-preset/matchers.ts:303 | 값이 같습니다. `export`만 빠졌고 5.6 표시는 없습니다 | 그대로 옮김 |
| pi-ai/dist/utils/prompt-cache-ttl.js | `FORCED_TOOL_CHOICE_REJECTING_MODEL_ID` | senpi-old:packages/ai/src/utils/prompt-cache-ttl.ts:71 | senpi-188:packages/ai/src/utils/prompt-cache-ttl.ts:73 | 정규식 `[56]`이 Sonnet 5.6을 포함합니다 | 흡수 후보 |

옮길 때 주의:

- upstream은 Sonnet 5.6에 전용 프롬프트를 주지 않습니다. 시험도 결과가 `undefined`라고 정합니다(senpi-188:packages/coding-agent/test/suite/prompt-presets-claude-opus-5-6.test.ts:20). 우리 한 줄을 옮기면 이 기대값도 바꿔야 합니다.
- Sonnet 5.5 프롬프트를 계속 쓸지 먼저 정해야 합니다. 지금 동작을 유지하려면 한 줄을 옮기는 것을 권합니다. upstream 기본 프롬프트를 받아들이면 패치 전체를 뺄 수 있습니다.
- `CLAUDE_SONNET_55_MARKERS`는 이제 모듈 밖에서 읽을 수 없습니다. 가드는 상수 대신 `resolvePresetName`의 결과를 봐야 합니다.
- 증명할 시험: 점과 줄표를 쓰는 두 모델 ID의 프롬프트 선택, 강제 도구 선택 거부, 목록 항목 확인.

## table-model-missing

- 목적: 엔진 표가 고른 모델을 제공자가 모른다고 답하면 다음 모델로 넘어갑니다(README 76행, 개선 687).
- 패치 판정: 흡수 후보. upstream의 `modelConfigFallback`이 같은 문제를 다룹니다.
- 상태별 행 수: 그대로 옮김 0, 충돌 예상 0, 흡수 후보 7, 새로 써야 함 0. 합계 7.

| 설치 파일 | 고치는 곳(함수·블록) | 옛 소스 파일:줄 | 대상 소스 파일:줄 | upstream 변화(한 줄) | 판정 |
|---|---|---|---|---|---|
| senpi/dist/core/agent-session.js | `_isHardErrorFallbackEligible` | senpi-old:packages/coding-agent/src/core/agent-session.ts:13245 | senpi-188:packages/coding-agent/src/core/agent-session.ts:15598 | `canHopModelConfigFailure`가 참이면 모델 없음 오류도 넘어갑니다 | 흡수 후보 |
| senpi/dist/core/retry-fallback/settings.js | `resolveRetryFallbackSettings` | senpi-old:packages/coding-agent/src/core/retry-fallback/settings.ts:115 | senpi-188:packages/coding-agent/src/core/retry-fallback/settings.ts:151 | `tableModels` 대신 `modelConfigFallback` 불리언을 읽습니다 | 흡수 후보 |
| senpi/dist/core/agent-session-runtime.js | `applyRetryFallbackProfile` | senpi-old:packages/coding-agent/src/core/agent-session-runtime.ts:102 | senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:147 | 세션 정책의 불리언을 설정에 적용합니다 | 흡수 후보 |
| senpi/dist/core/agent-session-runtime.js | `setRetryFallback` | senpi-old:packages/coding-agent/src/core/agent-session-runtime.ts:348 | senpi-188:packages/coding-agent/src/core/agent-session-runtime.ts:415 | 세션 교체 뒤에도 불리언을 보존합니다 | 흡수 후보 |
| senpi/dist/modes/rpc/session-registry-types.js | `frozenProfile` | senpi-old:packages/coding-agent/src/modes/rpc/session-registry-types.ts:204 | senpi-188:packages/coding-agent/src/modes/rpc/session-registry-types.ts:255 | 세션을 여는 정책에서 불리언을 보존합니다 | 흡수 후보 |
| senpi/dist/modes/rpc/rpc-input-validation.js | `sessionRetryFallbackError` | senpi-old:packages/coding-agent/src/modes/rpc/rpc-input-validation.ts:313 | senpi-188:packages/coding-agent/src/modes/rpc/rpc-input-validation.ts:345 | 불리언의 타입을 검사합니다 | 흡수 후보 |
| senpi/dist/modes/rpc/method-classes-schema-fields.js | `RetryFallback` 스키마 | senpi-old:packages/coding-agent/src/modes/rpc/method-classes-schema-fields.ts:95 | senpi-188:packages/coding-agent/src/modes/rpc/method-classes-schema-fields.ts:104 | `modelConfigFallback: OptBool`이 있습니다 | 흡수 후보 |

옮길 때 주의:

- OMO의 지정 체인은 다음 모델이 하나라도 있으면 이 설정을 켭니다(omo-188:packages/senpi-task/src/runners/designated-fallback-profile.ts:33). 그래서 여섯 senpi 파일의 수정을 빼는 것을 권합니다.
- 규칙이 조금 다릅니다. 우리 패치는 표가 고른 모델에만 폴백을 허용합니다. upstream은 지정 체인의 모든 모델에 허용합니다. 사용자가 `omo.json`에 적은 모델도 다음 모델이 있으면 넘어갈 수 있습니다.
- 이름도 다릅니다. `tableModels` 목록은 이제 없습니다. `omo-task.js`를 맡은 쪽도 이 필드를 보내지 않게 함께 정해야 합니다.
- 다음 후보는 다른 제공자이거나 다른 모델 ID여야 합니다(senpi-188:packages/coding-agent/src/core/retry-fallback/controller.ts:190). 같은 모델의 다른 사고 수준으로는 넘어가지 않습니다.
- 증명할 시험: 표 모델이 없는 workpool 작업이 5.5로 이어지는지, 다음 모델이 없는 지정 모델이 실패하는지 확인. workpool 경로는 이 노드에서 확인하지 않았습니다.

## 요약 표

설치 파일 수는 제외한 두 파일을 빼고 `.d.ts`를 포함한 수입니다.

| 패치 | 설치 파일 수 | 블록 묶음 수 | 그대로 옮김 | 충돌 예상 | 흡수 후보 | 새로 써야 함 | 난이도(하/중/상) | 한 줄 이유 |
|---|---|---|---|---|---|---|---|---|
| provider-port | 13 | 24 | 17 | 5 | 2 | 0 | 중 | 대부분 같지만 요청 훅과 frames 시드의 계약을 다시 정해야 합니다 |
| provider-failover | 2 | 2 | 0 | 2 | 0 | 0 | 하 | 조건 한 줄과 요약 요청의 ID 두 필드를 맞추면 됩니다 |
| account-hold-recheck | 1 | 2 | 1 | 1 | 0 | 0 | 중 | 호출 한 곳으로 줄지만 새 대기 입력 경로를 확인해야 합니다 |
| fallback-restore | 2 | 2 | 0 | 1 | 1 | 0 | 중 | 새 턴 단위 복귀가 한 묶음을 대신하고 사고 수준 묶음이 남습니다 |
| extra-usage-release | 6 | 13 | 5 | 8 | 0 | 0 | 중 | 대상에 같은 기능이 없고 사용량 저장 코드가 바뀌었습니다 |
| opus-5-6 | 4 | 4 | 0 | 0 | 4 | 0 | 하 | 네 묶음이 모두 대상에 있어 시험 뒤 뺄 수 있습니다 |
| sonnet-5-6 | 3 | 3 | 1 | 0 | 2 | 0 | 하 | 프롬프트 한 줄만 남습니다 |
| table-model-missing | 6 | 7 | 0 | 0 | 7 | 0 | 하 | `modelConfigFallback`이 대신하며 규칙 차이만 확인하면 됩니다 |
