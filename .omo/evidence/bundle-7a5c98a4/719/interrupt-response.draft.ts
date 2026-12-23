// Draft of the unit tests of bug 719, for the engine patch that goes on top of revision 24 (design.md). It drives the engine's own Agent
// (pi-agent-core) with a scripted model; no engine process, no model. Run: bun interrupt-response.draft.ts <engine node_modules>
// Without the patch the new behaviour fails and the kept behaviour passes.
import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";

const modules = process.argv[2]!;
const { Agent } = await import(join(modules, "@earendil-works/pi-agent-core/dist/public-entry.js"));
const { AssistantMessageEventStream } = await import(join(modules, "@earendil-works/pi-ai/dist/utils/event-stream.js"));

type Block = { type: "text"; text: string } | { type: "thinking"; thinking: string; thinkingSignature?: string } | { type: "toolCall"; id: string; name: string; arguments: object };
interface Request { readonly context: { role: string; text: string; stopReason?: string }[]; readonly signal: AbortSignal; write(block: Block): Promise<void>; end(stopReason?: string): Promise<void> }

const turns = async (count = 20) => { for (let i = 0; i < count; i++) await new Promise<void>((resolve) => setImmediate(resolve)); };
const textOf = (content: unknown) => typeof content === "string" ? content : (content as Block[]).map((block) => block.type === "text" ? block.text : `<${block.type}>`).join("");
const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });

function rig() {
	const requests: Request[] = [];
	const tool = { started: Promise.withResolvers<AbortSignal>(), finish: Promise.withResolvers<void>() };
	const streamFn = (model: { api: string; provider: string; id: string }, context: { messages: { role: string; content: unknown; stopReason?: string }[] }, options: { signal: AbortSignal }) => {
		const stream = new AssistantMessageEventStream();
		const partial = { role: "assistant", content: [] as Block[], api: model.api, provider: model.provider, model: model.id, stopReason: "stop", timestamp: Date.now(),
			usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		stream.push({ type: "start", partial });
		options.signal.addEventListener("abort", () => stream.push({ type: "error", reason: "aborted", error: { ...partial, stopReason: "aborted", errorMessage: "Request was aborted" } }), { once: true });
		requests.push({ signal: options.signal,
			context: context.messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, text: textOf(m.content), ...(m.stopReason ? { stopReason: m.stopReason } : {}) })),
			async write(block) {
				const contentIndex = partial.content.push(block) - 1;
				const kind = block.type === "toolCall" ? "toolcall" : block.type;
				stream.push({ type: `${kind}_start`, contentIndex, partial });
				await turns();
			},
			async end(stopReason = "stop") { stream.push({ type: "done", reason: stopReason, message: { ...partial, stopReason } }); stream.end?.(); await turns(); },
		});
		return stream;
	};
	const agent = new Agent({ streamFn, initialState: { model: { id: "m", provider: "p", api: "a", input: ["text"], reasoning: false }, systemPrompt: "", thinkingLevel: "off", messages: [],
		tools: [{ name: "run", label: "run", description: "runs", parameters: { type: "object", properties: {} },
			execute: async (_id: string, _args: unknown, signal: AbortSignal) => { tool.started.resolve(signal); await tool.finish.promise; return { content: [{ type: "text", text: "ran" }], details: {} }; } }] } });
	const run = agent.prompt("go") as Promise<void>;
	const owner = (text: string) => agent.steer(user(text), { interruptResponse: true });
	const other = (text: string) => agent.steer(user(text));
	return { agent, requests, tool, run, owner, other };
}

const CALL: Block = { type: "toolCall", id: "t1", name: "run", arguments: {} };
const TESTS: readonly { readonly name: string; readonly now: "fails" | "passes"; readonly run: () => Promise<void> }[] = [
	{ name: "a message of the owner ends the answer being written and is read at once, and the written part stays", now: "fails", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write({ type: "text", text: "half an ans" });
		t.owner("stop that");
		await turns();
		strictEqual(t.requests.length, 2, "the next request starts without the end of the first answer");
		ok(t.requests[0]!.signal.aborted, "the first request is ended");
		deepStrictEqual(t.requests[1]!.context, [{ role: "user", text: "go" }, { role: "assistant", text: "half an ans", stopReason: "stop" }, { role: "user", text: "stop that" }]);
		await t.requests[1]!.end();
		await t.run;
	} },
	{ name: "an answer that had only unsigned thinking leaves no empty message", now: "fails", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write({ type: "thinking", thinking: "hmm" });
		t.owner("stop that");
		await turns();
		strictEqual(t.requests.length, 2);
		deepStrictEqual(t.requests[1]!.context, [{ role: "user", text: "go" }, { role: "user", text: "stop that" }]);
		await t.requests[1]!.end();
		await t.run;
	} },
	{ name: "after one interruption the next answer is written to its end", now: "fails", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write({ type: "text", text: "a" });
		t.owner("one");
		await turns();
		strictEqual(t.requests.length, 2);
		await t.requests[1]!.write({ type: "text", text: "b" });
		t.owner("two");
		t.owner("three");
		await turns();
		strictEqual(t.requests.length, 2);
		ok(!t.requests[1]!.signal.aborted, "messages that keep coming never leave the owner without a finished answer");
		await t.requests[1]!.end();
		strictEqual(t.requests.length, 3);
		for (let i = 2; i < t.requests.length; i++) await t.requests[i]!.end();
		await t.run;
	} },
	{ name: "a running tool is never stopped", now: "passes", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write(CALL);
		await t.requests[0]!.end("toolUse");
		const signal = await t.tool.started.promise;
		t.owner("stop that");
		await turns();
		ok(!signal.aborted);
		strictEqual(t.requests.length, 1, "the message waits for the tool");
		t.tool.finish.resolve();
		await turns(60);
		deepStrictEqual(t.requests[1]!.context.map((m) => m.role), ["user", "assistant", "toolResult", "user"]);
		await t.requests[1]!.end();
		await t.run;
	} },
	{ name: "a tool call being written is finished and run", now: "passes", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write({ type: "text", text: "I will run it" });
		await t.requests[0]!.write(CALL);
		t.owner("stop that");
		await turns();
		ok(!t.requests[0]!.signal.aborted, "the call would be lost");
		t.tool.finish.resolve();
		await t.requests[0]!.end("toolUse");
		await turns(60);
		strictEqual(t.requests.length, 2);
		await t.requests[1]!.end();
		await t.run;
	} },
	{ name: "an input that is not the owner's message waits for the answer", now: "passes", async run() {
		const t = rig();
		await turns();
		await t.requests[0]!.write({ type: "text", text: "a" });
		t.other("a work reported");
		await turns();
		ok(!t.requests[0]!.signal.aborted);
		strictEqual(t.requests.length, 1);
		await t.requests[0]!.end();
		strictEqual(t.requests.length, 2);
		await t.requests[1]!.end();
		await t.run;
	} },
];

let unexpected = 0;
for (const test of TESTS) {
	let result = "passes", why = "";
	try { await Promise.race([test.run(), new Promise((_, no) => setTimeout(() => no(new Error("no end within 3 s")), 3000))]); }
	catch (error) { result = "fails"; why = ` :: ${String((error as Error).message).split("\n")[0]}`; }
	if (result !== test.now) unexpected += 1;
	console.log(`${result === test.now ? "as expected" : "UNEXPECTED"} (${result}) ${test.name}${why}`);
}
console.log(`unpatched engine: ${unexpected} unexpected of ${TESTS.length}`);
process.exit(0);
