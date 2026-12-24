import { afterEach, beforeEach, expect, test } from "bun:test";
import { EventEmitter, once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub } from "../../src/hub.ts";
import { OmoClient } from "../../src/omo/client.ts";
import { Store } from "../../src/store.ts";
import { type Harness, startHarness, within } from "./harness.ts";

const provider = "chatgpt-subscription";
const names = ["default", "login-2", "login-3"];
const credential = {
	type: "oauth", pinned: "default",
	accounts: names.map((name) => ({
		name, access: `fixture-access-${name}`, refresh: `fixture-refresh-${name}`,
		expires: 4102444800000, source: "login",
	})),
};
type Account = { readonly name: string; readonly pinned: boolean };
let h: Harness | undefined;
let first = "";
let second = "";

beforeEach(async () => {
	h = await startHarness({ agentDirMode: "default" });
	const path = join(h.agentDir, "auth.json");
	writeFileSync(path, JSON.stringify({ fake: { type: "api_key", key: "canonical-key" }, [provider]: credential }));
	// The first services instance populates the process-wide read cache.
	// The second must not receive an empty private snapshot on the cache hit.
	first = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "first.jsonl"), cwd: h.workDir, kind: "interactive",
	})).sessionId;
	second = (await h.omo.command<{ sessionId: string }>("open_session", {
		sessionPath: join(h.sessionDir, "second.jsonl"), cwd: h.workDir, kind: "interactive",
	})).sessionId;
}, 180_000);

afterEach(async () => {
	await h?.stop();
	h = undefined;
}, 180_000);

function fixture(): Harness {
	if (!h) throw new Error("account_fixture_not_started");
	return h;
}

async function accounts(sessionId: string): Promise<readonly Account[]> {
	return (await fixture().omo.command<{ accounts: Account[] }>("get_provider_accounts", { sessionId, provider })).accounts;
}

async function slash(message: string) {
	const h = fixture();
	const mark = h.events.length;
	const notice = h.waitForEvent("account command notice", (event) =>
		h.events.indexOf(event) >= mark && event.sessionId === second &&
		event.type === "extension_ui_request" && event.method === "notify");
	const receipt = await h.omo.command<{ disposition: string }>("prompt", { sessionId: second, message });
	expect(receipt.disposition).toBe("handled");
	return notice;
}

test("native RPC and slash listing see shared accounts on a cache hit", async () => {
	expect((await accounts(second)).map((account) => account.name)).toEqual(names);
	const notice = await slash("/gpt-account");
	expect(notice.notifyType).toBe("info");
	if (typeof notice.message !== "string") throw new Error("account_notice_missing");
	const listed = [...notice.message.matchAll(/^\s+([\w-]+) \|/gm)].map((match) => match[1]);
	expect(listed).toEqual(names);
});

test("slash pin updates shared selection without changing credentials or session configuration", async () => {
	const h = fixture();
	const path = join(h.agentDir, "auth.json");
	const settings = readFileSync(join(h.agentDir, "settings.json"), "utf8");
	type State = {
		readonly lifecycle: { readonly since: string; readonly humanInputRevision: number; readonly observedAt: string; readonly [key: string]: unknown };
		readonly quiescence: Readonly<Record<string, unknown>>;
		readonly entries?: readonly { readonly id: string }[];
		readonly [key: string]: unknown;
	};
	const state = await h.omo.command<State>("get_state", { sessionId: second });
	const entries = await h.omo.command<{ readonly entries: readonly { readonly id: string }[] }>("get_entries", { sessionId: second });
	const legacy = readFileSync(join(h.legacyAgentDir, "auth.json"), "utf8");
	expect((await slash("/gpt-account pin login-2")).notifyType).toBe("info");
	expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({
		fake: { type: "api_key", key: "canonical-key" }, [provider]: { ...credential, pinned: "login-2" },
	});
	for (const sessionId of [first, second]) {
		expect((await accounts(sessionId)).filter((account) => account.pinned).map((account) => account.name)).toEqual(["login-2"]);
	}
	expect(readFileSync(join(h.agentDir, "settings.json"), "utf8")).toBe(settings);
	expect(readFileSync(join(h.legacyAgentDir, "auth.json"), "utf8")).toBe(legacy);
	const after = await h.omo.command<State>("get_state", { sessionId: second });
	const { lifecycle: beforeLifecycle, quiescence: beforeQuiescence, entries: beforeUnwritten = [], ...beforeConfiguration } = state;
	const { lifecycle: afterLifecycle, quiescence: afterQuiescence, entries: afterUnwritten = [], ...afterConfiguration } = after;
	expect(afterConfiguration).toEqual(beforeConfiguration);
	// Engine 5.1.188 adds the records it has not written to the session file yet, and that write may come between the two reads.
	// They are no configuration, but none of them may be missing from the conversation, which has to stay the same (last line).
	const recorded = entries.entries.map((entry) => entry.id);
	expect([...beforeUnwritten, ...afterUnwritten].map((entry) => entry.id).filter((id) => !recorded.includes(id))).toEqual([]);
	// Engine 5.1.188 tells the lifecycle's count of human input here, too.
	expect(afterQuiescence).toEqual({ ...beforeQuiescence, humanInputRevision: afterLifecycle.humanInputRevision });
	// observedAt is the engine's delivery time of each snapshot (senpi 2026.10.27-2, lifecycle-delivery.js), not session state.
	const { since: beforeSince, humanInputRevision: beforeRevision, observedAt: beforeObserved, ...beforeLifecycleState } = beforeLifecycle;
	const { since: afterSince, humanInputRevision: afterRevision, observedAt: afterObserved, ...afterLifecycleState } = afterLifecycle;
	expect(afterLifecycleState).toEqual(beforeLifecycleState);
	expect(afterRevision).toBe(beforeRevision + 1);
	expect(typeof beforeSince).toBe("string");
	expect(typeof afterSince).toBe("string");
	expect(typeof beforeObserved).toBe("string");
	expect(typeof afterObserved).toBe("string");
	expect(await h.omo.command<typeof entries>("get_entries", { sessionId: second })).toEqual(entries);
});

test("nonexistent account rejection preserves the shared credential file", async () => {
	const h = fixture();
	const before = readFileSync(join(h.agentDir, "auth.json"), "utf8");
	expect((await slash("/gpt-account pin login-4")).notifyType).toBe("error");
	await expect(h.omo.command("account_pin", { sessionId: second, provider, name: "login-4" }))
		.rejects.toThrow("Provider account not found: login-4");
	expect(readFileSync(join(h.agentDir, "auth.json"), "utf8")).toBe(before);
});

test("account commands refresh external shared-auth changes in retained sessions", async () => {
	const h = fixture();
	await accounts(second);
	const path = join(h.agentDir, "auth.json");
	// A separate CLI changes only the global pin. This is a synthetic fixture,
	// never the user's auth file; no account identity or credential is changed.
	const externallySelected = JSON.stringify({
		fake: { type: "api_key", key: "canonical-key" }, [provider]: { ...credential, pinned: "login-3" },
	}, null, 2);
	writeFileSync(path, externallySelected);
	expect((await accounts(second)).filter((account) => account.pinned).map((account) => account.name)).toEqual(["login-3"]);
	expect(readFileSync(path, "utf8")).toBe(externallySelected);
	expect((await slash("/gpt-account pin default")).notifyType).toBe("info");
	expect((await accounts(first)).filter((account) => account.pinned).map((account) => account.name)).toEqual(["default"]);
});

test("gateway Hub dispatches account switching to native without invoking the model", async () => {
	const h = fixture();
	const store = new Store(join(h.home, "account-gateway-test"));
	const received = new EventEmitter();
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const lifecycle: string[] = [];
	const hub = new Hub(store, new DialogGate(60_000), { name: "unused", transcribe: async () => "" },
		{ cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "read-only", sttLanguage: "ko" },
		(event) => {
			if (event.type === "notice") received.emit("notice", event.data);
		});
	store.setThread("main", join(h.sessionDir, "second.jsonl"));
	const client = new OmoClient(h.url, h.token, {
		onEvent(event) { void hub.onEvent(event); },
		onStatus(status, detail) {
			const statusUpdate = hub.onOmoStatus(status);
			if (status === "ready") ready.resolve();
			else if (status === "disconnected") {
				void statusUpdate.then(() => {
					lifecycle.push("client.status.disconnected");
					disconnected.resolve();
				}, disconnected.reject);
			}
			else if (detail) ready.reject(new Error(detail));
		},
	});
	hub.attachOmo(client);
	try {
		client.start();
		await within(ready.promise, "gateway account client ready", 10_000);
		expect((await hub.commands("main")).some((command) => command.name === "gpt-account")).toBe(true);
		const notice = once(received, "notice", { signal: AbortSignal.timeout(10_000) });
		await hub.sendText("main", "/gpt-account pin login-3", { channel: "web", adapter: "contract" }, "owner");
		expect(await notice).toEqual([expect.objectContaining({ level: "info" })]);
		expect((await accounts(first)).filter((account) => account.pinned).map((account) => account.name)).toEqual(["login-3"]);
		expect(h.fakeModelRequests()).toEqual([]);
		expect(store.eventsAfter("main", 0, -1).some((event) => event.type === "main.input.handled")).toBe(true);
	} finally {
		try {
			client.stop();
			await within(disconnected.promise, "gateway account client disconnected", 10_000);
		} finally {
			lifecycle.push("store.close");
			store.close();
		}
	}
	expect(lifecycle).toEqual(["client.status.disconnected", "store.close"]);
	console.log(`PROVIDER_ACCOUNT_LIFECYCLE ${JSON.stringify(lifecycle)}`);
});
