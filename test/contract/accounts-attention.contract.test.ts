// Web onboarding todo 8: through the real bridge and the pinned engine, a Claude CLI account the engine marks for a new sign-in
// becomes one accounts.attention notice at engine ready; its turn error shows gateway guidance; an account change re-reads the
// status without a second notice; an unrelated provider error adds none. The Hub and the AccountsService share one
// gateway-shaped link, wired as src/main.ts does (accounts frames first).
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { AccountsService } from "../../src/accounts/service.ts";
import type { LoginOwner } from "../../src/accounts/types.ts";
import { DialogGate } from "../../src/approvals.ts";
import { Hub, HUB_TEXT } from "../../src/hub.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { ACCOUNTS_ATTENTION, type AccountsAttentionData, type Envelope } from "../../src/protocol.ts";
import { say } from "../../src/server-text.ts";
import { Store } from "../../src/store.ts";
import { FAKE_AUTH_MODEL, FAKE_KEY, FAKE_KEY_PROVIDER } from "../fixtures/fake-oauth-provider.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const CLAUDE = "anthropic-subscription";
const MAC: LoginOwner = { surface: "mac", deviceId: null };
const WEB = { channel: "web", adapter: "web-1" } as const;
/** A Claude CLI slot as the engine stores it after an expired login (engine core/credential-accounts.js:83, failover.js:268). */
const SEEDED_AUTH = JSON.stringify({
	[CLAUDE]: {
		type: "oauth", access: "claude-sdk-oauth-managed", refresh: "claude-sdk-oauth-managed", expires: 4102444800000,
		accounts: [{ name: "default", store: "claude-cli", dirId: "0123456789abcdef0123456789abcdef", signInRequired: "login_expired" }],
	},
});

let h: Harness;
let store: Store;
let link: OmoClient | undefined;
let hub: Hub;
let svc: AccountsService;
let notice: AccountsAttentionData = { providers: [] };
const events: Envelope[] = [];
const logs: string[] = [];
const waiters: (() => void)[] = [];
let hubReads = 0;
let readsDone = 0;
let accountChanges = 0;
const notices = () => events.filter((event) => event.type === ACCOUNTS_ATTENTION);
const wake = () => { for (const waiter of [...waiters]) waiter(); };
const trace = (line: string) => console.log(`ATTN_TRACE ${Math.round(performance.now())} ${line}`);

function until(label: string, pred: () => boolean): Promise<void> {
	if (pred()) return Promise.resolve();
	return within(new Promise<void>((resolve) => {
		const check = () => {
			if (!pred()) return;
			waiters.splice(waiters.indexOf(check), 1);
			resolve();
		};
		waiters.push(check);
	}), label, 60_000);
}

async function turnErrors(text: string): Promise<Record<string, unknown>[]> {
	const before = events.length;
	await hub.sendText("main", text, WEB, "owner");
	await until(`main turn error for ${text}`, () => events.slice(before).some((event) => event.type === "error"));
	await hub.accountsAttention();
	return events.slice(before).filter((event) => event.type === "error").map((event) => event.data as Record<string, unknown>);
}

beforeAll(async () => {
	h = await startHarness({ fakeAuth: true, agentFiles: { "auth.json": SEEDED_AUTH } });
	store = new Store(join(h.home, "gateway-data"));
	hub = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
		{ cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "read-only", sttLanguage: "en" },
		(event) => {
			events.push(event);
			if (event.type === ACCOUNTS_ATTENTION || event.type === "error") trace(`hub ${event.type} ${JSON.stringify(event.data).slice(0, 200)}`);
			wake();
		});
	const ready = Promise.withResolvers<void>();
	link = new OmoClient(h.url, h.token, {
		onEvent: (e) => {
			if (e.type.startsWith("auth_")) trace(`link ${e.type} provider=${String(e.provider)}`);
			if (e.type === "auth_accounts_changed") accountChanges += 1;
			if (svc.onEvent(e)) return;
			void Promise.resolve(hub.onEvent(e)).catch((error) => logs.push(`native event: ${String(error)}`));
		},
		onStatus: (status, detail) => {
			svc.onStatus(status);
			void hub.onOmoStatus(status, detail);
			if (status === "ready") ready.resolve();
		},
	}, crypto.randomUUID());
	svc = new AccountsService({
		rpc: link, dir: join(h.home, "run", "accounts"),
		settings: { get: (key) => store.getSetting(key), set: (key, value) => store.setSetting(key, value), delete: (key) => store.deleteSetting(key) },
		busy: async () => null,
		log: (line) => { logs.push(line); trace(`svc ${line}`); },
		sanitize: (text) => text,
		schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
	});
	hub.attachOmo(link);
	hub.attachAccounts({ status: async () => {
		const read = ++hubReads;
		trace(`status read ${read} start`);
		wake();
		try {
			return await svc.status();
		} finally {
			readsDone += 1;
			trace(`status read ${read} end`);
			wake();
		}
	} });
	link.start();
	await within(ready.promise, "gateway-shaped link ready", 30_000);
	await link.resumeUi();
}, 180_000);

afterAll(async () => {
	link?.stop();
	await h?.stop();
	store?.close();
}, 180_000);

test("a seeded Claude CLI slot that must sign in again is needs_attention at start and publishes one notice at engine ready", async () => {
	const claude = (await svc.status()).providers.find((provider) => provider.id === CLAUDE);
	expect(claude?.state).toBe("needs_attention");
	notice = { providers: [{ id: CLAUDE, name: claude?.name ?? "", state: "needs_attention" }] };
	expect(await hub.accountsAttention()).toEqual(notice);
	expect(notices().map((event) => [event.conv, event.data])).toEqual([["*", notice]]);
	expect(hub.snapshot().accountsAttention).toEqual(notice);
}, 120_000);

test("the engine's sign-in turn error on the main session shows gateway guidance and keeps one notice", async () => {
	const errors = await turnErrors("attention check");
	expect(errors).toContainEqual({ kind: "sign-in-required", action: "login", message: say(HUB_TEXT.signInAgain) });
	expect(JSON.stringify(errors)).not.toContain("/login");
	expect(notices()).toHaveLength(1);
}, 120_000);

// Observed in run 3: the change event of a key set reaches the link only when the accounts session opens again (here with the
// logout), so the test waits for the delivered events, never for a time.
test("every delivered account change event re-reads the status and leaves the one notice unchanged", async () => {
	const changed = events.length;
	const readsBefore = hubReads;
	const changesBefore = accountChanges;
	await svc.setApiKey(MAC, FAKE_KEY_PROVIDER, FAKE_KEY);
	await hub.setModel(FAKE_KEY_PROVIDER, FAKE_AUTH_MODEL);
	await svc.logout(MAC, FAKE_KEY_PROVIDER);
	await until("the key set and logout change events, each followed by its status read", () =>
		accountChanges - changesBefore >= 2 && hubReads - readsBefore === accountChanges - changesBefore && readsDone === hubReads);
	expect(await hub.accountsAttention()).toEqual(notice);
	expect(notices()).toHaveLength(1);
	expect(JSON.stringify(events.slice(changed))).not.toContain(FAKE_KEY);
}, 120_000);

test("an unrelated provider error keeps its text and publishes no notice", async () => {
	const readsAfterLogout = hubReads;
	const changesBefore = accountChanges;
	const errors = await turnErrors("unrelated check");
	expect(errors.length).toBeGreaterThan(0);
	expect(errors.every((error) => error.kind !== "sign-in-required" && typeof error.message === "string")).toBe(true);
	expect(accountChanges).toBe(changesBefore);
	expect(hubReads).toBe(readsAfterLogout);
	expect(notices()).toHaveLength(1);
	expect(JSON.stringify(events)).not.toContain(FAKE_KEY);
	expect(h.processLog()).not.toContain(FAKE_KEY);
	for (const file of readdirSync(join(h.home, "gateway-data"))) expect(readFileSync(join(h.home, "gateway-data", file), "latin1")).not.toContain(FAKE_KEY);
}, 120_000);
