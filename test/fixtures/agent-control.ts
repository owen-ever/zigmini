import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { engine } from "../../src/engine/index.ts";
import { runtimeHome } from "../../src/runtime/paths.ts";
import { mergeAgentDefinition, parseAgentDefinition } from "../../src/agent/definition.ts";
import type * as Control from "../../host/omo-bridge/agent-control.ts";

type Api = Parameters<typeof Control.default>[0];
type Context = { cwd: string; sessionManager: { getSessionId(): string } };
export async function loadNativeSdk(): Promise<Control.AgentSdk & {
	createWriteTool(cwd: string): { execute(id: string, input: { path: string; content: string }): Promise<unknown> };
}> { return import(Bun.resolveSync("@code-yeongyu/senpi", realpathSync(engine.binPath(runtimeHome())))); }
// Unit CI has no OMO installation. This in-memory SDK fake implements exact, disjoint replacements;
// the separate native contract checks BOM/CRLF/fuzzy semantics against the actual pinned editor.
export const fakeSdk: Control.AgentSdk = {
	// These metadata-only unit fixtures never execute native file definitions. Real execution is covered by the SDK contract.
	createReadToolDefinition: () => ({ name: "read", label: "read", description: "native fixture", parameters: {},
		async execute() { throw new Error("native_file_contract_required"); } }),
	createWriteToolDefinition: () => ({ name: "write", label: "write", description: "native fixture", parameters: {},
		async execute() { throw new Error("native_file_contract_required"); } }),
	createEditToolDefinition: () => ({ name: "edit", label: "edit", description: "native fixture", parameters: {},
		async execute() { throw new Error("native_file_contract_required"); } }),
	async withFileMutationQueue() { throw new Error("native_queue_contract_required"); },
	createReadOnlyTools: (cwd, options) => [fakeSdk.createReadToolDefinition(cwd, options?.read)],
	createEditTool(_cwd, { operations }) {
		return { async execute(_id, { path, edits }) {
			const original = (await operations.readFile(path)).toString("utf8");
			const replacements = edits.map(edit => {
				const at = original.indexOf(edit.oldText);
				if (!edit.oldText || at < 0 || original.indexOf(edit.oldText, at + 1) >= 0) throw new Error("fixture_edit_not_unique");
				return { ...edit, at };
			}).sort((a, b) => b.at - a.at);
			let result = original;
			for (const edit of replacements) result = result.slice(0, edit.at) + edit.newText + result.slice(edit.at + edit.oldText.length);
			await operations.writeFile(path, result);
		} };
	},
};
export const BASE = "---\nname: Fixture\ndescription: Agent control test\nrules: { gateway: false, install: false }\n---\nROLE_FIXTURE";
export function definition(extra = "", defaults = "") {
	const base = /^rules:/m.test(extra) ? BASE.replace("rules: { gateway: false, install: false }\n", "") : BASE;
	return mergeAgentDefinition(parseAgentDefinition(base.replace("\n---\nROLE", `\n${extra}\n---\nROLE`)),
		defaults ? parseAgentDefinition(defaults, "defaults") : undefined);
}
export class FakeExtension implements Api {
	readonly handlers = new Map<string, unknown>();
	readonly entries: { name: string; data: unknown }[] = [];
	readonly emitted: { name: string; data: unknown }[] = [];
	readonly notices: { message: string; level: string }[] = [];
	/** ui.select calls (the owner prompts), in order; selectAnswer decides what the owner answers. */
	readonly selects: { title: string; options: string[]; toolCallId: string | undefined }[] = [];
	selectAnswer: () => Promise<string | undefined> = async () => "Deny";
	readonly rpcHandlers = new Map<string, (data?: unknown) => unknown>();
	readonly rpc = {
		emit: (name: string, data: unknown) => { this.emitted.push({ name, data }); },
		handle: (name: string, handler: (data: unknown) => unknown) => { this.rpcHandlers.set(name, handler); },
	};
	/** pi.events, the session's extension bus: what was emitted, in order; `bus` also forwards it to a real engine bus a guard sets. */
	readonly busEvents: { channel: string; data: unknown }[] = [];
	bus: { emit(channel: string, data: unknown): void } | undefined;
	readonly events = { emit: (channel: string, data: unknown) => { this.busEvents.push({ channel, data }); this.bus?.emit(channel, data); } };
	active: string[] = [];
	/** The system prompt the engine runs the turn with (ctx.getSystemPrompt). */
	systemPrompt = "";
	policy: Parameters<Api["registerFilesystemPolicy"]>[0] | undefined;
	commands = [{ name: "skill:research", source: "skill" }, { name: "skill:unsafe", source: "skill" }];
	constructor(readonly context: Context, readonly sessionKind = "interactive",
		readonly sessionContext: Record<string, string> = { zgw_role: "agent", zgw_agent: "fixture" }) {}
	on: Api["on"] = (event, handler) => { this.handlers.set(event, handler); };
	setActiveTools(names: string[]): void { this.active = [...names]; }
	getCommands() { return this.commands; }
	appendEntry(name: string, data: unknown): void { this.entries.push({ name, data }); }
	readonly tools = new Map<string, Parameters<Api["registerTool"]>[0]>();
	registerTool(tool: Parameters<Api["registerTool"]>[0]): void { this.tools.set(tool.name, tool); }
	registerFilesystemPolicy(policy: Parameters<Api["registerFilesystemPolicy"]>[0]): void { this.policy = policy; }
	async emit(name: string, data: unknown = {}): Promise<unknown> {
		const fn = this.handlers.get(name);
		if (typeof fn !== "function") return undefined;
		return fn(data, { ...this.context, getSystemPrompt: () => this.systemPrompt, ui: {
			notify: (message: string, level: string) => { this.notices.push({ message, level }); },
			select: (title: string, options: string[], opts?: { toolCallId?: string }) => {
				this.selects.push({ title, options, toolCallId: opts?.toolCallId });
				return this.selectAnswer();
			},
		} });
	}
}
export async function withAgent<T>(m: typeof Control, run: (fixture: {
	home: string; knowledge: string; api: FakeExtension; requests: { method: string; path: string }[];
	settings: { definition: unknown; status: number };
	start(sessionId?: string): Promise<FakeExtension>;
	call(api: FakeExtension, name: string, input: Record<string, unknown>): Promise<unknown>;
}) => Promise<T>, options: { extra?: string; defaults?: string; memory?: string; loadSdk?: () => Promise<Control.AgentSdk>; now?: () => number; context?: Record<string, string> } = {}): Promise<T> {
	const home = realpathSync(mkdtempSync(join(tmpdir(), "zgw-agent-control-")));
	const saved = { ZIGMINI_HOME: process.env.ZIGMINI_HOME, ZGW_WORK_URL: process.env.ZGW_WORK_URL, ZGW_OMO_TOKEN_FILE: process.env.ZGW_OMO_TOKEN_FILE };
	const knowledge = join(home, "agents/fixture/knowledge");
	for (const dir of [join(home, "secrets"), join(knowledge, "source"), join(knowledge, "notes/daily")]) mkdirSync(dir, { recursive: true });
	writeFileSync(join(home, "secrets/omo-ws-token"), "agent-fixture-token");
	writeFileSync(join(knowledge, "MEMORY.md"), options.memory ?? "MEMORY_FIXTURE");
	writeFileSync(join(home, "rules.md"), "INSTALL_FIXTURE");
	const settings = { definition: definition(options.extra, options.defaults), status: 200 };
	const requests: { method: string; path: string }[] = [];
	const server = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(req) {
			const path = new URL(req.url).pathname;
			requests.push({ method: req.method, path });
			if (path === "/api/profile") return Response.json({ nickname: "PROFILE_FIXTURE", agentName: "MAIN_FIXTURE" });
			if (req.headers.get("authorization") !== "Bearer agent-fixture-token") return new Response("unauthorized", { status: 401 });
			return Response.json(settings.definition, { status: settings.status });
		},
	});
	const sessions: FakeExtension[] = [];
	try {
		process.env.ZIGMINI_HOME = home;
		process.env.ZGW_OMO_TOKEN_FILE = join(home, "secrets/omo-ws-token");
		process.env.ZGW_WORK_URL = `http://127.0.0.1:${server.port}`;
		const start = async (sessionId = "session-a") => {
			const manager = { getSessionId: () => sessionId, getSessionFile: () => join(home, `${sessionId}.jsonl`), getEntries: () => [] };
			const api = new FakeExtension({ cwd: knowledge, sessionManager: manager }, "interactive", options.context);
			m.default(api, options.loadSdk ?? (async () => fakeSdk), options.now);
			sessions.push(api);
			await api.emit("session_start");
			return api;
		};
		let sequence = 0;
		const call = async (api: FakeExtension, toolName: string, input: Record<string, unknown>) => {
			const toolCallId = `call-${++sequence}`;
			const result = await api.emit("tool_call", { toolName, input, toolCallId });
			await api.emit("tool_result", { toolCallId, isError: false });
			return result;
		};
		return await run({ home, knowledge, api: await start(), requests, settings, start, call });
	} finally {
		try { for (const api of sessions) await api.emit("session_shutdown"); }
		finally {
			server.stop(true);
			rmSync(home, { recursive: true, force: true });
			for (const [key, value] of Object.entries(saved)) {
				if (value === undefined) delete process.env[key]; else process.env[key] = value;
			}
		}
	}
}
export function promptOf(value: unknown): string {
	if (typeof value !== "object" || value === null || !("systemPrompt" in value) || typeof value.systemPrompt !== "string") throw new Error("prompt_missing");
	return value.systemPrompt;
}
export function isBlocked(value: unknown): boolean {
	return typeof value === "object" && value !== null && "block" in value && value.block === true;
}
let turnCall = 0;
/**
 * One user turn as the engine runs it: input, prompt, the given writes, then agent_end. Returns the prompt.
 * Each admitted write is really written to the path the extension admitted before its successful tool_result.
 */
export async function userTurn(api: FakeExtension, writes: readonly string[] = [], input = true): Promise<string> {
	if (input) await api.emit("input", { text: "hello" });
	const prompt = promptOf(await api.emit("before_agent_start", promptEvent()));
	for (const path of writes) {
		const toolCallId = `turn-${++turnCall}`;
		const args: Record<string, unknown> = { path, content: "FACT" };
		if (isBlocked(await api.emit("tool_call", { toolName: "write", toolCallId, input: args }))) throw new Error(`fixture_write_blocked:${path}`);
		if (typeof args.path !== "string") throw new Error("fixture_write_path_missing");
		mkdirSync(dirname(args.path), { recursive: true });
		writeFileSync(args.path, "FACT");
		await api.emit("tool_result", { toolCallId, isError: false });
	}
	await api.emit("agent_end");
	return prompt;
}
export const promptEvent = (skills: { name: string; filePath: string }[] = []) => ({ systemPrompt: "BASE_FIXTURE", systemPromptOptions: { skills } });
export const memoryText = (knowledge: string) => readFileSync(join(knowledge, "MEMORY.md"), "utf8");
