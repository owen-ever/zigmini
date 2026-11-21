# 5.1.79 엔진 가드 묶음 (failover/long-context, memory receipts, Terra) 보고

작업 트리: `~/Developer/zigmini-gateway-wt/engine-5179-383c012a` (branch feat/engine-5.1.79-383c012a). 커밋·스테이징은 하지 않았습니다. 기존 파일은 고치지 않았습니다(5.1.51 가드 묶음은 롤백 가드로 그대로 둠).

## 1. 만든 파일

| 파일 | 내용 |
|---|---|
| `test/fixtures/engine-5179-pristine.json` | stock 5.1.79 원본 101개 파일. 매니페스트 88개 중 87개(omo.js 제외) + 의존 파일 14개(`dependencyHashes`). 2,542,708 바이트 |
| `test/fixtures/engine-5179-memory-receipts-pristine.json` | omo.js 대상 해시(원본·패치 후·추정 함수 줄)와 영수증 판별 소스(`var MW=…;function NW(e){…}`) |
| `test/fixtures/engine-5179-terra-pristine.json` | stock provider JSON 전체 + 두 번들(session-worker.js, chunk-FRUDQUE5.js)의 `chatgpt_subscription_default` 객체 리터럴과 sha256 |
| `test/unit/engine-5179-failover.guards.ts` / `.test.ts` | 전체 매니페스트 재생 + 해시 결합 + 행위 가드 27개 |
| `test/unit/engine-5179-memory-receipts.guards.ts` / `.test.ts` | 추정 함수(z6) 행위 가드 2개 + 결합 가드 1개 |
| `test/unit/engine-5179-terra.guards.ts` / `.test.ts` | 카탈로그 가드 4개 + 결합 가드 1개 |
| `test/mutation/engine-5179-failover.test.ts` | 패치 영역 17곳마다 감시 시험 1개(17개) |
| `test/mutation/engine-5179-memory-receipts.test.ts` | 추정 함수 변이 감시 시험 5개 |

모든 새 가드는 `src/engine/compat.json`의 고정 버전을 읽어 픽스처·매니페스트·패치 이름을 정합니다(`omo-<pin>-…`, `engine-<pin 숫자>-…`). Terra에는 변이할 게이트웨이 코드가 없어 뮤테이션 파일이 없습니다(흡수됨).

### 픽스처 생성 방법 (생성기 없음)

5.1.51 픽스처에도 저장소 생성기가 없어서 한 번만 만들었습니다(scripts/에 넣지 않음).
1. 매니페스트 `files`의 각 경로를 stock `…/omo/5.1.79/node_modules`에서 읽고, sha256이 `originalSha256`과 같은지 확인한 뒤 `sources`에 넣었습니다. omo.js(1.5 MB 한 줄)는 별도 memory-receipts 가드가 맡으므로 뺐습니다.
2. 행위 가드가 실행하는 의존 파일 14개(failover.js, affinity.js, usage-limit-block.js, long-context-retry.js, limit-recheck.js, context-window.js, model-scope.js, auth-reprobe.js, reset-time.js, round-robin-state.js, selection-order.js, usage-capacity.js, pi-ai auth/pool/select.js, pi-ai utils/retry-hint.js)를 넣고 sha256을 `dependencyHashes`에 적었습니다.
3. 5.1.51과 같은 방식으로 `Authorization: ` / `Bearer` 경계에서 문자열을 나눴습니다(types.d.ts, 2조각). 손실은 없습니다.
4. `JSON.stringify(fixture, null, 2) + "\n"`로 썼습니다. 저장소 secret 규칙(`src/security/secret-scan.rules.json` + allow 목록, `scanLine`)으로 세 픽스처를 검사했고 결과는 0건입니다.

## 2. 가드 내용

### failover/long-context
- 결합 가드: `fixture.upstream`이 compat 고정값(5.1.79 / 2026.11.18-3)과 같음. `manifest.patches`가 12개 패치 순서와 같음. `files` 88개 중 픽스처 밖은 omo.js 하나뿐임. memory-receipts를 뺀 11개 패치를 픽스처 위에 모두 재생해 87개 파일의 `originalSha256`·`patchedSha256`이 모두 맞음. 의존 파일 14개는 해시가 맞고 재생 뒤에도 그대로임.
- provider-failover: errors.js의 "Usage credits required for 1M context" → `long_context_unavailable`(stock은 `rate_limit`). legacy 요청만 해당하고 비 legacy는 `other`. 같은 계정에서 한 번 재시도하고 아무것도 막지 않음. 요약 요청은 매번 새 `sessionId`와 호출자의 `affinitySessionId`를 받음(레인 키는 호출자 세션).
- failover.js 흡수 확인(upstream 동작): stock 5.1.79 failover.js에서 모든 계정이 막히면 `ClassifiedSdkError`가 나옵니다. 이 오류의 `.original`은 원래 공급자 오류(같은 메시지), `.poolState`는 `AllAccountsBlockedError`, `cause`도 같은 객체입니다. 다른 선택 오류는 바꾸지 않고 그대로 던집니다. 결합 가드는 failover.js가 매니페스트에 없고 재생 뒤에도 원본 그대로인지 확인합니다.
- compaction-long-context: 200k 초과 요약 모델 선택 순서, 막힌 후보 건너뛰기, 실행 중 차단 시 한 번만 다음 후보로 이동하는 규칙(5.1.51 가드와 같은 19개 시나리오).
- 5.1.51 대비 바뀐 점: 5.1.79 `generateSummaryMessage` 옵션에는 `streamKind`가 없어 그 단언을 뺐습니다. 세션이 없는 요약 요청에는 `affinitySessionId`가 없다는 단언을 더했습니다.

### memory receipts
5.1.79에서 이름만 바뀌었습니다(L1→z6, z1→F6, $F→NW). 영수증 줄은 추정에서 빠지고, 영수증 모양 줄이 다른 system 파일에 있으면 계속 셉니다. 30000 토큰 경고 경계도 유지됩니다. 결합 가드: 매니페스트 revision 1의 candidate `<zigmini home>/omo/5.1.79-zgw`, 패치 위치 at(-5), omo.js 원본·패치 해시, replace 블록 1개. 생성 때 확인한 사실: stock omo.js의 sha256이 매니페스트 `originalSha256`과 같습니다. 제거되는 z6 줄과 영수증 소스는 stock omo.js에 각각 정확히 1번 나옵니다.

### Terra
stock provider JSON, session-worker.js, chunk-FRUDQUE5.js의 `openai-codex-responses`에 `chat:gpt-6.1-terra`, `chat:gpt-6.2-sol`, `chat:gpt-6.2-astra`가 있습니다. 세 항목 모두 provider `chatgpt-subscription`, api `openai-codex-responses`, baseUrl `https://chatgpt.com/backend-api`입니다. 두 번들 카탈로그는 provider JSON과 완전히 같습니다(deepEqual). 결합 가드: terra 패치가 없고, 매니페스트가 카탈로그 파일을 묶지 않으며, 리터럴 해시가 맞음. 5.1.51 대상이던 chunk-ZAS4NBVK.js는 5.1.79에 없습니다. 같은 카탈로그 리터럴은 chunk-FRUDQUE5.js에 있습니다(github-copilot.js에는 chatgpt-subscription 항목이 없음).

## 3. Terra 필드 차이 (옛 5.1.51 패치 항목 → 5.1.79 upstream 항목)

| 필드 | 5.1.51 게이트웨이 패치 | 5.1.79 upstream |
|---|---|---|
| contextWindow | 922000 | 500000 |
| cost.tiers | 없음 | `[{inputTokensAbove: 272000, input: 2, output: 7.5, cacheRead: 0.1, cacheWrite: 2.5}]` |
| thinkingLevelMap.off | null | "none" |
| compat.supportsConfigurationUpdate | true | 없음 |
| 기본 cost(input 1, output 5, cacheRead 0.05, cacheWrite 1.25), maxTokens 128000, id/name/api/provider/baseUrl | 같음 | 같음 |

## 4. 시험 수와 뮤테이션 비율

- 새 단위 시험: 36개(failover 28, memory receipts 3, terra 5).
- 새 뮤테이션 감시 시험: 22개(failover 17, memory receipts 5).
- 전체 새 시험 58개 중 뮤테이션 감시 22개 = 37.9% (기준 20% 이상).

## 5. VERIFY 결과

- `env -i … bun test test/unit/engine-5179-*.test.ts`: 36 pass, 0 fail, 종료 코드 0.
- `env -i … bun run heavy mutation -- bun run test:mutation engine-5179`: 종료 코드 0, `MUTATION_RUN files=2 passed=2 failed=0 timedOut=0 notRun=0`.
  - failover: `MUTATION_SEED seed=1788351409 sample=17 candidates=36`, 대조 79 ms(한도 10000), `MUTATION_RESULT killed=17/17`, 생존 0.
    변이 연산자: one-m-phrase-dropped, summary-request-id-reused, summary-affinity-dropped, equality-flip(subscription), standard-window-ignored, sonnet-minor-ignored, sonnet-order-reversed, subscription-order-dropped, equality-flip(candidate provider), logical-flip(block skip), first-block-overwritten, blocked-cause-dropped, first-cause-dropped, tried-ignored, tried-not-recorded, failover-comparison-flip, first-overwritten.
  - memory receipts: `MUTATION_SEED seed=996670195 sample=5 candidates=11`, 대조 34 ms, `MUTATION_RESULT killed=5/5`, 생존 0. 변이: path-literal, number-shift(`"utf8"),0`), equality-flip(`0===`), number-shift(`r/4`), drop-trim. 동등 변이 제외: `number-shift:void 0`(void 0과 void 1은 둘 다 undefined라 관찰 불가).
  - 같은 시드는 `ZGW_MUTATION_SEED=<seed>`로 다시 만들 수 있습니다.
- `grep -rn "/Users/" test/fixtures/engine-5179-*.json`: 일치 없음(종료 코드 1). 새 TS 파일에도 홈 경로·사용자 이름이 없습니다.

## 6. 패치를 뺀 stock 5.1.79 실패 증명 (임시 변형, 보관 안 함)

모든 변형은 `$TMPDIR/zgw-5179-stock-*`에 복사본을 만들어 그 안에서만 바꿨습니다. BEHAVIOR_GUARDS를 실행한 뒤 폴더 12개를 모두 `/usr/bin/trash`로 옮겼습니다(남은 폴더 0개).

1. provider-failover 패치를 동작 없는 패치(auth-reprobe.js 맨 앞에 주석 한 줄 추가)로 바꿨습니다. 27개 중 5개가 실패했습니다.
   - credit-free 1M main model: refusal kind 단언에서 실패
   - one-m refusal classification
   - legacy one-m retry
   - summary fresh request id/affinity
   - summary rate limit with a session

   통과한 22개는 다른 패치의 가드이거나, stock과 같아야 하는 회귀 가드, upstream 가드입니다.
2. compaction-long-context: 이 패치를 빼면 뒤 패치의 agent-session.js 문맥이 맞지 않아 재생이 실패합니다(`patch_context_mismatch`). 그래서 가드 사본에서 agent-session.js와 speculative.js만 long-context 직전 단계(앞 6개 패치 적용본)로 바꿨습니다. 27개 중 14개가 실패했습니다. 통과한 13개는 provider-failover와 upstream 가드, 그리고 stock 동작을 유지해야 하는 가드(명시 모델, Anthropic API, 다른 공급자)입니다.
3. memory receipts 패치의 `+` 줄을 원래 줄로 바꿔 동작을 없앴습니다. 행위 가드 2개가 모두 실패했습니다.
4. Terra(패치 없음, upstream 동작): 픽스처 카탈로그를 stock 5.1.51 카탈로그로 바꿨습니다. 경로 가드 3개가 모두 `terra_catalog_entry_missing:…:chat:gpt-6.1-terra`로 실패했습니다. 미러 가드는 5.1.51 번들끼리도 같아서 통과했습니다.
5. failover.js upstream 가드: 픽스처의 failover.js를 stock 5.1.51 failover.js로 바꿨습니다. "all accounts blocked keeps the provider failure as original and the pool as poolState"가 실패했습니다(5.1.51은 `ClassifiedSdkError`가 아닌 `AllAccountsBlockedError`를 던짐). "rethrows any other selection error unchanged"는 5.1.51에서도 같은 동작이라 통과했습니다.

## 7. 판단과 가정

- omo.js는 failover 픽스처에서 뺐습니다. 1.5 MB 한 줄이고 memory-receipts 가드가 해시를 묶습니다. 5.1.51의 terra·receipts·thinking-scope 분리와 달리 sdk.js, settings-manager.js와 compaction-original의 새 파일들은 이 픽스처가 모두 담고 해시를 묶습니다.
- 뮤테이션 감시는 영역마다 시험 하나로 나눴습니다(5.1.51은 파일 하나에 시험 하나). 한 실행에서 시드 하나를 쓰고, 영역 i는 seed+i를 씁니다(5.1.51과 같음).
- 작업 중 같은 트리의 다른 파일(test/fixtures/engine/compaction-original/*, engine-compaction-original-* 가드 등)이 수정 상태로 보였습니다. 제가 만든 변경이 아니라서 건드리지 않았습니다.
