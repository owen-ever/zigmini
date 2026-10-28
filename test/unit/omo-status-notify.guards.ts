import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { join } from "node:path";
import type { OmoEvent } from "../../src/omo/client.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

interface Modules {
	readonly client: typeof import("../../src/omo/client.ts");
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "omo-client-delivers-correlated-notify-over-websocket", run: async ({ client }) => {
		// Given: the real client and an ephemeral loopback peer, with observers already registered.
		const ready = Promise.withResolvers<void>();
		const delivered = Promise.withResolvers<OmoEvent>();
		const expected = {
			type: "extension_ui_request", method: "notify", id: crypto.randomUUID(),
			sessionId: crypto.randomUUID(), message: crypto.randomUUID(), notifyType: "warning",
		};
		const events: OmoEvent[] = [];
		const commands: string[] = [];
		const server = Bun.serve<undefined>({
			hostname: "127.0.0.1", port: 0,
			fetch(request, server) {
				if (server.upgrade(request)) return;
				return new Response("upgrade required", { status: 400 });
			},
			websocket: {
				message(ws, message) {
					const request: { readonly id: string; readonly type: string } = JSON.parse(String(message));
					commands.push(request.type);
					let data: unknown;
					switch (request.type) {
						case "get_protocol_info": data = { mode: "multi" }; break;
						case "set_client_info": data = {}; break;
						case "fixture_notify":
							ws.send(JSON.stringify(expected));
							data = { disposition: "handled" };
							break;
						default: throw new Error(`unexpected_notify_fixture_command:${request.type}`);
					}
					ws.send(JSON.stringify({ type: "response", id: request.id, success: true, data }));
				},
			},
		});
		const omo = new client.OmoClient(`ws://127.0.0.1:${server.port}`, "fixture", {
			onStatus(status, detail) {
				if (status === "ready") ready.resolve();
				else if (status === "disconnected") ready.reject(new Error(detail ?? "notify_fixture_disconnected"));
			},
			onEvent(event) {
				events.push(event);
				if (event.message === expected.message) delivered.resolve(event);
			},
		});
		let timer: ReturnType<typeof setTimeout> | undefined;
		const timeout = new Promise<never>((_resolve, reject) => {
			timer = setTimeout(() => reject(new Error("notify_delivery_timeout")), 1000);
		});
		try {
			await Promise.race([(async () => {
				omo.start();
				await ready.promise;
				// When: trigger a frame only after handshake and observer registration.
				const [event, receipt] = await Promise.all([
					delivered.promise, omo.command("fixture_notify"),
				]);
				// Then: the real event callback preserves the entire frame, not just its message.
				deepStrictEqual(event, expected);
				deepStrictEqual(events, [expected]);
				deepStrictEqual(receipt, { disposition: "handled" });
				deepStrictEqual(commands, ["get_protocol_info", "set_client_info", "fixture_notify"]);
				strictEqual(omo.currentStatus, "ready");
			})(), timeout]);
		} finally {
			clearTimeout(timer);
			omo.stop();
			await server.stop(true);
		}
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/omo/client.ts", anchor: "this.handlers.onEvent(record as OmoEvent);", lines: 1 },
];

export const load = async (src: string): Promise<Modules> => ({
	client: await import(join(src, "omo/client.ts")),
});
