// Work 0f5a41be: the scripted model of main and of its works, for test/e2e/main-watch.test.ts and the day measurement. A rule names an
// actor and a mark; the first new input of that actor that holds the mark starts the steps of the rule, once. Any other input gets what a
// main that can only wait does: it publishes a report, or looks at its works and says that it still waits.
export {};

type Step =
	| { readonly tool: string; readonly args: Readonly<Record<string, unknown>>; readonly label?: string }
	| { readonly text: string }
	/** Holds the answer until /__release/<name>. */
	| { readonly park: string }
	| { readonly wait: number }
	/** The provider refuses this one request. Its words name no limit: the engine would then hold the account for every session, main's too. */
	| { readonly refuse: string }
	/** The same script on two versions: what main does depends on the tools it is offered. */
	| { readonly offered: string; readonly then: readonly Step[]; readonly otherwise: readonly Step[] };
type Message = { readonly role: string; readonly content?: unknown; readonly tool_calls?: readonly { readonly id: string }[]; readonly tool_call_id?: string };
type Tool = { readonly function?: { readonly name?: string } };
type Gate = ReturnType<typeof Promise.withResolvers<void>>;

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value);
const text = (message: Message): string => typeof message.content === "string" ? message.content
	: Array.isArray(message.content) ? message.content.flatMap((part) => record(part) && typeof part.text === "string" ? [part.text] : []).join("\n") : "";

const rules = new Map<string, readonly Step[]>();
const queues = new Map<string, Step[]>();
const gates = new Map<string, { readonly entered: Gate; readonly released: Gate }>();
const works = new Map<string, { readonly id: string; readonly path: string }>();
const labels = new Map<string, string>();
const results: Record<string, string> = {};
const inputs: { readonly at: number; readonly actor: string; readonly input: string }[] = [];
/**
 * Every model call of main and of a work. Tokens are characters / 4 of the whole request (tools and messages): `read` is what stands at the same
 * place as in the actor's request before, as a prompt cache that never ends would find it, and `write` is the rest.
 */
const log: { readonly at: number; readonly actor: string; readonly read: number; readonly write: number; done: number | null; output: number; tool: string | null; summary: string | null }[] = [];
const requests = new Map<string, string>();
let mainTools: readonly Tool[] = [];
let mainSystem = "";
let delayMs = 0;
let calls = 0;
let looks = 0;

const gate = (name: string) => {
	const known = gates.get(name) ?? { entered: Promise.withResolvers<void>(), released: Promise.withResolvers<void>() };
	gates.set(name, known);
	return known;
};

/** {{at:20}} is the time in 20 seconds; {{id:TITLE}} and {{path:TITLE}} are a work main started. */
function fill(value: unknown): unknown {
	if (typeof value === "string") {
		return value.replace(/\{\{(at|id|path):([^}]+)\}\}/g, (_, kind: string, name: string) => {
			if (kind === "at") return new Date(Date.now() + Number(name) * 1000).toISOString();
			const work = works.get(name);
			if (!work) throw new Error(`main_watch_unknown_work:${name}`);
			return kind === "id" ? work.id : work.path;
		});
	}
	if (Array.isArray(value)) return value.map(fill);
	return record(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item)])) : value;
}

/** Main learns its works and the answers of its calls from the tool results, as a real model does. */
function learn(messages: readonly Message[]): void {
	for (const message of messages) {
		if (message.role !== "tool") continue;
		const answer = text(message);
		const label = labels.get(message.tool_call_id ?? "");
		if (label !== undefined) results[label] = answer;
		let parsed: unknown;
		try { parsed = JSON.parse(answer); } catch { continue; }
		if (record(parsed) && record(parsed.work) && typeof parsed.work.title === "string") {
			works.set(parsed.work.title, { id: String(parsed.work.id), path: String(parsed.work.sessionPath) });
		}
	}
}

function reaction(fresh: string): Step[] {
	const updates = fresh.split("\n").flatMap((line): string[] => {
		if (!line.startsWith('{"update_ids":')) return [];
		const notice: unknown = JSON.parse(line);
		return record(notice) && Array.isArray(notice.update_ids) ? notice.update_ids.map(String) : [];
	});
	if (updates.length > 0) return [{ tool: "zgw_work_publish", args: { update_ids: updates, text: `Published report ${++looks}` } }];
	return [{ tool: "zgw_work_list", args: { filter: "active" } }];
}

const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({
	id: "main-watch", object: "chat.completion.chunk", created: 0, model: "fake-1", choices: [{ index: 0, delta, finish_reason: finish }],
})}\n\n`;
const answer = (delta: object, finish: string) => new Response(`${chunk({ role: "assistant", ...delta }, null)}${chunk({}, finish)}data: [DONE]\n\n`,
	{ headers: { "content-type": "text/event-stream", "x-output": String(JSON.stringify(delta).length) } });
const say = (content: string) => answer({ content }, "stop");

async function next(actor: string, idle: () => string, call: (typeof log)[number]): Promise<Response> {
	const queue = queues.get(actor) ?? [];
	for (;;) {
		const step = queue.shift();
		if (step === undefined) return say(idle());
		if ("text" in step) return say(step.text);
		if ("tool" in step) {
			const id = `mw_${++calls}`;
			if (step.label !== undefined) labels.set(id, step.label);
			call.tool = step.tool;
			call.summary = typeof step.args.summary === "string" ? step.args.summary : null;
			return answer({ tool_calls: [{ index: 0, id, type: "function", function: { name: step.tool, arguments: JSON.stringify(fill(step.args)) } }] }, "tool_calls");
		}
		if ("wait" in step) await Bun.sleep(step.wait);
		else if ("park" in step) {
			gate(step.park).entered.resolve();
			await gate(step.park).released.promise;
		} else if ("refuse" in step) return Response.json({ error: { message: step.refuse, type: "invalid_request_error" } }, { status: 400 });
		else queue.unshift(...(mainTools.some((tool) => tool.function?.name === step.offered) ? step.then : step.otherwise));
	}
}

Bun.serve({
	hostname: "127.0.0.1", port: Number(process.env.FAKE_MODEL_PORT), idleTimeout: 0,
	async fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/__rules") {
			const input = await request.json() as { readonly rules?: Record<string, readonly Step[]>; readonly delayMs?: number };
			for (const [key, steps] of Object.entries(input.rules ?? {})) rules.set(key, steps);
			delayMs = input.delayMs ?? delayMs;
			return Response.json({ rules: rules.size });
		}
		if (path === "/__state") return Response.json({ results, inputs, log, tools: mainTools, system: mainSystem, works: Object.fromEntries(works) });
		if (path.startsWith("/__entered/")) { await gate(path.slice(11)).entered.promise; return Response.json({ entered: true }); }
		if (path.startsWith("/__release/")) {
			gate(path.slice(11)).released.resolve();
			return Response.json({ released: true });
		}
		if (path === "/__release-all") {
			for (const known of gates.values()) known.released.resolve();
			return Response.json({ released: true });
		}
		if (path.endsWith("/models")) return Response.json({ object: "list", data: [{ id: "fake-1", object: "model" }] });
		const body = await request.json() as { readonly messages?: readonly Message[]; readonly tools?: readonly Tool[] };
		const messages = body.messages ?? [];
		const system = messages.filter((message) => message.role === "system" || message.role === "developer").map(text).join("\n");
		const work = /You own gateway work ([\w-]+)/.exec(system)?.[1];
		const actor = work ?? (system.includes("You are the gateway main assistant") ? "main" : null);
		// A side request of the engine (a title, a summary) is no turn of anyone.
		if (actor === null) return say("ok");
		if (actor === "main") {
			mainTools = body.tools ?? [];
			mainSystem = system;
			learn(messages);
		}
		const since = messages.slice(messages.map((message) => message.role).lastIndexOf("assistant") + 1);
		const fresh = since.filter((message) => message.role === "user").map(text).join("\n");
		const queue = queues.get(actor) ?? [];
		queues.set(actor, queue);
		if (fresh !== "") {
			inputs.push({ at: Date.now(), actor, input: fresh });
			const role = actor === "main" ? "main" : "work";
			const fired = [...rules].filter(([key]) => key.startsWith(`${role}|`) && fresh.includes(key.slice(role.length + 1)));
			const waiting = queue.length > 0;
			if (actor === "main" && (fresh.includes('{"update_ids":') || (fired.length === 0 && !waiting && !since.some((message) => message.role === "tool")))) {
				queue.push(...reaction(fresh));
			}
			for (const [key, steps] of fired) {
				rules.delete(key);
				queue.push(...steps);
			}
		}
		const whole = JSON.stringify([body.tools ?? [], messages]);
		const earlier = requests.get(actor) ?? "";
		let same = 0;
		while (same < earlier.length && earlier[same] === whole[same]) same++;
		requests.set(actor, whole);
		const call = { at: Date.now(), actor, read: Math.round(same / 4), write: Math.round((whole.length - same) / 4), done: null as number | null, output: 0, tool: null, summary: null };
		log.push(call);
		if (delayMs > 0) await Bun.sleep(delayMs);
		const response = await next(actor, () => actor === "main" ? `Still waiting, look ${++looks}` : "Nothing more in this turn", call);
		call.done = Date.now();
		call.output = Math.round(Number(response.headers.get("x-output") ?? 0) / 4);
		return response;
	},
});
console.log("main watch fake model listening");
