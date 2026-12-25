// Bug 719 on the Claude subscription path: the engine's agent loop and the real Claude Code program against a local fake Messages server.
// No account, no real model. What does Claude Code send after the owner's message ended an answer?
// usage: bun claude-code-interrupt.ts [without]        ("without": the engine without the patch owner-message-first)
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchedSource } from "../../../../test/fixtures/engine-source.ts";

type Block = { type: string; text?: string; thinking?: string };
type Wire = { messages: { role: string; content: string | Block[] }[] };
const ROOT = join(import.meta.dir, "../../../.."), without = Bun.argv[2] === "without";
const { tree } = await patchedSource(join(ROOT, "src"), ROOT, "senpi", "owner-message-first", { without });
const load = async (path: string) => await import(join(tree, path));
const SUB = "packages/coding-agent/src/core/extensions/builtin/anthropic-subscription";
const [{ Agent }, { openMemoryBatchStore }, { streamAnthropicSubscription }, { closeSession }, { installAmbientLane, resetScriptedSdk }, api] = await Promise.all([
	load("packages/agent/src/agent.ts"), load("packages/agent/src/execution/prepared/memory-batch-store.ts"), load(`${SUB}/stream.ts`), load(`${SUB}/session-registry.ts`),
	load("packages/coding-agent/test/helpers/anthropic-subscription-scripted-sdk.ts"), load("packages/coding-agent/test/helpers/anthropic-subscription-fake-messages-api.ts"),
]);
const event = (name: string, data: object) => `event: ${name}\ndata: ${JSON.stringify({ type: name, ...data })}\n\n`;
const usage = { input_tokens: 1, output_tokens: 1 };

/** The first answer: `opening` whole, then a block of 60 words, one every 50 ms. Every later answer is one word. */
async function scenario(name: string, opening: Block[], slow: "text" | "thinking"): Promise<void> {
	const requests: Wire[] = [], closed: number[] = [], waiting = Promise.withResolvers<void>();
	const server = createServer((request, response) => {
		let body = "";
		request.on("data", (part: Buffer) => { body += part.toString("utf8"); });
		request.on("end", async () => {
			const parsed = (body ? JSON.parse(body) : {}) as Partial<Wire>;
			if (request.method !== "POST" || !request.url?.startsWith("/v1/messages") || !parsed.messages) { response.writeHead(200, { "content-type": "application/json" }).end("{}"); return; }
			const index = requests.push(parsed as Wire) - 1;
			let open = true;
			response.on("close", () => { open = false; closed.push(index); });
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.write(event("message_start", { message: { id: `msg_${index}`, type: "message", role: "assistant", model: api.model.id, content: [], usage } }));
			let at = 0;
			const start = (type: string) => response.write(event("content_block_start", { index: at, content_block: type === "text" ? { type, text: "" } : { type, thinking: "", signature: "" } }));
			const delta = (type: string, text: string) => response.write(event("content_block_delta", { index: at, delta: type === "text" ? { type: "text_delta", text } : { type: "thinking_delta", thinking: text } }));
			const stop = () => { response.write(event("content_block_stop", { index: at })); at += 1; };
			for (const block of index === 0 ? opening : []) {
				start(block.type); delta(block.type, block.text ?? block.thinking ?? "");
				if (block.type === "thinking") response.write(event("content_block_delta", { index: at, delta: { type: "signature_delta", signature: "c2lnbmVk" } }));
				stop();
			}
			if (index === 0) {
				start(slow);
				for (let word = 1; word <= 60 && open; word++) { delta(slow, `word${word} `); if (word === 10) waiting.resolve(); await Bun.sleep(50); }
				stop();
			} else { start("text"); delta("text", "SECOND"); stop(); }
			response.end(event("message_delta", { delta: { stop_reason: "end_turn" }, usage }) + event("message_stop", {}));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-claude-interrupt-"))), cwd = join(root, "work"), sessionId = `interrupt-${name.replaceAll(" ", "-")}`;
	mkdirSync(cwd);
	installAmbientLane({ PATH: process.env.PATH ?? "", HOME: join(root, "home"), CLAUDE_CONFIG_DIR: join(root, "claude"), CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-fake", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" });
	process.env.CLAUDE_CODE_EXECUTABLE = api.claudeCodeExecutable;
	const model = { ...api.model, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
	const agent = new Agent({
		streamFn: (used: object, context: object, options: object) => streamAnthropicSubscription(used, context, { ...options, cwd, sessionId, streamKind: "main" }),
		batchStoreFactory: openMemoryBatchStore, getApiKey: () => "faux", initialState: { model, systemPrompt: "test", tools: [] },
	});
	const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: Date.now() });
	const run = agent.prompt("FIRST QUESTION") as Promise<void>;
	await waiting.promise;
	await Bun.sleep(300);
	const at = performance.now();
	agent.steer(user("OWNER MESSAGE"), { interruptResponse: true });
	while (requests.length < 2) await Bun.sleep(5);
	const waited = Math.round(performance.now() - at);
	await run;
	// One more turn: does the conversation of the program still hold together?
	await agent.prompt("THIRD QUESTION");
	const shown = (wire: Wire) => wire.messages.map((message) => ({ role: message.role, content: (typeof message.content === "string" ? [{ type: "text", text: message.content } as Block] : message.content)
		.map((block) => `${block.type}: ${(block.text ?? block.thinking ?? "").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "<reminder>").trim().slice(0, 160)}`) }));
	console.log(JSON.stringify({ scenario: name, engine: without ? "without the patch" : "with the patch", waitedMs: waited, requestsClosedEarly: closed.includes(0), record: (agent.state.messages as { role: string; stopReason?: string; content: Block[]; diagnostics?: { type: string; details?: { kind?: string; reason?: string } }[] }[])
		.map((message) => ({ role: message.role, ...(message.stopReason ? { stopReason: message.stopReason } : {}), text: message.content.map((block) => `${block.type}: ${(block.text ?? block.thinking ?? "").slice(0, 90)}`), diagnostics: message.diagnostics?.map((entry) => [entry.type, entry.details?.kind, entry.details?.reason].filter(Boolean).join(" ")) })),
		second: shown(requests[1]!), third: shown(requests[2]!) }, null, 1));
	closeSession(sessionId, "test_cleanup");
	resetScriptedSdk();
	server.closeAllConnections();
	server.close();
	rmSync(root, { recursive: true, force: true });
}

await scenario("text being written", [], "text");
await scenario("a whole paragraph, then text being written", [{ type: "text", text: "WHOLE PARAGRAPH" }], "text");
await scenario("signed thinking, then text being written", [{ type: "thinking", thinking: "WHOLE THOUGHT" }], "text");
await scenario("only thinking so far", [], "thinking");
console.log("CLAUDE_INTERRUPT_DONE");
process.exit(0);
