import type { ServerWebSocket } from "bun";
import {
	OmoClient,
	type OmoEvent,
	type OmoResponse,
	type OmoStatus,
} from "../../src/omo/client.ts";
import type { RecoveryReceiptRecord } from "../../src/omo/recovery-receipt-types.ts";
import { within } from "../contract/harness.ts";

export const REQUESTER_ID = "123e4567-e89b-42d3-a456-426614174000";
export const DURABLE_ID = "223e4567-e89b-42d3-a456-426614174000";
export const SESSION_PATH = "/private/sessions/main.jsonl";

export type Command = Record<string, unknown> & { readonly id?: unknown; readonly type?: unknown };
type Reply = (ws: ServerWebSocket<unknown>, command: Command) => void;
type HandshakeFault = { readonly command: string; readonly patch: Readonly<Record<string, unknown>> };

export function response(
	command: Command,
	data: unknown,
	overrides: Partial<OmoResponse> = {},
): OmoResponse {
	return {
		type: "response",
		id: String(command.id),
		command: String(command.type),
		success: true,
		data,
		...overrides,
	};
}

function fixture(reply: Reply, fault?: HandshakeFault) {
	const commands: Command[] = [];
	const sockets: ServerWebSocket<unknown>[] = [];
	const rpc = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		fetch(req, server) {
			return server.upgrade(req) ? undefined : new Response(null, { status: 400 });
		},
		websocket: {
			open(ws) {
				sockets.push(ws);
			},
			message(ws, raw) {
				const command: Command = JSON.parse(String(raw));
				commands.push(command);
				const handshakeReply = (data: unknown) => ws.send(JSON.stringify({
					...response(command, data), ...(fault && fault.command === command.type ? fault.patch : {}),
				}));
				switch (command.type) {
					case "zgw_transport_info":
						handshakeReply({ epoch: "bridge-one", previousFailure: null });
						return;
					case "get_protocol_info":
						handshakeReply({
							mode: "multi", instanceId: "native-one", generation: 7,
						});
						return;
					case "set_client_info":
						handshakeReply({});
						return;
					default:
						reply(ws, command);
				}
			},
		},
	});
	return {
		url: `ws://127.0.0.1:${rpc.port}`,
		commands,
		sockets,
		stop: () => rpc.stop(true),
	};
}

export async function connect(reply: Reply, connectionId: string | null = REQUESTER_ID, fault?: HandshakeFault) {
	const f = fixture(reply, fault);
	const receipts: RecoveryReceiptRecord[] = [];
	const waiters = new Set<{
		readonly match: (record: RecoveryReceiptRecord) => boolean;
		readonly done: ReturnType<typeof Promise.withResolvers<RecoveryReceiptRecord>>;
	}>();
	const events: OmoEvent[] = [];
	const ready = Promise.withResolvers<void>();
	const disconnected = Promise.withResolvers<void>();
	const client = new OmoClient(f.url, "raw-token-secret", {
		onEvent(event: OmoEvent) { events.push(event); },
		onStatus(status: OmoStatus) {
			if (status === "ready") ready.resolve();
			if (status === "disconnected") disconnected.resolve();
		},
		onRecoveryReceipt(record) {
			receipts.push(record);
			for (const waiter of waiters) {
				if (!waiter.match(record)) continue;
				waiter.done.resolve(record);
				waiters.delete(waiter);
			}
		},
	}, connectionId ?? undefined);
	const next = (match: (record: RecoveryReceiptRecord) => boolean) => {
		const found = receipts.find(match);
		if (found) return Promise.resolve(found);
		const done = Promise.withResolvers<RecoveryReceiptRecord>();
		waiters.add({ match, done });
		return within(done.promise, "recovery receipt", 2_000);
	};
	client.start();
	await within(ready.promise, "fixture ready", 2_000);
	return {
		...f,
		client,
		receipts,
		events,
		next,
		async close() {
			client.stop();
			await within(disconnected.promise, "fixture disconnect", 2_000);
			f.stop();
		},
	};
}

export const openData = {
	sessionId: "routing-main",
	attached: true,
	state: { sessionId: DURABLE_ID, sessionFile: SESSION_PATH, privateAnswer: "never-log-answer" },
};
