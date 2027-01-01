/**
 * Bug 990: fails `run` once lists got more than `limit` items by push. A mutant whose loop only adds to a list of its own calls nothing
 * that a guard could count. An async loop may fail where nobody waits for it, so the failure also ends the wait for `run`.
 */
export async function withBoundedLists<T>(limit: number, run: () => T | Promise<T>): Promise<T> {
	const push = Array.prototype.push;
	const over = Promise.withResolvers<never>();
	let left = limit;
	Array.prototype.push = function (...items: unknown[]) {
		left -= items.length;
		if (left < 0) {
			const error = new Error("a list grew without end");
			over.reject(error);
			throw error;
		}
		return push.apply(this, items);
	};
	try {
		return await Promise.race([over.promise, (async () => await run())()]);
	} finally {
		Array.prototype.push = push;
	}
}
