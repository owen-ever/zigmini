import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import { patchFile } from "../fixtures/engine-source.ts";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { binding, type Endpoint, load as loadHost, type Modules, onEndpoint, type Park, startHost, within } from "./restart-contract.guards.ts";

// Bug 746: the registry shows a session as open before the router has made its binding. A second open of the same session that arrived
// in between made a binding of its own, and a binding starts the session: it started twice, and a child task refused the Resume of a
// parent whose credential the second start had changed. OMO 5.1.79 has that gap for every session. The new engine runs an open under
// the lock of the session's id, from before the registry to its end (core/session-retirement.ts queueOpen, senpi#9003), so a session
// that has a file waits its turn: KEPT_GUARDS hold that without the patch. A session that has no file yet has no id to lock, and two
// opens of it still made two bindings; the one-binding patch makes the later one wait for the binding in progress. The guards run the
// real router and registry and hold the first binding until the second open waits in the lock's queue or has looked for a binding.
const NAME = "one-binding";
const OPEN_BINDING = "packages/coding-agent/src/modes/rpc/session-router-open-binding.ts";
const PATCH = patchFile("senpi", NAME);

export type { Modules };
export const load = (src: string, root: string, options: { readonly without?: boolean } = {}): Promise<Modules> => loadHost(src, root, { ...options, patch: NAME });

type Host = ReturnType<typeof startHost>;
type Open = (host: Host, park: Park) => Promise<unknown>;
const gateway: Open = (host, park) => host.open(park);
/** The new engine's own reopen of a session its predecessor handed over. */
const engine: Open = (host, park) => host.router.reopenParked(park, true);

/** Opens the sessions one after the other, each as soon as the open before it can go no further, and only then lets the bindings finish. */
async function overlapped(m: Modules, t: Endpoint, opens: readonly (readonly [Open, Park])[], first: () => Promise<object> = binding) {
	const finish = Promise.withResolvers<void>();
	let made = 0;
	const host = startHost(m, t, async () => {
		const make = ++made === 1 ? first : binding;
		await finish.promise;
		return await make();
	});
	let reached = Promise.withResolvers<void>();
	const { bindings, opensByDurableId } = host.context as Host["context"] & { readonly opensByDurableId: Map<string, Set<() => void>> };
	// The router looks and starts a binding in one step, so a second binding exists by the time a waiter of `reached` goes on.
	const has = bindings.has.bind(bindings);
	bindings.has = (sessionId) => { reached.resolve(); return has(sessionId); };
	const queue = opensByDurableId.set.bind(opensByDurableId);
	opensByDurableId.set = (id, waiters) => {
		const add = waiters.add.bind(waiters);
		waiters.add = (waiter) => { reached.resolve(); return add(waiter); };
		return queue(id, waiters);
	};
	const answers: Promise<unknown>[] = [];
	for (const [open, park] of opens) {
		reached = Promise.withResolvers();
		answers.push(open(host, park));
		await within("the open's turn or its look for a binding", reached.promise);
	}
	finish.resolve();
	return { host, answers: await within("every answer", Promise.all(answers)), made: () => made };
}

/** A new conversation: the engine writes its file with the first answer. */
const unwritten = (t: Endpoint): Park => ({ ...t.park("other"), sessionPath: join(t.dir, "new.jsonl") });

/** What the patch changes: each of these fails on the engine without it. */
export const PATCH_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "two opens at once of a session that has no file yet: the session has one binding",
		run: onEndpoint(async (m, t) => {
			const park = unwritten(t);
			const { answers, host, made } = await overlapped(m, t, [[gateway, park], [gateway, park]]);
			deepStrictEqual(answers, [undefined, undefined]);
			strictEqual(made(), 1);
			strictEqual(host.context.bindings.size, 1);
		}),
	},
	{
		name: "the binding of a session that has no file yet fails: both opens are refused, and the next open makes a new one",
		run: onEndpoint(async (m, t) => {
			const park = unwritten(t);
			const { answers, host, made } = await overlapped(m, t, [[gateway, park], [gateway, park]], () => Promise.reject(new Error("no binding")));
			deepStrictEqual(answers.map((answer) => (answer as { success?: boolean } | undefined)?.success), [false, false]);
			strictEqual(await host.open(park), undefined);
			strictEqual(made(), 2);
		}),
	},
];

/** What the engine does by itself and the patch must leave alone: these hold with and without it. */
export const KEPT_GUARDS: readonly Guard<Modules>[] = [
	{
		name: "the new engine reopens a session and the gateway opens it before that is done: the session has one binding",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			const { answers, made } = await overlapped(m, t, [[engine, park], [gateway, park]]);
			deepStrictEqual(answers, [undefined, undefined]);
			strictEqual(made(), 1);
		}),
	},
	{
		name: "two opens at once of a session that has a file: the session has one binding",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			const { answers, host, made } = await overlapped(m, t, [[gateway, park], [gateway, park]]);
			deepStrictEqual(answers, [undefined, undefined]);
			strictEqual(made(), 1);
			strictEqual(host.context.bindings.size, 1);
		}),
	},
	{
		name: "an open that waited too long for the one before it is refused with the code and action the gateway opens again on (bug 749)",
		run: onEndpoint(async (m, t) => {
			const finish = Promise.withResolvers<void>();
			const host = startHost(m, t, async () => { await finish.promise; return await binding(); });
			Object.defineProperty(host.context.registry, "closeGraceMs", { value: 1 });
			const park = t.park("main");
			const opens = [host.open(park), host.open(park)];
			// The one that has its turn waits for `finish`; the first answer is the refusal of the other one.
			const { error, errorData } = await within("the refusal", Promise.race(opens)) as { error: string; errorData: { action: string } };
			finish.resolve();
			deepStrictEqual([error, errorData.action], ["retirement_store_unavailable", "check_retirement_store_and_retry"]);
			strictEqual((await within("every answer", Promise.all(opens))).filter((answer) => answer === undefined).length, 1);
		}),
	},
	{
		name: "an open of a session that has its binding makes no second one",
		run: onEndpoint(async (m, t) => {
			const park = t.park("main");
			const { host, made } = await overlapped(m, t, [[gateway, park]]);
			strictEqual(await host.open(park), undefined);
			strictEqual(made(), 1);
		}),
	},
	{
		name: "two sessions opened at once have a binding each",
		run: onEndpoint(async (m, t) => {
			const { answers, host, made } = await overlapped(m, t, [[gateway, t.park("main")], [gateway, t.park("work")]]);
			deepStrictEqual(answers, [undefined, undefined]);
			strictEqual(made(), 2);
			strictEqual(host.context.bindings.size, 2);
		}),
	},
];

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [...PATCH_GUARDS, ...KEPT_GUARDS];
export const GUARDS: readonly Guard<Modules>[] = [
	...BEHAVIOR_GUARDS,
	{ name: "the patch changes only how an open makes its binding", run: ({ targets }) => deepStrictEqual(targets, [OPEN_BINDING]) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: PATCH, anchor: "+\tconst { sessionId } = openedSession;", lines: 8 },
];
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	{ name: "book-not-kept", pattern: /inProgress\.set\(host, installs\);/g, replace: () => "" },
	{ name: "install-not-kept", pattern: /installs\.set\(sessionId, install\);/g, replace: () => "" },
	{ name: "waits-for-none", pattern: /if \(first !== undefined\)/g, replace: () => "if (first === undefined)" },
	{ name: "any-session", pattern: /installs\.get\(sessionId\)/g, replace: () => "[...installs.values()][0]" },
];
