
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = process.argv[2]!;
const { Hub } = await import(join(root, "src/hub.ts"));
const { Store } = await import(join(root, "src/store.ts"));
const { OmoCommandError } = await import(join(root, "src/omo/client.ts"));
const { DialogGate } = await import(join(root, "src/approvals.ts"));
const { CollaborationSessions } = await import(join(root, "src/agent/collaboration-session.ts"));

// A seeded generator, so both commits see the same delays.
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Virtual time: every fake answer is released by the clock below, in order of its due time (then of its arrival). */
class Clock {
	now = 0; private n = 0; private q: { at: number; n: number; run: () => void }[] = [];
	at(delay: number, run: () => void) { this.q.push({ at: this.now + delay, n: this.n++, run }); }
	async drain() {
		const settle = async () => { for (let i = 0; i < 60; i++) await Promise.resolve(); await new Promise<void>((r) => setImmediate(r)); for (let i = 0; i < 60; i++) await Promise.resolve(); };
		await settle();
		while (this.q.length) { this.q.sort((a, b) => a.at - b.at || a.n - b.n); const next = this.q.shift()!; this.now = next.at; next.run(); await settle(); }
	}
}
type Delay = (type: string, name: string | undefined, nth: number) => number;
class Engine {
	session = "rpc-1"; stale = 0; stops = 0; reject = new Set<(e: Error) => void>();
	prompts: { id: unknown; text: string }[] = []; counts = new Map<string, number>(); sessionPath = ""; n = 0; log: string[] = [];
	constructor(readonly clock: Clock, readonly delay: Delay, readonly streaming: boolean) {}
	command(type: string, params: any = {}): Promise<unknown> {
		const name = params.name as string | undefined, key = type + ":" + (name ?? "");
		const nth = (this.counts.get(key) ?? 0) + 1; this.counts.set(key, nth);
		const gone = params.sessionId !== undefined && params.sessionId !== this.session; if (type === "prompt") { if (gone) this.stale++; else this.prompts.push({ id: params.clientInputId, text: String(params.message) }); }
		if (gone) return new Promise((_r, no) => this.clock.at(1, () => no(new OmoCommandError(type, "session_not_found"))));
		this.log.push(this.clock.now + " " + key + "#" + nth);
		if (type === "open_session") { this.sessionPath = String(params.sessionPath); }
		return new Promise((resolve, no) => { this.reject.add(no); this.clock.at(this.delay(type, name, nth), () => { this.reject.delete(no); resolve(this.answer(type, name, params)); }); });
	}
	answer(type: string, name: string | undefined, params: any): unknown {
		const state = { sessionId: "native-1", sessionFile: this.sessionPath, isStreaming: this.streaming, clientInputIdentity: true, originalInputProtectionVersion: 1, pendingQuestions: [], autoCompactionEnabled: true };
		if (type === "open_session") return { sessionId: this.session, state };
		if (type === "get_state") return { ...state, model: { provider: "p", id: "m" } };
		if (type === "list_sessions") return { sessions: [{ sessionId: this.session, sessionPath: this.sessionPath, status: "open" }] };
		if (name === "zgw.agent_collaboration_runtime") return { definitionSha: "sha", fingerprint: "fp" };
		if (name === "zgw.agent_collaboration_bind") return { ...params.data.identity };
		if (type === "get_commands") return { commands: [{ name: "skill:x", source: "skill" }] };
		if (type === "get_entries") return { entries: [], leafId: null };
		if (type === "prompt") return { disposition: "accepted" };
		return {};
	}
	send() {}
}
const src = { channel: "web", adapter: "test" };
export async function run(c: { state: "opening" | "idle" | "answering"; delay: Delay; texts: string[]; gaps: number[]; bindOn: boolean; change?: { at: number; kind: "closed" | "reconnect" }; stop?: boolean }) {
	const dir = mkdtempSync(join(tmpdir(), "order718-"));
	try {
		const clock = new Clock(), engine = new Engine(clock, c.delay, c.state === "answering"), events: any[] = [];
		const store = new Store(dir);
		const hub = new Hub(store, new DialogGate(60_000), { name: "fake", transcribe: async () => "" },
			{ cwd: "/work", sessionDir: "/sessions", permissionPreset: "read-only", sttLanguage: "ko" }, (e: any) => events.push(e));
		if (c.bindOn) { const s = new CollaborationSessions(hub, store); hub.attachCollaboration({ bind: (a: any, b: any, d: any) => s.bind(a, b, d), retire: (a: any, b: any) => s.retire(a, b), gate: () => { throw new Error("x"); } } as any); }
		hub.attachOmo(engine as any); void hub.onOmoStatus("ready"); await clock.drain();
		if (c.state !== "opening") {
			await Promise.all([hub.sendText("main", "warm", src, "owner"), clock.drain()]);
			hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "user", content: engine.prompts[0]!.text, clientInputId: engine.prompts[0]!.id } });
			hub.onEvent({ type: "agent_start", sessionId: "rpc-1" });
			if (c.state === "idle") { hub.onEvent({ type: "message_end", sessionId: "rpc-1", message: { role: "assistant", stopReason: "stop", content: [{ type: "text", text: "ok" }] } }); hub.onEvent({ type: "agent_end", sessionId: "rpc-1" }); hub.onEvent({ type: "agent_settled", sessionId: "rpc-1" }); await clock.drain(); }
		}
		const base = engine.prompts.length, mark = events.length; engine.counts.clear();
		if (c.stop) { store.appendEvent("main", "agent.owner_stop", { owner_input_revision: store.lastSeq("main", "message.user") }); const get = store.getConversation.bind(store); store.getConversation = (id: string) => { const v = get(id); return v ? { ...v, agentId: "x" } : v; }; }
		if (c.change) clock.at(c.change.at, () => { const old = engine.session; engine.session = "rpc-2";
			if (c.change!.kind === "closed") { hub.onEvent({ type: "session_closed", sessionId: old }); jobs.push(hub.recover()); }
			else { void hub.onOmoStatus("disconnected"); for (const no of engine.reject) no(new Error("omo_disconnected")); engine.reject.clear(); clock.at(50, () => { jobs.push(Promise.resolve(hub.onOmoStatus("ready"))); }); } });
		let at = 0; const jobs: Promise<unknown>[] = [];
		c.texts.forEach((t, i) => { at += c.gaps[i] ?? 0; clock.at(at, () => { jobs.push(hub.sendText("main", t, src, "owner").catch(() => {})); }); });
		await clock.drain(); await Promise.allSettled(jobs);
		const label = (t: string) => c.texts.findIndex((x) => t.includes(x)) + 1;
		const sent = engine.prompts.slice(base).map((p) => label(p.text));
		const fresh = events.slice(mark);
		const accepted = fresh.filter((e) => e.type === "message.user").map((e) => label(e.data.text));
		const input = fresh.filter((e) => e.type === "main.input").map((e) => label(String(e.data.wire_message)));
		const blocked = fresh.filter((e) => e.type === "agent.collaboration.blocked").length;
		store.close?.();
		return { accepted: accepted.join(""), input: input.join(""), sent: sent.join(""), blocked, stale: engine.stale, releases: engine.log.filter((l) => l.includes("resume_session")).length };
	} finally { rmSync(dir, { recursive: true, force: true }); }
}

const T = ["alpha", "bravo", "charlie"];
const seeded = (seed: number, max: number): Delay => { const table = new Map<string, number>(); return (type, name, nth) => { const k = type + (name ?? "") + nth; if (!table.has(k)) { let h = seed; for (const ch of k) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); table.set(k, 1 + Math.floor(rng(h)() * max)); } return table.get(k)!; }; };
const out: any = {};
const scen: [string, any][] = [
	["idle closed", { state: "idle", change: "closed" }], ["answering closed", { state: "answering", change: "closed" }],
	["idle reconnect", { state: "idle", change: "reconnect" }], ["answering reconnect", { state: "answering", change: "reconnect" }], ["opening reconnect", { state: "opening", change: "reconnect" }],
	["idle stop lifted", { state: "idle", stop: true }], ["answering stop lifted", { state: "answering", stop: true }],
];
for (const [name, s] of scen) for (const spread of ["burst", "typed"]) {
	const t = { runs: 0, inOrder: 0, wrongOrder: 0, lost: 0, twice: 0, releases: 0, stale: 0, orders: {} as Record<string, number> };
	for (let seed = 1; seed <= 120; seed++) {
		const r = rng(seed * 104729);
		const gaps = spread === "burst" ? [0, 0, 0] : [0, 50 + Math.floor(r() * 500), 50 + Math.floor(r() * 500)];
		const at = 1 + Math.floor(r() * 900);
		const x = await run({ state: s.state, delay: seeded(seed, 400), gaps, texts: T, bindOn: true, ...(s.change ? { change: { at, kind: s.change } } : {}), ...(s.stop ? { stop: true } : {}) });
		t.runs++; const got = new Set(x.sent); if (x.sent.length > got.size) t.twice++; if (got.size < 3) t.lost++;
		const once = [...got].join(""); if (once !== [...once].sort().join("")) t.wrongOrder++; else if (got.size === 3) t.inOrder++;
		t.releases += x.releases; t.stale += x.stale; t.orders[x.sent] = (t.orders[x.sent] ?? 0) + 1;
	}
	out[name + " | " + spread] = t;
}
console.log(JSON.stringify(out));
process.exit(0);
