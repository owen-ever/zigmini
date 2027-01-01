import { expect, test } from "bun:test";
import { Store } from "../../src/store.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { FAKE_MODEL, FAKE_PROVIDER, type HarnessOptions, SECOND_FAKE_MODEL } from "./harness.ts";

async function mainServer(options: Pick<HarnessOptions, "secondModelThinkingLevelMap"> = {}) {
	const server = await startInboxServer({
		...options,
		rpcFaults: true,
		prepare(_, dataDir) {
			const store = new Store(dataDir);
			try { store.setSetting("omo.model", JSON.stringify({ provider: FAKE_PROVIDER, modelId: FAKE_MODEL })); }
			finally { store.close(); }
		},
	});
	const request = (path: string, body?: object) => fetch(`${server.webUrl}/api/model${path}`, {
		signal: AbortSignal.timeout(30_000),
		...(body === undefined ? {} : {
			method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
		}),
	});
	const read = async () => await (await request("")).json() as { thinkingLevel: string; thinkingLevels: string[] };
	return { server, request, read };
}

test("a picked level reaches the next model request and stays through a model change, a new session and a restart", async () => {
	const { server, request, read } = await mainServer();
	const control = async (operation: string, method: string) => {
		const response = await fetch(`${server.harness.fakeModelUrl}/__control/${operation}/thinking-pick`, { method, signal: AbortSignal.timeout(30_000) });
		expect(response.ok).toBe(true);
	};
	try {
		const initial = await read();
		const level = initial.thinkingLevel === "low" ? "high" : "low";
		const device = await server.pair();
		let socket = await device.connect();
		/** The levels of the requests of one turn, as the model received them. */
		const turn = async (text: string, during?: () => Promise<void>) => {
			const after = socket.events.length, seen = server.harness.fakeModelRequests().length;
			const completed = socket.wait(e => e.conv === "main" && e.type === "turn.completed", after, 60_000);
			socket.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
			await Promise.all([completed, during?.()]);
			expect(socket.events.slice(after).filter(e => e.type === "turn.interrupted" || e.type === "error")).toEqual([]);
			return server.harness.fakeModelRequests().slice(seen).filter(row => row.userMessages.at(-1)?.includes(text)).map(row => row.reasoningEffort);
		};
		try {
			// The answer is running when the level is picked: it goes on, and only its next request has the new level.
			await control("hold", "POST");
			const levels = await turn("ZGW_TEST_WRITE_HOLD thinking-pick", async () => {
				await control("entered", "GET");
				try {
					const after = socket.events.length;
					const response = await request("/thinking", { level });
					expect(response.status).toBe(200);
					const selected = await response.json();
					expect(selected).toEqual({ ...initial, thinkingLevel: level });
					expect((await socket.wait(e => e.type === "model.changed" && e.conv === "*", after)).data).toEqual(selected);
				} finally { await control("release", "POST"); }
			});
			expect(levels).toEqual([initial.thinkingLevel, level]);

			const switched = await request("", { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL });
			expect(await switched.json()).toMatchObject({ current: { id: SECOND_FAKE_MODEL }, thinkingLevel: level });
			expect(await turn("level after a model change")).toEqual([level]);

			const rotated = socket.wait(e => e.conv === "main" && e.type === "session.rotated", socket.events.length);
			socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
			await rotated;
			expect((await read()).thinkingLevel).toBe(level);
			// The handoff note quotes the first message, so the fake model reads its file again: one request or more, all at the level.
			expect([...new Set(await turn("level after a new session"))]).toEqual([level]);

			await socket.close();
			await server.restart();
			expect((await read()).thinkingLevel).toBe(level);
			socket = await device.connect();
			expect(await turn("level after a restart")).toEqual([level]);

			// The Android app sends the same request as an enrolled phone, through the phones' port.
			const changed = socket.events.length;
			const picked = await device.request("/api/model/thinking", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ level: initial.thinkingLevel }) });
			expect([picked.status, ((await picked.json()) as { thinkingLevel: string }).thinkingLevel]).toEqual([200, initial.thinkingLevel]);
			expect((await socket.wait(e => e.type === "model.changed" && e.conv === "*", changed)).data).toMatchObject({ thinkingLevel: initial.thinkingLevel });
			expect(await turn("level picked on the phone")).toEqual([initial.thinkingLevel]);
		} finally { await socket.close(); }
	} finally { await server.stop(); }
}, 180_000);

test("a model without the picked level answers with the level the engine chose, and the earlier model gets the picked one back", async () => {
	const { server, request } = await mainServer({ secondModelThinkingLevelMap: { high: null } });
	try {
		const high = await (await request("/thinking", { level: "high" })).json();
		expect(high).toMatchObject({ thinkingLevel: "high", thinkingLevels: expect.arrayContaining(["high"]) });
		const other = await (await request("", { provider: FAKE_PROVIDER, modelId: SECOND_FAKE_MODEL })).json() as { thinkingLevel: string; thinkingLevels: string[] };
		expect(other.thinkingLevels).not.toContain("high");
		expect(other.thinkingLevels).toContain(other.thinkingLevel);
		const refused = await request("/thinking", { level: "high" });
		expect([refused.status, await refused.json()]).toEqual([400, { error: "unknown_thinking_level" }]);
		expect(await (await request("", { provider: FAKE_PROVIDER, modelId: FAKE_MODEL })).json()).toMatchObject({ thinkingLevel: "high" });
	} finally { await server.stop(); }
}, 120_000);

test("main rejects unknown levels and cannot change thinking when the engine cannot list levels", async () => {
	const { server, request, read } = await mainServer();
	try {
		const before = await read();
		const agent = await request("/thinking?conv=agent", { level: "low" });
		expect([agent.status, await agent.json()]).toEqual([400, { error: "model_change_scope_unsupported" }]);
		for (const level of [null, 3, "invented"]) expect((await request("/thinking", { level })).status).toBe(400);
		server.faults.add({ type: "get_available_thinking_levels", action: "refuse", error: "unsupported" });
		const response = await request("/thinking", { level: "low" });
		expect([response.status, await response.json()]).toEqual([400, { error: "unknown_thinking_level" }]);
		expect(await read()).toEqual({ ...before, thinkingLevels: [] });
	} finally { await server.stop(); }
}, 120_000);
