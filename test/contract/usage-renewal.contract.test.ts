// Bugs 799 and 801 on the pinned engine as it is installed: the accounts of one provider whose saved tokens ran out are renewed for a
// usage look, and one whose renewal the provider refuses is named as an account that needs a new sign-in. The tests of the engine's
// source cannot see the second part: only the bundle has several copies of the class the refusal is told by.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ProviderProxy, startProviderProxy } from "../fixtures/provider-proxy.ts";
import type { EngineLook } from "../../src/usage.ts";
import { type Harness, startHarness } from "./harness.ts";

const CHATGPT = "chatgpt-subscription", XAI = "xai", HOUR = 3_600_000;
const access = (provider: string, account: string, issue: string) => provider === XAI ? ["fake", account, issue].join("-")
	: ["x", Buffer.from(JSON.stringify({ jti: issue, "https://api.openai.com/auth": { chatgpt_account_id: account } })).toString("base64url"), "y"].join(".");
const refresh = (provider: string, account: string, issue: string) => ["fake", "refresh", provider, account, issue].join("-");
const expired = (provider: string, name: string) => ({
	name, source: "login", access: access(provider, name, "old"), refresh: refresh(provider, name, "old"), expires: Date.now() - 48 * HOUR,
});
/** The first account of a provider is its flat one, which the engine renews at its start anyway. */
const entry = (provider: string) => {
	const { access, refresh, expires } = expired(provider, "first");
	return { type: "oauth", access, refresh, expires, accounts: ["first", "second", "ended"].map((name) => expired(provider, name)) };
};

let root = "";
let proxy: ProviderProxy | undefined;
let h: Harness | undefined;
const asked: string[] = [];

beforeAll(async () => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-contract-usage-renewal-")));
	proxy = await startProviderProxy(join(root, "proxy"), ["auth.openai.com", "chatgpt.com", "auth.x.ai"], async (request, url) => {
		if (url.pathname === "/oauth/token" || url.pathname === "/oauth2/token") {
			const provider = url.pathname === "/oauth/token" ? CHATGPT : XAI;
			const sent = new URLSearchParams(await request.text()).get("refresh_token");
			const account = ["first", "second"].find((name) => refresh(provider, name, "old") === sent);
			asked.push(`token ${provider} ${account ?? "refused"}`);
			if (account === undefined) return provider === CHATGPT ? Response.json({ error: { code: "refresh_token_reused" } }, { status: 401 }) : Response.json({ error: "invalid_grant" }, { status: 400 });
			return Response.json({ access_token: access(provider, account, "new"), refresh_token: refresh(provider, account, "new"), expires_in: 36_000, token_type: "Bearer" });
		}
		const token = request.headers.get("authorization")?.replace("Bearer ", "");
		const account = ["first", "second"].find((name) => access(CHATGPT, name, "new") === token);
		asked.push(`${url.pathname} ${account ?? "not renewed"}`);
		return Response.json({ plan_type: "plus", rate_limit: { allowed: true, primary_window: { used_percent: 12, limit_window_seconds: 604_800, reset_at: Date.now() / 1000 + 90_000 } } });
	});
	h = await startHarness({
		inheritedEnv: { ...process.env, ...proxy.env },
		agentFiles: { "auth.json": JSON.stringify({ fake: { type: "api_key", key: "canonical-key" }, [CHATGPT]: entry(CHATGPT), [XAI]: entry(XAI) }) },
	});
}, 120_000);

afterAll(async () => {
	await h?.stop();
	await proxy?.close();
	if (root !== "" && root.startsWith(realpathSync(tmpdir()))) rmSync(root, { recursive: true, force: true });
}, 120_000);

test("a usage look renews the accounts whose tokens ran out and names the one whose sign-in has ended", async () => {
	const look = (provider: string) => h!.omo.command<EngineLook>("get_subscription_limits", { look: provider });
	const chatgpt = await look(CHATGPT);
	const used = Object.fromEntries(chatgpt.accounts.filter((limits) => limits.provider === CHATGPT).map((limits) => [limits.account, limits.windows.map((window) => window.usedPercent)]));
	expect([used, chatgpt.signInNeeded]).toEqual([{ first: [12], second: [12], ended: [] }, ["ended"]]);
	expect((await look(XAI)).signInNeeded).toEqual(["ended"]);
	const saved = JSON.parse(readFileSync(join(h!.agentDir, "auth.json"), "utf8")) as Record<string, { accounts: { name: string; refresh: string }[] }>;
	for (const provider of [CHATGPT, XAI])
		expect(saved[provider]!.accounts.map((account) => account.refresh)).toEqual([refresh(provider, "first", "new"), refresh(provider, "second", "new"), refresh(provider, "ended", "old")]);
	expect(asked.filter((line) => line.startsWith("token") && !line.endsWith("refused")).sort())
		.toEqual([`token ${CHATGPT} first`, `token ${CHATGPT} second`, `token ${XAI} first`, `token ${XAI} second`]);
	expect(asked.filter((line) => !line.startsWith("token") && !line.startsWith("/backend-api/wham/usage"))).toEqual([]);
}, 60_000);
