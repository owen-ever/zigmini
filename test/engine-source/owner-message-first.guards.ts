import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { connected, loadConnection, type Loose, type Modules as Connection, within } from "../fixtures/engine-source-connection.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 719, the owner-message-first patch. The engine read a message sent during a turn only once the answer being written and its
// tools were done, so the operator waited for the rest of a long answer first. A prompt with interruptResponse ends that one request:
// what was written stays as a normal answer and the message is read at once. Tools, tool calls being written and every other input
// are left alone, and the answer after an interrupted one is written to its end.
export const PATCH = patchFile("senpi", "owner-message-first");
const AGENT = "packages/agent/src";
const SUBSCRIPTION = "packages/coding-agent/src/core/extensions/builtin/anthropic-subscription";

type Block = { readonly type: "text"; readonly text: string } | { readonly type: "thinking"; readonly thinking: string; readonly thinkingSignature?: string }
	| { readonly type: "toolCall"; readonly id: string; readonly name: string; readonly arguments: object };
interface Said { readonly role: string; readonly content: string | readonly Block[]; readonly stopReason?: string; readonly diagnostics?: readonly { readonly type: string }[] }
interface Request { readonly context: string[]; readonly signal: AbortSignal; write(block: Block): Promise<void>; end(stopReason?: string): Promise<void> }
interface Agent {
	readonly state: { readonly messages: readonly Said[]; readonly isStreaming: boolean };
	prompt(text: string): Promise<void>;
	steer(message: object, options?: { readonly interruptResponse?: boolean }): void;
	hasQueuedMessages(): boolean;
	subscribe(listener: (event: { readonly type: string }) => void): void;
	abort(): void;
}
export interface Modules {
	readonly agent: new (options: object) => Agent;
	readonly stream: new () => { push(event: object): void };
	/** The Claude subscription's attempt and registry, and the reason the agent ends an answer with. */
	readonly claude: Loose;
	readonly rpc: Connection;
}

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	const { tree } = await patchedSource(src, root, "senpi", "owner-message-first", options);
	const [agent, stream, reasons, attempt, registry, bindings, wiring, rpc] = await Promise.all([
		`${AGENT}/public-entry.ts`, "packages/ai/src/utils/event-stream.ts", `${AGENT}/assistant-terminal-state.ts`,
		`${SUBSCRIPTION}/session-turn-attempt.ts`, `${SUBSCRIPTION}/session-registry.ts`, `${SUBSCRIPTION}/session-reattach.ts`, `${SUBSCRIPTION}/session-registry-wiring.ts`,
	].map((path) => import(join(tree, path)) as Promise<Loose>).concat(loadConnection(src, root, "owner-message-first", [], options) as unknown as Promise<Loose>)) as [Loose, Loose, Loose, Loose, Loose, Loose, Loose, Loose];
	return { agent: agent.Agent, stream: stream.AssistantMessageEventStream, claude: { ...reasons, ...attempt, ...registry, ...bindings, ...wiring }, rpc } as unknown as Modules;
}

/** Lets everything that is ready run; the scripted model and the tool end only when a guard says so. */
const settle = async (rounds = 60): Promise<void> => { for (let round = 0; round < rounds; round++) await new Promise<void>((resolve) => setImmediate(resolve)); };
const user = (text: string) => ({ role: "user", content: [{ type: "text", text }], timestamp: 1 });
const shown = ({ role, content, stopReason }: Said): string => `${role}${stopReason === undefined ? "" : `(${stopReason})`}: ${typeof content === "string" ? content
	: content.map((block) => block.type === "text" ? block.text : block.type === "thinking" ? `<${block.thinking}>` : `[${block.name}]`).join("|")}`;
const CALL: Block = { type: "toolCall", id: "t1", name: "run", arguments: {} };

/** An agent on a model that writes what a guard tells it to; its first turn is started and has asked the model. */
async function rig(m: Modules, options: { readonly beforeRequest?: (agent: Agent, request: number) => void; readonly timeoutMs?: number; readonly queuedInputPort?: object } = {}) {
	const requests: Request[] = [], ran: string[] = [], events: string[] = [];
	const tool = { started: Promise.withResolvers<AbortSignal>(), finish: Promise.withResolvers<void>() };
	const streamFn = (model: Loose, context: { readonly messages: readonly Said[] }, { signal }: { readonly signal: AbortSignal }) => {
		const stream = new m.stream();
		const partial = { role: "assistant", content: [] as Block[], api: model.api, provider: model.provider, model: model.id, stopReason: "stop", timestamp: 1,
			usage: { input: 3, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 4, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
		stream.push({ type: "start", partial });
		requests.push({
			signal, context: context.messages.filter(({ role }) => role !== "system").map(shown),
			async write(block) {
				const contentIndex = partial.content.push(block) - 1;
				stream.push({ type: `${block.type === "toolCall" ? "toolcall" : block.type}_start`, contentIndex, partial });
				await settle();
			},
			async end(stopReason = "stop") { stream.push({ type: "done", reason: stopReason, message: { ...partial, stopReason } }); await settle(); },
		});
		return stream;
	};
	const agent: Agent = new m.agent({
		streamFn, steeringMode: "all", ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
		...(options.queuedInputPort === undefined ? {} : { queuedInputPort: options.queuedInputPort }),
		initialState: { model: { id: "m", provider: "p", api: "a", input: ["text"], reasoning: false }, systemPrompt: "", tools: [{
			name: "run", label: "run", description: "runs", parameters: { type: "object", properties: {} },
			async execute(id: string, _args: unknown, signal: AbortSignal) { ran.push(id); tool.started.resolve(signal); await tool.finish.promise; return { content: [{ type: "text", text: "ran" }], details: {} }; },
		}] },
		prepareRequest: async () => { options.beforeRequest?.(agent, requests.length + 1); return undefined; },
	});
	agent.subscribe(({ type }) => { events.push(type); });
	const run = agent.prompt("go");
	await settle();
	return {
		agent, requests, tool, ran, run, events,
		/** Resolves once the model was asked `count` times: a tool that runs meanwhile ends in its own time. */
		asked: (count: number) => within(`request ${count}`, (async () => { while (requests.length < count) await settle(1); })()),
		owner: async (text: string) => { agent.steer(user(text), { interruptResponse: true }); await settle(); },
		other: async (text: string) => { agent.steer(user(text)); await settle(); },
		messages: () => agent.state.messages.filter(({ role }) => role !== "system"),
		record: () => agent.state.messages.filter(({ role }) => role !== "system").map(shown),
	};
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the owner's message ends the answer being written, is read at once, and what was written stays as a normal answer",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write({ type: "text", text: "half an ans" });
			await t.owner("stop that");
			ok(t.requests[0]!.signal.aborted, "the request of the answer goes on");
			strictEqual(t.requests.length, 2);
			deepStrictEqual(t.requests[1]!.context, ["user: go", "assistant(stop): half an ans", "user: stop that"]);
			await t.requests[1]!.write({ type: "text", text: "stopped" });
			await t.requests[1]!.end();
			await within("the end of the run", t.run);
			deepStrictEqual(t.record(), ["user: go", "assistant(stop): half an ans", "user: stop that", "assistant(stop): stopped"]);
			deepStrictEqual(t.messages().map((message) => message.diagnostics?.map(({ type }) => type)), [undefined, ["owner_message_interrupt"], undefined, undefined]);
		},
	},
	{
		name: "unfinished thinking, and thinking at the end of an interrupted answer, stay out of the conversation; thinking with its signature before a text stays",
		async run(m) {
			const signed = { type: "thinking", thinking: "whole", thinkingSignature: "s" } as const;
			for (const [written, kept] of [
				[[{ type: "thinking", thinking: "unfinished" }], ""],
				[[signed], ""],
				[[signed, { type: "text", text: "so" }], "<whole>|so"],
				[[signed, { type: "text", text: "so" }, { type: "thinking", thinking: "unfinished" }], "<whole>|so"],
				[[signed, { type: "text", text: "so" }, signed, signed], "<whole>|so"],
			] as const) {
				const t = await rig(m);
				for (const block of written) await t.requests[0]!.write(block);
				await t.owner("stop that");
				strictEqual(t.requests.length, 2);
				deepStrictEqual(t.requests[1]!.context, ["user: go", `assistant(stop): ${kept}`, "user: stop that"]);
				if (kept === "") deepStrictEqual(t.messages()[1]!.content, [], "a request leaves out an answer only when it has no content at all");
				await t.requests[1]!.end();
				await within("the end of the run", t.run);
			}
		},
	},
	{
		name: "messages in a row interrupt one answer: the next one is written to its end, and the one after that may be interrupted again",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write({ type: "text", text: "a" });
			await t.owner("one");
			strictEqual(t.requests.length, 2);
			await t.requests[1]!.write({ type: "text", text: "b" });
			await t.owner("two");
			await t.owner("three");
			ok(!t.requests[1]!.signal.aborted, "messages that keep coming never leave the owner without a finished answer");
			strictEqual(t.requests.length, 2);
			await t.requests[1]!.end();
			strictEqual(t.requests.length, 3);
			deepStrictEqual(t.requests[2]!.context.slice(-3), ["assistant(stop): b", "user: two", "user: three"]);
			await t.owner("four");
			strictEqual(t.requests.length, 4, "a finished answer came between");
			await t.requests[3]!.end();
			await within("the end of the run", t.run);
		},
	},
	{
		name: "a message that comes while a request is prepared goes along with that request; no answer is interrupted for it",
		async run(m) {
			let came = false;
			const t = await rig(m, { beforeRequest: (agent, request) => { if (request === 1 && !came) { came = true; agent.steer(user("and this"), { interruptResponse: true }); } } });
			strictEqual(t.requests.length, 1);
			deepStrictEqual(t.requests[0]!.context, ["user: go", "user: and this"]);
			await t.requests[0]!.write({ type: "text", text: "both" });
			await t.owner("stop that");
			strictEqual(t.requests.length, 2, "nothing was interrupted before, so this answer may be");
			await t.requests[1]!.end();
			await within("the end of the run", t.run);
			deepStrictEqual(t.record(), ["user: go", "user: and this", "assistant(stop): both", "user: stop that", "assistant(stop): "]);
			deepStrictEqual(t.events.filter((type) => type === "turn_start" || type === "turn_end"), ["turn_start", "turn_end", "turn_start", "turn_end"]);
		},
	},
	{
		name: "a message that is taken back before the request it would join leaves that request as it was",
		async run(m) {
			let came = false, takenBack = false;
			const queuedInputPort = {
				async claim(queue: string, drain: () => object[]) { const messages = drain(); if (queue !== "steering" || messages.length === 0) return messages; takenBack = true; return []; },
				async release() {}, async commitConsumption() {},
			};
			const t = await rig(m, { queuedInputPort, beforeRequest: (agent) => { if (!came) { came = true; agent.steer(user("and this"), { interruptResponse: true }); } } });
			ok(takenBack);
			deepStrictEqual(t.requests.map(({ context }) => context), [["user: go"]]);
			await t.requests[0]!.end();
			await within("the end of the run", t.run);
		},
	},
	{
		name: "a message that interrupted nothing, because a tool call was being written, leaves the next answer open to an interruption",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write(CALL);
			await t.owner("one");
			ok(!t.requests[0]!.signal.aborted);
			t.tool.finish.resolve();
			await t.requests[0]!.end("toolUse");
			await t.asked(2);
			await t.requests[1]!.write({ type: "text", text: "half" });
			await t.owner("two");
			ok(t.requests[1]!.signal.aborted, "no answer was interrupted before this one");
			await t.requests[2]!.end();
			await within("the end of the run", t.run);
		},
	},
	{
		name: "a Stop right after the message ends the run, and the next run's first answer may be interrupted",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write({ type: "text", text: "half" });
			t.agent.steer(user("stop that"), { interruptResponse: true });
			t.agent.abort();
			await within("the end of the run", t.run);
			strictEqual(t.requests.length, 1);
			strictEqual(t.agent.state.messages.at(-1)!.stopReason, "aborted");
			ok(t.agent.hasQueuedMessages(), "the message waits, as after any Stop");
			const again = t.agent.prompt("again");
			await settle();
			await t.requests[1]!.write({ type: "text", text: "new" });
			await t.owner("and that");
			ok(t.requests[1]!.signal.aborted);
			await t.requests[2]!.end();
			await within("the end of the second run", again);
		},
	},
	{
		name: "on the Claude subscription a turn that the owner's message ended counts as sent once Claude Code took it, and its process goes on",
		async run({ claude }) {
			const ResponseInterruptedError = claude.ResponseInterruptedError as (new () => Error) | undefined;
			ok(ResponseInterruptedError, "the engine has no ResponseInterruptedError");
			// Claude Code echoes the message it took, and reports a turn it interrupted as a failed one (2.1.x, seen in claude-code-interrupt.ts).
			for (const [what, reason, taken, receipt, sentCount, goesOn, failed] of [
				["the owner's message", new ResponseInterruptedError(), true, { still_queued: [] }, 3, true, null],
				["the owner's message, by a process that must end", new ResponseInterruptedError(), true, undefined, 3, false, null],
				["the owner's message, before Claude Code took the turn", new ResponseInterruptedError(), false, { still_queued: [] }, 1, false, "Claude Code error_during_execution"],
				["a Stop", new Error("Stop"), true, { still_queued: [] }, 1, false, "Claude Code error_during_execution"],
				["a Stop that Claude Code did not confirm", new Error("Stop"), true, "refused", 1, false, null],
				["the owner's message, not confirmed and before Claude Code took the turn", new ResponseInterruptedError(), false, "refused", 1, false, null],
				["its own end", null, true, null, 3, true, null],
			] as const) {
				const ended = Promise.withResolvers<object>(), senpiSessionId = `sent-${what}`;
				let entry: { sentCount: number; readonly activeTurn: { readonly uuid: string } | null };
				const query = {
					async *[Symbol.asyncIterator]() {
						if (taken) yield { type: "user", isReplay: true, uuid: entry.activeTurn!.uuid };
						yield { type: "result", uuid: crypto.randomUUID(), ...await ended.promise };
						await new Promise(() => {});
					},
					async interrupt() { if (receipt === "refused") throw new Error("no answer"); setImmediate(() => ended.resolve({ subtype: "error_during_execution", is_error: true })); return receipt; },
					close() {},
				};
				(claude.overrideSessionRegistryBoundary as (boundary: object) => void)({ queryFactory: () => query });
				try {
					entry = (claude.sessionRegistry as { getOrCreate(options: object): typeof entry }).getOrCreate({ senpiSessionId, accountName: "a", modelId: "m", toolsetHash: "t", systemPromptHash: "p", options: {} });
					entry.sentCount = 1;
					const abort = new AbortController();
					const { messages } = (claude.createSessionTurnAttempt as (...args: unknown[]) => { messages: AsyncIterable<unknown> })(entry, { role: "user", content: "hi" }, ["h1", "h2", "h3"], abort.signal, { emit() {} });
					const read = (async () => { for await (const _message of messages); return null; })().catch((error: Error) => error.message);
					await settle();
					if (reason === null) ended.resolve({ subtype: "success", is_error: false, result: "done" });
					else abort.abort(reason);
					const failure = await within("the end of the attempt", read);
					deepStrictEqual([what, (claude.getBinding as (id: string) => { sentCount: number } | undefined)(senpiSessionId)?.sentCount, (claude.getSession as (id: string) => unknown)(senpiSessionId) !== undefined, failure], [what, sentCount, goesOn, failed]);
					(claude.closeSession as (id: string, why: string) => void)(senpiSessionId, "test");
				} finally { (claude.resetSessionRegistryBoundary as () => void)(); }
			}
		},
	},
	{
		name: "an interrupted answer that lost its unfinished thinking is no rewritten one: its Claude Code conversation is not forked",
		async run({ claude }) {
			const handlers = new Map<string, (event: object, ctx: object) => unknown>();
			(claude.registerSessionRegistry as (pi: object) => void)({ on: (type: string, handler: (event: object, ctx: object) => unknown) => handlers.set(type, handler) });
			const query = { async *[Symbol.asyncIterator]() { await new Promise(() => {}); }, async interrupt() {}, close() {} };
			(claude.overrideSessionRegistryBoundary as (boundary: object) => void)({ queryFactory: () => query });
			try {
				for (const [diagnostics, fork] of [[[{ type: "owner_message_interrupt", timestamp: 1 }], null], [undefined, "assistant_rewritten"]] as const) {
					const senpiSessionId = `rewritten-${fork}`, ctx = { sessionManager: { getSessionId: () => senpiSessionId } };
					const entry = (claude.sessionRegistry as { getOrCreate(options: object): { pendingForkReason: string | null } }).getOrCreate({ senpiSessionId, accountName: "a", modelId: "m", toolsetHash: "t", systemPromptHash: "p", options: {} });
					const answer = (content: readonly Block[], more: object = {}) => ({ message: { role: "assistant", api: "claude-sdk-oauth", provider: "anthropic-subscription", model: "m", stopReason: "stop", content, ...more } });
					await handlers.get("message_update")!(answer([{ type: "thinking", thinking: "unfinished" }, { type: "text", text: "so" }]), ctx);
					await handlers.get("message_end")!(answer([{ type: "text", text: "so" }], diagnostics === undefined ? {} : { diagnostics }), ctx);
					strictEqual(entry.pendingForkReason, fork);
					(claude.closeSession as (id: string, why: string) => void)(senpiSessionId, "test");
				}
			} finally { (claude.resetSessionRegistryBoundary as () => void)(); }
		},
	},
	{
		name: "a prompt with interruptResponse reaches a running answer over RPC, and the state says that the engine takes it",
		run: ({ rpc }) => connected({}, async (c) => {
			strictEqual((await c.data({ type: "get_state" })).responseInterrupt, true);
			const requested = Promise.withResolvers<void>(), never = Promise.withResolvers<void>();
			c.faux.setResponses([async () => { requested.resolve(); await never.promise; return c.say("late"); }, c.say("read at once")]);
			await c.data({ type: "prompt", message: "go", clientInputId: "in-1" });
			await within("the first request", requested.promise);
			strictEqual((await c.data({ type: "prompt", message: "stop that", clientInputId: "in-2", streamingBehavior: "steer", interruptResponse: true })).disposition, "queued");
			await within("the end of the turn", c.session.waitForIdle());
			never.resolve();
			strictEqual(c.faux.getCallLog().length, 2);
			deepStrictEqual((c.session as unknown as { messages: Said[] }).messages.filter(({ role }) => role !== "custom").map(({ role, stopReason }) => `${role}${stopReason ? ` ${stopReason}` : ""}`), ["user", "assistant stop", "user", "assistant stop"]);
		})(rpc),
	},
];

/** Hold on both engines. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a running tool goes on and runs once; the message is read after it",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write(CALL);
			await t.requests[0]!.end("toolUse");
			const signal = await within("the tool", t.tool.started.promise);
			await t.owner("stop that");
			ok(!signal.aborted, "the tool was told to stop");
			strictEqual(t.requests.length, 1);
			t.tool.finish.resolve();
			await t.asked(2);
			deepStrictEqual(t.requests[1]!.context, ["user: go", "assistant(toolUse): [run]", "toolResult: ran", "user: stop that"]);
			await t.requests[1]!.end();
			await within("the end of the run", t.run);
			deepStrictEqual(t.ran, ["t1"]);
		},
	},
	{
		name: "a tool call being written is written to its end and runs once",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write({ type: "text", text: "I run it" });
			await t.requests[0]!.write(CALL);
			await t.owner("stop that");
			ok(!t.requests[0]!.signal.aborted, "the call would be lost");
			t.tool.finish.resolve();
			await t.requests[0]!.end("toolUse");
			await t.asked(2);
			strictEqual(t.requests.length, 2);
			await t.requests[1]!.end();
			await within("the end of the run", t.run);
			deepStrictEqual(t.ran, ["t1"]);
		},
	},
	{
		name: "an answer that falls silent still ends as an error, with what it wrote",
		async run(m) {
			const t = await rig(m, { timeoutMs: 200 });
			await t.requests[0]!.write({ type: "text", text: "half" });
			await within("the end of the run", t.run);
			deepStrictEqual(t.record(), ["user: go", "assistant(error): half"]);
		},
	},
	{
		name: "an input without interruptResponse waits for the answer",
		async run(m) {
			const t = await rig(m);
			await t.requests[0]!.write({ type: "text", text: "a" });
			await t.other("a work reported");
			ok(!t.requests[0]!.signal.aborted);
			strictEqual(t.requests.length, 1);
			await t.requests[0]!.end();
			strictEqual(t.requests.length, 2);
			await t.requests[1]!.end();
			await within("the end of the run", t.run);
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+			if (config.interruptingMessageWaits?.()) {", lines: 6 },
	{ file: PATCH, anchor: "+		config.onResponseInterruptible?.(() => {", lines: 6 },
	{ file: PATCH, anchor: "+		const cut = requestAbortController", lines: 2 },
	{ file: PATCH, anchor: "+				content: cut ? writtenContent(partialMessage)", lines: 1 },
	{ file: PATCH, anchor: "+		if (options?.interruptResponse) {", lines: 4 },
	{ file: PATCH, anchor: "+	private interruptResponse(): void {", lines: 9 },
	{ file: PATCH, anchor: "+			interruptingMessageWaits: () =>", lines: 1 },
	{ file: PATCH, anchor: "+		this.answerOwed = false;", lines: 1 },
	{ file: PATCH, anchor: "+	const content = (partial?.content ?? [])", lines: 3 },
	{ file: PATCH, anchor: "+			this.agent.steer(message, { ahead, interruptResponse", lines: 1 },
	{ file: PATCH, anchor: "+				const cut = turn.aborted", lines: 2 },
	{ file: PATCH, anchor: "+					publishBinding(entry, bindingFromEntry({ ...entry", lines: 1 },
	{ file: PATCH, anchor: "+		const interrupted = turn.aborted", lines: 2 },
	{ file: PATCH, anchor: "+		if (event.message.diagnostics?.some(", lines: 2 },
	{ file: PATCH, anchor: "+							interruptResponse: command.interruptResponse,", lines: 1 },
	{ file: PATCH, anchor: "+		responseInterrupt: true,", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "waiting-message-ignored", pattern: /config\.interruptingMessageWaits\?\.\(\)/g, replace: () => "false" },
	{ name: "queue-not-read", pattern: /await drainSteering\(\)/g, replace: () => "[]" },
	{ name: "request-not-ended", pattern: /requestAbortController\.abort\(new ResponseInterruptedError\(\)\);/g, replace: () => "" },
	{ name: "another-reason", pattern: /new ResponseInterruptedError\(\)/g, replace: () => 'new Error("ended")' },
	{ name: "tool-call-ignored", pattern: / \|\| partialMessage\?\.content\.some\(\(block\) => block\.type === "toolCall"\)/g, replace: () => "" },
	{ name: "thinking-kept", pattern: /writtenContent\(partialMessage\)/g, replace: () => "(partialMessage?.content ?? [])" },
	{ name: "message-not-marked", pattern: /this\.interruptingMessages\.add\(message\);/g, replace: () => "" },
	{ name: "owed-answer-forgotten", pattern: /this\.writesOwedAnswer = this\.answerOwed/g, replace: () => "this.writesOwedAnswer = false" },
	{ name: "any-answer-pays", pattern: /if \(this\.writesOwedAnswer\) /g, replace: () => "" },
	{ name: "end-not-kept", pattern: /this\.endResponse = interrupt;/g, replace: () => "" },
	{ name: "last-thinking-kept", pattern: /while \(content\.at\(-1\)\?\.type === "thinking"\) content\.pop\(\);/g, replace: () => "" },
	{ name: "one-thinking-dropped", pattern: /while \(content/g, replace: () => "if (content" },
	{ name: "signature-ignored", pattern: / \|\| Boolean\(block\.thinkingSignature\)/g, replace: () => "" },
	{ name: "option-dropped", pattern: /, interruptResponse: input\.interruptResponse === true/g, replace: () => "" },
	{ name: "interruption-not-seen", pattern: /commitBoundary\.forget\(sessionId\);/g, replace: () => ";" },
	{ name: "count-of-a-closed-entry", pattern: /\{ \.\.\.entry, sentCount: hashes\.length \}/g, replace: () => "entry" },
	{ name: "taking-ignored", pattern: / && turn\.claimed/g, replace: () => "" },
	{ name: "reason-ignored", pattern: / && (?:turn\.)?signal\?\.reason instanceof ResponseInterruptedError/g, replace: () => "" },
	{ name: "failure-kept", pattern: /interrupted \? undefined : /g, replace: () => "" },
	{ name: "command-field-dropped", pattern: /interruptResponse: command\.interruptResponse,/g, replace: () => "" },
];
