import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { PROMPT_CACHE_EVENT, workRuns } from "../../src/cache-warm.ts";
import { loadEngineCacheTtl } from "../../src/engine/index.ts";
import { Hub } from "../../src/hub.ts";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Envelope } from "../../src/protocol.ts";
import { ReplyNotifications } from "../../src/reply-notifications.ts";
import { Store } from "../../src/store.ts";
import { WorkRouter } from "../../src/work.ts";
import { WorkWatcher } from "../../src/work-watch.ts";
import type { CacheSdk } from "../../host/omo-bridge/cache-warm.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { installedVersions, startHarness, type Harness } from "./harness.ts";

// Work 0f5a41be: what one keep-alive of main's prompt cache costs and where it shows, with the real engine, bridge, Hub and work watcher.
// Only the model is scripted. The Hub's clock is moved on by 50 minutes, so nothing waits for time.
setDefaultTimeout(180_000);
const MINUTE = 60_000;

type Request = { readonly messages: readonly { readonly role: string; readonly content?: unknown }[]; readonly tools: unknown };

const errors: unknown[] = [];
const frames: Envelope[] = [];
const notified: string[] = [];
let ahead = 0;
let mainId: string | undefined;
let h: Harness;
let store: Store;
let hub: Hub;
let router: WorkRouter | undefined;
let watcher: WorkWatcher | undefined;
let endpoint: ReturnType<typeof Bun.serve> | undefined;

const model = async (path: string) => {
	const response = await fetch(`${h.fakeModelUrl}/${path}`, { signal: AbortSignal.timeout(60_000) });
	if (!response.ok) throw new Error(`cache_warm_model:${path}:${response.status}`);
	return response.json() as Promise<unknown>;
};
const requests = async () => await model("__requests") as Request[];

beforeAll(async () => {
	const versions = installedVersions();
	console.log(`CACHE_WARM_ENGINE omo=${versions.omo} senpi=${versions.senpi}`);
	endpoint = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		async fetch(req) {
			if (!router) return new Response("fixture starting", { status: 503 });
			if (new URL(req.url).pathname === "/api/profile") return Response.json({ agentName: "Fixture" });
			return router.handleHttp(req, true, h.token);
		},
	});
	h = await startHarness({
		modelFixture: join(import.meta.dir, "../fixtures/cache-warm-model.ts"),
		workUrl: endpoint.url.origin,
		compactionSettings: { enabled: false, speculativeEnabled: false, idleCompactionEnabled: false },
		onEvent(event) {
			// The engine stamps main's answers with the real time. A turn of the work, which can be told late, moves no clock.
			if (event.type === "agent_start" && event.sessionId === mainId) ahead = 0;
			if (!router?.onEvent(event)) void hub?.onEvent(event).catch((error) => errors.push(error));
		},
	});
	store = new Store(join(h.home, "cache-warm-db"));
	const replies = new ReplyNotifications<object>(store, (_connection, { text }) => { notified.push(text); });
	replies.setMode("all-replies");
	replies.connectDevice({}, "fixture-phone");
	hub = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, {
		cwd: h.workDir, sessionDir: h.sessionDir, permissionPreset: "full-access", sttLanguage: "ko", replies, now: () => Date.now() + ahead,
		// The fake model speaks a protocol for which the engine only guesses a lifetime, so the test gives one.
		cacheWarm: { lifetimeMs: 60 * MINUTE, running: (convId) => store.openWorks(convId).some((work) => workRuns(watch.verdict(work))) },
	}, (frame) => { frames.push(frame); });
	const watch = new WorkWatcher(store, {
		requestStatus: (workId, requestKey, instructions) => { router?.requestStatus(workId, requestKey, instructions); },
		alerted: (work) => { void hub.notifyWorkUpdates(work.ownerConv); },
		changed: () => hub.refreshCacheWarm(),
	});
	watcher = watch;
	router = new WorkRouter(store, h.omo, {
		sessionDir: h.sessionDir, permissionPreset: "full-access",
		onPublished: (event) => hub.publishStored(event),
		onError: (error) => errors.push(error),
		onUpdate(work) {
			watch.schedule();
			hub.publishActivity(work.ownerConv);
			void hub.notifyWorkUpdates(work.ownerConv);
		},
		...watch.routerHooks(),
	});
	hub.attachOmo(h.omo);
	watch.beginObserving();
	await hub.onOmoStatus("ready");
	await router.onStatus("ready");
	watch.resume();
	await model(`__setup?cwd=${encodeURIComponent(h.workDir)}`);
}, 180_000);

afterAll(async () => {
	if (h) await model("__release").catch(() => undefined);
	watcher?.stop();
	router?.stop();
	try {
		await endpoint?.stop(true);
		await h?.stop();
	} finally {
		store?.close();
	}
	console.log("CACHE_WARM_CLEANUP complete");
}, 120_000);

const mainSession = async () => {
	const { sessions } = await h.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
	const found = sessions.find((session) => session.sessionPath === store.getConversation("main")?.threadId);
	if (!found) throw new Error("main session was not opened");
	return found.sessionId;
};

/** Runs `start` and resolves when the turn of main that it causes has settled and the lifetime of its cache was told, which can come later. */
async function turn(label: string, start: () => unknown): Promise<string> {
	const from = h.events.length;
	await start();
	const sessionId = mainId = await mainSession();
	const since = (event: OmoEvent) => event.sessionId === sessionId && h.events.indexOf(event) >= from;
	await h.waitForEvent(`end of ${label}`, (event) => event.type === "agent_settled" && since(event), 60_000);
	await h.waitForEvent(`cache of ${label}`, (event) => event.type === "extension_event" && event.name === PROMPT_CACHE_EVENT && since(event), 60_000);
	return sessionId;
}
const ask = (text: string) => turn(text, () => hub.sendText("main", text, { channel: "web", adapter: "cache-warm" }, "owner"));
const keepAlive = () => turn("the keep-alive", () => {
	ahead = 50 * MINUTE;
	hub.refreshCacheWarm();
});
const size = (value: unknown) => JSON.stringify(value).length;
const conversation = (request: Request | undefined) => request!.messages.filter(({ role }) => role !== "system" && role !== "developer");

test("the engine keeps its cache lifetimes in the file the gateway reads", async () => {
	const saved = process.env.ZGW_OMO_BIN;
	process.env.ZGW_OMO_BIN = omoUnderTest();
	try {
		const engine = await loadEngineCacheTtl<CacheSdk>();
		expect(engine.resolvePromptCacheTtlSeconds({ api: "claude-sdk-oauth", provider: "anthropic-subscription", id: "claude-opus-5-6" })).toBe(3600);
		expect(engine.supportsAnthropicCacheWarming).toBeFunction();
	} finally {
		if (saved === undefined) delete process.env.ZGW_OMO_BIN; else process.env.ZGW_OMO_BIN = saved;
	}
});

test("a keep-alive costs one model call that reads the same prefix, shows nowhere, and the next message reads that prefix too", async () => {
	await ask("HAND OVER");
	await model("__working");
	await h.waitForEvent("start of the work", (event) => event.type === "agent_start" && event.sessionId !== mainId, 60_000);
	expect(frames.filter((frame) => frame.type === "activity.updated").at(-1)?.data).toMatchObject({ main: false, works: 1 });
	const before = await requests();
	const shown = frames.length;
	const activity = store.lastActivity("main");

	await keepAlive();
	const after = await requests();
	const warm = after.at(-1)!;
	console.log(`CACHE_WARM calls=${after.length - before.length} request_chars=${size(warm)} previous_chars=${size(before.at(-1))} added_chars=${size(warm.messages) - size(before.at(-1)!.messages)}`);
	expect(after.length - before.length).toBe(1);
	expect(warm.tools).toEqual(before.at(-1)!.tools);
	expect(warm.messages[0]).toEqual(before.at(-1)!.messages[0]);
	expect(conversation(warm).slice(0, conversation(before.at(-1)).length)).toEqual(conversation(before.at(-1)));
	expect(frames.slice(shown).filter((frame) => frame.conv === "main").map((frame) => frame.type)).toEqual([]);
	expect(store.lastActivity("main")).toBe(activity);

	const sessionId = await ask("AND NOW");
	const next = (await requests()).at(-1)!;
	expect(conversation(next).slice(0, conversation(warm).length)).toEqual(conversation(warm));
	const { entries } = await h.omo.command<{ entries: unknown[] }>("get_entries", { sessionId });
	expect(JSON.stringify(entries)).toContain("HIDDEN-ANSWER");
	expect(JSON.stringify(frames)).not.toContain("HIDDEN-ANSWER");
	expect(notified).toEqual([`Answer ${before.length}`, `Answer ${after.length + 1}`]);
	expect(errors).toEqual([]);
});

test("a model that calls a tool in the keep-alive does not run it and costs no second call", async () => {
	await model("__setup?disobey=yes");
	const before = (await requests()).length;
	const shown = frames.length;
	const sessionId = await keepAlive();
	expect((await requests()).length - before).toBe(1);
	expect(frames.slice(shown).filter((frame) => frame.conv === "main").map((frame) => frame.type)).toEqual([]);
	const { entries } = await h.omo.command<{ entries: { message?: { role?: string; toolName?: string; isError?: boolean } }[] }>("get_entries", { sessionId });
	expect(entries.filter(({ message }) => message?.role === "toolResult").at(-1)?.message).toMatchObject({ toolName: "zgw_work_list", isError: true });
	expect(errors).toEqual([]);
});
