import { deepStrictEqual, strictEqual } from "node:assert/strict";
import type { Guard, MutationOperator, MutationRegion } from "../fixtures/mutation.ts";
import { MANIFEST, patchedEngine, PIN } from "./engine-5179-patched.ts";

// Bug 746: the one-binding patch. After an update the new engine reopens a parked session by itself while the gateway opens it, too. Both
// opens looked for the binding before one was there and made one each, so the session started twice. The second start replaced the credential
// of a Resume that was still running: the sub task was refused, stayed paused, and nothing asked again.
export { MANIFEST };
export const PATCH = `host/omo-check/patches/omo-${PIN.omo}-one-binding.patch`;
const OPEN = "@code-yeongyu/senpi/dist/modes/rpc/session-router-open.js";
const PARENT = "/s/parent.jsonl";

type Fake = Record<string, unknown>;
type Answer = { readonly error?: string } | undefined;
type Open = (host: Fake, command: Fake, owner: unknown, options: Fake) => Promise<Answer>;
export interface Modules {
	/** The engine's own `open`; a function of its module that `known` does not have does nothing. */
	readonly open: (known: Fake) => Open;
	readonly integrity: () => void;
}

export async function load(src: string, root: string): Promise<Modules> {
	const patched = await patchedEngine(src, root, PATCH);
	const text = patched.texts.get(OPEN) ?? "";
	const start = text.indexOf("export async function open("), end = text.indexOf("\n}\n", start);
	const state = /^const bindingsInProgress = .*$/m.exec(text)?.[0];
	if (start < 0 || end < 0 || state === undefined) throw new Error("engine_5179_one_binding_missing");
	const body = text.slice(start, end + 2).replace("export ", "");
	return {
		open: (known) => {
			const scope = new Proxy(known, { has: (target, key) => typeof key === "string" && (key in target || !(key in globalThis)), get: (target, key) => typeof key === "symbol" ? undefined : target[key] ?? (() => undefined) });
			return new Function("scope", `with (scope) { return (() => { ${state}\n${body}\nreturn open; })(); }`)(scope) as Open;
		},
		integrity: () => patched.integrity([OPEN]),
	};
}

/** A host with real session entries; `make` gives the binding of the n-th request. `looks(n)` settles when the n-th open is about to look for a binding. */
function rig(m: Modules, make: (session: string, nth: number) => Promise<object>) {
	const entries = new Map<string, object>(), bindings = new Map<string, object>(), asked: string[] = [], answered: string[] = [];
	const looks = Array.from({ length: 4 }, () => Promise.withResolvers<void>());
	let owned = 0;
	const open = m.open({
		validatedOpenProfile: (_host: Fake, command: Fake) => ({ cwd: "/", sessionPath: command.sessionPath }),
		startOpenTimer: () => ({ mark() {} }), sessionHeldCheck: () => async () => {}, openSessionFolder: async () => "/",
		stat: async () => ({ isDirectory: () => true }), CompactAdmissionError: class extends Error {},
		code: (cause: Error) => cause.message, error: (_id: string, _command: string, code: string) => ({ error: code }),
		ownOpen: () => looks[owned++]!.resolve(),
		replyOpen: (_host: Fake, _opened: Fake, _entry: Fake, command: Fake) => answered.push(String(command.id)),
	});
	const host = {
		bindings, pendingCapabilities: new Map(), releasedConnections: new Set(), draining: false,
		writer: { isSessionSealed: () => false, setSessionKind() {}, setSessionMedia() {}, forgetSession() {}, sealRolledBackOpen() {} },
		registry: {
			openSession: async ({ sessionPath }: { sessionPath: string }) => {
				const attached = entries.has(sessionPath);
				if (!attached) entries.set(sessionPath, {});
				return { sessionId: sessionPath, sessionPath, attached };
			},
			getForCommand: (id: string) => entries.get(id), peek: () => undefined, close: async () => {},
		},
		createBinding: (session: string) => { asked.push(session); return make(session, asked.length); },
	};
	return { asked, answered, bindings, looks: (nth: number) => looks[nth - 1]!.promise, open: (id: string, sessionPath: string) => open(host, { id, type: "open_session", sessionPath }, undefined, {}) };
}

export const BEHAVIOR_GUARDS: readonly Guard<Modules>[] = [
	{ name: "746 a session that is opened twice at the same time gets one binding, and both opens are answered with it", async run(m) {
		const making = Promise.withResolvers<object>(), binding = {};
		const r = rig(m, (_session, nth) => nth === 1 ? making.promise : Promise.resolve({}));
		const engine = r.open("engine", PARENT);
		await r.looks(1);
		const gateway = r.open("gateway", PARENT);
		await r.looks(2);
		deepStrictEqual([r.asked, r.answered], [[PARENT], []]);
		making.resolve(binding);
		deepStrictEqual(await Promise.all([engine, gateway]), [undefined, undefined]);
		deepStrictEqual([r.asked, [...r.answered].sort()], [[PARENT], ["engine", "gateway"]]);
		strictEqual(r.bindings.get(PARENT), binding);
	} },
	{ name: "746 a binding that fails fails the open that waited for it, and the next open makes its own", async run(m) {
		const making = Promise.withResolvers<object>(), next = {};
		const r = rig(m, (_session, nth) => nth === 1 ? making.promise : Promise.resolve(next));
		const engine = r.open("engine", PARENT);
		await r.looks(1);
		const gateway = r.open("gateway", PARENT);
		await r.looks(2);
		making.reject(new Error("extension_failed"));
		deepStrictEqual(await Promise.all([engine, gateway]), [{ error: "extension_failed" }, { error: "extension_failed" }]);
		deepStrictEqual([r.asked.length, r.bindings.size, r.answered], [1, 0, []]);
		strictEqual(await r.open("later", PARENT), undefined);
		deepStrictEqual([r.asked.length, r.answered], [2, ["later"]]);
		strictEqual(r.bindings.get(PARENT), next);
	} },
	{ name: "746 an open does not wait for the binding of another session", async run(m) {
		const making = Promise.withResolvers<object>();
		const r = rig(m, (session) => session === PARENT ? making.promise : Promise.resolve({}));
		const parent = r.open("parent", PARENT);
		await r.looks(1);
		strictEqual(await r.open("other", "/s/other.jsonl"), undefined);
		deepStrictEqual(r.answered, ["other"]);
		making.resolve({});
		await parent;
		deepStrictEqual(r.answered, ["other", "parent"]);
	} },
];

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "746 the patch and the manifest name the same files and hashes", run: (m) => m.integrity() },
	...BEHAVIOR_GUARDS,
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: PATCH, anchor: `+++ b/${OPEN}`, lines: 40 }];
/** `fix-left-out` is the engine before the patch: an open never sees that a binding is being made. */
const swap = (name: string, from: string, to: string): MutationOperator => ({ name, pattern: new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), replace: () => to });
export const MUTATION_OPERATORS: readonly MutationOperator[] = [
	swap("fix-left-out", "if (bindingsInProgress.has(entry))", "if (false)"),
	swap("not-waited", "await bindingsInProgress.get(entry);", "void bindingsInProgress.get(entry)?.catch(() => {});"),
	swap("not-noted", "bindingsInProgress.set(entry, making);", ""),
	swap("never-over", "bindingsInProgress.delete(entry);", ""),
	swap("one-for-all", "new WeakMap()", "{ one: undefined, has() { return this.one !== undefined; }, get() { return this.one; }, set(_entry, making) { this.one = making; }, delete() { this.one = undefined; } }"),
	swap("binding-lost", "host.bindings.set(openedSession.sessionId, await making);", "await making;"),
];
export const isCode = (line: string) => line.startsWith("+") && !line.startsWith("+++");
