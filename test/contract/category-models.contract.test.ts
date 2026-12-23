import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { type AddressInfo, createServer } from "node:net";
import { join } from "node:path";
import { gunzipSync, zstdDecompressSync } from "node:zlib";
import { startTerminalWorld, type TerminalWorld } from "../fixtures/agent-terminal-engine.ts";
import { engineDescription } from "../fixtures/agent-tool-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { within } from "./harness.ts";

// Improvement 687: which model a category child really asks for. The engine picks it from its built-in category table, not from the
// parent. Engine revision 22 registered Claude Opus 5.6 and Sonnet 5.6 but left the table on 5.5; the category-models patch puts 5.6
// first and keeps 5.5 as the next model, and the child-engine patch lets the start check know 5.6. A provider that answers "no such model"
// for 5.6 must not cost the sub task: the engine starts a task again on its next model, and the table-model-missing patch does the same
// inside the session for a workpool worker, which the engine does not start again. The real engine host
// runs the real task tool and the real Claude Code; a local fake provider answers both, so no paid or subscription model is called. The
// table and the mark are checked in test/unit/engine-5179-category-models.guards.ts and engine-5179-table-model-missing.guards.ts.

const OPUS = "claude-opus-5-6";
const OLD_OPUS = "claude-opus-5-5";
const SONNET = "claude-sonnet-5-6";
const HIGH = "unspecified-high";
const LANE = "anthropic-subscription";
const evidence: Record<string, unknown>[] = [];
let requests: { readonly model: string; readonly status: number }[] = [];
/** Models the fake provider lists but refuses with HTTP 404 not_found_error, as Anthropic answers for a model it does not serve. */
let missing: readonly string[] = [];
/** Read at every host start. A Claude token makes the engine prefer the subscription lane, so only that lane's restart sets one. */
const hostEnv: Record<string, string> = {};
let world: TerminalWorld;
let running = false;
/** Settles with the fake provider's next answer. */
let answered = Promise.withResolvers<void>();

function answer(model: string): Response {
	const events = [
		{ type: "message_start", message: { id: "msg_c687", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null,
			usage: { input_tokens: 1, output_tokens: 0 } } },
		{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
		{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: `ANSWERED_BY:${model}` } },
		{ type: "content_block_stop", index: 0 },
		{ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
		{ type: "message_stop" },
	];
	return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}
const provider = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
	if (new URL(request.url).pathname !== "/v1/messages") return new Response(null, { status: 404 });
	const raw = Buffer.from(await request.arrayBuffer());
	const encoding = request.headers.get("content-encoding");
	const body = JSON.parse((encoding === "gzip" ? gunzipSync(raw) : encoding === "zstd" ? zstdDecompressSync(raw) : raw).toString("utf8")) as { model: string };
	const refused = missing.includes(body.model);
	requests.push({ model: body.model, status: refused ? 404 : 200 });
	if (!refused) answered.resolve();
	return refused ? Response.json({ type: "error", error: { type: "not_found_error", message: `model: ${body.model}` } }, { status: 404 }) : answer(body.model);
} });

/** Every request a test sends past the local fake provider ends here: it is refused and listed, and a listed request fails the test. */
const outside: string[] = [];
const wall = createServer((socket) => {
	socket.on("error", () => undefined);
	socket.once("data", (data) => { outside.push(data.toString().split("\r\n")[0]!.slice(0, 200)); socket.destroy(); });
}).listen(0, "127.0.0.1");

/** Restarts the engine host with one Claude provider (an API key install, or the subscription lane) and the user's omo.json categories. */
async function restart(name: "anthropic" | "opencode" | typeof LANE, categories: Record<string, unknown> = {}, mode: "process" | "in-process" = "process"): Promise<void> {
	if (running) await world.stopHost();
	running = false;
	const file = join(world.dirs.agentDir, "models.json");
	const { openai } = (JSON.parse(readFileSync(file, "utf8")) as { providers: Record<string, unknown> }).providers;
	writeFileSync(file, JSON.stringify({ providers: { openai, ...(name === LANE ? {} : { [name]: { baseUrl: `http://127.0.0.1:${provider.port}`, apiKey: "fixture-local-only" } }) } }));
	// Not a login: it only makes the lane's models available. Claude Code sends it to the fake provider (see beforeAll).
	if (name === LANE) hostEnv.CLAUDE_CODE_OAUTH_TOKEN = "fixture-not-a-login";
	else delete hostEnv.CLAUDE_CODE_OAUTH_TOKEN;
	// The shared world turns retries off. A real install keeps the engine default (on), and only then a failed model hands over to the next.
	writeFileSync(join(world.dirs.agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"],
		compaction: { speculativeEnabled: false, idleCompactionEnabled: false } }));
	writeFileSync(join(world.dirs.home, ".omo", "omo.json"), JSON.stringify({ categories, task: { default_execution_mode: mode } }));
	await world.startHost();
	running = true;
}

type Turn = { readonly provider: unknown; readonly model: unknown; readonly stopReason: unknown };
/** One foreground child: its answer, the models the provider was asked for, and the assistant turns of its transcript. */
async function child(target: string | Record<string, unknown>) {
	requests = [];
	const parent = await world.open({ managed: false });
	const run = await world.exec(parent, "task", { ...(typeof target === "string" ? { category: target } : target), prompt: "Reply with one short line.", run_in_background: false });
	const id = String(run.details?.task_id ?? "");
	expect(id).toMatch(/^st_/);
	const root = world.dirs.agentDir;
	const transcript = readdirSync(root, { recursive: true, encoding: "utf8" }).find((path) => path.includes(`/children/${id}/sessions/`) && path.endsWith(".jsonl"));
	expect(transcript).toBeString();
	const turns = readFileSync(join(root, transcript!), "utf8").split("\n").filter(Boolean)
		.map((line) => JSON.parse(line) as { type?: string; message?: Record<string, unknown> })
		.filter((line) => line.type === "message" && line.message?.role === "assistant")
		.map(({ message }): Turn => ({ provider: message!.provider, model: message!.model, stopReason: message!.stopReason }));
	const result = { target, id, parent, asked: requests, isError: run.isError, text: run.text, turns };
	evidence.push({ ...result, text: run.text.slice(0, 300) });
	return result;
}

beforeAll(async () => {
	console.log("C687_CONTRACT_ENGINE", engineDescription());
	if (!wall.listening) await once(wall, "listening");
	const proxy = `http://127.0.0.1:${(wall.address() as AddressInfo).port}`;
	for (const name of ["HTTPS_PROXY", "HTTP_PROXY"]) hostEnv[name] = hostEnv[name.toLowerCase()] = proxy;
	hostEnv.NO_PROXY = hostEnv.no_proxy = "127.0.0.1,localhost";
	world = await startTerminalWorld("agent-c687", "conv-c687", { env: hostEnv });
	mkdirSync(join(world.dirs.home, ".omo"), { recursive: true });
	// The engine drops ANTHROPIC_BASE_URL, and a task host drops CLAUDE_CODE_EXECUTABLE too, so the Claude Code of this world's own engine copy
	// is wrapped in place: the same program, with the fake provider as its server.
	const claude = join(world.engineRoot, "node_modules/@anthropic-ai", `claude-agent-sdk-${process.platform}-${process.arch}`, "claude");
	expect(realpathSync(claude).startsWith(realpathSync(world.temp))).toBe(true);
	renameSync(claude, `${claude}.real`);
	writeFileSync(claude, `#!/bin/sh\nexport ANTHROPIC_BASE_URL=http://127.0.0.1:${provider.port} CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1\nexec "${claude}.real" "$@"\n`);
	chmodSync(claude, 0o755);
	// A newer `claude` on PATH would win over the engine's own copy, so PATH finds this one first.
	symlinkSync(claude, join(world.dirs.ext, "claude"));
	hostEnv.PATH = `${world.dirs.ext}:${process.env.PATH}`;
}, 300_000);

afterEach(() => { expect(outside.splice(0)).toEqual([]); });

afterAll(async () => {
	provider.stop(true);
	wall.close();
	if (!world) return;
	console.log("C687_CONTRACT_EVIDENCE", JSON.stringify(evidence).replaceAll(world.temp, "<world>"));
	const receipt = await world.dispose();
	removeOwnedTemp(world.temp);
	console.log("C687_CONTRACT_CLEANUP", JSON.stringify({ ...receipt, removed: !existsSync(world.temp) }));
}, 120_000);

test("687 API key install: unspecified-high runs on Claude Opus 5.6 and unspecified-low on Claude Sonnet 5.6", async () => {
	await restart("anthropic");
	for (const [category, model] of [["unspecified-high", OPUS], ["unspecified-low", SONNET]] as const) {
		const ran = await child(category);
		expect(ran.asked).toEqual([{ model, status: 200 }]);
		expect(ran.text).toContain(`ANSWERED_BY:${model}`);
		expect(ran.turns).toEqual([{ provider: "anthropic", model, stopReason: "stop" }]);
	}
}, 240_000);

test("687 a provider that does not list 5.6 keeps running on Claude Opus 5.5", async () => {
	await restart("opencode");
	const ran = await child("unspecified-high");
	expect(ran.asked).toEqual([{ model: "claude-opus-5-5", status: 200 }]);
	expect(ran.turns).toEqual([{ provider: "opencode", model: "claude-opus-5-5", stopReason: "stop" }]);
}, 240_000);

test("687 a category model the user wrote in omo.json is asked instead of 5.6", async () => {
	await restart("anthropic", { [HIGH]: { model: `anthropic/${OLD_OPUS}` } });
	const ran = await child(HIGH);
	expect(ran.asked).toEqual([{ model: OLD_OPUS, status: 200 }]);
	expect(ran.turns).toEqual([{ provider: "anthropic", model: OLD_OPUS, stopReason: "stop" }]);
}, 240_000);

const HANDED_OVER = [{ model: OPUS, status: 404 }, { model: OLD_OPUS, status: 200 }];

test("687 no such model: a sub task on the table's Opus 5.6 is answered by 5.5, in its own process and in the parent's", async () => {
	missing = [OPUS, SONNET];
	for (const mode of ["process", "in-process"] as const) {
		await restart("anthropic", {}, mode);
		const ran = await child(HIGH);
		expect(ran.asked).toEqual(HANDED_OVER);
		expect(ran.text).toContain(`ANSWERED_BY:${OLD_OPUS}`);
	}
}, 300_000);

test("687 no such model on the Claude subscription lane: Claude Code's model_not_found is answered by 5.5 too", async () => {
	await restart(LANE);
	const ran = await child(HIGH);
	// Claude Code asks a refused model more than once.
	expect(ran.asked.filter((ask, index) => ask.model !== ran.asked[index - 1]?.model)).toEqual(HANDED_OVER);
	expect(ran.text).toContain(`ANSWERED_BY:${OLD_OPUS}`);
}, 240_000);

test("687 no such model: a workpool worker, which the engine never starts again on another model, goes on with 5.5 too", async () => {
	missing = [OPUS, SONNET];
	await restart("anthropic");
	requests = [];
	answered = Promise.withResolvers();
	const parent = await world.open({ managed: false });
	const pool = await world.exec(parent, "workpool", { op: "create", name: "c687", agent: { category: HIGH, prompt: "Answer each item." } });
	expect(pool.isError, pool.text).toBe(false);
	await world.exec(parent, "workpool", { op: "push", pool_id: pool.details?.pool_id, items: [{ key: "a", input: "one" }] });
	await within(answered.promise, "workpool worker answered", 60_000).finally(() => evidence.push({ case: "workpool", asked: [...requests] }));
	expect(requests.slice(0, 2)).toEqual(HANDED_OVER);
}, 240_000);

test("687 no such model: a model named in the task call still ends with the error", async () => {
	missing = [OPUS, SONNET];
	await restart("anthropic");
	const ran = await child({ subagent_type: "explore", model: `anthropic/${OPUS}` });
	expect(ran.asked).toEqual([{ model: OPUS, status: 404 }]);
	expect(ran.turns.map((turn) => [turn.model, turn.stopReason])).toEqual([[OPUS, "error"]]);
}, 240_000);

test("687 a sub task recorded before the mark existed opens again and keeps the old rule", async () => {
	missing = [];
	await restart("anthropic");
	const first = await child(HIGH);
	const { sessionFile } = await world.identity(first.parent);
	await world.stopHost();
	running = false;
	const path = readdirSync(world.dirs.agentDir, { recursive: true, encoding: "utf8" }).find((entry) => entry.endsWith(`/tasks/${first.id}.json`));
	expect(path).toBeString();
	const file = join(world.dirs.agentDir, path!);
	const record = readFileSync(file, "utf8");
	expect(record).toMatch(/"table":\s*true/);
	writeFileSync(file, JSON.stringify(JSON.parse(record, (key, value: unknown) => key === "table" ? undefined : value)));
	await world.startHost();
	running = true;
	const parent = await world.open({ managed: false, sessionPath: sessionFile });
	requests = [];
	const sent = await world.exec(parent, "task_send", { to: first.id, message: "Reply with one more short line." });
	expect(sent.isError).toBe(false);
	const output = await world.exec(parent, "task_output", { task_id: first.id });
	evidence.push({ case: "old record", sent: sent.text.slice(0, 300), output: output.text.slice(0, 300) });
	expect(output.isError).toBe(false);
}, 240_000);
