import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { importPlaced, MANIFEST, patchedEngine, PIN, SENPI } from "./engine-5179-patched.ts";

// The settle-order patch: AgentSession._emitAgentSettled emits the RPC agent_settled event after the extension
// agent_settled handlers (the 5.1.51 order). The gateway binds the next input on that client edge, and the bridge
// extension retires the settled run's bindings in its handler; stock 5.1.79 told clients first (omo#11419).
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-settle-order.patch`;
const SESSION = `${SENPI}/core/agent-session.js`;

type Self = Record<string, unknown> & { _settledHandlersYield?: unknown };
type Proto = {
	_emitAgentSettled(this: Self): Promise<void>;
	_yieldSettledHandlers(this: Self): void;
	_yieldHeldSettledHandlers(this: Self): void;
};
export interface Modules {
	readonly proto: Proto;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const modules = await importPlaced(patched, [SESSION]);
	const session = modules[SESSION]!.AgentSession as { prototype: Proto };
	return {
		proto: session.prototype,
		integrity: () => {
			patched.integrity([SESSION]);
			const text = patched.texts.get(SESSION)!;
			const start = text.indexOf("    async _emitAgentSettled(");
			const body = text.slice(start, text.indexOf("\n    }\n", start));
			const emits = [...body.matchAll(/this\._emit\(\{ type: "agent_settled" \}\);/g)].map((match) => match.index);
			strictEqual(emits.length, 1);
			ok(emits[0]! > body.indexOf("this._extensionRunner.emit({"));
			ok(emits[0]! > body.indexOf("await Promise.race([handlers, settleYield.promise"));
		},
	};
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** The members of AgentSession the settle edge uses; `handlers` stands in for the extension runner's walk. */
function session(proto: Proto, handlers: (self: Self) => Promise<void>) {
	const log: string[] = [];
	const self: Self = {
		agent: { state: { isStreaming: false } },
		_isAgentRunActive: true,
		_toolBarrier: { clear() {} },
		_warnQueuedInputOutlivingRun() {},
		externalAdmission: { observeRunSettled() {} },
		_agentSettledDelivery: { begin() {}, cancel() {}, finish: () => ({ actions: [() => log.push("deferred actions")], turnClaims: [] }) },
		_userAbortGeneration: 0,
		_settlementEpoch: 0,
		_takeRunFallbackExhaustion: () => undefined,
		_emit: (event: { type: string }) => log.push(`client ${event.type}`),
		_extensionRunner: {
			emit: (event: { type: string }) => { log.push(`handlers start ${event.type}`); return handlers(self); },
			releaseHeldHandlers: (_scope: unknown, how?: string) => log.push(`handlers released ${how ?? "quietly"}`),
		},
		_handlerTurnScope: {},
		_yieldHeldSettledHandlers: proto._yieldHeldSettledHandlers,
		_sessionLogger: { warn: (name: string) => log.push(`warn ${name}`) },
		_abortProvenance: { takeLateUserJoin: () => false, closeAgentEndBoundary() {} },
		_resolveIdleWaitIfIdle() {},
		_emitAgentIdleAfterDeferredTurns: async () => { log.push("agent idle"); },
	};
	return { self, log };
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "5179 clients hear agent_settled once, only after every extension agent_settled handler finished",
		async run({ proto }) {
			const { self, log } = session(proto, async () => {
				await tick();
				log.push("handler one finished");
				await tick();
				log.push("handler two finished");
			});
			await proto._emitAgentSettled.call(self);
			await tick();
			deepStrictEqual(log, ["handlers start agent_settled", "handler one finished", "handler two finished", "client agent_settled",
				"deferred actions", "agent idle"]);
		},
	},
	{
		name: "5179 a person's prompt that yields the settle handlers still reaches clients before agent_settled",
		async run({ proto }) {
			let finish = () => {};
			const { self, log } = session(proto, (target) => new Promise<void>((resolve) => {
				finish = () => { log.push("held handler finished"); resolve(); };
				queueMicrotask(() => {
					log.push("person prompt yields");
					proto._yieldSettledHandlers.call(target);
				});
			}));
			await proto._emitAgentSettled.call(self);
			deepStrictEqual(log, ["handlers start agent_settled", "person prompt yields", "handlers released yielded", "client agent_settled",
				"deferred actions", "agent idle"]);
			// The yielded walk runs on detached: its held handler finishes later, after the settle and idle edges.
			finish();
			await tick();
			deepStrictEqual(log.slice(6), ["held handler finished"]);
			strictEqual(log.filter((line) => line === "client agent_settled").length, 1);
		},
	},
];

export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "5179 settle-order patch moves only the client agent_settled emit and binds agent-session.js", run: ({ integrity }) => integrity() },
];

const EMIT = 'this._emit({ type: "agent_settled" });';
export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: `+            ${EMIT}`, lines: 1 },
	{ file: PATCH, anchor: "+            // zigmini settle-order: clients hear agent_settled after the extension handlers below", lines: 1 },
];
// apply-patch checks hunk line counts, so each mutant rewrites one added line in place. The stock order comes back by
// putting the emit on the patch's first comment line, ahead of the handler walk (the stock line position).
const ADDED = /^\+ {12}this\._emit\(\{ type: "agent_settled" \}\);$/g;
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "emit-before-handlers", pattern: /^\+ {12}\/\/ zigmini settle-order:.*$/g, replace: () => `+            ${EMIT}` },
	{ name: "emit-dropped", pattern: ADDED, replace: () => "+" },
	{ name: "emit-deferred", pattern: ADDED, replace: () => `+            queueMicrotask(() => ${EMIT.slice(0, -1)});` },
	{ name: "emit-type-changed", pattern: ADDED, replace: () => `+            ${EMIT.replace("agent_settled", "agent_idle")}` },
];
