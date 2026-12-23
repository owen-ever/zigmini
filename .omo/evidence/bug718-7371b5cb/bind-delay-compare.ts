
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const root = process.argv[2]!;
const { Hub } = await import(join(root, "src/hub.ts"));
const { Store } = await import(join(root, "src/store.ts"));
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
	prompts: { id: unknown; text: string }[] = []; counts = new Map<string, number>(); sessionPath = ""; n = 0; log: string[] = [];
	constructor(readonly clock: Clock, readonly delay: Delay, readonly streaming: boolean) {}
	command(type: string, params: any = {}): Promise<unknown> {
		const name = params.name as string | undefined, key = type + ":" + (name ?? "");
		const nth = (this.counts.get(key) ?? 0) + 1; this.counts.set(key, nth);
		if (type === "prompt") this.prompts.push({ id: params.clientInputId, text: String(params.message) });
		this.log.push(this.clock.now + " " + key + "#" + nth);
		if (type === "open_session") { this.sessionPath = String(params.sessionPath); }
		return new Promise((resolve) => this.clock.at(this.delay(type, name, nth), () => resolve(this.answer(type, name, params))));
	}
	answer(type: string, name: string | undefined, params: any): unknown {
		const state = { sessionId: "native-1", sessionFile: this.sessionPath, isStreaming: this.streaming, clientInputIdentity: true, pendingQuestions: [], autoCompactionEnabled: true };
		if (type === "open_session") return { sessionId: "rpc-1", state };
		if (type === "get_state") return { ...state, model: { provider: "p", id: "m" } };
		if (type === "list_sessions") return { sessions: [{ sessionId: "rpc-1", sessionPath: this.sessionPath, status: "open" }] };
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
export async function run(c: { state: "opening" | "idle" | "answering"; delay: Delay; texts: string[]; gaps: number[]; bindOn: boolean }) {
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
		let at = 0; const jobs: Promise<unknown>[] = [];
		c.texts.forEach((t, i) => { at += c.gaps[i] ?? 0; clock.at(at, () => { jobs.push(hub.sendText("main", t, src, "owner")); }); });
		await clock.drain(); await Promise.all(jobs);
		const label = (t: string) => c.texts.findIndex((x) => t.includes(x)) + 1;
		const sent = engine.prompts.slice(base).map((p) => label(p.text));
		const fresh = events.slice(mark);
		const accepted = fresh.filter((e) => e.type === "message.user").map((e) => label(e.data.text));
		const input = fresh.filter((e) => e.type === "main.input").map((e) => label(String(e.data.wire_message)));
		const blocked = fresh.filter((e) => e.type === "agent.collaboration.blocked").length;
		store.close?.();
		return { accepted: accepted.join(""), input: input.join(""), sent: sent.join(""), blocked };
	} finally { rmSync(dir, { recursive: true, force: true }); }
}
const T = ["alpha", "bravo", "charlie"];
const bindNth = (d: number[]): Delay => (type, name, nth) => name === "zgw.agent_collaboration_bind" ? d[nth - 1] ?? 1 : 1;
const stateNth = (d: number[]): Delay => (type, _n, nth) => type === "get_state" ? d[nth - 1] ?? 1 : 1;
const out: any = { fixed: {}, random: {} };
const cases: [string, Delay, number[], string[]][] = [
	["answers at once", () => 1, [0, 0, 0], T],
	["bind slow, same for all (500)", bindNth([500, 500, 500]), [0, 0, 0], T],
	["bind 900/500/10", bindNth([900, 500, 10]), [0, 0, 0], T],
	["bind 10/900/500", bindNth([10, 900, 500]), [0, 0, 0], T],
	["bind 900/10/500", bindNth([900, 10, 500]), [0, 0, 0], T],
	["handshake get_state 900/500/10", stateNth([900, 500, 10]), [0, 0, 0], T],
	["gap 100, bind 500 each", bindNth([500, 500, 500]), [0, 100, 100], T],
	["gap 100, handshake 500 each", stateNth([500, 500, 500]), [0, 100, 100], T],
	["gap 100, handshake 900/500/10", stateNth([900, 500, 10]), [0, 100, 100], T],
	["second is a skill command", () => 1, [0, 0, 0], ["alpha", "/skill:x bravo", "charlie"]],
	["first is a skill command", () => 1, [0, 0, 0], ["/skill:x alpha", "bravo", "charlie"]],
];
for (const state of ["opening", "idle", "answering"] as const) for (const [name, delay, gaps, texts] of cases)
	out.fixed[state + " | " + name] = await run({ state, delay, gaps, texts, bindOn: true });
for (const state of ["opening", "idle", "answering"] as const) for (const spread of ["burst", "typed"]) {
	const tally = { runs: 0, wrongSent: 0, wrongInput: 0, inputDiffersFromSent: 0, lostOrTwice: 0, sentOrders: {} as Record<string, number> };
	for (let seed = 1; seed <= 150; seed++) {
		const r = rng(seed * 7919), table = new Map<string, number>();
		const delay: Delay = (type, name, nth) => { const k = type + (name ?? "") + nth; if (!table.has(k)) { let h = seed; for (const ch of k) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); table.set(k, 1 + Math.floor(rng(h)() * 400)); } return table.get(k)!; };
		const gaps = spread === "burst" ? [0, 0, 0] : [0, 50 + Math.floor(r() * 500), 50 + Math.floor(r() * 500)];
		const x = await run({ state, delay, gaps, texts: T, bindOn: true });
		tally.runs++; if (x.sent !== "123") tally.wrongSent++; if (x.input !== "123") tally.wrongInput++; if (x.input !== x.sent) tally.inputDiffersFromSent++;
		if ([...x.sent].sort().join("") !== "123") tally.lostOrTwice++;
		tally.sentOrders[x.sent] = (tally.sentOrders[x.sent] ?? 0) + 1;
	}
	out.random[state + " | " + spread] = tally;
}
console.log(JSON.stringify(out));
process.exit(0);
