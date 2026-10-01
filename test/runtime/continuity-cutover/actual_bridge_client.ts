import { OmoClient, type OmoEvent, type OmoStatus } from "../../../src/omo/client.ts";
import { within } from "./actual_events.ts";
import { ActualFixtureError } from "./actual_process.ts";

export type BridgeClient = {
	readonly omo: OmoClient;
	readonly events: readonly OmoEvent[];
	wait(label: string, predicate: (event: OmoEvent) => boolean, from?: number): Promise<OmoEvent>;
	stop(): void;
};

export async function connectBridge(url: string, token: string): Promise<BridgeClient> {
	const events: OmoEvent[] = [];
	const waiters: {
		readonly from: number;
		readonly predicate: (event: OmoEvent) => boolean;
		readonly resolve: (event: OmoEvent) => void;
	}[] = [];
	const ready = Promise.withResolvers<void>();
	const omo = new OmoClient(url, token, {
		onEvent(event) {
			events.push(event);
			if (
				event.type === "extension_ui_request" &&
				event.method === "select" &&
				typeof event.id === "string" &&
				Array.isArray(event.options) &&
				event.options.includes("Allow once")
			) {
				omo.send({
					type: "extension_ui_response",
					sessionId: event.sessionId,
					id: event.id,
					value: "Allow once",
				});
			}
			for (const waiter of [...waiters]) {
				if (events.length <= waiter.from || !waiter.predicate(event)) continue;
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve(event);
			}
		},
		onStatus(status: OmoStatus, detail?: string) {
			if (status === "ready") ready.resolve();
			else if (detail) ready.reject(new ActualFixtureError(`bridge connection failed: ${detail}`));
		},
	});
	omo.start();
	await within(ready.promise, "bridge websocket ready", 15_000);
	return {
		omo,
		events,
		wait(label, predicate, from = 0) {
			const hit = events.slice(from).find(predicate);
			if (hit) return Promise.resolve(hit);
			return within(
				new Promise<OmoEvent>((resolve) => waiters.push({ from, predicate, resolve })),
				label,
				60_000,
			);
		},
		stop() {
			omo.stop();
		},
	};
}
