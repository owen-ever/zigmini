
// Current code: main's messages that the engine refuses during a compaction, and messages still being prepared when Stop is pressed.
// Real Hub, Store and CollaborationSessions; a fake engine whose door is the engine's own admission check (session-held.js). No engine process, no port.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const root = process.argv[2]!, eng = process.argv[3]!, N = Number(process.argv[4] ?? 5);
const { Hub } = await import(join(root, "src/hub.ts")); const { Store } = await import(join(root, "src/store.ts"));
const { DialogGate } = await import(join(root, "src/approvals.ts")); const { CollaborationSessions } = await import(join(root, "src/agent/collaboration-session.ts"));
const { OmoCommandError } = await import(join(root, "src/omo/client.ts"));
const { dispatchSessionBinding } = await import(join(eng, "dist/modes/rpc/session-held.js")); const { holdSessionFile } = await import(join(eng, "dist/core/session-holders.js"));
const src = { channel: "web", adapter: "test" }, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Engine {
	wire: string[] = []; taken: string[] = []; session = "rpc-1"; path = ""; streaming = false; openMs = 0; hold: any; door = true;
	aborts: number[] = []; compacting = false; mode = "normal"; slow = ""; binds = 0; t0 = 0; at: number[] = []; cut = new Set<(e: Error) => void>();
	async command(type: string, params: any = {}, onReceived?: () => void): Promise<unknown> {
		const name = params.name;
		if (type === "open_session") { await sleep(this.openMs); this.path = String(params.sessionPath); writeFileSync(this.path, JSON.stringify({ type: "session", id: "native-1", version: 3 }) + "\n"); this.hold ??= holdSessionFile(this.path, "native-1", { expectExisting: true }); return { sessionId: this.session, state: this.state() }; }
		if (type === "list_sessions") return { sessions: [{ sessionId: this.session, sessionPath: this.path, status: "open" }] };
		if (params.sessionId !== undefined && params.sessionId !== this.session) throw new OmoCommandError(type, "session_not_found");
		if (type === "prompt") this.wire.push(String(params.message));
		if (type === "abort") this.aborts.push(this.taken.length); if (type === "prompt" && this.compacting) throw new OmoCommandError(type, "Cannot submit a prompt while compaction is in progress. Wait for compaction to finish and retry."); let out: unknown; const answer = async () => { if (type === "prompt") { this.taken.push(String(params.message)); this.at.push(Math.round(performance.now() - this.t0)); if (!this.mode.startsWith("no sign")) onReceived?.(); } out = this.answer(type, name, params); };
		if (this.door) await dispatchSessionBinding({ type }, { sessionPath: this.path, durableSessionId: "native-1" }, { handle: answer }, () => {}, async () => []); else await answer();
		if (this.mode === "bind never" && name === "zgw.agent_collaboration_bind" && ++this.binds === 1) await new Promise(() => {});
		if (type === "prompt" && this.slow && String(params.message).includes(this.slow)) await new Promise<void>((ok, no) => { this.cut.add(no); if (this.mode.endsWith("late")) setTimeout(ok, 1500); });
		return out;
	}
	state() { return { sessionId: "native-1", sessionFile: this.path, isStreaming: this.streaming, clientInputIdentity: true, pendingQuestions: [], autoCompactionEnabled: true }; }
	answer(type: string, name: string, params: any): unknown {
		if (type === "get_state") return { ...this.state(), model: { provider: "p", id: "m" } };
		if (name === "zgw.agent_collaboration_runtime") return { definitionSha: "sha", fingerprint: "fp" };
		if (name === "zgw.agent_collaboration_bind") return { ...params.data.identity };
		if (type === "get_commands") return { commands: [] }; if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "prompt") return { disposition: "accepted" }; return {};
	}
	send() {}
}


const words = ["alpha", "bravo", "charlie"], label = (t: string) => words.findIndex((w) => t.includes(w)) + 1;
async function one(kind: "compaction" | "stop") {
	const dir = mkdtempSync(join(tmpdir(), "o718-")), engine = new Engine(), store = new Store(dir), events: any[] = [];
	try {
		const hub: any = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/work", sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, (e: any) => events.push(e));
		const s = new CollaborationSessions(hub, store); hub.attachCollaboration({ bind: (a: any, b: any, d: any) => s.bind(a, b, d), retire: (a: any, b: any) => s.retire(a, b), gate: () => { throw new Error("x"); } });
		hub.attachOmo(engine); void hub.onOmoStatus("ready"); await sleep(1);
		await hub.sendText("main", "warm", src, "owner"); const wire = engine.wire[0]!;
		hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: wire } }); hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
		if (kind === "compaction") { hub.onEvent({ type: "agent_end", sessionId: "rpc-1" }); hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" }); await sleep(5); }
		engine.wire = []; engine.taken = []; const mark = events.length;
		if (kind === "compaction") {
			engine.compacting = true; hub.sendText("main", words[0], src, "owner").catch(() => {}); await sleep(60); engine.compacting = false; await sleep(20);
			hub.sendText("main", words[1], src, "owner").catch(() => {}); await sleep(60);
			const pending = store.pendingMainUsers("main").length; await hub.recover(); await sleep(60);
			return { sentToEngine: engine.wire.map(label).join(""), takenByEngine: engine.taken.map(label).join(""), stillPendingInStore: pending, shown: events.slice(mark).filter((e) => e.type === "error" || e.type === "notice").map((e) => e.type + ": " + String(e.data.message).slice(0, 110)), activity: hub.activity("main").state };
		}
		for (const i of [0, 1, 2]) hub.sendText("main", words[i], src, "owner").catch(() => {});
		const before = engine.wire.length; await hub.interrupt("main"); await sleep(120);
		return { writtenWhenStopWasPressed: before, sentToEngineAfterStop: engine.wire.map(label).sort().join(""), abortCommands: engine.aborts.length };
	} finally { engine.hold?.release(); try { store.close?.(); } catch {} rmSync(dir, { recursive: true, force: true }); }
}
const out: any = {}; for (const kind of ["compaction", "stop"] as const) { out[kind] = []; for (let i = 0; i < 3; i++) out[kind].push(await one(kind)); }
console.log(JSON.stringify(out)); process.exit(0);
