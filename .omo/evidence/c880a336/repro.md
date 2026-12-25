# 버그 763 재현: "Continue with ChatGPT" 계정의 한도 조회 (작업 c880a336, 2026-12-24)

## 방법

- 엔진의 실제 모듈을 그대로 불러옵니다. 현재 엔진은 `5.1.79-zgw.24`의 `dist`, 새 엔진은 작업 0d5f1d7d의 5.1.188 소스(senpi 2026.12.23-4)입니다.
- `chatgpt.com`과 `api.openai.com`으로 가는 요청은 127.0.0.1의 가짜 서버로 돌리고, 다른 주소는 막습니다. 진짜 계정과 진짜 토큰은 쓰지 않았습니다.
- 가짜 서버가 siwc 토큰에 주는 401 `no_matching_rule`은 공개 보고(senpi #7117)의 답을 따라 만든 것입니다. 진짜 서버가 이 계정에 준 번호는 확인하지 못했습니다.
- 계정 파일과 한도 파일은 임시 폴더에 만들었고, 시험 뒤에 지웠습니다. 헤비슬롯(test)에서 엔진마다 한 번 돌렸고, 두 번 모두 종료 코드 0입니다.

## 결과: 현재 엔진 5.1.79-zgw.24

```text
A1 old login, cache: {"used":[29],"plan":"free"}
A2 new siwc login, requests: ["chatgpt.com/backend-api/wham/usage token=legacy accountHeader=true","chatgpt.com/backend-api/wham/usage token=siwc accountHeader=false"]
A2 new siwc login, cache: {"used":[29],"plan":"free","error":"auth stale - run /login","updatedAtIsTheFailure":true,"nextLookSeconds":750}
A3 the running engine's record: [{"provider":"chatgpt-subscription","account":"default","windows":[{"id":"codex:primary","label":"30d","windowMinutes":43200,"usedPercent":29,"resetsAt":"2027-01-04T11:22:45.000Z"}],"reportedAt":"2026-12-24T01:54:00.000Z","plan":"free","error":"auth stale - run /login"}]
A4 a restarted engine's record: [{"provider":"chatgpt-subscription","account":"default","windows":[],"reportedAt":"2026-12-24T01:57:20.000Z","error":"auth stale - run /login"}]
B HTTP 401: {"error":"auth stale - run /login","nextLookSeconds":750}
B HTTP 403: {"error":"auth stale - run /login","nextLookSeconds":750}
B HTTP 404: {"error":"HTTP 404","nextLookSeconds":300}
B HTTP 429: {"error":"rate limited","nextLookSeconds":150}
B HTTP 500: {"error":"HTTP 500","nextLookSeconds":300}
B expired token: {"requests":0,"error":null,"pending":true}
C hold released early by usage, legacy: ["default"]
C hold released early by usage, siwc: []
D order without the old number: ["default","login-2"]
D order with the old number: ["login-2"]
D after an answered turn without usage headers: {"used":[97],"plan":"free","error":"auth stale - run /login"}
E running engine: limits: 30d 29% used, resets Jan 4, 2027 at 8:22 PM GMT+9 (updated 3 min ago; last check failed: auth stale - run /login)
E restarted engine: limits: last check failed: auth stale - run /login
F gateway /usage, legacy: {"requests":["chatgpt.com/backend-api/wham/usage token=legacy accountHeader=true"],"report":"Account usage\n· default (chatgpt-subscription): 30d remaining 71% (resets 01/04 20:22)"}
F gateway /usage, siwc: {"requests":["chatgpt.com/backend-api/wham/usage token=siwc accountHeader=false"],"report":"Account usage\n· default (chatgpt-subscription): Lookup failed (HTTP 401)"}
```

## 결과: 새 엔진 5.1.188

A3의 기록에 `codexPlanAllowed`가 더 있는 것만 다릅니다. F는 게이트웨이 코드라 현재 엔진과 함께 한 번만 돌렸습니다.

```text
A1 old login, cache: {"used":[29],"plan":"free"}
A2 new siwc login, requests: ["chatgpt.com/backend-api/wham/usage token=legacy accountHeader=true","chatgpt.com/backend-api/wham/usage token=siwc accountHeader=false"]
A2 new siwc login, cache: {"used":[29],"plan":"free","error":"auth stale - run /login","updatedAtIsTheFailure":true,"nextLookSeconds":750}
A3 the running engine's record: [{"provider":"chatgpt-subscription","account":"default","windows":[{"id":"codex:primary","label":"30d","windowMinutes":43200,"usedPercent":29,"resetsAt":"2027-01-04T11:22:45.000Z"}],"codexPlanAllowed":true,"reportedAt":"2026-12-24T01:54:00.000Z","plan":"free","error":"auth stale - run /login"}]
A4 a restarted engine's record: [{"provider":"chatgpt-subscription","account":"default","windows":[],"reportedAt":"2026-12-24T01:57:20.000Z","error":"auth stale - run /login"}]
B HTTP 401: {"error":"auth stale - run /login","nextLookSeconds":750}
B HTTP 403: {"error":"auth stale - run /login","nextLookSeconds":750}
B HTTP 404: {"error":"HTTP 404","nextLookSeconds":300}
B HTTP 429: {"error":"rate limited","nextLookSeconds":150}
B HTTP 500: {"error":"HTTP 500","nextLookSeconds":300}
B expired token: {"requests":0,"error":null,"pending":true}
C hold released early by usage, legacy: ["default"]
C hold released early by usage, siwc: []
D order without the old number: ["default","login-2"]
D order with the old number: ["login-2"]
D after an answered turn without usage headers: {"used":[97],"plan":"free","error":"auth stale - run /login"}
E running engine: limits: 30d 29% used, resets Jan 4, 2027 at 8:22 PM GMT+9 (updated 3 min ago; last check failed: auth stale - run /login)
E restarted engine: limits: last check failed: auth stale - run /login
```

## 읽는 법

| 줄 | 보여 주는 것 |
| --- | --- |
| A2 | 엔진이 siwc 토큰도 `chatgpt.com`의 한도 주소로 보냅니다. 거절되면 옛 29% 옆에 `auth stale`과 새 시각을 적고 750초를 기다립니다. |
| A3, E | 떠 있던 엔진은 옛 29%와 실패 글을 함께 보입니다. |
| A4, E | 다시 시작한 엔진은 실패 글만 보입니다. |
| B | 401과 403만 `auth stale`이 됩니다. 만료된 토큰으로는 묻지 않고 이 글도 쓰지 않습니다. |
| C | 한도가 일찍 풀려도 siwc 계정의 막음은 한도 조회로 풀리지 않습니다. |
| D | 옛 로그인의 97%가 새 siwc 계정에 남아, 여유가 있는 다른 계정만 쓰게 됩니다. |
| F | 게이트웨이의 `/usage`도 같은 주소에 묻고 siwc 계정에서 실패합니다. |

## 스크립트

실행: `bun repro.ts <엔진 core 폴더> <js|ts> <임시 폴더> [게이트웨이 src 폴더]`

```ts
/**
 * Work c880a336: what the engine's usage poll does with a ChatGPT login made by "Continue with ChatGPT" (route siwc).
 * It loads the engine's own modules, points chatgpt.com and api.openai.com at a fake server on 127.0.0.1 and refuses every
 * other address. Tokens, accounts and percentages are made up.
 * Usage: bun repro.ts <engine core dir> <js|ts> <scratch dir> [gateway src dir]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [core, ext, scratch, gatewaySrc] = process.argv.slice(2) as [string, string, string, string | undefined];
const load = (path: string): Promise<any> => import(join(core, `${path}.${ext}`));

const jwt = (claims: object) => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");
const LEGACY = jwt({ "https://api.openai.com/auth": { chatgpt_account_id: "fake-legacy-account" } });
const SIWC = jwt({ aud: "https://api.openai.com/v1", scope: "chatgpt.tokens.use.direct" });
const START = Date.parse("2026-12-24T01:54:00.000Z");

let siwcStatus = 401;
let legacyUsed = 29;
const seen: string[] = [];
const server = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	fetch(request) {
		const [, host, ...rest] = new URL(request.url).pathname.split("/");
		const token = request.headers.get("authorization")?.replace("Bearer ", "");
		const route = token === SIWC ? "siwc" : token === LEGACY ? "legacy" : "other";
		seen.push(`${host}/${rest.join("/")} token=${route} accountHeader=${request.headers.has("chatgpt-account-id")}`);
		if (route !== "legacy") {
			return Response.json({ error: { type: "rejected_by_access_enforcement", code: "no_matching_rule" } }, { status: siwcStatus });
		}
		const window = { used_percent: legacyUsed, limit_window_seconds: 2_592_000, reset_at: Date.parse("2027-01-04T11:22:45Z") / 1000 };
		return Response.json({ plan_type: "free", rate_limit: { allowed: true, limit_reached: legacyUsed >= 100, primary_window: window } });
	},
});
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
	const url = new URL(input instanceof Request ? input.url : String(input));
	if (url.host !== "chatgpt.com" && url.host !== "api.openai.com") throw new Error(`blocked address ${url.host}`);
	return realFetch(`http://127.0.0.1:${server.port}/${url.host}${url.pathname}`, init);
}) as typeof fetch;

const { UsagePoller } = await load("subscription-limits/usage-poller");
const { listPollAccounts } = await load("subscription-limits/usage-accounts");
const { fetchUsageJson } = await load("subscription-limits/usage-endpoints");
const { SubscriptionLimitStore, withLimitCapture } = await load("subscription-limits/limit-store");
const { accountsWithCapacity } = await load("subscription-limits/usage-capacity");
const { preferHeadroom } = await load("credential-pool/selection-order");
const { AuthStorage } = await load("auth-storage");

const out = (label: string, value: unknown) => console.log(`${label}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
const HOUR = 3_600_000;
const login = (route: "legacy" | "siwc", expires = START + 240 * HOUR) =>
	route === "siwc"
		? { type: "oauth", access: SIWC, refresh: "fake", expires, route: "siwc", clientId: "fake-client", subject: "fake-subject", scopes: ["chatgpt.tokens.use.direct"], planUsageEnabled: true }
		: { type: "oauth", access: LEGACY, refresh: "fake", expires };

function rig(name: string) {
	const dir = join(scratch, name);
	mkdirSync(dir, { recursive: true });
	const cachePath = join(dir, "subscription-usage.json");
	const clock = { now: START };
	const signIn = (credential: object) => writeFileSync(join(dir, "auth.json"), JSON.stringify({ "chatgpt-subscription": credential }), { mode: 0o600 });
	const poller = (store: any) =>
		new UsagePoller({
			store,
			cachePath,
			listAccounts: () => listPollAccounts({ store: AuthStorage.create(join(dir, "auth.json")), env: () => undefined, now: () => clock.now, agentDir: dir }),
			fetch: fetchUsageJson,
			now: () => clock.now,
		});
	const cached = () => JSON.parse(readFileSync(cachePath, "utf8")).accounts["chatgpt-subscription/default"];
	return { clock, signIn, poller, cached };
}
const summary = (entry: any) => entry && { used: entry.windows.map((w: any) => w.usedPercent), plan: entry.plan, error: entry.error };

// A. The operator's order: an old login, then a new "Continue with ChatGPT" login in the same slot, one engine process alive.
const a = rig("a");
const live = new SubscriptionLimitStore();
const running = a.poller(live);
a.signIn(login("legacy"));
await running.pollOnce();
out("A1 old login, cache", summary(a.cached()));
a.clock.now += 200_000;
a.signIn(login("siwc"));
await running.pollOnce();
const failed = a.cached();
out("A2 new siwc login, requests", seen);
out("A2 new siwc login, cache", { ...summary(failed), updatedAtIsTheFailure: failed.updatedAt === a.clock.now, nextLookSeconds: (failed.nextAt - failed.updatedAt) / 1000 });
out("A3 the running engine's record", live.snapshot());
const fresh = new SubscriptionLimitStore();
await a.poller(fresh).pollOnce();
out("A4 a restarted engine's record", fresh.snapshot());

// B. Which answers write "auth stale", with a siwc token that is not expired.
for (const status of [401, 403, 404, 429, 500]) {
	siwcStatus = status;
	const b = rig(`b${status}`);
	b.signIn(login("siwc"));
	await b.poller(new SubscriptionLimitStore()).pollOnce();
	out(`B HTTP ${status}`, { error: b.cached().error, nextLookSeconds: (b.cached().nextAt - b.cached().updatedAt) / 1000 });
}
siwcStatus = 401;
const before = seen.length;
const expired = rig("expired");
expired.signIn(login("siwc", START - 1));
await expired.poller(new SubscriptionLimitStore()).pollOnce();
out("B expired token", { requests: seen.length - before, error: expired.cached().error ?? null, pending: expired.cached().pending ?? false });

// C. A usage hold: only a reading newer than the hold lets the engine use the account before the hold ends.
const heldSince = START + 1_000;
for (const route of ["legacy", "siwc"] as const) {
	const c = rig(`c-${route}`);
	c.clock.now = START + 10_000;
	c.signIn(login(route));
	const store = new SubscriptionLimitStore();
	await c.poller(store).pollOnce();
	out(`C hold released early by usage, ${route}`, accountsWithCapacity(store.snapshot(), "chatgpt-subscription", heldSince, c.clock.now));
}

// D. An old login at 97% leaves its number to the new siwc login in the same slot.
legacyUsed = 97;
const d = rig("d");
const dStore = new SubscriptionLimitStore();
const dPoller = d.poller(dStore);
d.signIn(login("legacy"));
await dPoller.pollOnce();
d.clock.now += 200_000;
d.signIn(login("siwc"));
await dPoller.pollOnce();
const order = [{ name: "default" }, { name: "login-2" }];
const pick = (limits: unknown[]) =>
	(preferHeadroom.length === 2
		? preferHeadroom(order, { providerId: "chatgpt-subscription", limits, now: d.clock.now })
		: preferHeadroom(order, "chatgpt-subscription", limits, d.clock.now)
	).map((x: any) => x.name);
out("D order without the old number", pick([]));
out("D order with the old number", pick(dStore.snapshot()));
const inner = withLimitCapture({}, "chatgpt-subscription", "default", dStore);
await inner.onResponse({ status: 200, headers: { "content-type": "text/event-stream" } }, {});
out("D after an answered turn without usage headers", summary(dStore.snapshot()[0]));
legacyUsed = 29;

// E. The engine's own text for the account list.
const summaryModule = await load("subscription-limits/limit-summary");
if (summaryModule.describeAccountLimits) {
	out("E running engine", summaryModule.describeAccountLimits(live.snapshot()[0], a.clock.now));
	out("E restarted engine", summaryModule.describeAccountLimits(fresh.snapshot()[0], a.clock.now));
} else out("E exports", Object.keys(summaryModule));

// F. The gateway's own /usage.
if (gatewaySrc) {
	const { collectUsage, formatUsageReport } = await import(join(gatewaySrc, "usage.ts"));
	for (const route of ["legacy", "siwc"] as const) {
		const at = seen.length;
		const rows = await collectUsage({ "chatgpt-subscription": login(route) }, {}, START);
		out(`F gateway /usage, ${route}`, { requests: seen.slice(at), report: formatUsageReport(rows, "Asia/Seoul") });
	}
}
await server.stop(true);
process.exit(0);
```
