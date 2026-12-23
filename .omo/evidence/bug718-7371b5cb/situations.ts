
// Real Hub, Store and CollaborationSessions; a fake engine whose door is the engine's own admission check (session-held.js). No engine process, no port.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const root = process.argv[2]!, eng = process.argv[3]!, N = Number(process.argv[4] ?? 40);
const { Hub } = await import(join(root, "src/hub.ts")); const { Store } = await import(join(root, "src/store.ts"));
const { DialogGate } = await import(join(root, "src/approvals.ts")); const { CollaborationSessions } = await import(join(root, "src/agent/collaboration-session.ts"));
const { OmoCommandError } = await import(join(root, "src/omo/client.ts"));
const { dispatchSessionBinding } = await import(join(eng, "dist/modes/rpc/session-held.js")); const { holdSessionFile } = await import(join(eng, "dist/core/session-holders.js"));
const src = { channel: "web", adapter: "test" }, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Engine {
	wire: string[] = []; taken: string[] = []; session = "rpc-1"; path = ""; streaming = false; openMs = 0; hold: any; door = true;
	async command(type: string, params: any = {}): Promise<unknown> {
		const name = params.name;
		if (type === "open_session") { await sleep(this.openMs); this.path = String(params.sessionPath); writeFileSync(this.path, JSON.stringify({ type: "session", id: "native-1", version: 3 }) + "\n"); this.hold ??= holdSessionFile(this.path, "native-1", { expectExisting: true }); return { sessionId: this.session, state: this.state() }; }
		if (type === "list_sessions") return { sessions: [{ sessionId: this.session, sessionPath: this.path, status: "open" }] };
		if (params.sessionId !== undefined && params.sessionId !== this.session) throw new OmoCommandError(type, "session_not_found");
		if (type === "prompt") this.wire.push(String(params.message));
		let out: unknown; const answer = async () => { if (type === "prompt") this.taken.push(String(params.message)); out = this.answer(type, name, params); };
		if (this.door) await dispatchSessionBinding({ type }, { sessionPath: this.path, durableSessionId: "native-1" }, { handle: answer }, () => {}, async () => []); else await answer();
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
const words = ["alpha", "bravo", "charlie", "delta", "echo"];
const label = (t: string) => words.findIndex((w) => t.includes(w)) + 1;
async function one(kind: string, gap: number, door: boolean) {
	const dir = mkdtempSync(join(tmpdir(), "o718-")), engine = new Engine(), store = new Store(dir); engine.door = door;
	try {
		const hub: any = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" }, { cwd: "/work", sessionDir: dir, permissionPreset: "read-only", sttLanguage: "ko" }, () => {});
		const s = new CollaborationSessions(hub, store); hub.attachCollaboration({ bind: (a: any, b: any, d: any) => s.bind(a, b, d), retire: (a: any, b: any) => s.retire(a, b), gate: () => { throw new Error("x"); } });
		hub.attachOmo(engine); const jobs: Promise<unknown>[] = []; let count = 3;
		const say = (i: number) => { jobs.push(hub.sendText("main", words[i], src, "owner").catch(() => {})); };
		const burst = async (from: number, n: number) => { for (let i = from; i < from + n; i++) { if (i > from && gap) await sleep(gap); say(i); } };
		if (kind === "start") { engine.openMs = 30; count = 5; await burst(0, 3); void hub.onOmoStatus("ready"); await sleep(10); await burst(3, 2); }
		else {
			void hub.onOmoStatus("ready"); await sleep(1);
			if (kind === "opening") { engine.openMs = 3 * gap + 30; await burst(0, 3); }
			else {
				await hub.sendText("main", "warm", src, "owner"); const wire = engine.wire[0]!;
				hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: wire } }); hub.onEvent({ type: "agent_start", sessionId: "rpc-1" }); engine.streaming = true;
				if (kind !== "answering") { engine.streaming = false; hub.onEvent({ type: "agent_end", sessionId: "rpc-1" }); hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" }); await sleep(3); }
				engine.wire = []; engine.taken = [];
				if (kind === "rotation") { const rt = hub.rt("main"); let done!: () => void; rt.rotationDone = new Promise<void>((r) => { done = r; }); await burst(0, 3); await sleep(10); rt.rotationDone = null; done(); }
				else if (kind === "handoff") { count = 5; engine.openMs = 30; await burst(0, 2); hub.onEvent({ type: "session_closed", sessionId: "rpc-1" }); engine.session = "rpc-2"; jobs.push(hub.recover()); await burst(2, 3); }
				else await burst(0, 3);
			}
		}
		for (let i = 0; i < 200 && engine.taken.length < count; i++) await sleep(2);
		await sleep(8);
		return { wire: engine.wire.map(label).join(""), taken: engine.taken.map(label).join(""), want: "12345".slice(0, count) };
	} finally { engine.hold?.release(); try { store.close?.(); } catch {} rmSync(dir, { recursive: true, force: true }); }
}
const out: any = {};
for (const [kind, gap] of [["start", 0], ["start", 20], ["opening", 0], ["opening", 100], ["rotation", 0], ["rotation", 50], ["handoff", 0], ["handoff", 20], ["idle", 0], ["idle", 50], ["idle", 200], ["answering", 0], ["answering", 50], ["answering", 200]] as [string, number][])
	for (const door of [true, false]) {
		const t = { runs: 0, wrongWire: 0, wrongTaken: 0, engineChanged: 0, incomplete: 0, orders: {} as Record<string, number> };
		for (let i = 0; i < (door ? N : 8); i++) { const r = await one(kind, gap, door); t.runs++; if (r.wire !== r.want) t.wrongWire++; if (r.taken !== r.want) t.wrongTaken++; if (r.wire !== r.taken) t.engineChanged++; if ([...r.taken].sort().join("") !== r.want) t.incomplete++; const k = r.wire + ">" + r.taken; t.orders[k] = (t.orders[k] ?? 0) + 1; }
		out[kind + " gap " + gap + (door ? " | engine door" : " | no door")] = t;
	}
console.log(JSON.stringify(out)); process.exit(0);
