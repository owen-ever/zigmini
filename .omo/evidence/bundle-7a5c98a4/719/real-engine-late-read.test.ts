// Bug 719, real gateway, bridge and engine in isolated homes: when does the model read a message that the owner sends while main works?
// usage: OUT=<file.json> bun test ./<this file> --timeout 600000        (ROUNDS: rounds of each case, default 3)
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { connectInboxSocket, startInboxServer, type InboxServer, type InboxSocket } from "../../../../test/fixtures/inbox-server.ts";

interface Line { readonly id: number; readonly event: "request" | "written" | "closed"; readonly at: number; readonly words?: number; readonly messages?: readonly { role: string; text: string; calls?: string[]; result?: string }[] }
const ROUNDS = Number(process.env.ROUNDS ?? 3), OUT = process.env.OUT!;
const out: Record<string, unknown[]> = {};
let server: InboxServer, web: InboxSocket, scratch: string, serial = 0;
beforeAll(async () => {
	scratch = mkdtempSync(join(tmpdir(), "zgw-late-read-"));
	server = await startInboxServer({ modelFixture: join(import.meta.dir, "slow-model.ts"), env: { ZGW_OMO_PERMISSION_PRESET: "full-access" } });
	web = await connectInboxSocket(server.webUrl.replace("http:", "ws:") + "/ws");
	// The engine adds its onboarding text to the first message of a new home.
	say("warm up");
	await web.wait((event) => event.type === "turn.completed", 0, 60_000);
}, 180_000);
afterAll(async () => {
	writeFileSync(OUT, JSON.stringify(out, null, 1));
	await web?.close().catch(() => {});
	await server?.stop();
	rmSync(scratch, { recursive: true, force: true });
}, 60_000);

const lines = (): Line[] => existsSync(server.harness.fakeModelLog) ? readFileSync(server.harness.fakeModelLog, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as Line) : [];
async function until<T>(label: string, read: () => T | undefined, limitMs = 40_000): Promise<T> {
	for (const end = Date.now() + limitMs; Date.now() < end;) { const found = read(); if (found !== undefined) return found; await Bun.sleep(20); }
	throw new Error(`late_read_timeout:${label}`);
}
const say = (text: string) => { web.socket.send(JSON.stringify({ type: "input.text", conv: "main", data: { text } })); return Date.now(); };
/** A request of main with this word. The engine's memory extension asks the same model and quotes main's conversation, with the ids of its messages. */
const ofMain = (line: Line, word: string) => line.event === "request" && line.messages!.some((message) => message.role === "user" && message.text.includes(word) && !message.text.includes("source_message_id"));
const asked = (word: string) => lines().find((line) => ofMain(line, word));
const ended = (id: number) => lines().find((line) => line.id === id && line.event !== "request");

/** The owner's first message starts `script`; `later` messages follow `after` ms into the answer (or the running tool). */
async function round(name: string, script: (file: string) => string, later: number, after = 1000): Promise<Record<string, unknown>> {
	const key = `r${++serial}`, file = join(scratch, `${key}.txt`), mark = web.events.length;
	say(`${key}-first ${script(file)}`);
	const first = await until("first request", () => asked(`${key}-first`));
	if (name.startsWith("a running tool")) await until("tool started", () => existsSync(file) ? true : undefined);
	await Bun.sleep(after);
	const sent = Array.from({ length: later }, (_, index) => ({ word: `${key}-later${index + 1}`, at: say(`${key}-later${index + 1} please`) }));
	const read = [];
	for (const { word, at } of sent) read.push({ word, request: await until(word, () => asked(word)), sentAt: at });
	const firstEnd = await until("first end", () => ended(first.id));
	await until("last answer", () => ended(read.at(-1)!.request.id));
	await web.wait((event) => event.type === "turn.completed", mark, 20_000).catch(() => {});
	await Bun.sleep(500);
	// The engine lets a cell run on in the background when a message waits; its end comes later.
	if (/^(TOOL|CALL) /.test(script(file))) await until("tool ended", () => existsSync(file) && readFileSync(file, "utf8").includes("end ") ? true : undefined, 10_000);
	const tool = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
	const toolAt = (what: string) => tool.filter((line) => line.startsWith(what)).map((line) => Number(line.split(" ")[1]) - first.at);
	const own = lines().filter((line) => ofMain(line, `${key}-first`));
	const last = own.at(-1)!;
	const row = {
		sentMs: sent.map((message) => message.at - first.at),
		waitedMs: read.map((message) => message.request.at - message.sentAt),
		firstAnswer: { how: firstEnd.event, words: firstEnd.words, ms: firstEnd.at - first.at },
		requests: own.length, cutAnswers: own.filter((line) => ended(line.id)?.event === "closed").length, lastAnswer: ended(read.at(-1)!.request.id)!.event,
		toolStartMs: toolAt("start"), toolEndMs: toolAt("end"),
		conversation: last.messages!.slice(last.messages!.findIndex((message) => message.text.includes(`${key}-first`)))
			.map((message) => `${message.role}${message.calls ? `[calls ${message.calls.length}]` : ""}${message.result ? "[result]" : ""}: ${message.text.replaceAll(file, "<file>").slice(-90).replaceAll("\n", " ")}`),
	};
	(out[name] ??= []).push(row);
	console.log(name, JSON.stringify(row));
	return row;
}
const each = (name: string, check: (row: any) => void, script: (file: string) => string, later = 1, after = 1000) =>
	test(name, async () => { const rows = []; for (let index = 0; index < ROUNDS; index++) rows.push(await round(name, script, later, after)); rows.forEach(check); }, 600_000);

each("an answer being written", (row) => { expect(row.waitedMs[0]).toBeLessThan(1500); expect(row.conversation[1]).toMatch(/^assistant: .*word\d+/); }, () => "WRITE 60");
each("only thinking so far", (row) => expect(row.waitedMs[0]).toBeLessThan(1500), () => "THINK 60");
each("a running tool is not cut and runs once", (row) => { expect(row.toolStartMs).toHaveLength(1); expect(row.toolEndMs).toHaveLength(1); expect(row.toolEndMs[0] - row.toolStartMs[0]).toBeGreaterThanOrEqual(2950); expect(row.waitedMs[0]).toBeLessThan(3500); }, (file) => `TOOL ${file}`);
each("a tool call being written is finished and runs once", (row) => { expect(row.toolStartMs).toHaveLength(1); expect(row.toolEndMs).toHaveLength(1); }, (file) => `CALL ${file}`);
each("three messages in a row", (row) => { expect(row.waitedMs[0]).toBeLessThan(1500); expect(row.cutAnswers).toBeLessThanOrEqual(2); expect(row.lastAnswer).toBe("written"); }, () => "WRITE 60", 3);
