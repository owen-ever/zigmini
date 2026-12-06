import { expect, jest, test } from "bun:test";
import { join } from "node:path";
import { ProviderRetryQueue } from "../../src/engine/provider-retry.ts";
import { GUARDS, HUB_GUARDS, load } from "./provider-retry.guards.ts";

for (const guard of [...GUARDS, ...HUB_GUARDS]) {
	test(`bug 421: ${guard.name}`, async () =>
		guard.run(await load(join(import.meta.dir, "../../src"), join(import.meta.dir, "../.."))));
}

test("bug 421: reconnect waits for the deadline and offers the same failed run only once", async () => {
	jest.useFakeTimers();
	const time = 2000;
	jest.setSystemTime(time);
	const calls: string[] = [];
	const claims: boolean[] = [];
	const queue = new ProviderRetryQueue(() => {});
	try {
		const retry = { runId: "failed-run", humanInputRevision: 1, retryAtMs: time + 100 };
		const deliver = async (offer: typeof retry) => {
			calls.push("resume");
			claims.push(queue.claimDispatch("work", offer));
		};
		queue.observe("work", retry, deliver);
		queue.observe("work", { ...retry }, deliver);
		jest.advanceTimersByTime(50);
		queue.disconnect();
		jest.advanceTimersByTime(50);
		expect(calls).toEqual([]);
		queue.observe("work", { ...retry }, deliver);
		jest.advanceTimersByTime(1);
		await Promise.resolve();
		expect(calls).toEqual(["resume"]);
		queue.disconnect();
		queue.observe("work", retry, deliver);
		jest.advanceTimersByTime(10);
		expect(calls).toEqual(["resume"]);
		expect(claims).toEqual([true]);
	} finally {
		queue.disconnect();
		jest.useRealTimers();
	}
});

test("bug 421: a Stop cancels a scheduled run even if its failure frame is repeated", () => {
	jest.useFakeTimers();
	jest.setSystemTime(2000);
	const calls: string[] = [];
	const queue = new ProviderRetryQueue(() => {});
	try {
		const retry = { runId: "stopped-run", humanInputRevision: 1, retryAtMs: 2010 };
		const deliver = async () => { calls.push("resume"); };
		queue.observe("main", retry, deliver);
		queue.cancel("main");
		queue.observe("main", { ...retry }, deliver);
		jest.advanceTimersByTime(11);
		expect(calls).toEqual([]);
		expect(queue.at("main")).toBeNull();
	} finally {
		queue.disconnect();
		jest.useRealTimers();
	}
});
