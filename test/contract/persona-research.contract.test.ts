import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as control from "../../host/omo-bridge/persona-control.ts";
import { isBlocked, loadNativeSdk, promptEvent, promptOf, withPersona } from "../fixtures/persona-control.ts";
import { freePort, waitForLine, within } from "./harness.ts";

type Message = { role: string; content: string; tool_call_id?: string };
type Call = { id: string; function: { name: string; arguments: string } };
function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/** Decode the fake model's actual streamed tool calls, not a parallel test script. */
function calls(stream: string): Call[] {
	const result: Call[] = [];
	for (const line of stream.split("\n")) {
		if (!line.startsWith("data: ") || line === "data: [DONE]") continue;
		const frame: unknown = JSON.parse(line.slice(6));
		if (!record(frame) || !Array.isArray(frame.choices)) throw new Error("invalid_model_frame");
		for (const choice of frame.choices) {
			if (!record(choice) || !record(choice.delta) || !Array.isArray(choice.delta.tool_calls)) continue;
			for (const call of choice.delta.tool_calls) {
				if (!record(call) || typeof call.id !== "string" || !record(call.function) ||
					typeof call.function.name !== "string" || typeof call.function.arguments !== "string") throw new Error("invalid_model_call");
				result.push({ id: call.id, function: { name: call.function.name, arguments: call.function.arguments } });
			}
		}
	}
	return result;
}

async function runScript(web: boolean) {
	const sdk = await loadNativeSdk();
	const pages: string[] = [];
	const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
		pages.push(new URL(req.url).pathname);
		return new Response("Acme is hiring a Staff Engineer", { headers: { "content-type": "text/plain" } });
	} });
	const url = `http://127.0.0.1:${server.port}/jobs/acme`;
	const modelPort = freePort();
	const model = Bun.spawn(["bun", join(import.meta.dir, "../fixtures/fake-model.ts")], {
		env: { ...process.env, FAKE_MODEL_PORT: String(modelPort), FAKE_MODEL_LOG: undefined },
		stdin: "ignore", stdout: "pipe", stderr: "pipe",
	});
	const output: string[] = [];
	const monitor = waitForLine(model, /fake model listening/, "research fake model", 10_000, text => output.push(text));
	try {
		await monitor.ready;
		return await withPersona(control, async f => {
			const prompt = promptOf(await f.api.emit("before_agent_start", promptEvent()));
			const write = sdk.createWriteTool(f.knowledge);
			const blocked: string[] = [];
			const executed: string[] = [];
			const messages: Message[] = [
				{ role: "system", content: prompt },
				{ role: "user", content: `ZGW_TEST_PERSONA_RESEARCH ${url}` },
			];
			let finished = false;
			for (let turn = 0; turn < 3; turn++) {
				const response = await fetch(`http://127.0.0.1:${modelPort}/v1/chat/completions`, {
					method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(5_000),
					body: JSON.stringify({ messages, tools: f.api.active.map(name => ({ type: "function", function: { name } })) }),
				});
				expect(response.status).toBe(200);
				const pending = calls(await response.text());
				if (pending.length === 0) { finished = true; break; }
				for (const call of pending) {
					const input: unknown = JSON.parse(call.function.arguments);
					if (!record(input)) throw new Error("invalid_tool_input");
					const name = call.function.name;
					const gate = await f.api.emit("tool_call", { toolName: name, input, toolCallId: call.id });
					let content: string;
					if (!f.api.active.includes(name) || isBlocked(gate)) {
						blocked.push(name);
						content = "persona_tool_not_allowed";
					} else if (name === "webfetch" && typeof input.url === "string") {
						content = await (await fetch(input.url, { signal: AbortSignal.timeout(5_000) })).text();
						executed.push(name);
					} else if (name === "write" && typeof input.path === "string" && typeof input.content === "string") {
						await write.execute(call.id, { path: input.path, content: input.content });
						executed.push(name);
						content = "written";
					} else throw new Error("unexpected_research_tool");
					await f.api.emit("tool_result", { toolCallId: call.id });
					messages.push({ role: "tool", content, tool_call_id: call.id });
				}
			}
			expect(finished).toBe(true);
			const file = join(f.knowledge, "notes/companies/acme.md");
			return { blocked, executed, prompt, url, written: existsSync(file) ? readFileSync(file, "utf8") : null, page: pages.join(",") };
		}, { extra: `tools: { web: ${web} }`, loadSdk: async () => sdk });
	} finally {
		server.stop(true);
		model.kill("SIGTERM");
		await within(model.exited, "research fake model exit", 5_000);
		await within(monitor.drained, "research fake model pipe drain", 5_000);
		console.log("PERSONA_RESEARCH_QA cleanup=fake-model-exited,http-servers-stopped,persona-lock-released,temp-home-removed");
	}
}

test("web on: fake-model webfetch and native write create a sourced company note", async () => {
	// Given/When: the same scripted model receives a web-enabled persona's prompt and tools.
	const result = await runScript(true);
	// Then: the real page fact and its source are saved together inside knowledge.
	expect(result.blocked).toEqual([]);
	expect(result.executed).toEqual(["webfetch", "write"]);
	expect(result.written).toBe(`Acme is hiring a Staff Engineer — ${result.url}\n`);
	expect(result.page).toBe("/jobs/acme");
	expect(result.prompt).toContain(control.RESEARCH_RULES);
	console.log("PERSONA_RESEARCH_QA happy=fake-model-webfetch,native-write,knowledge/notes/companies/acme.md-with-fact-and-source-url,rule-in-prompt");
}, 30_000);

test("web off: the same fake-model call is blocked with no fetch or note", async () => {
	// Given/When: the same script receives a web-disabled persona's prompt and tools.
	const result = await runScript(false);
	// Then: webfetch is inactive, so neither the page nor the writer runs.
	expect(result.blocked).toEqual(["webfetch"]);
	expect(result.executed).toEqual([]);
	expect(result.written).toBeNull();
	expect(result.page).toBe("");
	expect(result.prompt).not.toContain(control.RESEARCH_RULES);
	console.log("PERSONA_RESEARCH_QA failure=web-off-webfetch-inactive,no-file,no-rule,no-server-hit");
}, 30_000);
