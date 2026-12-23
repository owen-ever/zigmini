
// What happens to the next messages when the engine's answer to the first one is late or never comes.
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
	mode = "normal"; slow = ""; binds = 0; t0 = 0; at: number[] = []; cut = new Set<(e: Error) => void>();
	async command(type: string, params: any = {}, onReceived?: () => void): Promise<unknown> {
		const name = params.name;
		if (type === "open_session") { await sleep(this.openMs); this.path = String(params.sessionPath); writeFileSync(this.path, JSON.stringify({ type: "session", id: "native-1", version: 3 }) + "\n"); this.hold ??= holdSessionFile(this.path, "native-1", { expectExisting: true }); return { sessionId: this.session, state: this.state() }; }
		if (type === "list_sessions") return { sessions: [{ sessionId: this.session, sessionPath: this.path, status: "open" }] };
		if (params.sessionId !== undefined && params.sessionId !== this.session) throw new OmoCommandError(type, "session_not_found");
		if (type === "prompt") this.wire.push(String(params.message));
		let out: unknown; const answer = async () => { if (type === "prompt") { this.taken.push(String(params.message)); this.at.push(Math.round(performance.now() - this.t0)); if (!this.mode.startsWith("no sign")) onReceived?.(); } out = this.answer(type, name, params); };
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

const words = ["alpha", "bravo", "charlie", "delta"], label = (t: string) => words.findIndex((w) => t.includes(w)) + 1;
async function one(mode: string) {
	const dir = mkdtempSync(join(tmpdir(), "o718-")), engine = new Engine(), store = new Store(dir);
	try {
		const hub: any = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/work", sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
		const s = new CollaborationSessions(hub, store); hub.attachCollaboration({ bind: (a: any, b: any, d: any) => s.bind(a, b, d), retire: (a: any, b: any) => s.retire(a, b), gate: () => { throw new Error("x"); } });
		hub.attachOmo(engine); void hub.onOmoStatus("ready"); await sleep(1);
		await hub.sendText("main", "warm", src, "owner"); await sleep(5);
		engine.wire = []; engine.taken = []; engine.at = []; engine.mode = mode; engine.slow = mode === "bind never" ? "" : "alpha"; engine.t0 = performance.now();
		const say = (i: number) => { hub.sendText("main", words[i], src, "owner").catch(() => {}); };
		say(0); say(1); say(2); if (mode === "link lost, never") { await sleep(60); void hub.onOmoStatus("disconnected"); for (const no of engine.cut) no(new Error("omo_disconnected")); engine.cut.clear(); await sleep(60); void hub.onOmoStatus("ready"); }
		await sleep(300); say(3); await sleep(3500);
		return { taken: engine.taken.map(label).join(""), lastMs: engine.at.at(-1) ?? null };
	} finally { engine.hold?.release(); try { store.close?.(); } catch {} rmSync(dir, { recursive: true, force: true }); }
}
const out: any = {};
for (const mode of ["sign at once, answer late", "sign at once, answer never", "no sign, answer late", "no sign, answer never", "bind never", "link lost, never"]) {
	const rows = await Promise.all(Array.from({ length: N }, () => one(mode)));
	out[mode] = { runs: N, orders: rows.reduce((a: any, r) => { a[r.taken] = (a[r.taken] ?? 0) + 1; return a; }, {}), lastMessageTakenAfterMs: rows.map((r) => r.lastMs).sort((a, b) => a! - b!) };
}
console.log(JSON.stringify(out)); process.exit(0);
