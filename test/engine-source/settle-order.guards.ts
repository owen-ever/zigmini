import { deepStrictEqual } from "node:assert/strict";
import { type Engine, type Session, sessionEngine } from "../fixtures/engine-source-session.ts";
import { patchedSource, patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";

// The settle-order patch: a session emits the client agent_settled event after the extension agent_settled handlers (the
// 5.1.51 order). The gateway binds the next input on that client edge, and the bridge extension retires the settled run's
// bindings in its handler; upstream tells clients first (omo#11419). The guards run a real session on a scripted model.
export const PATCH = patchFile("senpi", "settle-order");

interface SettledEvent { readonly type: string; readonly deliveryDone?: Promise<void> }
interface Runner { emit(event: SettledEvent): Promise<unknown> }
export interface Modules { readonly engine: Engine }

export async function load(src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> {
	return { engine: await sessionEngine(await patchedSource(src, root, "senpi", "settle-order", options)) };
}

/** Opens a session whose agent_settled handlers are `handlers` and logs the client's run events in order. */
async function settling(m: Modules, answers: number, handlers: (event: SettledEvent, session: Session, log: string[]) => Promise<void>,
	run: (session: Session) => Promise<void>): Promise<string[]> {
	const { session, faux, close } = await m.engine.open({ models: [{ id: "fake-1" }], modelId: "fake-1" });
	try {
		const log: string[] = [];
		const runner = (session as unknown as { extensionRunner: Runner }).extensionRunner;
		const emit = runner.emit.bind(runner);
		runner.emit = async (event) => {
			if (event.type !== "agent_settled") return await emit(event);
			log.push("handlers start");
			await handlers(event, session, log);
		};
		session.subscribe((event) => { if (event.type === "agent_settled" || event.type === "agent_start") log.push(`client ${event.type}`); });
		faux.setResponses(Array.from({ length: answers }, () => m.engine.say("done")));
		await run(session);
		await session.waitForIdle();
		await session.waitForSettledSessionWork();
		return log;
	} finally { await close(); }
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "clients hear agent_settled once, after every extension handler finished and before the delivery is done",
		async run(m) {
			let delivered: Promise<void> | undefined;
			const log = await settling(m, 1, async (event, _session, lines) => {
				delivered = event.deliveryDone?.then(() => { lines.push("delivery done"); });
				await Promise.resolve();
				lines.push("handler one finished");
				await Promise.resolve();
				lines.push("handler two finished");
			}, (session) => session.prompt("hello"));
			await delivered;
			deepStrictEqual(log, ["client agent_start", "handlers start", "handler one finished", "handler two finished", "client agent_settled", "delivery done"]);
		},
	},
	{
		name: "a person's prompt that yields a held handler starts its turn after agent_settled reached clients",
		async run(m) {
			const held = Promise.withResolvers<void>();
			let second: Promise<void> | undefined;
			const log = await settling(m, 2, async (_event, session, lines) => {
				if (second !== undefined) return;
				lines.push("person prompt");
				second = session.prompt("next");
				await held.promise;
			}, async (session) => {
				try {
					await session.prompt("hello");
					await second;
				} finally { held.resolve(); }
			});
			deepStrictEqual(log, ["client agent_start", "handlers start", "person prompt", "client agent_settled",
				"client agent_start", "handlers start", "client agent_settled"]);
		},
	},
];

const EMIT = 'this._emit({ type: "agent_settled" });';
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: `+			${EMIT}`, lines: 1 },
	{ file: PATCH, anchor: "+			// zigmini settle-order: clients hear agent_settled after the extension handlers below", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place. The stock order comes back by
// putting the emit on the patch's first comment line, ahead of the handler walk. enumerateMutants reads the "+" of an
// added line as code, so the comment line is mutated too.
const ADDED = /this\._emit\(\{ type: "agent_settled" \}\);$/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "emit-before-handlers", pattern: /\/\/ zigmini settle-order:.*$/g, replace: () => EMIT },
	{ name: "emit-dropped", pattern: ADDED, replace: () => "" },
	{ name: "emit-after-delivery", pattern: ADDED, replace: () => `void delivery.promise.then(() => ${EMIT.slice(0, -1)});` },
	{ name: "emit-type-changed", pattern: ADDED, replace: () => EMIT.replace("agent_settled", "agent_start") },
];
