import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { record } from "../../../src/maintenance.ts";

export class RecoveryOwnershipHold extends Error {
	constructor(readonly code: string) { super(code); }
}
function requireFact(value: unknown, code: string): asserts value {
	if (!value) throw new RecoveryOwnershipHold(code);
}
function object(value: unknown, field: string): Record<string, unknown> {
	requireFact(record(value), `ownership_${field}_missing`);
	return value;
}
function array(value: unknown, field: string): readonly unknown[] {
	requireFact(Array.isArray(value), `ownership_${field}_missing`);
	return value;
}
function text(value: unknown, field: string): string {
	requireFact(typeof value === "string" && value.length > 0, `ownership_${field}_missing`);
	return value;
}
function number(value: unknown, field: string): number {
	requireFact(typeof value === "number" && Number.isSafeInteger(value) && value >= 0, `ownership_${field}_invalid`);
	return value;
}
function same(a: unknown, b: unknown, field: string): void {
	requireFact(isDeepStrictEqual(a, b), `ownership_${field}_changed`);
}
function sha(value: unknown, field: string): string {
	const result = text(value, field);
	requireFact(/^[0-9a-f]{64}$/.test(result), `ownership_${field}_invalid`);
	return result;
}
type RefTransition = { readonly durable: string; readonly path: string; readonly routingId: string };

/**
 * Supplemental receipt join, not a collector or source/coverage attestation.
 * BOOTSTRAP.md's source, DB and old-ready provenance must be independently bound.
 * Only the first resident refs1->2 case qualifies; native drain remains refs1.
 */
export function recoveryOwnership(value: unknown): readonly RefTransition[] {
	const proof = object(value, "proof");
	requireFact(proof.version === 1, "ownership_version");
	same(proof.oldGatewaySource, "d6f7ed9d734dcbd46026c34ba7d0c0d0a69cde00", "old_source");
	const oldGateway = object(proof.oldGateway, "old_gateway");
	requireFact(number(oldGateway.pid, "old_pid") > 0, "ownership_old_pid_invalid");
	const oldExecution = text(oldGateway.executionIdentity, "old_execution");
	const newGateway = object(proof.newGateway, "new_gateway");
	const newExecution = text(newGateway.executionIdentity, "new_execution");
	requireFact(/^(process|container):/.test(oldExecution) && /^(process|container):/.test(newExecution) &&
		oldExecution !== newExecution, "ownership_gateway_replacement_missing");
	same(object(oldGateway.health, "old_health").omo, "ready", "old_ready");
	same(object(oldGateway.health, "old_health").ok, true, "old_health");
	same(oldGateway.healthStatus, 200, "old_health_status");
	const backup = object(proof.backup, "backup");
	same(backup.oldGatewayPid, oldGateway.pid, "backup_source");
	same(backup.sourceExecutionIdentity, oldExecution, "backup_execution");
	requireFact(number(oldGateway.readyAt, "old_ready_at") <= number(backup.stoppedAt, "stopped_at") &&
		number(backup.stoppedAt, "stopped_at") <= number(backup.completedAt, "backup_completed_at"),
		"ownership_backup_order");
	text(backup.path, "backup_path");
	sha(backup.sha256, "backup_digest");
	const requester = sha(backup.requesterSha256, "requester_digest");
	same(oldGateway.database, backup.sourceDatabase, "source_database");
	const database = object(oldGateway.database, "old_database");
	text(database.path, "database_path");
	number(database.dev, "database_device"); number(database.ino, "database_inode");
	const prior = object(proof.beforeIdentity, "before_identity");
	same(prior, object(proof.afterIdentity, "after_identity"), "native_identity");
	const protocol = object(prior.protocol, "protocol"), pair = object(prior.pair, "process_pair");
	same(protocol.engineVersion, "2026.9.27", "legacy_engine");
	for (const key of ["bridgeIdentity", "nativeIdentity"]) text(pair[key], key);
	for (const key of ["bridge", "native"]) requireFact(number(pair[key], key) > 0, "ownership_process_invalid");
	text(protocol.instanceId, "native_instance"); number(protocol.generation, "native_generation");
	const records = array(proof.receipts, "receipts").map(v => object(v, "receipt"));
	const handshake = records[0];
	requireFact(handshake?.event === "handshake" && handshake.outcome === "acknowledged", "ownership_handshake_missing");
	requireFact(number(handshake.at, "handshake_time") >= number(backup.completedAt, "backup_completed_at"),
		"ownership_handshake_before_backup");
	requireFact(number(handshake.pid, "new_pid") > 0, "ownership_new_pid_invalid");
	same(handshake.pid, newGateway.pid, "receipt_process");
	requireFact(handshake.connectionGeneration === 1, "ownership_connection_ambiguous");
	text(handshake.gatewayId, "gateway_id"); text(handshake.bridgeEpoch, "bridge_epoch");
	same(handshake.nativeInstanceId, protocol.instanceId, "native_instance");
	same(handshake.nativeGeneration, protocol.generation, "native_generation");
	const rows = array(proof.sessions, "sessions").map(v => object(v, "session"));
	requireFact(rows.length > 0 && records.length === 1 + rows.length * 2, "ownership_receipt_coverage");
	const pending = new Map<string, Record<string, unknown>>();
	const acknowledged = new Map<string, Record<string, unknown>>();
	let previousAt = number(handshake.at, "handshake_time");
	for (const [index, item] of records.entries()) {
		requireFact(item.v === 1 && item.seq === index + 1 && item.reason === null && item.failureSha256 === null,
			"ownership_invalid_receipt");
		requireFact(number(item.at, "receipt_time") >= previousAt, "ownership_receipt_order");
		previousAt = number(item.at, "receipt_time");
		for (const key of ["gatewayId", "pid", "connectionGeneration", "bridgeEpoch", "nativeInstanceId", "nativeGeneration"]) {
			same(item[key], handshake[key], key);
		}
		same(item.requester, { state: "identified", uuidSha256: requester }, "requester");
		same(item.transport, { previousFailure: { state: "null", sha256: null } }, "transport");
		if (index === 0) continue;
		requireFact(item.event === "open_session", "ownership_unexpected_event");
		const id = text(item.requestId, "request_id"), open = object(item.open, "open");
		switch (item.outcome) {
			case "requested":
				requireFact(!pending.has(id) && !acknowledged.has(id), "ownership_duplicate_request");
				requireFact(open.attached === null && open.returnedPathSha256 === null &&
					open.returnedRoutingId === null && open.returnedDurableId === null, "ownership_request_ambiguous");
				pending.set(id, open);
				break;
			case "acknowledged": {
				const request = pending.get(id);
				requireFact(request && !acknowledged.has(id), "ownership_unmatched_ack");
				requireFact(open.attached === true, "ownership_not_retained");
				same(open.requestedPathSha256, request.requestedPathSha256, "request_path");
				same(open.requestedDurableId, request.requestedDurableId, "requested_durable");
				requireFact(open.requestedDurableId === null || open.requestedDurableId === open.returnedDurableId,
					"ownership_requested_durable_mismatch");
				same(open.returnedPathSha256, request.requestedPathSha256, "returned_path");
				pending.delete(id); acknowledged.set(id, open);
				break;
			}
			default: throw new RecoveryOwnershipHold("ownership_terminal_not_acknowledged");
		}
	}
	requireFact(pending.size === 0 && acknowledged.size === rows.length, "ownership_incomplete_ack");
	const transitions: RefTransition[] = [];
	for (const row of rows) {
		requireFact(row.before === 1 && row.after === 2, "ownership_unexpected_attachment_transition");
		const durable = text(row.durable, "durable"), path = text(row.path, "path"), routingId = text(row.routingId, "routing");
		requireFact(!transitions.some(t => t.durable === durable || t.path === path || t.routingId === routingId),
			"ownership_duplicate_session");
		const matches = [...acknowledged.values()].filter(open => open.returnedDurableId === durable &&
			open.returnedRoutingId === routingId && open.returnedPathSha256 === createHash("sha256").update(path).digest("hex"));
		requireFact(matches.length === 1, "ownership_session_ack_missing");
		transitions.push({ durable, path, routingId });
	}
	return transitions;
}
