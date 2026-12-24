import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { connected, type Connection, loadConnection, type Loose, type Modules } from "../fixtures/engine-source-connection.ts";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// When the message about a slow command reaches the model (slow-command-reminder patch; slow-command-reminder.guards.ts has its text). The
// operator takes the message so that the model decides before it splits a command (2026-12-24), and the released engine only records it: the turn
// that ran the command never reads it. The guards run a real session on the scripted model; the tool events of the slow command are made here.
export type { Modules };
const NAME = "slow-command-reminder";
const EXTENSION = "core/extensions/builtin/slow-command-reminder/index.ts";
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadConnection(src, root, NAME, [EXTENSION], options);

const OWNER = "Is the build done?";
const count = (messages: unknown, part: string): number => JSON.stringify(messages).split(part).length - 1;
const requests = (c: Connection): readonly unknown[] => c.faux.getCallLog().map(({ context }) => context.messages);
const REMINDER = "One of your commands was slow.";
const session = (run: (c: Connection) => Promise<void>) =>
	connected({ capabilities: ["question"], extensions: [EXTENSION, "core/extensions/builtin/ask-user/index.ts"], modelId: "claude-opus-5-6" }, run);

/** A shell command of 20 seconds in an eval cell; `background`: the cell gave its result after one second and the command went on. Waits until the engine has taken the message. */
async function slowCommand(c: Connection, { background = false }: { readonly background?: boolean } = {}): Promise<void> {
	const owner = c.session as unknown as Loose & { readonly _extensionRunner: { emit(event: object): Promise<unknown> } };
	const send = owner.sendCustomMessage as (...args: unknown[]) => Promise<void>;
	const taken: Promise<void>[] = [];
	owner.sendCustomMessage = (...args: unknown[]) => { const done = send.apply(owner, args); taken.push(done); return done; };
	const clock = performance.now;
	const at = async (seconds: number, event: object) => {
		performance.now = () => seconds * 1000;
		try { await owner._extensionRunner.emit({ result: {}, isError: false, args: {}, ...event }); } finally { performance.now = clock; }
	};
	const cell = { toolName: "eval", toolCallId: "cell" }, command = { toolName: "bash", toolCallId: "command", parentToolCallId: "cell" };
	try {
		await at(0, { type: "tool_execution_start", ...cell });
		await at(0, { type: "tool_execution_start", ...command });
		if (background) await at(1, { type: "tool_execution_end", ...cell });
		await at(20, { type: "tool_execution_end", ...command });
		if (!background) await at(20.1, { type: "tool_execution_end", ...cell });
		strictEqual(taken.length, 1, "one slow command gives one message");
		await Promise.all(taken);
	} finally { owner.sendCustomMessage = send; }
}

/** A turn that is in the middle of a tool call while `meanwhile` runs; gives what its next request holds. */
async function nextRequest(c: Connection, meanwhile: () => Promise<void>): Promise<unknown> {
	c.faux.setResponses([c.ask("call-1", true), c.say("done")]);
	await c.data({ type: "prompt", message: "work" });
	const question = await c.question();
	await meanwhile();
	await c.answer(question.id, { answers: { [(question.questions as { id: string }[])[0]!.id]: { selected: ["SQLite"] } } });
	await c.session.waitForIdle();
	strictEqual(requests(c).length, 2, "the message starts no request of its own");
	return requests(c)[1];
}

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{ name: "the next request of the turn that ran the command has the message, once", run: session(async (c) => {
		strictEqual(count(await nextRequest(c, () => slowCommand(c)), REMINDER), 1);
	}) },
	{ name: "a message of the user that waits for the same request is in it, too", run: session(async (c) => {
		const request = await nextRequest(c, async () => {
			await c.data({ type: "prompt", message: OWNER, streamingBehavior: "steer" });
			await slowCommand(c);
		});
		deepStrictEqual([count(request, OWNER), count(request, REMINDER)], [1, 1]);
	}) },
];

/** These hold with and without the patch. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{ name: "a command that ends in the background of an idle session starts no turn, and the next turn has the message", run: session(async (c) => {
		c.faux.setResponses([c.say("one"), c.say("two")]);
		await c.data({ type: "prompt", message: "first" });
		await c.session.waitForIdle();
		await slowCommand(c, { background: true });
		await c.session.waitForIdle();
		strictEqual(requests(c).length, 1);
		await c.data({ type: "prompt", message: OWNER });
		await c.session.waitForIdle();
		deepStrictEqual([requests(c).length, count(requests(c)[1], REMINDER), count(requests(c)[1], OWNER)], [2, 1, 1]);
	}) },
	{ name: "a command that ends in the background while the model writes its last answer brings no second answer", run: session(async (c) => {
		const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
		c.faux.setResponses([async () => { started.resolve(); await release.promise; return c.say("the answer"); }, c.say("a second answer")]);
		await c.data({ type: "prompt", message: "work" });
		await started.promise;
		await slowCommand(c, { background: true });
		release.resolve();
		await c.session.waitForIdle();
		strictEqual(requests(c).length, 1);
	}) },
];
export const GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const BEHAVIOR_GUARDS = GUARDS;

const PATCH = patchFile("senpi", NAME);
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\t\tconst inRunningCall =", lines: 1 },
	{ file: PATCH, anchor: "+\t\t\tinRunningCall ?", lines: 1 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "always-steered", pattern: /inRunningCall \? /g, replace: () => "true ? " },
	{ name: "never-steered", pattern: /inRunningCall \? /g, replace: () => "false ? " },
	{ name: "cell-not-asked", pattern: /startedAt\.has\(event\.parentToolCallId\)/g, replace: () => "false" },
	{ name: "cell-inverted", pattern: /startedAt\.has/g, replace: () => "!startedAt.has" },
];
