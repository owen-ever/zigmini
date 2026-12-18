import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub, type Broadcast } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { sessionFileThinkingLevel, THINKING_SCOPE_ENV } from "../../src/thinking-scope.ts";
import { bounded, buildEngineClone, object } from "../fixtures/agent-tool-engine.ts";
import { A, B, markers, modelEndpoint, nativeRpc, provider } from "../fixtures/empty-session-native.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

let root: string | undefined;
let engine: string;
beforeAll(() => {
	// The bridge starts the engine with this. Without it the engine's shared per-model level memory reopens bug 631's file at
	// the level set before close, and hides the reset to the configured default.
	Object.assign(process.env, THINKING_SCOPE_ENV);
	console.log("412: cloning pinned contract engine");
	root = realpathSync(mkdtempSync(join(tmpdir(), "contract-412-")));
	engine = buildEngineClone(root);
}, 45_000);
afterAll(() => {
	if (!root) return;
	removeOwnedTemp(root);
	console.log("412: cleanup fixtureRootRemoved=true");
});

/** A gateway Hub on the pinned native registry; main is opened once and its file exists when `body` runs. */
async function withMain(options: { readonly createOn: string; readonly defaultThinkingLevel?: string }, body: (main: {
	readonly store: Store; readonly hub: Hub; readonly native: Awaited<ReturnType<typeof nativeRpc>>;
	readonly posts: readonly string[]; readonly efforts: readonly (string | null)[];
	readonly path: string; readonly first: { sessionId: string; sessionPath: string; durableSessionId: string };
	select(id: string): void; send(text: string): Promise<unknown>;
}) => Promise<void>) {
	const temp = mkdtempSync(join(dirname(engine), "session-"));
	const { server, posts, efforts } = modelEndpoint();
	let store: Store | undefined;
	let native: Awaited<ReturnType<typeof nativeRpc>> | undefined;
	try {
		const gateway = join(temp, "gateway");
		mkdirSync(gateway);
		const opened = new Store(gateway);
		store = opened;
		const select = (id: string) => opened.setSetting("omo.model", JSON.stringify({ provider, modelId: id }));
		select(options.createOn);
		let final: unknown;
		let turnEnd = Promise.withResolvers<unknown>();
		const broadcast: Broadcast = event => {
			if (event.conv !== "main") return;
			if (event.type === "message.final") final = object(event.data).text;
			if (event.type === "turn.completed") turnEnd.resolve(object(event.data).status);
		};
		const hub = new Hub(opened, new DialogGate(10_000), { name: "synthetic", transcribe: async () => "" }, {
			cwd: join(temp, "work"), sessionDir: join(temp, "sessions"), permissionPreset: "read-only", sttLanguage: "en",
		}, broadcast);
		const port = server.port;
		if (port === undefined) throw new Error("fixture_listener_port_required");
		const rpc = await nativeRpc({ temp, engine, defaultThinkingLevel: options.defaultThinkingLevel }, port, event => hub.onEvent(event));
		native = rpc;
		hub.attachOmo(rpc.rpc);
		await hub.onOmoStatus("ready");
		async function send(text: string) {
			final = undefined;
			turnEnd = Promise.withResolvers<unknown>();
			await bounded(hub.sendText("main", text, { channel: "web", adapter: "contract-412" }, "owner"), "Hub admission", 10_000);
			expect(await bounded(turnEnd.promise, "Hub completed turn", 15_000)).toBe("completed");
			return final;
		}
		expect((await hub.models("main")).current?.id).toBe(options.createOn);
		const [first] = rpc.list();
		if (!first) throw new Error("fixture_main_did_not_open");
		const path = opened.getConversation("main")?.threadId;
		if (!path || !existsSync(path)) throw new Error("fixture_durable_session_file_missing");
		expect(first.sessionPath).toBe(path);
		expect(typeof first.durableSessionId).toBe("string");
		const state = await rpc.rpc.command("get_state", { sessionId: first.sessionId });
		expect(object(state).messageCount).toBe(0);
		expect(posts).toEqual([]);
		await body({ store: opened, hub, native: rpc, posts, efforts, path, first, select, send });
	} finally {
		try { await native?.dispose(); }
		finally { store?.close(); await server.stop(true); }
	}
}

for (const scenario of [
	{ name: "empty with a different engine default", createOn: B, reopenWith: B, hasHistory: false, switches: 1 },
	{ name: "empty with the same model", createOn: A, reopenWith: A, hasHistory: false, switches: 0 },
	{ name: "nonempty with a different saved global model", createOn: B, reopenWith: A, hasHistory: true, switches: 0 },
] as const) {
	test(`bug 412: first cold-reopen turn preserves its model (${scenario.name})`, async () => {
		await withMain({ createOn: scenario.createOn }, async ({ native, posts, first, path, select, send }) => {
			if (scenario.hasHistory) {
				expect(await send("Synthetic control seed")).toBe(markers[scenario.createOn]);
				expect(posts).toEqual([scenario.createOn]);
			}
			await native.close(first.sessionId);
			expect(native.list()).toHaveLength(0);
			select(scenario.reopenWith);
			const postCount = posts.length;
			const switchCount = native.switches.length;

			const marker = await send("First synthetic turn after cold reopen");
			const [reopened] = native.list();
			if (!reopened) throw new Error("fixture_main_did_not_reopen");
			expect(reopened.sessionId).not.toBe(first.sessionId);
			expect(reopened.sessionPath).toBe(path);
			expect(reopened.durableSessionId).toBe(first.durableSessionId);
			const actual = posts.slice(postCount);
			const switchDelta = native.switches.length - switchCount;
			console.log(`412: ${scenario.name} ${JSON.stringify({ posts: actual, marker, switchDelta })}`);
			expect({ posts: actual, marker }).toEqual({ posts: [scenario.createOn], marker: markers[scenario.createOn] });
			expect(switchDelta).toBe(scenario.switches);
		});
	}, 40_000);
}

// Bug 631: the engine opens a message-free file as a new session, so it applies its own default level (here "high") and
// records it in the file. The level the session had (here "low", set like /efforts) must come back before the first turn.
for (const scenario of [
	{ name: "a different engine default model", createOn: B, switches: 1 },
	{ name: "the engine default model", createOn: A, switches: 0 },
] as const) {
	test(`bug 631: first cold-reopen turn of an empty main keeps its thinking level (${scenario.name})`, async () => {
		await withMain({ createOn: scenario.createOn, defaultThinkingLevel: "high" }, async ({ native, posts, efforts, first, path, send }) => {
			await native.rpc.command("set_thinking_level", { sessionId: first.sessionId, level: "low" });
			expect(object(await native.rpc.command("get_state", { sessionId: first.sessionId })).thinkingLevel).toBe("low");
			expect(sessionFileThinkingLevel(path)).toBe("low");
			await native.close(first.sessionId);
			const switchCount = native.switches.length;

			const marker = await send("First synthetic turn after cold reopen");
			const [reopened] = native.list();
			if (!reopened) throw new Error("fixture_main_did_not_reopen");
			expect(reopened.sessionPath).toBe(path);
			const live = object(await native.rpc.command("get_state", { sessionId: reopened.sessionId })).thinkingLevel;
			const observed = { posts, efforts, marker, live, file: sessionFileThinkingLevel(path),
				switchDelta: native.switches.length - switchCount };
			console.log(`631: ${scenario.name} ${JSON.stringify(observed)}`);
			expect(observed).toEqual({ posts: [scenario.createOn], efforts: ["low"], marker: markers[scenario.createOn], live: "low",
				file: "low", switchDelta: scenario.switches });
		});
	}, 40_000);
}
