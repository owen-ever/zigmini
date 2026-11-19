import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Store } from "../../src/store.ts";
import { omoUnderTest } from "../fixtures/contract-engine.ts";
import { startInboxServer } from "../fixtures/inbox-server.ts";
import { FAKE_MODEL, FAKE_PROVIDER, startHarness } from "./harness.ts";

type State = { thinkingLevel: string; model: { id: string } };

// Bug 369, D1: a new session of the gateway's engine host starts at the configured default, ahead of the model's own
// default and never at the shared remembered level.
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
		const settingsModule = join(dirname(dirname(dirname(omoUnderTest()))), "node_modules/@code-yeongyu/senpi/dist/core/settings-manager.js");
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
		await h.omo.command("set_thinking_level", { sessionId: mainSessionId, level: "low" });
		expect((await state(mainSessionId)).thinkingLevel).toBe("low");
		await h.omo.command("prompt", { sessionId: mainSessionId, message: "/efforts medium" });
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
