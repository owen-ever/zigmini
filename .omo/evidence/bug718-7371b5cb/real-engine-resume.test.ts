// Bug 718, real gateway, bridge and engine in isolated homes. Who runs the second message before the first: the engine, or the gateway's own
// resume_queued_input (src/hub.ts reconcileMainUsers), sent when a message was queued while the first one is still starting?
// Same burst twice: as today, and with only that command lost on its way to the engine.
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";
const ROUNDS = Number(process.env.ROUNDS ?? 20), OUT = process.env.OUT!;
let server: InboxServer, web: InboxSocket, serial = 0; const out: Record<string, unknown[]> = {};
beforeAll(async () => { server = await startInboxServer({ rpcFaults: true }); web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws"); }, 120_000);
afterAll(async () => { writeFileSync(OUT, JSON.stringify(out, null, 1)); await web?.close().catch(() => {}); await server?.stop(); }, 60_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const path = () => String(server.rpcCommands.filter((f) => f.type === "open_session").at(-1)?.sessionPath ?? server.mainPath);
const users = (words: string[]) => readFileSync(path(), "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).filter((r) => r.type === "message" && r.message?.role === "user").map((r) => words.findIndex((w) => JSON.stringify(r.message.content).includes(w)) + 1).filter((n) => n > 0);
async function round(name: string) {
	const id = ++serial, words = ["a", "b", "c", "d"].map((x) => `resume-${id}-${x}`), mark = server.rpcWire.length, seen = web.events.length;
	for (const w of words) web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text: w } }));
	for (let i = 0; i < 200 && users(words).length < words.length; i++) await sleep(50);
	const frames = server.rpcWire.slice(mark), n = (t: unknown) => words.findIndex((w) => String(t).includes(w)) + 1;
	const prompts = frames.filter((f) => f.direction === "gateway-to-native" && f.frame.type === "prompt" && n(f.frame.message) > 0), t0 = prompts[0]!.at;
	const by = new Map(prompts.map((f) => [f.frame.id, n(f.frame.message)])), client = new Map(prompts.map((f) => [f.frame.clientInputId, n(f.frame.message)]));
	const steps = frames.flatMap((f) => {
		const at = `${f.at - t0}ms`;
		if (f.direction === "gateway-to-native" && f.frame.type === "prompt" && by.has(f.frame.id)) return [`${at} prompt ${by.get(f.frame.id)}`];
		if (f.direction === "gateway-to-native" && f.frame.type === "resume_queued_input") return [`${at} RESUME ${client.get(f.frame.clientInputId) ?? "?"}`];
		if (f.direction === "native-to-gateway" && f.frame.type === "response" && by.has(f.frame.id)) return [`${at} answer ${by.get(f.frame.id)} ${(f.frame.data as any)?.disposition}`];
		if (f.direction === "native-to-gateway" && (f.frame.type === "agent_start" || f.frame.type === "queued_input_resume")) return [`${at} ${f.frame.type} ${f.frame.disposition ?? ""}`.trim()];
		return []; });
	const row = { wire: prompts.map((f) => n(f.frame.message)).join(""), file: users(words).join(""), resumes: steps.filter((s) => s.includes("RESUME")).length, steps };
	(out[name] ??= []).push(row); console.log(name, JSON.stringify(row));
	await web.wait((e) => e.type === "turn.completed", seen, 15_000).catch(() => {}); await sleep(300);
}
const report = (name: string) => { const rows = out[name] as { wire: string; file: string; resumes: number }[];
	console.log("SUMMARY", name, `engine kept the wire order ${rows.filter((r) => r.file === r.wire).length} of ${rows.length}; rounds with a resume ${rows.filter((r) => r.resumes > 0).length}; all four recorded ${rows.filter((r) => r.file.length === 4).length}`); expect(rows.length).toBe(ROUNDS); };
test("as today", async () => { for (let i = 0; i < ROUNDS; i++) await round("as today"); report("as today"); }, 300_000);
test("resume_queued_input lost", async () => {
	const lost = server.faults.add({ type: "resume_queued_input", action: "drop" });
	for (let i = 0; i < ROUNDS; i++) await round("resume_queued_input lost"); report("resume_queued_input lost"); console.log("DROPPED", lost.frames.length); lost.release();
}, 300_000);
