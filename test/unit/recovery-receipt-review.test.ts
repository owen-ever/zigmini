import { expect, test } from "bun:test";
import { connect, DURABLE_ID, openData, REQUESTER_ID, response, SESSION_PATH } from "./recovery-receipt-fixture.ts";

const handshakeCommands = ["zgw_transport_info", "get_protocol_info", "set_client_info"];
const faults = [
	{ name: "missing command", patch: { command: undefined } },
	{ name: "wrong command", patch: { command: "unrelated_command" } },
	{ name: "string success", patch: { success: "false" } },
];
for (const command of handshakeCommands) {
	for (const fault of faults) {
		test(`RR-ACK-VALIDITY rejects ${command} with ${fault.name} without changing resolution`, async () => {
			const h = await connect((ws, request) => ws.send(JSON.stringify(response(request, openData))),
				REQUESTER_ID, { command, patch: fault.patch });
			try {
				expect(h.client.currentStatus).toBe("ready");
				expect(h.commands.map(value => value.type)).toEqual(handshakeCommands);
				expect(h.receipts.find(value => value.event === "handshake")).toMatchObject({ outcome: "invalid" });
				const terminal = h.next(value => value.event === "open_session" && value.outcome !== "requested");
				expect(await h.client.command<typeof openData>("open_session", { sessionPath: SESSION_PATH })).toEqual(openData);
				expect(await terminal).toMatchObject({ outcome: "invalid" });
				expect(h.commands).toHaveLength(4);
			} finally { await h.close(); }
		});
	}
}

for (const requested of [DURABLE_ID, "323e4567-e89b-42d3-a456-426614174000"]) {
	test(`RR-EXACT-REQUEST records actual durableSessionId ${requested}`, async () => {
		const h = await connect((ws, request) => ws.send(JSON.stringify(response(request, openData))));
		try {
			const terminal = h.next(value => value.event === "open_session" && value.outcome !== "requested");
			const params = { sessionPath: SESSION_PATH, durableSessionId: requested, sessionId: "routing-envelope" };
			expect(await h.client.command<typeof openData>("open_session", params)).toEqual(openData);
			expect(h.commands.at(-1)).toMatchObject(params);
			expect(await terminal).toMatchObject({
				outcome: "acknowledged", open: { requestedDurableId: requested, returnedDurableId: DURABLE_ID },
			});
		} finally { await h.close(); }
	});
}

test("RR-EXACT-REQUEST marks a malformed durableSessionId without changing the command", async () => {
	const h = await connect((ws, request) => ws.send(JSON.stringify(response(request, openData))));
	try {
		const terminal = h.next(value => value.event === "open_session" && value.outcome !== "requested");
		expect(await h.client.command<typeof openData>("open_session", {
			sessionPath: SESSION_PATH, durableSessionId: "not-a-uuid",
		})).toEqual(openData);
		expect(await terminal).toMatchObject({ outcome: "invalid", reason: "requested_durable_id_malformed" });
	} finally { await h.close(); }
});

test("RR-AMBIGUITY-COVERAGE refuses an earlier malformed duplicate after two completed opens", async () => {
	const h = await connect((ws, request) => ws.send(JSON.stringify(response(request, openData))));
	try {
		await h.client.command("open_session", { sessionPath: SESSION_PATH });
		const firstId = h.commands.at(-1)?.id;
		await h.client.command("open_session", { sessionPath: SESSION_PATH });
		expect(h.receipts.filter(value => value.outcome === "acknowledged")).toHaveLength(3);
		const mark = h.receipts.length;
		const socket = h.sockets[0];
		if (!socket) throw new TypeError("missing fixture socket");
		const observed = h.next(value => value.seq > mark && value.outcome === "invalid");
		socket.send(JSON.stringify({ type: "response", id: firstId, success: true, data: openData }));
		expect(await observed).toMatchObject({ outcome: "invalid" });
	} finally { await h.close(); }
});
