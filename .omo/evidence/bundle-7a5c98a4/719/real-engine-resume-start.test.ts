// Bug 718, engine side: real bridge and engine in isolated homes, no gateway. A second input is queued while the engine starts a turn,
// and resume_queued_input asks for it at once, as the gateway of 3.0.2-beta did. Which of the two does the model read first?
// usage: OUT=<file.json> bun test ./<this file> --timeout 600000        (ROUNDS: rounds of each case, default 10)
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { OmoEvent } from "../../../../src/omo/client.ts";
import { startHarness, type Harness } from "../../../../test/contract/harness.ts";

const ROUNDS = Number(process.env.ROUNDS ?? 10), OUT = process.env.OUT!;
const out: Record<string, Row[]> = {}, events: OmoEvent[] = [];
interface Row { readonly answers: string; readonly resume: string; readonly outcome: string; readonly order: string }
let h: Harness, sessionId: string, serial = 0;
beforeAll(async () => {
	h = await startHarness({ modelFixture: join(import.meta.dir, "slow-model.ts"), extensions: [join(import.meta.dir, "hold-start.ts")], onEvent: (event) => { events.push(event); } });
	({ sessionId } = await h.omo.command<{ sessionId: string }>("open_session", { sessionPath: join(h.sessionDir, "resume-start.jsonl"), cwd: h.workDir }));
	await turn("warm up");
}, 180_000);
afterAll(async () => { writeFileSync(OUT, JSON.stringify(out, null, 1)); await h?.stop(); }, 60_000);

async function until<T>(label: string, read: () => T | undefined | Promise<T | undefined>, limitMs = 20_000): Promise<T> {
	for (const end = Date.now() + limitMs; Date.now() < end;) { const found = await read(); if (found !== undefined) return found; await Bun.sleep(10); }
	throw new Error(`resume_start_timeout:${label}: ${JSON.stringify(users().map((text) => text.slice(0, 300)))} ${JSON.stringify(events.slice(-6).map((event) => event.type))}`);
}
/** What the user said in the last request of this session; other sessions of the engine (its memory extension) ask the same model. */
const users = () => ((h.fakeModelRequests() as unknown as { event: string; messages?: { role: string; text: string }[] }[])
	.filter((line) => line.event === "request" && line.messages!.some((message) => message.text.includes("warm up"))).at(-1)?.messages ?? [])
	.filter((message) => message.role === "user").map((message) => message.text);
const idle = () => until("idle", async () => {
	const state = await h.omo.command<{ isStreaming: boolean; pendingMessageCount: number }>("get_state", { sessionId });
	return !state.isStreaming && state.pendingMessageCount === 0 ? true : undefined;
});
const prompt = (text: string) => h.omo.command<{ disposition?: string }>("prompt", { sessionId, message: text, streamingBehavior: "steer", clientInputId: crypto.randomUUID() });
async function turn(text: string): Promise<void> { await prompt(text); await until(text, () => users().some((said) => said.includes(text)) ? true : undefined); await idle(); }
const epoch = () => String(events.filter((event) => event.type === "queue_update").at(-1)?.queueEpoch);

/** `first` starts a turn; the second input is queued meanwhile and resumed at once. */
async function round(name: string, first: (word: string) => Promise<{ disposition?: string } | undefined>, held: boolean): Promise<void> {
	const key = `s${++serial}`, words = [`${key}-first`, `${key}-second`], hold = join(h.workDir, "hold-start"), mark = events.length;
	if (held) writeFileSync(hold, "");
	const id = crypto.randomUUID();
	const started = first(words[0]!);
	// Two commands sent at the same moment may enter the engine in either order; the first one is to be the one that starts.
	await Bun.sleep(10);
	const second = await h.omo.command<{ disposition?: string }>("prompt", { sessionId, message: words[1], streamingBehavior: "steer", clientInputId: id });
	const resume = second.disposition === "queued" ? (await h.omo.command<{ disposition: string }>("resume_queued_input", { sessionId, clientInputId: id, queueEpoch: epoch() })).disposition : "not asked";
	const one = await started;
	await until("both read", () => words.every((word) => users().some((said) => said.includes(word))) ? true : undefined);
	rmSync(hold, { force: true });
	await idle();
	// Two messages in a row reach a model of this kind as one.
	const said = users().join("\n"), at = words.map((word) => said.indexOf(word));
	const row = { answers: `${one?.disposition ?? "-"},${second.disposition}`, resume, order: at[0]! < at[1]! ? "first,second" : "second,first",
		outcome: String(events.slice(mark).filter((event) => event.type === "queued_input_resume").map((event) => event.disposition).join(",") || "-") };
	(out[name] ??= []).push(row);
	console.log(name, JSON.stringify(row));
}
const notice = (word: string) => h.omo.command<{ disposition?: string }>("send_custom_message", { sessionId, customType: "zgw.work_update", display: false, triggerTurn: true, deliverAs: "followUp", content: word });
for (const [name, first, held] of [
	["a message starts the turn", prompt, false], ["a message starts the turn, start held 400 ms", prompt, true],
	["a work notice starts the turn", notice, false], ["a work notice starts the turn, start held 400 ms", notice, true],
] as const) test(name, async () => {
	for (let index = 0; index < ROUNDS; index++) await round(name, first, held);
	expect(out[name]!.map((row) => row.order)).toEqual(Array.from({ length: ROUNDS }, () => "first,second"));
}, 300_000);

test("an input that a stop left in the queue is still resumed", async () => {
	const name = "after a stop";
	for (let index = 0; index < 3; index++) {
		const key = `s${++serial}`, id = crypto.randomUUID();
		await prompt(`${key}-first WRITE 50`);
		await until("writing", () => users().some((said) => said.includes(`${key}-first`)) ? true : undefined);
		const second = await h.omo.command<{ disposition?: string }>("prompt", { sessionId, message: `${key}-second`, streamingBehavior: "steer", clientInputId: id });
		await h.omo.command("abort", { sessionId });
		await until("stopped", async () => (await h.omo.command<{ isStreaming: boolean }>("get_state", { sessionId })).isStreaming ? undefined : true);
		const mark = events.length;
		const { disposition } = await h.omo.command<{ disposition: string }>("resume_queued_input", { sessionId, clientInputId: id, queueEpoch: epoch() });
		await until("resumed", () => users().some((said) => said.includes(`${key}-second`)) ? true : undefined);
		await idle();
		const row = { answers: `started,${second.disposition}`, resume: disposition, order: "first,second", outcome: String(events.slice(mark).filter((event) => event.type === "queued_input_resume").map((event) => event.disposition).join(",")) };
		(out[name] ??= []).push(row);
		console.log(name, JSON.stringify(row));
		expect(row.resume).toBe("scheduled");
	}
}, 120_000);
