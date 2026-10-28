import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { FAKE_MODEL, FAKE_PROVIDER, startHarness, within } from "./harness.ts";

type State = {
	readonly sessionId: string;
	readonly sessionFile: string;
	readonly thinkingLevel: string;
	readonly thinkingSelection: { readonly level: string; readonly source: string };
	readonly model: { readonly provider: string; readonly id: string };
	readonly isStreaming: boolean;
};

function probeExtension(generation: number): string {
	return `
export default function (pi) {
	let context;
	pi.on("session_start", (_event, ctx) => { context = ctx; });
	pi.rpc.handle("fixture.reload_probe", () => ({
		generation: ${generation}, goalStoreFile: context.goalStoreFile,
		context: pi.sessionContext,
	}));
	pi.rpc.handle("fixture.seed_todo", () => {
		pi.appendEntry("senpi.todo-state", {
			schema: "v2", ask: "fixture", phases: [{
				name: "Fixture", tasks: [{content: "Preserve fixture state", status: "pending"}]
			}]
		});
		return {};
	});
}
`;
}

test("supported session reload loads changed extensions and preserves main state while another worker runs", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-reload-proof-"));
	const probe = join(root, "probe.ts");
	writeFileSync(probe, probeExtension(1));
	const h = await startHarness({
		extensions: [probe],
		thinkingLevelMap: { low: "low", medium: "medium", high: "high", xhigh: "xhigh" },
	});
	try {
		const mainPath = join(h.sessionDir, "main.jsonl");
		const peerPath = join(h.sessionDir, "worker.jsonl");
		const main = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: mainPath, cwd: h.workDir, kind: "interactive", retain_on_disconnect: true,
			context: { zgw_role: "main", zgw_conv: "main" },
		});
		const peer = await h.omo.command<{ sessionId: string }>("open_session", {
			sessionPath: peerPath, cwd: h.workDir, kind: "worker", retain_on_disconnect: true,
			context: { zgw_role: "work", zgw_work: "reload-peer", zgw_conv: "main" },
		});
		const mainIdle = h.waitForEvent("main initial idle", (e) => e.type === "agent_idle" && e.sessionId === main.sessionId);
		await h.omo.command("prompt", { sessionId: main.sessionId, message: "hello" });
		await mainIdle;
		await h.omo.command("set_thinking_level", { sessionId: main.sessionId, level: "xhigh" });
		await h.omo.command("set_thinking_level", { sessionId: main.sessionId, level: "high", scope: "turn" });
		await h.omo.command("extension_request", { sessionId: main.sessionId, name: "fixture.seed_todo" });
		const mainProbe = await h.omo.command<{ generation: number; goalStoreFile: string }>("extension_request", {
			sessionId: main.sessionId, name: "fixture.reload_probe",
		});
		expect(mainProbe.generation).toBe(1);
		mkdirSync(dirname(mainProbe.goalStoreFile), { recursive: true });
		const state = await h.omo.command<State>("get_state", { sessionId: main.sessionId });
		writeFileSync(mainProbe.goalStoreFile, JSON.stringify({
			version: 1, goal: { id: crypto.randomUUID(), threadId: state.sessionId, objective: "fixture",
				status: "blocked", tokensUsed: 0, timeUsedSeconds: 0, createdAt: 1, updatedAt: 1 },
		}));
		writeFileSync(join(h.workDir, "continuity-probe.txt"), "fixture\n");
		expect((await fetch(`${h.fakeModelUrl}/__control/hold/peer`, { method: "POST" })).ok).toBe(true);
		const peerEntered = fetch(`${h.fakeModelUrl}/__control/entered/peer`, { signal: AbortSignal.timeout(10_000) });
		await h.omo.command("prompt", { sessionId: peer.sessionId, message: "ZGW_TEST_WRITE_HOLD peer" });
		expect((await peerEntered).ok).toBe(true);
		expect((await h.omo.command<State>("get_state", { sessionId: peer.sessionId })).isStreaming).toBe(true);

		// Heap sizes and idle duration change between queries; only stable registry state must match.
		const sessions = async () => {
			const listed = await h.omo.command<{ sessions: Record<string, unknown>[] }>("list_sessions", { include_workers: true });
			return { ...listed, sessions: listed.sessions.map(({ memory: _memory, idleMs, ...row }) => {
				if (idleMs !== undefined) {
					expect(typeof idleMs).toBe("number");
					expect(Number.isFinite(idleMs)).toBe(true);
					expect(idleMs).toBeGreaterThanOrEqual(0);
				}
				return row;
			}) };
		};
		const registry = await sessions();
		const protocol = await h.omo.command<Record<string, unknown>>("get_protocol_info");
		const history = readFileSync(mainPath);
		const goal = readFileSync(mainProbe.goalStoreFile);
		const settings = readFileSync(join(h.agentDir, "settings.json"));
		const auth = readFileSync(join(h.agentDir, "auth.json"));
		writeFileSync(probe, probeExtension(2));

		expect(await h.omo.command<{ cancelled: boolean }>("check_reload_veto", { sessionId: main.sessionId })).toEqual({ cancelled: false });
		expect(await within(h.omo.command<{ cancelled: boolean }>("reload", { sessionId: main.sessionId }), "session reload", 30_000))
			.toEqual({ cancelled: false });
		expect(await h.omo.command("extension_request", { sessionId: main.sessionId, name: "fixture.reload_probe" }))
			.toMatchObject({ generation: 2, context: { zgw_role: "main", zgw_conv: "main" } });
		expect(await h.omo.command("extension_request", { sessionId: peer.sessionId, name: "fixture.reload_probe" }))
			.toMatchObject({ generation: 1, context: { zgw_role: "work", zgw_work: "reload-peer" } });
		await h.omo.command("extension_request", {
			sessionId: main.sessionId, name: "zgw.set_model", data: { provider: FAKE_PROVIDER, modelId: FAKE_MODEL },
		});
		const after = await h.omo.command<State>("get_state", { sessionId: main.sessionId });
		expect(after.sessionId).toBe(state.sessionId);
		expect(after.sessionFile).toBe(state.sessionFile);
		expect(after.model).toEqual(state.model);
		expect(after.thinkingSelection).toEqual({ level: "high", source: "explicit" });
		expect(readFileSync(mainPath).subarray(0, history.length)).toEqual(history);
		expect(readFileSync(mainProbe.goalStoreFile)).toEqual(goal);
		expect(readFileSync(join(h.agentDir, "settings.json"))).toEqual(settings);
		expect(readFileSync(join(h.agentDir, "auth.json"))).toEqual(auth);
		expect(await sessions()).toEqual(registry);
		expect(await h.omo.command<Record<string, unknown>>("get_protocol_info")).toEqual(protocol);
		expect((await h.omo.command<State>("get_state", { sessionId: peer.sessionId })).isStreaming).toBe(true);

		const peerIdle = h.waitForEvent("peer idle after release", (e) => e.type === "agent_idle" && e.sessionId === peer.sessionId);
		expect((await fetch(`${h.fakeModelUrl}/__control/release/peer`, { method: "POST" })).ok).toBe(true);
		await peerIdle;
	} finally {
		await h.stop();
		rmSync(root, { recursive: true, force: true });
	}
}, 180_000);
