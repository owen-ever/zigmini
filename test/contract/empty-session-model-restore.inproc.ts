import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DialogGate } from "../../src/approvals.ts";
import { Hub, type Broadcast } from "../../src/hub.ts";
import { Store } from "../../src/store.ts";
import { bounded, buildEngineClone, object } from "../fixtures/agent-tool-engine.ts";
import { A, B, markers, modelEndpoint, nativeRpc, provider } from "../fixtures/empty-session-native.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";

let root: string | undefined;
let engine: string;
beforeAll(() => {
	console.log("412: cloning pinned contract engine");
	root = realpathSync(mkdtempSync(join(tmpdir(), "contract-412-")));
	engine = buildEngineClone(root);
}, 45_000);
afterAll(() => {
	if (!root) return;
	removeOwnedTemp(root);
	console.log("412: cleanup fixtureRootRemoved=true");
});

for (const scenario of [
	{ name: "empty with a different engine default", createOn: B, reopenWith: B, hasHistory: false, switches: 1 },
	{ name: "empty with the same model", createOn: A, reopenWith: A, hasHistory: false, switches: 0 },
	{ name: "nonempty with a different saved global model", createOn: B, reopenWith: A, hasHistory: true, switches: 0 },
] as const) {
	test(`bug 412: first cold-reopen turn preserves its model (${scenario.name})`, async () => {
		const temp = mkdtempSync(join(dirname(engine), "session-"));
		const { server, posts } = modelEndpoint();
		let store: Store | undefined;
		let native: Awaited<ReturnType<typeof nativeRpc>> | undefined;
		try {
			const gateway = join(temp, "gateway");
			mkdirSync(gateway);
			store = new Store(gateway);
			const select = (id: string) => store?.setSetting("omo.model", JSON.stringify({ provider, modelId: id }));
			select(scenario.createOn);
			let final: unknown;
			let turnEnd = Promise.withResolvers<unknown>();
			const broadcast: Broadcast = event => {
				if (event.conv !== "main") return;
				if (event.type === "message.final") final = object(event.data).text;
				if (event.type === "turn.completed") turnEnd.resolve(object(event.data).status);
			};
			const hub = new Hub(store, new DialogGate(10_000), { name: "synthetic", transcribe: async () => "" }, {
				cwd: join(temp, "work"), sessionDir: join(temp, "sessions"), permissionPreset: "read-only", sttLanguage: "en",
			}, broadcast);
			const port = server.port;
			if (port === undefined) throw new Error("fixture_listener_port_required");
			native = await nativeRpc({ temp, engine }, port, event => hub.onEvent(event));
			hub.attachOmo(native.rpc);
			await hub.onOmoStatus("ready");
			async function send(text: string) {
				final = undefined;
				turnEnd = Promise.withResolvers<unknown>();
				await bounded(hub.sendText("main", text, { channel: "web", adapter: "contract-412" }, "owner"), "Hub admission", 10_000);
				expect(await bounded(turnEnd.promise, "Hub completed turn", 15_000)).toBe("completed");
				return final;
			}
			expect((await hub.models("main")).current?.id).toBe(scenario.createOn);
			const [first] = native.list();
			if (!first) throw new Error("fixture_main_did_not_open");
			const path = store.getConversation("main")?.threadId;
			if (!path || !existsSync(path)) throw new Error("fixture_durable_session_file_missing");
			expect(first.sessionPath).toBe(path);
			expect(typeof first.durableSessionId).toBe("string");
			const state = await native.rpc.command("get_state", { sessionId: first.sessionId });
			expect(object(state).messageCount).toBe(0);
			expect(posts).toEqual([]);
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
		} finally {
			try { await native?.dispose(); }
			finally { store?.close(); await server.stop(true); }
		}
	}, 40_000);
}
