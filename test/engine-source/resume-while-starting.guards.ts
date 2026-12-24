import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { connect, loadConnection, type Connection, type Loose, type Modules, within } from "../fixtures/engine-source-connection.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 718, the resume-while-starting patch. resume_queued_input ran the queued input it names unless a turn ran or the conversation was
// summarized. A turn that is still starting does not count as running, so the second of two messages overtook the first one, or the notice
// that woke the session. The turn that starts takes the queue along; a resume meanwhile answers busy. A message whose turn was refused
// after the engine had asked its extensions counted as started, so what was queued behind it stayed there; now it runs.
export const PATCH = patchFile("senpi", "resume-while-starting");
export type { Modules };
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> =>
	loadConnection(src, root, "resume-while-starting", [], options);

/** Holds every turn between its admission and its first request, where the engine asks its extensions. */
function holdStart(c: Connection) {
	const entered = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
	const session = c.session as unknown as { readonly extensionRunner: { emitBeforeAgentStart(...args: unknown[]): Promise<unknown> } };
	const runner = session.extensionRunner, original = runner.emitBeforeAgentStart.bind(runner);
	runner.emitBeforeAgentStart = async (...args) => { runner.emitBeforeAgentStart = original; entered.resolve(); await go.promise; return await original(...args); };
	return { entered: entered.promise, go: () => go.resolve(), fail: () => go.reject(new Error("no turn")) };
}
const said = (c: Connection): string[] => (c.session as unknown as { readonly messages: readonly { readonly role: string; readonly content: unknown }[] }).messages.filter(({ role }) => role === "user" || role === "custom")
	.map(({ content }) => typeof content === "string" ? content : (content as readonly { readonly text?: string }[]).map((block) => block.text ?? "").join(""))
	.filter((text) => !text.startsWith("<environment_context>"));
const second = { type: "prompt", message: "second", clientInputId: "in-2", streamingBehavior: "steer" };

/** `first` starts a turn; the second input is queued and resumed while that turn is still starting. */
const order = (first: Loose) => async (m: Modules): Promise<void> => {
	const c = await connect(m, {});
	try {
		const start = holdStart(c);
		c.faux.setResponses([c.say("one"), c.say("two"), c.say("three")]);
		const started = c.send(first);
		await within("the start of the turn", start.entered);
		strictEqual((await c.data(second)).disposition, "queued");
		const { queueEpoch } = await c.data({ type: "get_state" });
		const resume = await c.data({ type: "resume_queued_input", clientInputId: "in-2", queueEpoch });
		start.go();
		await started;
		await within("both inputs", (async () => { while (said(c).length < 2) await new Promise<void>((resolve) => setImmediate(resolve)); })());
		await within("the idle session", c.session.waitForIdle());
		deepStrictEqual([resume, said(c)], [{ disposition: "busy" }, ["first", "second"]]);
	} finally { await c.close(); }
};

const MESSAGE = { type: "prompt", message: "first", clientInputId: "in-1", streamingBehavior: "steer" };
const NOTICE = { type: "send_custom_message", customType: "zgw.work_update", content: "first", display: false, triggerTurn: true, deliverAs: "followUp" };

/** A start that is refused after the engine asked its extensions, as one whose context is too large. */
const refusedStart = (first: Loose, left: readonly string[]) => async (m: Modules): Promise<void> => {
	const c = await connect(m, {});
	try {
		const start = holdStart(c), session = c.session as unknown as { waitForSessionWork(): Promise<void> };
		c.faux.setResponses([c.say("one"), c.say("two")]);
		const started = c.send(first);
		await within("the start of the turn", start.entered);
		strictEqual((await c.data(second)).disposition, "queued");
		start.fail();
		await started;
		await within("the end of the work", session.waitForSessionWork());
		await within("the idle session", c.session.waitForIdle());
		deepStrictEqual(said(c).sort(), left);
	} finally { await c.close(); }
};

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "an input queued behind a message whose turn is refused late runs without another resume", run: refusedStart(MESSAGE, ["second"]) },
	{ name: "an input queued while a message starts a turn is not resumed before that message", run: order(MESSAGE) },
	{ name: "an input queued while a notice starts a turn is not resumed before that notice", run: order(NOTICE) },
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a notice whose turn is refused stays queued and runs with the input behind it", run: refusedStart(NOTICE, ["first", "second"]) },
	{
		name: "an input queued during a running turn is left to that turn",
		async run(m) {
			const c = await connect(m, {});
			try {
				const requested = Promise.withResolvers<void>(), go = Promise.withResolvers<void>();
				c.faux.setResponses([async () => { requested.resolve(); await go.promise; return c.say("one"); }, c.say("two")]);
				await c.data(MESSAGE);
				await within("the first request", requested.promise);
				await c.data(second);
				const { queueEpoch } = await c.data({ type: "get_state" });
				deepStrictEqual(await c.data({ type: "resume_queued_input", clientInputId: "in-2", queueEpoch }), { disposition: "busy" });
				go.resolve();
				await within("the idle session", c.session.waitForIdle());
				deepStrictEqual(said(c), ["first", "second"]);
			} finally { await c.close(); }
		},
	},
	{
		name: "an input that waits in the queue of an idle session is resumed",
		async run(m) {
			const c = await connect(m, {});
			try {
				c.faux.setResponses([c.say("one")]);
				await c.data({ type: "steer", message: "waits", clientInputId: "in-1" });
				const { queueEpoch } = await c.data({ type: "get_state" });
				deepStrictEqual(await c.data({ type: "resume_queued_input", clientInputId: "in-1", queueEpoch }), { disposition: "scheduled" });
				await c.next("the resumed run", (record) => record.type === "queued_input_resume" && record.disposition === "resumed");
				await within("the idle session", c.session.waitForIdle());
				deepStrictEqual(said(c), ["waits"]);
			} finally { await c.close(); }
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+		if (this.isStreaming || this.isCompacting || this._promptStartPending", lines: 2 },
	{ file: PATCH, anchor: "+			messages = undefined;", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "message-start-ignored", pattern: / \|\| this\._promptStartPending/g, replace: () => "" },
	{ name: "notice-start-ignored", pattern: / \|\| this\._activeWakeTurnClaim !== undefined/g, replace: () => "" },
	{ name: "notice-start-inverted", pattern: /_activeWakeTurnClaim !== undefined/g, replace: () => "_activeWakeTurnClaim === undefined" },
	{ name: "late-refusal-counts-as-started", pattern: /messages = undefined;/g, replace: () => "" },
	{ name: "answer-scheduled", pattern: /disposition: "busy"/g, replace: () => 'disposition: "scheduled"' },
];
