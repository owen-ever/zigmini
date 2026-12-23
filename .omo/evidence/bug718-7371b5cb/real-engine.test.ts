// Bug 718, real gateway, bridge and engine in isolated homes (test/fixtures/inbox-server.ts). Written before main allowed the run.
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, test } from "bun:test";
import { connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";
const ROUNDS = Number(process.env.ROUNDS ?? 10), OUT = process.env.OUT!;
let server: InboxServer, web: InboxSocket, serial = 0; const out: Record<string, unknown[]> = {};
beforeAll(async () => { server = await startInboxServer({ rpcFaults: true }); web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws"); }, 120_000);
afterAll(async () => { writeFileSync(OUT, JSON.stringify(out, null, 1)); await web?.close().catch(() => {}); await server?.stop(); }, 60_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const path = () => { const opens = server.rpcCommands.filter((f) => f.type === "open_session"); return String(opens.at(-1)?.sessionPath ?? server.mainPath); };
const users = (words: string[]) => { let text = ""; try { text = readFileSync(path(), "utf8"); } catch { return []; }
	return text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).filter((r) => r.type === "message" && r.message?.role === "user").map((r) => words.findIndex((w) => JSON.stringify(r.message.content).includes(w)) + 1).filter((n) => n > 0); };
async function round(name: string, gaps: number[], around?: (send: () => Promise<void>, words: string[]) => Promise<void>) {
	const id = ++serial, words = gaps.map((_, i) => `order-${id}-${"abcdefg"[i]}`), mark = server.rpcWire.length;
	const send = async (from = 0, to = words.length) => { for (let i = from; i < to; i++) { if (gaps[i]) await sleep(gaps[i]!); web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: words[i] } })); } };
	if (around) await around(send as any, words); else await send();
	for (let i = 0; i < 300 && users(words).length < words.length; i++) await sleep(100);
	const frames = server.rpcWire.slice(mark), label = (t: unknown) => words.findIndex((w) => String(t).includes(w)) + 1;
	const prompts = frames.filter((f) => f.direction === "gateway-to-native" && f.frame.type === "prompt").map((f) => ({ id: f.frame.id, n: label(f.frame.message), at: f.at })).filter((p) => p.n > 0);
	const answers = frames.filter((f) => f.direction === "native-to-gateway" && f.frame.type === "response").flatMap((f) => { const p = prompts.find((x) => x.id === f.frame.id); return p ? [{ n: p.n, at: f.at, ms: f.at - p.at, how: (f.frame.data as any)?.disposition ?? f.frame.error }] : []; });
	// The engine's early "I have it" frame: { type: "queued", for_request } right after its door (session-router-observation.js).
	const signs = frames.filter((f) => f.direction === "native-to-gateway" && f.frame.type === "queued").flatMap((f) => { const p = prompts.find((x) => x.id === f.frame.for_request); return p ? [{ n: p.n, ms: f.at - p.at }] : []; });
	const row = { wire: prompts.map((p) => p.n).join(""), signs: signs.map((s) => s.n + ":" + s.ms + "ms").join(" "), accepted: answers.map((a) => a.n + ":" + a.how + ":" + a.ms + "ms").join(" "), file: users(words).join(""), spreadMs: prompts.length ? prompts.at(-1)!.at - prompts[0]!.at : null };
	(out[name] ??= []).push(row); console.log(name, JSON.stringify(row));
	await web.wait((e) => e.type === "turn.completed", Math.max(0, web.events.length - 3), 15_000).catch(() => {}); await sleep(400);
}
const each = (name: string, gaps: number[], around?: any) => test(name, async () => { for (let i = 0; i < ROUNDS; i++) await round(name, gaps, around); }, 600_000);
each("open and idle, together", [0, 0, 0]);
each("open and idle, 50 ms apart", [0, 50, 50]);
each("open and idle, 300 ms apart", [0, 300, 300]);
each("new session, together", [0, 0, 0], async (send: any) => { web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" })); await send(); });
each("new session, 200 ms apart", [0, 200, 200], async (send: any) => { web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" })); await send(); });
each("answering, together", [0, 0, 0, 0], async (send: any) => { await send(0, 1); await server.waitRpc("turn", (e) => e.type === "agent_start"); await send(1, 4); });
each("engine link back, 3 stored and 2 new", [0, 0, 0, 0, 0], async (send: any) => { await server.faults.sever(async () => { await sleep(100); await send(0, 3); await sleep(100); }); await send(3, 5); });
