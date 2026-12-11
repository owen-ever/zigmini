// Web onboarding todo 1 probe: drives the engine auth RPC through the real bridge with the fake sign-in providers and prints
// what it observed as `PROBE <step> <json>` lines (no key, code or token value is printed). The accounts session runs on a
// gateway-shaped bridge link (x-zgw-connection-id), the only kind that retains dialogs; the main session on the harness link.
// Run through the heavy slot: bun run heavy test --clean-env -- bun .omo/evidence/web-onboarding-login/task-1-probe.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { nativeMaintenanceBlocker } from "../../../src/maintenance.ts";
import { OmoClient, type OmoEvent } from "../../../src/omo/client.ts";
import { startHarness, type Harness } from "../../../test/contract/harness.ts";
import {
	FAKE_AUTH_MODEL, FAKE_CODE, FAKE_KEY, FAKE_KEY_PROVIDER, FAKE_LOGIN_METHOD_PROMPT, FAKE_OAUTH_PROVIDER, FAKE_REDIRECT_URI,
} from "../../../test/fixtures/fake-oauth-provider.ts";

const out = (step: string, value: unknown) => console.log(`PROBE ${step} ${JSON.stringify(value)}`);
const SECRET = new RegExp(`${FAKE_KEY}|${FAKE_CODE}|zgw-fake-access-|zgw-fake-refresh-`);
const MANUAL = FAKE_LOGIN_METHOD_PROMPT.options[1].label;
const BROWSER = FAKE_LOGIN_METHOD_PROMPT.options[0].label;

async function step<T>(name: string, run: () => Promise<T>): Promise<T | undefined> {
	try { return await run(); } catch (error) { out(`${name}.error`, String(error instanceof Error ? error.message : error).slice(0, 300)); return undefined; }
}
function files(dir: string): string[] {
	if (!existsSync(dir)) return [];
	return readdirSync(dir).flatMap((name) => statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]);
}

const h: Harness = await startHarness({
	fakeAuth: true,
	inheritedEnv: { ...process.env, OPENAI_API_KEY: "zgw-probe-inherited", CLAUDE_CODE_OAUTH_TOKEN_2: "zgw-probe-inherited" },
});
const gwEvents: OmoEvent[] = [];
const waiters: { pred: (e: OmoEvent) => boolean; resolve: (e: OmoEvent) => void }[] = [];
const ready = Promise.withResolvers<void>();
const gw = new OmoClient(h.url, h.token, {
	onEvent: (e) => { gwEvents.push(e); for (const w of [...waiters]) if (w.pred(e)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(e); } },
	onStatus: (s, d) => { if (s === "ready") ready.resolve(); else if (d) ready.reject(new Error(d)); },
}, crypto.randomUUID());
gw.start();
try {
	await ready.promise;
	await gw.resumeUi();
	const waitGw = (label: string, pred: (e: OmoEvent) => boolean, from: number, ms = 20_000) => {
		const hit = gwEvents.slice(from).find(pred);
		if (hit) return Promise.resolve(hit);
		return new Promise<OmoEvent>((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error(`timeout ${label}; saw ${gwEvents.slice(from).map((e) => `${e.type}${e.method ? `/${e.method}` : ""}`).join(",")}`)), ms);
			waiters.push({ pred, resolve: (e) => { clearTimeout(timer); resolve(e); } });
		});
	};
	const accountsDir = join(h.home, "run", "accounts");
	mkdirSync(accountsDir, { recursive: true });
	const acc = (await gw.command<{ sessionId: string }>("open_session", { cwd: accountsDir, sessionPath: join(accountsDir, "session.jsonl") })).sessionId;
	const mainPath = join(h.sessionDir, "main.jsonl");
	const main = (await h.omo.command<{ sessionId: string; state?: Record<string, unknown> }>("open_session", {
		sessionPath: mainPath, cwd: h.workDir, kind: "interactive", context: { zgw_conv: "conv-main" },
	}));
	out("main.open.model", main.state?.model ?? null);
	const listed = await h.omo.command<{ sessions: Record<string, unknown>[] }>("list_sessions", { include_all: true, include_workers: true });
	out("fact1.list_sessions", listed.sessions.map((s) => ({ id: s.sessionId === acc ? "accounts" : s.sessionId === main.sessionId ? "main" : "other", kind: s.kind, role: (s.context as Record<string, unknown> | undefined)?.zgw_role ?? null, conv: (s.context as Record<string, unknown> | undefined)?.zgw_conv ?? null })));

	const providers = async () => (await gw.command<{ providers: Record<string, unknown>[] }>("get_auth_providers", { sessionId: acc })).providers;
	const rows = await providers();
	out("fact2.ids", rows.map((r) => `${r.id}:${r.authType}`));
	out("fact2.fake", rows.filter((r) => String(r.id).startsWith("zgw-fake-")).map((r) => ({ ...r, origin: (r.origin as { kind?: string }).kind })));
	out("fact2.configured", rows.filter((r) => (r.status as { configured?: boolean }).configured === true).map((r) => `${r.id}:${r.authType}`));

	const mainState = async (label: string) => {
		const state = await step(`${label}.state`, () => h.omo.command<Record<string, unknown>>("get_state", { sessionId: main.sessionId }));
		const model = state?.model as { provider?: string; id?: string } | undefined;
		out(`${label}.model`, model ? `${model.provider}/${model.id}` : null);
	};
	const turn = async (label: string) => {
		const from = h.events.length;
		const gateFrom = h.fakeAuthRequests().length;
		const receipt = await step(`${label}.prompt`, () => h.omo.command<{ disposition?: string }>("prompt", { sessionId: main.sessionId, message: `probe ${label}` }));
		if (receipt !== undefined) await step(`${label}.idle`, () => h.waitForEvent(`${label} idle`, (e) => e.type === "agent_idle" && e.sessionId === main.sessionId && h.events.indexOf(e) >= from, 60_000));
		const end = h.events.slice(from).find((e) => e.type === "agent_end" && e.sessionId === main.sessionId);
		const lastError = JSON.stringify(end ?? {}).match(/"errorMessage":"([^"]{0,200})/)?.[1] ?? null;
		out(`${label}.turn`, { disposition: receipt?.disposition ?? null, gate: h.fakeAuthRequests().slice(gateFrom).map((r) => `${r.method} ${r.path} ${r.credential}`), lastError });
	};
	const setModel = (label: string, provider: string) => step(`${label}`, () => h.omo.command("set_model", { sessionId: main.sessionId, provider, modelId: FAKE_AUTH_MODEL }))
		.then((r) => out(label, r === undefined ? "failed" : "ok"));
	const answer = (id: unknown, value: string) => gw.command("extension_ui_response", { uiRequestId: id, sessionId: acc, value });
	const login = async (label: string, plan: { method?: string; paste?: (state: string) => string; name?: string; cancelAt?: "select" | "paste"; slotId?: string; provider?: string }) => {
		const provider = plan.provider ?? FAKE_OAUTH_PROVIDER;
		const from = gwEvents.length;
		await step(`${label}.start`, () => gw.command("login_start", { sessionId: acc, provider, ...(plan.slotId ? { slotId: plan.slotId } : {}) }));
		const dialogs: Record<string, unknown>[] = [];
		const url = await step(`${label}.url`, () => waitGw("url", (e) => e.type === "auth_login_url" && e.provider === provider, from, 8000));
		let state = url ? new URL(String(url.url)).searchParams.get("state") ?? "0" : "0";
		let cancelledId: unknown;
		for (let i = 0; i < 4; i++) {
			const dialog = await step(`${label}.dialog${i}`, () => waitGw("dialog or end", (e) =>
				(e.type === "extension_ui_request" && e.sessionId === acc && !dialogs.some((d) => d.id === e.id) && (e.method === "select" || e.method === "input")) ||
				(e.type === "auth_login_end" && e.provider === provider), from));
			if (dialog === undefined || dialog.type === "auth_login_end") break;
			dialogs.push(dialog);
			out(`${label}.dialog${i}.shape`, { method: dialog.method, title: dialog.title, placeholder: dialog.placeholder ?? null, options: dialog.options ?? null, secret: dialog.secret ?? null, keys: Object.keys(dialog).sort() });
			if (dialog.method === "select") {
				if (plan.cancelAt === "select") { cancelledId = dialog.id; await step(`${label}.cancel`, () => gw.command("login_cancel", { sessionId: acc, provider })); break; }
				await step(`${label}.answer.select`, () => answer(dialog.id, plan.method ?? MANUAL));
			} else if (String(dialog.title).startsWith("Name for this account")) {
				await step(`${label}.answer.name`, () => answer(dialog.id, plan.name ?? ""));
			} else {
				if (plan.cancelAt === "paste") { cancelledId = dialog.id; await step(`${label}.cancel`, () => gw.command("login_cancel", { sessionId: acc, provider })); break; }
				await step(`${label}.answer.paste`, () => answer(dialog.id, plan.paste ? plan.paste(state) : FAKE_CODE));
			}
		}
		const end = await step(`${label}.end`, () => waitGw("end", (e) => e.type === "auth_login_end" && e.provider === provider, from));
		out(`${label}.end`, end === undefined ? null : { success: end.success, error: end.error ?? null, keys: Object.keys(end).sort() });
		out(`${label}.events`, gwEvents.slice(from).filter((e) => e.sessionId === acc || e.provider === provider).map((e) => `${e.type}${e.method ? `/${e.method}` : ""}`));
		if (url) out(`${label}.url`, { url: url.url, onAccounts: url.sessionId === acc });
		if (cancelledId !== undefined) {
			const late = await step(`${label}.late-answer`, () => answer(cancelledId, MANUAL));
			out(`${label}.late-answer`, late === undefined ? "refused" : late);
			const st = await step(`${label}.state`, () => gw.command<{ pendingDialogs?: unknown[] }>("get_state", { sessionId: acc }));
			out(`${label}.pendingDialogs`, st?.pendingDialogs ?? null);
		}
		void state;
		return end;
	};

	await mainState("s0");
	await turn("t1-no-credential");
	out("verify.wrong", await step("verify.wrong", () => gw.command("verify_api_key", { sessionId: acc, provider: FAKE_KEY_PROVIDER, key: "zgw-not-the-key" })));
	out("verify.right", await step("verify.right", () => gw.command("verify_api_key", { sessionId: acc, provider: FAKE_KEY_PROVIDER, key: FAKE_KEY })));
	out("login_api_key", await step("login_api_key", () => gw.command("login_api_key", { sessionId: acc, provider: FAKE_KEY_PROVIDER, key: FAKE_KEY })) ?? "ok-empty");
	await turn("t2-first-key-no-model-change");
	await mainState("s2");
	const avail = await step("avail", () => h.omo.command<{ models: { provider: string; id: string }[] }>("get_available_models", { sessionId: main.sessionId }));
	out("main.available", avail?.models.map((m) => `${m.provider}/${m.id}`) ?? null);
	await setModel("set_model.key", FAKE_KEY_PROVIDER);
	await turn("t3-key-after-set-model");

	await login("login1-manual", { method: MANUAL });
	out("accounts.after-login1", await step("accounts1", () => gw.command("get_provider_accounts", { sessionId: acc, provider: FAKE_OAUTH_PROVIDER })));
	await setModel("set_model.oauth", FAKE_OAUTH_PROVIDER);
	await turn("t4-oauth-new-provider");
	await login("login2-relogin-name", { method: MANUAL, name: "default" });
	await turn("t5-after-relogin");
	await login("login3-slot", { method: MANUAL, slotId: "default", name: "default" });
	await turn("t6-after-slot-relogin");
	await login("login4-browser-redirect", { method: BROWSER, name: "default", paste: (state) => `${FAKE_REDIRECT_URI}?code=${FAKE_CODE}&state=${state}` });
	await turn("t7-after-browser-redirect");
	await login("login5-wrong-code", { method: MANUAL, paste: () => "wrong" });
	out("accounts.after-wrong", await step("accounts5", () => gw.command("get_provider_accounts", { sessionId: acc, provider: FAKE_OAUTH_PROVIDER })));
	await turn("t8-after-wrong-code");
	await login("login6-cancel-select", { cancelAt: "select" });
	await login("login7-cancel-paste", { method: MANUAL, cancelAt: "paste" });
	out("blocker.idle-accounts-open", await step("blocker1", () => nativeMaintenanceBlocker((t, p) => h.omo.command(t, p), new Map([[main.sessionId, mainPath]]), AbortSignal.timeout(20_000))));

	{
		const from = gwEvents.length;
		await step("parallel.fake.start", () => gw.command("login_start", { sessionId: acc, provider: FAKE_OAUTH_PROVIDER }));
		const first = await step("parallel.fake.select", () => waitGw("fake select", (e) => e.type === "extension_ui_request" && e.method === "select", from));
		const mark = gwEvents.length;
		await step("parallel.gpt.start", () => gw.command("login_start", { sessionId: acc, provider: "chatgpt-subscription" }));
		const gpt = await step("parallel.gpt.select", () => waitGw("gpt select", (e) => e.type === "extension_ui_request" && e.method === "select", mark));
		out("parallel.gpt.select", gpt === undefined ? null : { title: gpt.title, options: gpt.options });
		await step("parallel.gpt.cancel", () => gw.command("login_cancel", { sessionId: acc, provider: "chatgpt-subscription" }));
		const gptEnd = await step("parallel.gpt.end", () => waitGw("gpt end", (e) => e.type === "auth_login_end" && e.provider === "chatgpt-subscription", mark));
		out("parallel.gpt.end", gptEnd === undefined ? null : { success: gptEnd.success, error: gptEnd.error ?? null });
		out("parallel.fake.alive", { ended: gwEvents.slice(from).some((e) => e.type === "auth_login_end" && e.provider === FAKE_OAUTH_PROVIDER) });
		if (first !== undefined) await step("parallel.fake.answer", () => answer(first.id, MANUAL));
		const input = await step("parallel.fake.input", () => waitGw("fake input", (e) => e.type === "extension_ui_request" && e.method === "input", from));
		if (input !== undefined) await step("parallel.fake.paste", () => answer(input.id, FAKE_CODE));
		const name = await step("parallel.fake.name", () => waitGw("fake name", (e) => e.type === "extension_ui_request" && e.method === "input" && e.id !== input?.id, from));
		if (name !== undefined) await step("parallel.fake.name.answer", () => answer(name.id, "default"));
		const end = await step("parallel.fake.end", () => waitGw("fake end", (e) => e.type === "auth_login_end" && e.provider === FAKE_OAUTH_PROVIDER, from));
		out("parallel.fake.end", end === undefined ? null : { success: end.success, error: end.error ?? null });
	}
	await turn("t9-after-parallel");

	out("logout.oauth", await step("logout.oauth", () => gw.command("logout", { sessionId: acc, provider: FAKE_OAUTH_PROVIDER })) ?? "ok-empty");
	await turn("t10-oauth-after-removal");
	await setModel("set_model.key2", FAKE_KEY_PROVIDER);
	await turn("t11-key-before-removal");
	out("logout.key", await step("logout.key", () => gw.command("logout", { sessionId: acc, provider: FAKE_KEY_PROVIDER })) ?? "ok-empty");
	await turn("t12-key-after-removal");
	out("fact2.final-configured", (await providers()).filter((r) => (r.status as { configured?: boolean }).configured === true).map((r) => `${r.id}:${r.authType}`));

	await step("close.accounts", () => gw.command("close_session", { sessionId: acc }));
	out("blocker.after-close", await step("blocker2", () => nativeMaintenanceBlocker((t, p) => h.omo.command(t, p), new Map([[main.sessionId, mainPath]]), AbortSignal.timeout(20_000))));

	const sessionFiles = [...files(accountsDir), ...files(h.sessionDir)].filter((f) => !f.endsWith(".sock"));
	out("secrets", {
		processLog: SECRET.test(h.processLog()), harnessEvents: SECRET.test(JSON.stringify(h.events)), gatewayEvents: SECRET.test(JSON.stringify(gwEvents)),
		gateLog: SECRET.test(JSON.stringify(h.fakeAuthRequests())),
		sessionFiles: sessionFiles.filter((f) => SECRET.test(readFileSync(f, "utf8"))).map((f) => f.slice(h.home.length)),
		checkedFiles: sessionFiles.length,
		inherited: h.processLog().includes("zgw-probe-inherited") || JSON.stringify([...h.events, ...gwEvents]).includes("zgw-probe-inherited"),
	});
} finally {
	gw.stop();
	await h.stop();
	out("stopped", true);
}
