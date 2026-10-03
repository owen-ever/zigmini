import { expect, spyOn, test } from "bun:test";
import { createHash } from "node:crypto";
import { MAX_TRACKED_OPEN_RECEIPTS, RecoveryReceiptLog } from "../../src/omo/recovery-receipt.ts";
import type { RecoveryReceiptRecord } from "../../src/omo/recovery-receipt-types.ts";
import { openData, REQUESTER_ID, SESSION_PATH } from "./recovery-receipt-fixture.ts";

test("missing, null, and hashed previous failure remain distinct identity evidence", () => {
	const records: RecoveryReceiptRecord[] = [];
	const missing = new RecoveryReceiptLog(REQUESTER_ID, (record) => records.push(record));
	missing.connecting();
	missing.transport({ epoch: "bridge-one" });
	missing.protocol({ instanceId: "native-one", generation: 7 });
	missing.handshake();
	expect(records.at(-1)).toMatchObject({
		outcome: "invalid",
		reason: "transport_previous_failure_missing",
		transport: { previousFailure: { state: "missing", sha256: null } },
	});

	const explicitNull = new RecoveryReceiptLog(REQUESTER_ID, (record) => records.push(record));
	explicitNull.connecting();
	explicitNull.transport({ epoch: "bridge-one", previousFailure: null });
	explicitNull.protocol({ instanceId: "native-one", generation: 7 });
	for (const command of ["zgw_transport_info", "get_protocol_info", "set_client_info"]) {
		explicitNull.handshakeResponse(command, { type: "response", id: command, command, success: true });
	}
	explicitNull.handshake();
	expect(records.at(-1)).toMatchObject({
		outcome: "acknowledged",
		transport: { previousFailure: { state: "null", sha256: null } },
	});

	const failed = new RecoveryReceiptLog("malformed-requester", (record) => records.push(record));
	failed.connecting();
	failed.transport({ epoch: "bridge-one", previousFailure: "private-native-error" });
	failed.protocol({ instanceId: "native-one", generation: 7 });
	failed.handshake();
	expect(records.at(-1)).toMatchObject({
		outcome: "invalid",
		reason: "requester_malformed",
		requester: { state: "malformed", uuidSha256: null },
		transport: {
			previousFailure: {
				state: "value",
				sha256: createHash("sha256").update("private-native-error").digest("hex"),
			},
		},
	});
	expect(JSON.stringify(records)).not.toContain("private-native-error");
});

test("receipt sink failure is isolated from the observed operation", () => {
	const warning = spyOn(console, "warn").mockImplementation(() => {});
	try {
		const log = new RecoveryReceiptLog(REQUESTER_ID, () => {
			throw new Error("private-sink-error");
		});
		expect(() => log.connecting()).not.toThrow();
		expect(() => log.handshake()).not.toThrow();
		expect(warning).toHaveBeenCalledTimes(1);
		expect(JSON.stringify(warning.mock.calls)).not.toContain("private-sink-error");
	} finally {
		warning.mockRestore();
	}
});

test("an invalid unmatched response id is not invented as open evidence", () => {
	const records: RecoveryReceiptRecord[] = [];
	const log = new RecoveryReceiptLog(REQUESTER_ID, (record) => records.push(record));
	log.unmatchedOpenResponse({
		type: "response", id: "raw private id", success: true,
	}, false);
	expect(records).toEqual([]);
});

test("bounded open correlation fails closed rather than dropping forgotten ACKs", () => {
	const records: RecoveryReceiptRecord[] = [];
	const log = new RecoveryReceiptLog(REQUESTER_ID, record => records.push(record));
	log.connecting();
	log.transport({ epoch: "bridge-one", previousFailure: null });
	log.protocol({ instanceId: "native-one", generation: 7 });
	for (const command of ["zgw_transport_info", "get_protocol_info", "set_client_info"]) {
		log.handshakeResponse(command, { type: "response", id: command, command, success: true });
	}
	log.handshake();
	for (let i = 0; i <= MAX_TRACKED_OPEN_RECEIPTS; i++) {
		const id = `owned-${i}`;
		const context = log.openRequested("open_session", id, { id, type: "open_session", sessionPath: SESSION_PATH });
		if (!context) throw new TypeError("missing open context");
		log.openResponse(context, { type: "response", id, command: "open_session", success: true, data: openData });
	}
	expect(records.some(record => record.event === "observation_invalid" && record.reason === "open_correlation_limit")).toBe(true);
	log.unmatchedOpenResponse({ type: "response", id: "owned-0", success: true }, false);
	expect(records.at(-1)).toMatchObject({ outcome: "invalid", reason: "duplicate_open_ack", requestId: "owned-0" });
	log.unmatchedOpenResponse({ type: "response", id: `owned-${MAX_TRACKED_OPEN_RECEIPTS}`, success: true }, false);
	expect(records.at(-1)).toMatchObject({ event: "observation_invalid", reason: "open_correlation_limit", requestId: null });
});
