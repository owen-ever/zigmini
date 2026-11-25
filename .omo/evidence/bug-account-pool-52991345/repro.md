# 작업 52991345 격리 재현 (2026-11-22 KST)

- 대상: 운영 엔진 `~/.zigmini/omo/5.1.51-zgw.8`과 dev 엔진 5.1.79 빌드(`~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-e2port-engine/5.1.79-6ba5b04bd562aab0/omo/5.1.79`)의 senpi `dist/core`.
- 입력: 가짜 계정 2개(이름 account-1, account-2), 세션 기록의 시각(18:50:34.873Z, 계정 1 막힘 14:01:45.301Z~11-23T14:01:45.301Z, 계정 2 막힘 ~21:40:00Z), 가짜 오류 메시지. 네트워크·실제 계정 저장소·게이트웨이·운영 DB를 쓰지 않음.
- 실행: `env -i HOME=<임시 홈> PATH=… LANG=en_US.UTF-8 perl -e 'alarm shift; exec @ARGV' 60 bun repro.mjs <엔진 dist/core>` (스크립트: 아래 '재현 스크립트' 절. 실행 때는 임시 폴더에 `repro.mjs`로 저장해 썼음).
- 판정: A1 계정 1만 막히면 계정 2를 고름. A2 둘 다 막히면 AllAccountsBlockedError, 재시도 시각 = 계정 2의 21:40Z. A3 인증 막힘은 15분. B 목표 active면 재시도 예약, blocked면 예약 없음.

## prod 5.1.51-zgw.8 (종료 코드 0)

```json
{
 "A1_selected": "account-2",
 "A2_error": true,
 "A2_soonest": "2026-11-21T21:40:00.000Z",
 "A2_guidance_first_line": "All Claude accounts for anthropic-subscription are currently blocked (rate limit or auth errors).",
 "A3_auth_reprobe_min": 15,
 "B_retryAt_parsed": "2026-11-21T21:40:00.000Z",
 "B_delay_ms_if_active": 10045000,
 "B_goal_active": {
  "returned": "goal active (retry scheduled)"
 },
 "B_goal_blocked": {
  "returned": "undefined (no retry scheduled)"
 }
}
```

## dev 5.1.79 (종료 코드 0)

```json
{
 "A1_selected": "account-2",
 "A2_error": true,
 "A2_soonest": "2026-11-21T21:40:00.000Z",
 "A2_guidance_first_line": "All Claude accounts for anthropic-subscription are currently blocked (rate limit or auth errors).",
 "A3_auth_reprobe_min": 15,
 "B_retryAt_parsed": "2026-11-21T21:40:00.000Z",
 "B_delay_ms_if_active": 10045000,
 "B_goal_active": {
  "returned": "goal active (retry scheduled)"
 },
 "B_goal_blocked": {
  "returned": "undefined (no retry scheduled)"
 }
}
```

## 재현 스크립트

```js
// Isolated repro for work 52991345: fake accounts and fake messages only.
// No network, no real credential store, no gateway. Engine dist dir is argv[2].
const core = process.argv[2];
const { selectAccount, AllAccountsBlockedError } = await import(`${core}/extensions/builtin/anthropic-subscription/affinity.js`);
const { allAccountsBlockedGuidance } = await import(`${core}/extensions/builtin/anthropic-subscription/guidance.js`);
const { providerRetryAt, providerRetryDelayMs } = await import(`${core}/extensions/builtin/goal/provider-retry.js`);
const { MonitorAwareGoalContinuation } = await import(`${core}/extensions/builtin/goal/monitor-continuation.js`);

const out = {};
// Incident instants (UTC) taken from the session record and auth.json snapshot.
const now = Date.parse("2026-11-21T18:50:34.873Z");
const acc1 = { name: "account-1", blockReason: "rate_limit", blockedAt: Date.parse("2026-11-21T14:01:45.301Z"), blockedUntil: Date.parse("2026-11-23T14:01:45.301Z") };
const acc2Free = { name: "account-2" };
const acc2Spent = { name: "account-2", blockReason: "rate_limit", blockedAt: now, blockedUntil: Date.parse("2026-11-21T21:40:00.000Z") };

// A1: account 1 spent, account 2 free -> account 2 is selected (rotation works).
out.A1_selected = selectAccount([acc1, acc2Free], { now, sessionId: "s1" }).name;
// A2: both spent -> AllAccountsBlockedError, soonest = account 2's reset, not account 1's.
try {
  selectAccount([acc1, acc2Spent], { now, sessionId: "s1" });
  out.A2 = "no error";
} catch (error) {
  out.A2_error = error instanceof AllAccountsBlockedError;
  out.A2_soonest = new Date(error.soonestUnblockAt).toISOString();
  out.A2_guidance_first_line = allAccountsBlockedGuidance(error.soonestUnblockAt, error.blockReason).split("\n")[0];
}
// A3: account 2 has an auth block instead -> its unblock would be <= 15 min, so 21:40Z cannot be an auth block.
out.A3_auth_reprobe_min = (await import(`${core}/credential-pool/auth-reprobe.js`)).AUTH_BLOCK_REPROBE_MS / 60000;

// B: the provider-retry wake is armed only for an active goal.
const message = {
  role: "assistant", stopReason: "error", content: [],
  usage: { contextUsage: null, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  errorMessage: allAccountsBlockedGuidance(Date.parse("2026-11-21T21:40:00.000Z")),
};
const realNow = Date.now();
out.B_retryAt_parsed = new Date(providerRetryAt([message], Date.parse("2026-11-21T18:52:36Z"))).toISOString();
out.B_delay_ms_if_active = providerRetryDelayMs(1, Date.parse("2026-11-21T21:40:00.000Z"), Date.parse("2026-11-21T18:52:36Z"));
async function settle(status) {
  const events = [];
  const pi = { events: { emit: (name) => events.push(name), on: () => () => {} }, on() {}, appendEntry() {}, sendMessage() {} };
  // Any other session-manager reader returns nothing: a fresh in-memory session.
  const sessionManager = new Proxy({ getBranch: () => [], getEntries: () => [] }, { get: (t, k) => (k in t ? t[k] : () => "fake-session") });
  const ctx = { isIdle: () => true, hasPendingMessages: () => false, sessionManager, ui: { notify() {} } };
  const c = new MonitorAwareGoalContinuation(pi);
  const goal = { id: "g1", status, objective: "x" };
  await c.afterProviderFailure({ ctx, goal, messages: [message], event: {}, willRetry: false });
  let result, error;
  try { result = await c.afterAgentSettled(); } catch (e) { error = String(e?.stack ?? e).split("\n").slice(0, 4).join(" | ").slice(0, 400); }
  try { c.syncGoal({ id: "g1", status: "paused" }); } catch {}
  return { returned: result === undefined ? "undefined (no retry scheduled)" : `goal ${result.status} (retry scheduled)`, error };
}
out.B_goal_active = await settle("active");
out.B_goal_blocked = await settle("blocked");
console.log(JSON.stringify(out, null, 1));
void realNow;
```
