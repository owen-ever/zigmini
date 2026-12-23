/**
 * Only main and work sessions get the gateway rules, sub-tasks do not. The bridge therefore appends the marked rule
 * text (agentRules().subTasks) to the prompt a main or work session starts a sub-task with. Calls from an eval cell pass
 * the same tool_call handlers, so one place covers both. Later messages (task_send, workflow send, workpool push) stay as they are.
 *
 * The engine compares workflow node prompts to reuse a run and to keep finished nodes. The same text on every start and
 * amend keeps equal definitions equal. A run from before this feature stores its prompts without the text, so a node whose
 * stored prompt equals the new one is left as it is.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

type Fields = Record<string, unknown>;

/** Where the engine may keep the workflow runs of the calling session, in the order the engine looks. */
export interface RunStore {
	readonly dirs: readonly string[];
	readonly sessionId: string;
}

function record(value: unknown): value is Fields { return typeof value === "object" && value !== null && !Array.isArray(value); }
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const field = (value: unknown, name: string): unknown => record(value) ? value[name] : undefined;

/** The objects of one tool call whose `prompt` is the first prompt of a sub-task. */
function starts(toolName: string, input: Fields): unknown[] {
	switch (toolName) {
		case "task": return [input, ...list(input.tasks)];
		case "workflow":
			if (input.action === "start" || input.action === "amend") return record(input.definition) ? list(input.definition.nodes) : [];
			// The prompt of a retry replaces the node's prompt for its new child.
			return input.action === "retry" ? [input] : [];
		case "workpool": return input.op === "create" ? [input.agent] : [];
		case "team_create": {
			const members = record(input.inline_spec) ? input.inline_spec.members : undefined;
			return Array.isArray(members) ? members : [members];
		}
		default: return [];
	}
}

/** Appends after one blank line; false when there is no prompt to extend. A blank prompt is provider padding the engine drops. */
function append(holder: unknown, text: string): boolean {
	if (!record(holder) || typeof holder.prompt !== "string" || holder.prompt.trim() === "" || holder.prompt.includes(text)) return false;
	const { prompt } = holder;
	const gap = prompt.endsWith("\n\n") ? "" : prompt.endsWith("\n") ? "\n" : "\n\n";
	holder.prompt = `${prompt}${gap}${text}`;
	return true;
}

/** The engine also takes a team spec as a JSON string; one that does not parse is left for the engine to refuse. */
function parsed(json: string): unknown {
	try {
		return JSON.parse(json);
	} catch (error) {
		if (error instanceof SyntaxError) return undefined;
		throw error;
	}
}

/** A model writes the run id, so it must not lead out of the run folder. */
const RUN_ID = /^[\w-]+$/;
const stored = (path: string): unknown => existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;

/** The node prompts by node id of the run a workflow start (by its key) or amend (by its run id) refers to. */
function storedPrompts(input: Fields, locate: () => RunStore): ReadonlyMap<unknown, unknown> {
	try {
		const { dirs, sessionId } = locate();
		const key = createHash("sha256").update(`${sessionId}\0${field(input.definition, "key")}`).digest("hex");
		for (const dir of dirs) {
			const runId = String(input.action === "amend" ? input.run_id : field(stored(join(dir, "dag", "keys", `${key}.json`)), "runId"));
			if (!RUN_ID.test(runId)) continue;
			const run = stored(join(dir, "dag", "runs", `${runId}.json`));
			if (run === undefined) continue;
			return new Map(list(field(field(run, "definition"), "nodes")).map((node) => [field(node, "id"), field(node, "prompt")]));
		}
	} catch {
		// The files belong to the engine and may be unreadable or changed. The call then goes on as for a new run.
	}
	return new Map();
}

/** Changes `event.input` in place, which is how a tool_call handler changes the arguments of a call. */
export function appendSubTaskRules(event: { readonly toolName: string; readonly input?: unknown }, text: string, locate: () => RunStore): void {
	const { toolName, input } = event;
	if (text === "" || !record(input)) return;
	// Only a workflow start or amend carries a definition.
	const kept = record(input.definition) ? storedPrompts(input, locate) : new Map<unknown, unknown>();
	const appendTo = (fields: Fields) => starts(toolName, fields)
		.filter((holder) => !record(holder) || kept.get(holder.id) !== holder.prompt)
		.map((holder) => append(holder, text)).includes(true);
	if (toolName === "team_create" && typeof input.inline_spec === "string") {
		const fields = { inline_spec: parsed(input.inline_spec) };
		if (appendTo(fields)) input.inline_spec = fields.inline_spec;
		return;
	}
	appendTo(input);
}
