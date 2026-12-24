import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Store } from "../../src/store.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { FAKE_MODEL, FAKE_PROVIDER, type Harness, startHarness } from "./harness.ts";

type State = { thinkingLevel: string; thinkingLevelSource?: string; model: { id: string }; sessionFile: string };

// Bug 369, D1: a new session of the gateway's engine host starts at the configured default, ahead of the model's own
// default and never at the shared remembered level.
/**
 * Engine 5.1.188 takes a command that changes a session only from a connection that is attached to it (senpi#7598); the gateway opened these.
 * The attachment ends with `run`: one that stays keeps the session open when main rotates.
 */
async function attached<T>({ omo }: Harness, sessionId: string, run: () => Promise<T>): Promise<T> {
	const { sessions } = await omo.command<{ sessions: { sessionId: string; durableSessionId: string }[] }>("list_sessions", { include_workers: true });
	await omo.command("attach_session", { sessionId, durableSessionId: sessions.find((session) => session.sessionId === sessionId)!.durableSessionId });
	try { return await run(); } finally { await omo.command("release_attachment", { sessionId }); }
}

test("a new gateway session starts at the configured default, not the model default or the shared memory", async () => {
	const h = await startHarness({ modelDefaultThinkingLevel: "minimal", defaultThinkingLevel: "high",
		agentState: { modelThinkingLevels: { [`${FAKE_PROVIDER}/${FAKE_MODEL}`]: "low" } } });
	try {
		const opened = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "fresh.jsonl"), cwd: h.workDir });
		expect(await h.omo.command<State>("get_state", { sessionId: opened.sessionId })).toMatchObject({ model: { id: FAKE_MODEL }, thinkingLevel: "high" });
	} finally { await h.stop(); }
}, 120_000);

// Bug 369, real flow: a test gateway, its bridge and the built engine on an isolated agent folder. Another OMO process
// (terminal OMO, no ZGW_THINKING_SCOPE) changes the shared per-model memory; the gateway's main and work sessions keep
// their own levels through creation, a model switch, a main rotation and a gateway restart, and the gateway never
// writes that memory.
test("gateway conversations keep their own thinking level, apart from the shared per-model memory", async () => {
	const server = await startInboxServer({
		prepare(h, dataDir) {
			const settingsPath = join(h.agentDir, "settings.json");
			writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(readFileSync(settingsPath, "utf8")), defaultThinkingLevel: "high" }));
			writeFileSync(join(h.agentDir, "state.json"), JSON.stringify({ modelThinkingLevels: { "fake/fake-1": "low", "fake/fake-2": "low" } }));
			const store = new Store(dataDir);
			try { store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" })); } finally { store.close(); }
		},
	});
	const h = server.harness;
	const request = (path: string, init: RequestInit = {}) => fetch(`${server.webUrl}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
	const state = (sessionId: string) => h.omo.command<State>("get_state", { sessionId });
	const sharedMemory = () => readFileSync(join(h.agentDir, "state.json"), "utf8");
	const mainLevel = async () => ((await (await request("/api/model")).json()) as { thinkingLevel: string }).thinkingLevel;
	try {
		const mainSessionId = server.mainSessionId;
		if (mainSessionId === null) throw new TypeError("main session missing");
		// Creation: the configured default (D1), not the shared "low".
		expect((await state(mainSessionId)).thinkingLevel).toBe("high");

		// Another OMO process remembers "minimal" for fake-2; it still reads and writes the shared memory.
		const settingsModule = join(dirname(dirname(dirname(omoUnderTest()))), "node_modules/@code-yeongyu/senpi/dist/bundle/index.js");
		const terminal = Bun.spawn([process.execPath, "-e", `const { SettingsManager } = await import(${JSON.stringify(settingsModule)});
			const settings = SettingsManager.create(process.cwd(), process.env.OMO_CODING_AGENT_DIR);
			if (settings.getModelThinkingLevel("fake", "fake-1") !== "low") throw new Error("terminal_memory_unread");
			settings.setModelThinkingLevel("fake", "fake-2", "minimal");
			await settings.flush();`], {
			cwd: h.workDir, env: { PATH: process.env.PATH, HOME: h.home, TMPDIR: process.env.TMPDIR, OMO_CODING_AGENT_DIR: h.agentDir, SENPI_CODING_AGENT_DIR: h.agentDir },
			stdout: "pipe", stderr: "pipe",
		});
		const [code, stderr] = await Promise.all([terminal.exited, new Response(terminal.stderr).text()]);
		expect({ code, stderr: stderr.trim() }).toEqual({ code: 0, stderr: "" });
		expect(JSON.parse(sharedMemory()).modelThinkingLevels).toEqual({ "fake/fake-1": "low", "fake/fake-2": "minimal" });
		const memory = sharedMemory();

		// Model switch: main keeps its level.
		const selected = await request("/api/model", { method: "PUT", headers: { "content-type": "application/json" },
			body: JSON.stringify({ provider: "fake", modelId: "fake-2" }) });
		expect(selected.status).toBe(200);
		expect(await state(mainSessionId)).toMatchObject({ model: { id: "fake-2" }, thinkingLevel: "high" });

		// Gateway changes (the remembering RPC path and /efforts) stay in the gateway session.
		await attached(h, mainSessionId, () => h.omo.command("set_thinking_level", { sessionId: mainSessionId, level: "low" }));
		expect((await state(mainSessionId)).thinkingLevel).toBe("low");
		await attached(h, mainSessionId, () => h.omo.command("prompt", { sessionId: mainSessionId, message: "/efforts medium" }));
		expect((await state(mainSessionId)).thinkingLevel).toBe("medium");
		expect(sharedMemory()).toBe(memory);

		// Main rotation: the next session starts at the old session's level.
		const device = await server.pair();
		const socket = await device.connect();
		const rotated = socket.wait((event) => event.conv === "main" && event.type === "session.rotated");
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		const to = ((await rotated).data as { to: string }).to;
		expect(await mainLevel()).toBe("medium");
		await socket.close();

		// A new work starts at main's current level, and keeps it after a gateway restart.
		// The next session the engine opens is the work's (the rotated main was opened above).
		const workOpened = server.waitRpc("work session opened", (event) => event.type === "session_opened");
		const started = await request("/internal/work", {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "start", sourceSessionPath: to, requestKey: JSON.stringify([to, "thinking-scope-work"]),
				payload: { title: "thinking scope", goal: "keep the level", cwd: h.workDir, instructions: "reply" } }),
		});
		expect(started.status).toBe(200);
		const { work } = await started.json() as { work: { sessionPath: string; thinkingLevel: string } };
		expect(work.thinkingLevel).toBe("medium");
		await workOpened;
		const workSession = async () => {
			const { sessions } = await h.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", { include_workers: true });
			const found = sessions.find((session) => session.sessionPath === work.sessionPath);
			if (!found) throw new Error("work session missing");
			return found.sessionId;
		};
		expect((await state(await workSession())).thinkingLevel).toBe("medium");
		await server.restart();
		expect(await mainLevel()).toBe("medium");
		expect((await state(await workSession())).thinkingLevel).toBe("medium");
		expect(sharedMemory()).toBe(memory);
		console.log("THINKING_SCOPE", JSON.stringify({ created: "high", afterSwitch: "high", rotated: "medium", work: "medium", sharedMemoryUnchanged: true }));
	} finally { await server.stop(); }
}, 180_000);

// Bug 432, real flow: main runs at high on fake-1, which is out of its usage limit, so the engine moves the turn to the
// chain's next rung (fake-2 at medium, like Opus 5.5 to Fable 5.2 at medium). A main rotation and a new work created
// while the rung runs must both start at high. Bug 641 (engine revision 21): the rung itself also runs at main's own
// level in the gateway's session-scoped engine; the chain entry's medium no longer replaces it.
test("a fallback rung keeps main's level, and a main rotation and a new work keep it too", async () => {
	const server = await startInboxServer({
		modelFixture: join(import.meta.dir, "../fixtures/thinking-fallback-model.ts"),
		prepare(h, dataDir) {
			const settingsPath = join(h.agentDir, "settings.json");
			writeFileSync(settingsPath, JSON.stringify({ ...JSON.parse(readFileSync(settingsPath, "utf8")), defaultThinkingLevel: "high",
				retry: { modelFallback: true, fallbackChains: { "fake/fake-1": ["fake/fake-2:medium"] } } }));
			const store = new Store(dataDir);
			try { store.setSetting("omo.model", JSON.stringify({ provider: "fake", modelId: "fake-1" })); } finally { store.close(); }
		},
	});
	const h = server.harness;
	const request = (path: string, init: RequestInit = {}) => fetch(`${server.webUrl}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
	const state = (sessionId: string) => h.omo.command<State>("get_state", { sessionId });
	const mainLevel = async () => ((await (await request("/api/model")).json()) as { thinkingLevel: string }).thinkingLevel;
	const onFallbackRung = async (sessionId: string) => {
		await attached(h, sessionId, async () => {
			const idle = h.waitForEvent("main turn settled", (event) => event.type === "agent_idle" && event.sessionId === sessionId, 60_000);
			await h.omo.command("prompt", { sessionId, message: "hello" });
			await idle;
		});
		expect(await state(sessionId)).toMatchObject({ model: { id: "fake-2" }, thinkingLevel: "high", thinkingLevelSource: "session" });
	};
	try {
		const first = server.mainSessionId;
		if (first === null) throw new TypeError("main session missing");
		expect(await state(first)).toMatchObject({ model: { id: "fake-1" }, thinkingLevel: "high" });
		await onFallbackRung(first);

		const device = await server.pair();
		const socket = await device.connect();
		const rotated = socket.wait((event) => event.conv === "main" && event.type === "session.rotated");
		socket.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
		const to = ((await rotated).data as { to: string }).to;
		await socket.close();
		const rotatedLevel = await mainLevel();

		const { sessions } = await h.omo.command<{ sessions: { sessionId: string; sessionPath: string }[] }>("list_sessions", {});
		const second = sessions.find((session) => session.sessionPath === to)?.sessionId;
		if (!second) throw new Error("rotated main session missing");
		await onFallbackRung(second);
		const started = await request("/internal/work", {
			method: "POST", headers: { authorization: `Bearer ${h.token}`, "content-type": "application/json" },
			body: JSON.stringify({ operation: "start", sourceSessionPath: to, requestKey: JSON.stringify([to, "thinking-fallback-work"]),
				payload: { title: "thinking fallback", goal: "keep main's level", cwd: h.workDir, instructions: "reply" } }),
		});
		expect(started.status).toBe(200);
		const { work } = await started.json() as { work: { thinkingLevel: string } };

		expect({ rotated: rotatedLevel, work: work.thinkingLevel }).toEqual({ rotated: "high", work: "high" });
		console.log("THINKING_FALLBACK", JSON.stringify({ rung: "high", rotated: rotatedLevel, work: work.thinkingLevel }));
	} finally { await server.stop(); }
}, 180_000);
