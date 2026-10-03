import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { ServerWebSocket } from "bun";
import { OmoCommandError } from "../../src/omo/client.ts";
import { within } from "../contract/harness.ts";
import {
	connect,
	type Command,
	DURABLE_ID,
	openData,
	REQUESTER_ID,
	response,
	SESSION_PATH,
} from "./recovery-receipt-fixture.ts";

test("identified handshake and open ACK emit content-safe receipts without changing wire values", async () => {
	const h = await connect((ws, command) => {
		ws.send(JSON.stringify(response(command, openData)));
	});
	try {
		const params = {
			sessionPath: SESSION_PATH,
			kind: "interactive",
			context: { zgw_conv: "main", prompt: "never-log-prompt" },
		};
		const acknowledged = h.next((record) => record.event === "open_session" && record.outcome === "acknowledged");
		const opened = await h.client.command<typeof openData>("open_session", params);
		const receipt = await acknowledged;

		expect(opened).toEqual(openData);
		expect(h.commands.at(-1)).toMatchObject({ type: "open_session", ...params });
		expect(h.receipts.find((record) => record.event === "handshake")).toMatchObject({
			outcome: "acknowledged",
			requester: {
				state: "identified",
				uuidSha256: createHash("sha256").update(REQUESTER_ID).digest("hex"),
			},
			transport: { previousFailure: { state: "null", sha256: null } },
			bridgeEpoch: "bridge-one",
			nativeInstanceId: "native-one",
			nativeGeneration: 7,
		});
		expect(h.receipts.find((record) => record.event === "open_session" && record.outcome === "requested"))
			.toMatchObject({
				requestId: h.commands.at(-1)?.id,
				open: {
					requestedPathSha256: createHash("sha256").update(SESSION_PATH).digest("hex"),
					requestedDurableId: null,
				},
			});
		expect(receipt).toMatchObject({
			open: {
				attached: true,
				returnedPathSha256: createHash("sha256").update(SESSION_PATH).digest("hex"),
				returnedRoutingId: "routing-main",
				returnedDurableId: DURABLE_ID,
			},
		});
		const serialized = JSON.stringify(h.receipts);
		for (const secret of ["raw-token-secret", REQUESTER_ID, SESSION_PATH, "never-log-prompt", "never-log-answer"]) {
			expect(serialized).not.toContain(secret);
		}
		expect(serialized.length).toBeLessThan(8_192);
	} finally {
		await h.close();
	}
});

test("anonymous handshake and open ACK remain explicit invalid evidence", async () => {
	const h = await connect((ws, command) => {
		ws.send(JSON.stringify(response(command, openData)));
	}, null);
	try {
		expect(h.receipts.find((record) => record.event === "handshake")).toMatchObject({
			outcome: "invalid",
			reason: "requester_missing",
			requester: { state: "missing", uuidSha256: null },
		});
		const invalid = h.next((record) => record.event === "open_session" && record.outcome === "invalid");
		const returned = await h.client.command("open_session", { sessionPath: SESSION_PATH });
		expect(returned).toEqual(openData);
		expect(await invalid).toMatchObject({ reason: "requester_missing" });
	} finally {
		await h.close();
	}
});

test("missing returned open identity is invalid without changing the legacy response", async () => {
	const legacy = { attached: "yes", state: { sessionFile: 42 } };
	const h = await connect((ws, command) => ws.send(JSON.stringify(response(command, legacy))));
	try {
		const invalid = h.next((record) => record.event === "open_session" && record.outcome === "invalid");
		expect(await h.client.command<typeof legacy>("open_session", { sessionPath: SESSION_PATH })).toEqual(legacy);
		expect(await invalid).toMatchObject({ reason: "returned_routing_id_missing" });
	} finally {
		await h.close();
	}
});

test("wrong, duplicate, and unmatched open ACKs are invalid without changing resolution", async () => {
	const h = await connect((ws, command) => {
		const wrong = response(command, openData, { command: "close_session" });
		ws.send(JSON.stringify(wrong));
		ws.send(JSON.stringify(response(command, openData)));
		ws.send(JSON.stringify({
			type: "response", id: "unmatched-open", command: "open_session", success: true, data: openData,
		}));
	});
	try {
		const wrong = h.next((record) => record.reason === "response_command_mismatch");
		const duplicate = h.next((record) => record.reason === "duplicate_open_ack");
		const unmatched = h.next((record) => record.reason === "unmatched_open_ack");
		expect(await h.client.command<typeof openData>("open_session", { sessionPath: SESSION_PATH })).toEqual(openData);
		expect(await wrong).toMatchObject({ outcome: "invalid" });
		expect(await duplicate).toMatchObject({ outcome: "invalid" });
		expect(await unmatched).toMatchObject({ outcome: "invalid", requestId: "unmatched-open" });
	} finally {
		await h.close();
	}
});

test.each([
	{ name: "missing command", patch: { command: undefined } },
	{ name: "non-boolean success", patch: { success: "true" } },
])("ambiguous ACK with $name cannot become accepted evidence", async ({ patch }) => {
	const h = await connect((ws, command) =>
		ws.send(JSON.stringify({ ...response(command, openData), ...patch })));
	try {
		const terminal = h.next(record => record.event === "open_session" && record.outcome !== "requested");
		expect(await h.client.command<typeof openData>("open_session", { sessionPath: SESSION_PATH })).toEqual(openData);
		expect(await terminal).toMatchObject({ outcome: "invalid" });
	} finally {
		await h.close();
	}
});

test("failed open emits only a fixed reason and error hash while preserving rejection", async () => {
	const h = await connect((ws, command) => {
		ws.send(JSON.stringify(response(command, undefined, {
			success: false,
			error: "private-native-open-error",
		})));
	});
	try {
		const failed = h.next((record) => record.event === "open_session" && record.outcome === "failed");
		await expect(h.client.command("open_session", { sessionPath: SESSION_PATH }))
			.rejects.toThrow("open_session: private-native-open-error");
		expect(await failed).toMatchObject({
			reason: "remote_error",
			failureSha256: createHash("sha256").update("private-native-open-error").digest("hex"),
		});
		expect(JSON.stringify(h.receipts)).not.toContain("private-native-open-error");
	} finally {
		await h.close();
	}
});

test("malformed wire error cannot prevent the original command rejection", async () => {
	const h = await connect((ws, command) => {
		ws.send(JSON.stringify({
			type: "response", id: command.id, command: command.type, success: false,
			error: { private: "never-log-malformed-error" },
		}));
	});
	try {
		const failed = h.next((record) => record.event === "open_session" && record.outcome === "failed");
		const pending = h.client.command("open_session", { sessionPath: SESSION_PATH });
		const error = await within(pending.catch((reason: unknown) => reason), "malformed error rejection", 2_000);
		expect(error).toBeInstanceOf(OmoCommandError);
		expect(await failed).toMatchObject({ reason: "remote_error" });
		expect(JSON.stringify(h.receipts)).not.toContain("never-log-malformed-error");
	} finally {
		await h.close();
	}
});

test("wire id or type overrides emit ambiguity and preserve the existing command spread", async () => {
	const wire = Promise.withResolvers<Command>();
	const h = await connect((_ws, command) => wire.resolve(command));
	try {
		const invalid = h.next((record) => record.reason === "wire_request_ambiguous");
		const pending = h.client.command("open_session", {
			id: "caller-wire-id",
			type: "close_session",
			sessionPath: SESSION_PATH,
			payload: "never-log-payload",
		});
		expect(await within(wire.promise, "ambiguous wire request", 2_000)).toEqual({
			id: "caller-wire-id",
			type: "close_session",
			sessionPath: SESSION_PATH,
			payload: "never-log-payload",
		});
		expect(await invalid).toMatchObject({ requestId: "caller-wire-id", outcome: "invalid" });
		h.client.stop();
		await expect(pending).rejects.toThrow("omo_disconnected");
		expect(JSON.stringify(h.receipts)).not.toContain("never-log-payload");
	} finally {
		h.stop();
	}
});

test("disconnect with an outstanding open never fabricates acknowledgement", async () => {
	let openSocket: ServerWebSocket<unknown> | undefined;
	const captured = Promise.withResolvers<void>();
	const h = await connect((ws, command) => {
		openSocket = ws;
		captured.resolve();
	});
	try {
		const disconnected = h.next((record) => record.event === "open_session" && record.outcome === "disconnected");
		const pending = h.client.command("open_session", { sessionPath: SESSION_PATH });
		await within(captured.promise, "open request captured", 2_000);
		openSocket?.close();
		await expect(pending).rejects.toThrow("omo_disconnected");
		expect(await disconnected).toMatchObject({ reason: "connection_closed" });
		expect(h.receipts.some((record) => record.event === "open_session" && record.outcome === "acknowledged")).toBe(false);
	} finally {
		h.client.stop();
		h.stop();
	}
});

test("an ACK from a replaced connection is explicit stale evidence", async () => {
	let firstSocket: ServerWebSocket<unknown> | undefined;
	let firstCommand: Command | undefined;
	const captured = Promise.withResolvers<void>();
	const h = await connect((ws, command) => {
		firstSocket = ws;
		firstCommand = command;
		captured.resolve();
	});
	try {
		const pending = h.client.command("open_session", { sessionPath: SESSION_PATH });
		await within(captured.promise, "stale open captured", 2_000);
		const replacementReady = h.next((record) =>
			record.event === "handshake" && record.connectionGeneration === 2);
		h.client.start();
		await replacementReady;
		const stale = h.next((record) => record.reason === "stale_open_ack");
		if (!firstSocket || !firstCommand) throw new Error("stale_fixture_missing");
		firstSocket.send("null");
		firstSocket.send(JSON.stringify({
			type: "session_parked", sessionId: "stale-session", sessionPath: "/private/stale-path",
		}));
		firstSocket.send(JSON.stringify(response(firstCommand, openData)));
		expect(await stale).toMatchObject({ outcome: "invalid" });
		expect(h.events).toEqual([]);
		expect(h.receipts.some((record) => record.event === "open_session" && record.outcome === "acknowledged")).toBe(false);
		h.client.stop();
		await expect(pending).rejects.toThrow("omo_disconnected");
	} finally {
		h.stop();
	}
});
