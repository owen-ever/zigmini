import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import { mirrorSource } from "../fixtures/engine-source-mirror.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The first work request of a session gets a hidden reminder to make the todo list first, and that request names the todo tool. Engine 5.1.188
// leaves this out for the GPT presets and deepseek-v4-1-flash (senpi#7100, #7101); the operator keeps it for every model, as 5.1.79 had it
// (2026-12-24). The guards run the engine's own todo extension. Main, works and sub-tasks load the same extension.
const NAME = "first-turn-plan";
const TODO = "core/extensions/builtin/todotools/index.ts";
const MODELS = [["openai", "gpt-6.3-astra"], ["chatgpt-subscription", "gpt-6.2-sol"], ["openai", "gpt-5.5"], ["deepseek", "deepseek-v4.1-flash"]] as const;
const CLAUDE = ["anthropic", "claude-sonnet-5-5"] as const;

type Handler = (event: Record<string, unknown>, ctx: object) => unknown;
type Factory = (pi: object) => unknown;
export interface Modules { readonly factory: Factory }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const mirror = await mirrorSource(src, root, NAME, [TODO], options.without === true ? "without" : "patched");
	return { factory: mirror.at(TODO).default as unknown as Factory };
}

/** An object whose every other member is a function that does nothing. */
const stub = (members: object): object => new Proxy(members, { get: (target, key) => key in target ? Reflect.get(target, key) : () => undefined });

/** What the extension adds to a session's first request: whether the reminder is there, and the tool the request names. */
async function first(m: Modules, [provider, id]: readonly [string, string], prompt: string, settings: object = {}): Promise<[reminder: boolean, tool: string | null]> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-engine-first-turn-"));
	try {
		const agentDir = join(dir, "agent");
		mkdirSync(agentDir);
		writeFileSync(join(agentDir, "settings.json"), JSON.stringify(settings));
		const handlers = new Map<string, Handler[]>();
		await m.factory(stub({ on: (event: string, handler: Handler) => handlers.set(event, [...handlers.get(event) ?? [], handler]), getActiveTools: () => ["todo", "bash"] }));
		const model = { provider, id, name: id, api: "openai-responses", input: ["text"], compat: {} };
		const ctx = stub({ model, cwd: dir, agentDir, mode: "rpc", isProjectTrusted: () => true, ui: stub({}), sessionManager: stub({ getBranch: async () => [] }) });
		const answers: Record<string, unknown>[] = [];
		for (const handler of handlers.get("before_agent_start") ?? []) answers.push(await handler({ prompt, systemPrompt: "", trigger: "prompt" }, ctx) as Record<string, unknown>);
		ok(answers.length > 0, "the todo extension does not listen to a turn's start");
		let payload: unknown = { tools: [{ type: "function", name: "todo" }, { type: "function", name: "bash" }] };
		for (const handler of handlers.get("before_provider_request") ?? []) payload = await handler({ payload, model }, ctx) ?? payload;
		const choice = (payload as { readonly tool_choice?: { readonly name?: string } }).tool_choice;
		return [answers.some((answer) => (answer?.message as { readonly customType?: string } | undefined)?.customType === "senpi.todo-first-turn"), choice?.name ?? null];
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

/** Fails on the engine without the patch. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a GPT session's first work request asks for the todo list first, as Claude's does", run: async (m) => {
		for (const model of MODELS) deepStrictEqual([model[1], ...await first(m, model, "Fix the login bug in the web app.")], [model[1], true, "todo"]);
	} },
];

/** Holds on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "Claude's first work request asks for it, too", run: async (m) => deepStrictEqual(await first(m, CLAUDE, "Fix the login bug in the web app."), [true, "todo"]) },
	{ name: "a question asks for no list", run: async (m) => {
		for (const model of [MODELS[0], CLAUDE]) deepStrictEqual(await first(m, model, "Why does the login fail?"), [false, null]);
	} },
	{ name: "a user who turned the first list off gets none", run: async (m) => {
		for (const model of [MODELS[0], CLAUDE]) deepStrictEqual(await first(m, model, "Fix the login bug in the web app.", { todo: { firstTurnPlan: "off" } }), [false, null]);
	} },
];
export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: patchFile("senpi", NAME), anchor: "+\treturn \"force\";", lines: 1 }];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "off-by-default", pattern: /"force"/g, replace: () => "\"off\"" },
	{ name: "reminder-only", pattern: /"force"/g, replace: () => "\"remind\"" },
];
