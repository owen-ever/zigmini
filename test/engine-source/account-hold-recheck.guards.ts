import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { type Engine, type FauxModel, type Opened, type Session, sessionEngine } from "../fixtures/engine-source-session.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// Bug 354: the account-hold-recheck patch. A session refuses a turn while it holds its provider for a usage limit; only a
// person's turn rechecks the hold first. The gateway's connection never declares interactive_user, so the operator's
// "continue" was an automated turn and was refused with the old limit text. An input sent with originalInput (the gateway's
// delegated or human original) rechecks too, sent to an idle session or queued behind the turn that met the limit.
// The guards run a real session on a scripted model.
export const PATCH = patchFile("senpi", "account-hold-recheck");

type Options = Readonly<Record<string, unknown>>;
interface Unusable { note(model: object, failure: { errorMessage: string }): unknown; isUnusable(model: object): boolean; isProviderSpent(provider: string): boolean }
type Guarded = (attribution: string) => string | undefined | Promise<string | undefined>;
/** The private members the guards read or replace on a real session. */
interface Inside {
	readonly _retryFallback: { readonly unusable: Unusable };
	_usageOfSelectableAccounts: () => Promise<readonly object[]>;
	_guardAccountHolds: Guarded;
	_queuedInputUsageHold: () => Promise<unknown>;
	readonly extensionRunner: { hasHandlers(name: string): boolean; emitInput(...args: unknown[]): Promise<{ readonly action: string }> };
}
export interface Modules { readonly engine: Engine }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	return { engine: await sessionEngine(await patchedSource(src, root, "senpi", "account-hold-recheck", options)) };
}

/** No reset is stated, so the hold's length is a guess. */
const GUESSED = "usage_limit_reached: the usage limit has been reached";
const STATED = `${GUESSED} (retry-after-ms: ${3 * 60 * 60_000})`;
const WEEKLY = "You have hit your weekly usage limit.";
const AGENT: Options = { source: "rpc", interactiveUser: false };
const DELEGATED: Options = { ...AGENT, originalInput: { version: 1, inputId: "c1", origin: "delegated", receiptId: "zgw:work-command:c1", textBlocks: ["continue"] } };
const PERSON: Options = { source: "rpc", interactiveUser: true };
const inside = (session: Session): Inside => session as unknown as Inside;
const requests = ({ faux }: Opened) => faux.getCallLog().length;

async function withSession(m: Modules, models: readonly [FauxModel, ...FauxModel[]], run: (opened: Opened) => Promise<void>): Promise<void> {
	const opened = await m.engine.open({ models, modelId: models[0].id });
	try { await run(opened); } finally { await opened.close(); }
}
/** A session whose first turn met `limit`; the scripted provider serves again afterwards. */
const spent = (m: Modules, limit: string, run: (opened: Opened) => Promise<void>, id = "fake-1") => withSession(m, [{ id }, { id: `${id}-other` }], async (opened) => {
	opened.faux.setResponses([m.engine.say("", { stopReason: "error", errorMessage: limit }), m.engine.say("served"), m.engine.say("served")]);
	await opened.session.prompt("first", AGENT);
	strictEqual(requests(opened), 1);
	await run(opened);
});
/** What became of an input: "sent" once its request reached the provider, else the refusal's name. */
async function send(opened: Opened, options: Options): Promise<string> {
	const before = requests(opened);
	try { await opened.session.prompt("continue", options); } catch (error) { return error instanceof Error ? error.name : String(error); }
	return requests(opened) > before ? "sent" : "nothing";
}
const REFUSED = "AccountUsageLimitError";

/** Queues `inputs` behind a running turn that then meets `limit`; answers the requests sent and the inputs left waiting. */
async function queued(m: Modules, limit: string, inputs: readonly (readonly ["prompt" | "steer" | "followUp", Options])[],
	prepare: (session: Session, provider: string) => void = () => {}): Promise<{ readonly requests: number; readonly waiting: number }> {
	let result = { requests: 0, waiting: 0 };
	await withSession(m, [{ id: "fake-1" }], async (opened) => {
		const { session, faux } = opened;
		const requested = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		faux.setResponses([async () => {
			requested.resolve();
			await release.promise;
			return m.engine.say("", { stopReason: "error", errorMessage: limit });
		}, ...inputs.map(() => m.engine.say("served"))]);
		prepare(session, opened.model("fake-1").provider);
		const first = session.prompt("first", AGENT);
		try {
			await Promise.race([requested.promise, first.then(() => { throw new Error("engine_source_first_turn_ended"); })]);
			for (const [method, options] of inputs) {
				if (method === "prompt") await session.prompt("continue", { ...options, streamingBehavior: "followUp" });
				else await session[method]("continue", undefined, options);
			}
			strictEqual(session.pendingMessageCount, inputs.length);
		} finally { release.resolve(); }
		await first;
		await session.waitForIdle();
		await session.waitForSettledSessionWork();
		result = { requests: requests(opened), waiting: session.pendingMessageCount };
	});
	return result;
}

/** Fail without the patch. */
export const CHANGE_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "a delegated original input rechecks a guessed account hold and goes on (bug 354)",
		run: (m) => spent(m, GUESSED, async (opened) => strictEqual(await send(opened, DELEGATED), "sent")),
	},
	{
		name: "a weekly family hold lets a delegated input try the family",
		run: (m) => spent(m, WEEKLY, async (opened) => strictEqual(await send(opened, DELEGATED), "sent"), "claude-opus-5"),
	},
	{
		name: "a delegated input's account recheck leaves another model's own limit in place",
		run: (m) => spent(m, GUESSED, async (opened) => {
			const other = opened.model("fake-1-other");
			const { unusable } = inside(opened.session)._retryFallback;
			unusable.note(other, { errorMessage: "You have hit your usage limit for this model." });
			strictEqual(await send(opened, DELEGATED), "sent");
			strictEqual(unusable.isUnusable(other), true);
		}),
	},
	{
		name: "a delegated input is guarded as a person's turn, so usage is read again and the Claude pool decides, while its input event stays the agent's",
		run: (m) => withSession(m, [{ id: "fake-1" }], async (opened) => {
			opened.faux.setResponses([m.engine.say("served"), m.engine.say("served"), m.engine.say("served")]);
			const own = inside(opened.session);
			const seen: unknown[] = [];
			const guard = own._guardAccountHolds.bind(opened.session);
			own._guardAccountHolds = (attribution) => { seen.push(["guard", attribution]); return guard(attribution); };
			const has = own.extensionRunner.hasHandlers.bind(own.extensionRunner);
			own.extensionRunner.hasHandlers = (name) => name === "input" || has(name);
			own.extensionRunner.emitInput = async (...args) => { seen.push(["input", args[5]]); return { action: "continue" }; };
			for (const options of [DELEGATED, AGENT, PERSON]) await opened.session.prompt("continue", options);
			deepStrictEqual(seen, [["guard", "user"], ["input", "agent"], ["guard", "agent"], ["input", "agent"], ["guard", "user"], ["input", "user"]]);
		}),
	},
	{
		name: "an original input queued behind the turn that met the limit rechecks the hold and runs",
		async run(m) {
			for (const method of ["prompt", "steer", "followUp"] as const)
				deepStrictEqual([method, await queued(m, GUESSED, [[method, DELEGATED]])], [method, { requests: 2, waiting: 0 }]);
		},
	},
	{
		name: "one original input among the queued ones is enough for the recheck",
		async run(m) {
			const { requests: sent, waiting } = await queued(m, GUESSED, [["prompt", AGENT], ["prompt", DELEGATED]]);
			deepStrictEqual([sent > 1, waiting], [true, 0]);
		},
	},
	{
		name: "a queued original input releases a hold that the Claude pool decides on",
		async run(m) {
			let held: readonly boolean[] = [];
			await queued(m, STATED, [["prompt", DELEGATED]], (session, provider) => {
				const own = inside(session);
				const { unusable } = own._retryFallback;
				const check = own._queuedInputUsageHold.bind(session);
				own._guardAccountHolds = (attribution) => attribution === "user" ? provider : undefined;
				own._queuedInputUsageHold = async () => {
					const before = unusable.isProviderSpent(provider);
					const answer = await check();
					held = [before, unusable.isProviderSpent(provider)];
					return answer;
				};
			});
			deepStrictEqual(held, [true, false]);
		},
	},
];

export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "an automated input keeps a guessed account hold and a weekly family hold (senpi#3131)",
		async run(m) {
			await spent(m, GUESSED, async (opened) => strictEqual(await send(opened, AGENT), REFUSED));
			await spent(m, WEEKLY, async (opened) => strictEqual(await send(opened, AGENT), REFUSED), "claude-opus-5");
		},
	},
	{
		name: "a person's input (interactive_user) without an original input still rechecks the hold",
		run: (m) => spent(m, GUESSED, async (opened) => strictEqual(await send(opened, PERSON), "sent")),
	},
	{
		name: "a delegated input keeps a hold whose reset the provider stated until newer usage shows capacity",
		run: (m) => spent(m, STATED, async (opened) => {
			strictEqual(await send(opened, DELEGATED), REFUSED);
			const { provider } = opened.model("fake-1");
			inside(opened.session)._usageOfSelectableAccounts = async () => [{ provider, account: "a",
				windows: [{ id: "5h", label: "5h", usedPercent: 12 }], reportedAt: new Date(Date.now() + 60_000).toISOString() }];
			strictEqual(await send(opened, DELEGATED), "sent");
		}),
	},
	{
		name: "a queued automated input waits under a hold, and so does a queued original input under a stated reset",
		async run(m) {
			deepStrictEqual(await queued(m, GUESSED, [["prompt", AGENT]]), { requests: 1, waiting: 1 });
			deepStrictEqual(await queued(m, STATED, [["prompt", DELEGATED]]), { requests: 1, waiting: 1 });
		},
	},
];
export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...CHANGE_GUARDS, ...KEPT_GUARDS];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: '+	return attributionOf(options) === "user" || options?.originalInput !== undefined;', lines: 1 },
	{ file: PATCH, anchor: "+				const guarded = this._guardAccountHolds(", lines: 1 },
	{ file: PATCH, anchor: "+		if (input.originalInput !== undefined) this._originalInputs.set(", lines: 1 },
	{ file: PATCH, anchor: "+				.some((queued) => this._originalInputs.has(queued));", lines: 3 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "original-input-ignored", pattern: / \|\| options\?\.originalInput !== undefined/g, replace: () => "" },
	{ name: "person-turn-ignored", pattern: /attributionOf\(options\) === "user" \|\| /g, replace: () => "" },
	{ name: "every-input-rechecks", pattern: /attributionOf\(options\) === "user" \|\| options.*undefined/g, replace: () => "true" },
	{ name: "call-reverted-to-stock", pattern: /rechecksHeldAccount\(options\) \? "user" : "agent"/g, replace: () => "attributionOf(options)" },
	{ name: "attribution-swapped", pattern: /\? "user" : "agent"/g, replace: () => '? "agent" : "user"' },
	{ name: "queue-reverted-to-stock", pattern: /deliberate \? "user" : "agent"/g, replace: () => '"agent"' },
	{ name: "some-to-every", pattern: /\.some\(/g, replace: () => ".every(" },
];
