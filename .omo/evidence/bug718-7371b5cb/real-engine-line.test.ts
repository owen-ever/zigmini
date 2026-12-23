// Bug 718, real gateway, bridge and engine in isolated homes. Which answer of the engine must a line wait for before it sends the next message?
// "sign": the engine's early queued frame. "receipt": the response with the disposition. "nothing": all at once, as the gateway does today. The test itself holds each next message back.
import { readFileSync, writeFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../../test/fixtures/inbox-server.ts";
const ROUNDS = Number(process.env.ROUNDS ?? 20), OUT = process.env.OUT!;
let server: InboxServer, web: InboxSocket, serial = 0; const out: Record<string, unknown[]> = {};
beforeAll(async () => { server = await startInboxServer({ rpcFaults: true }); web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws"); }, 120_000);
afterAll(async () => { writeFileSync(OUT, JSON.stringify(out, null, 1)); await web?.close().catch(() => {}); await server?.stop(); }, 60_000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const path = () => String(server.rpcCommands.filter((f) => f.type === "open_session").at(-1)?.sessionPath ?? server.mainPath);
const users = (words: string[]) => { let text = ""; try { text = readFileSync(path(), "utf8"); } catch { return []; }
	return text.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).filter((r) => r.type === "message" && r.message?.role === "user").map((r) => words.findIndex((w) => JSON.stringify(r.message.content).includes(w)) + 1).filter((n) => n > 0); };
async function round(name: string, waitFor: "sign" | "receipt" | "nothing", start: "idle" | "answering" | "new session") {
	const id = ++serial, words = ["a", "b", "c", "d"].map((x) => `line-${id}-${x}`), mark = server.rpcWire.length, seen = web.events.length;
	const say = (text: string) => web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } }));
	const wire = () => server.rpcWire.slice(mark);
	const sent = (w: string) => wire().find((f) => f.direction === "gateway-to-native" && f.frame.type === "prompt" && String(f.frame.message).includes(w));
	const answer = (w: string, kind: "sign" | "receipt") => { const p = sent(w); return p && wire().find((f) => f.direction === "native-to-gateway" && (kind === "sign" ? f.frame.type === "queued" && f.frame.for_request === p.frame.id : f.frame.type === "response" && f.frame.id === p.frame.id)); };
	if (start === "answering") { const began = server.waitRpc("turn", (e) => e.type === "agent_start"); say(`before-${id}`); await began; }
	if (start === "new session") web.socket.send(JSON.stringify({ type: "conversation.rotate", conv: "main" }));
	for (const w of words) { say(w); if (waitFor !== "nothing") for (const end = Date.now() + 20_000; !answer(w, waitFor) && Date.now() < end;) await sleep(1); }
	for (let i = 0; i < 300 && users(words).length < words.length; i++) await sleep(50);
	// What the model was given: the last request that names any of the words, in the order of its messages.
	const asked = server.harness.fakeModelRequests().map((q) => q.userMessages.flatMap((t) => words.map((w, i) => ({ n: i + 1, at: t.indexOf(w) })).filter((f) => f.at >= 0).sort((p, r) => p.at - r.at).map((f) => f.n))).filter((s) => s.length > 0);
	const wireOrder = wire().filter((f) => f.direction === "gateway-to-native" && f.frame.type === "prompt").map((f) => words.findIndex((w) => String(f.frame.message).includes(w)) + 1).filter((n) => n > 0);
	const lines = (out[name]?.length ?? 0) > 0 ? undefined : readFileSync(path(), "utf8").split("\n").filter(Boolean).slice(-40).map((l) => JSON.parse(l)).map((r) => [r.type, r.customType ?? r.message?.role ?? "", words.map((w, i) => (l => l.includes(w))(JSON.stringify(r)) ? i + 1 : "").join(""), r.timestamp].join(" "));
	const row = { wire: wireOrder.join(""), file: users(words).join(""), modelSaw: (asked.at(-1) ?? []).join(""), firstAsked: (asked[0] ?? []).join(""), signMs: words.map((w) => answer(w, "sign") && answer(w, "sign")!.at - sent(w)!.at), receiptMs: words.map((w) => answer(w, "receipt") && answer(w, "receipt")!.at - sent(w)!.at),
		how: words.map((w) => (answer(w, "receipt")?.frame.data as any)?.disposition ?? answer(w, "receipt")?.frame.error).join(" "), lines };
	(out[name] ??= []).push(row); console.log(name, JSON.stringify({ ...row, lines: undefined }));
	await web.wait((e) => e.type === "turn.completed", seen, 15_000).catch(() => {}); await sleep(300);
}
for (const start of ["idle", "answering", "new session"] as const) for (const waitFor of ["nothing", "sign", "receipt"] as const) test(`${start}, waits for ${waitFor}`, async () => {
	const name = `${start}, waits for ${waitFor}`; for (let i = 0; i < ROUNDS; i++) await round(name, waitFor, start);
	const rows = out[name] as { file: string }[]; console.log("SUMMARY", name, `right order ${rows.filter((r) => r.file === "1234").length} of ${rows.length}`); expect(rows.length).toBe(ROUNDS);
}, 600_000);
