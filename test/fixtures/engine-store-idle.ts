type Api = { readonly rpc: { handle(name: string, handler: () => unknown): void } };
type Armed = Map<unknown, () => void>;

/** The engine's GATEWAY_STORE_IDLE_RETIRE_MS (thread/gateway/constants.ts); no setting or environment variable changes it. */
const IDLE_MS = 60_000;
/** Only the store's retireIfIdle (thread/gateway/store.ts) posts this request from a timer. */
const RETIRE = /["'`]close["'`],\s*null/;
const NEVER_MS = 2 ** 31 - 1;
const ARMED = Symbol.for("zgw.storeIdleTimers");

/** One map for the engine process: every session loads this extension, and every session has its own store. */
function idleTimers(): Armed {
	const holder = globalThis as unknown as Record<symbol, Armed | undefined>;
	const known = holder[ARMED];
	if (known !== undefined) return known;
	const armed: Armed = new Map();
	holder[ARMED] = armed;
	const set = globalThis.setTimeout;
	const clear = globalThis.clearTimeout;
	const heldSet = (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]): unknown => {
		if (ms !== IDLE_MS || !RETIRE.test(String(callback))) return set(callback, ms, ...args);
		const handle = set(() => {}, NEVER_MS);
		armed.set(handle, () => callback(...args));
		return handle;
	};
	const heldClear = (handle: unknown): void => {
		armed.delete(handle);
		clear(handle as Parameters<typeof clear>[0]);
	};
	Object.assign(globalThis, { setTimeout: Object.assign(heldSet, set), clearTimeout: heldClear });
	return armed;
}

/**
 * Lets a test decide when the engine's stores have been idle for 60 s. The engine arms its own timer with its own callback; this holds
 * that callback, so a slow Mac cannot close a store early, and `zgw.store.idle` runs it. What the callback does is the engine's code.
 */
export default function engineStoreIdle(pi: Api): void {
	const armed = idleTimers();
	pi.rpc.handle("zgw.store.idle", () => {
		const due = [...armed];
		for (const [handle, retire] of due) {
			clearTimeout(handle as Parameters<typeof clearTimeout>[0]);
			retire();
		}
		return { retired: due.length };
	});
}
