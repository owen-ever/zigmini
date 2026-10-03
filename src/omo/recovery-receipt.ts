import { createHash } from "node:crypto";
import type { OmoResponse } from "./client.ts";

export const RECOVERY_RECEIPT_PREFIX = "zgw.recovery_receipt ";

export type RecoveryReceiptReason =
	| "requester_missing" | "requester_malformed"
	| "transport_previous_failure_missing" | "transport_previous_failure_malformed"
	| "bridge_epoch_missing" | "native_instance_missing" | "native_generation_missing" | "handshake_failed"
	| "wire_request_ambiguous" | "requested_path_missing" | "requested_path_malformed"
	| "requested_durable_id_malformed" | "response_command_mismatch" | "response_success_malformed"
	| "returned_routing_id_missing" | "returned_routing_id_malformed"
	| "returned_durable_id_missing" | "returned_durable_id_malformed"
	| "returned_path_missing" | "returned_path_malformed" | "attached_malformed"
	| "remote_error" | "connection_closed" | "stale_open_ack" | "duplicate_open_ack" | "unmatched_open_ack";

type RequesterEvidence = Readonly<{
	state: "identified" | "missing" | "malformed"; uuidSha256: string | null;
}>;

type PreviousFailureEvidence = Readonly<{
	state: "null" | "value" | "missing" | "malformed"; sha256: string | null;
}>;

export type RecoveryOpenEvidence = {
	readonly requestedPathSha256: string | null; readonly requestedDurableId: string | null;
	readonly attached: boolean | null; readonly returnedPathSha256: string | null;
	readonly returnedRoutingId: string | null; readonly returnedDurableId: string | null;
};

export type RecoveryReceiptRecord = {
	readonly v: 1; readonly gatewayId: string; readonly pid: number;
	readonly connectionGeneration: number; readonly seq: number; readonly at: number;
	readonly event: "handshake" | "open_session";
	readonly outcome: "requested" | "acknowledged" | "failed" | "invalid" | "disconnected";
	readonly reason: RecoveryReceiptReason | null; readonly requestId: string | null;
	readonly requester: RequesterEvidence; readonly bridgeEpoch: string | null;
	readonly nativeInstanceId: string | null; readonly nativeGeneration: number | null;
	readonly transport: { readonly previousFailure: PreviousFailureEvidence };
	readonly open: RecoveryOpenEvidence | null; readonly failureSha256: string | null;
};

export type RecoveryOpenContext = {
	readonly connectionGeneration: number; readonly requestId: string | null;
	readonly generatedRequestId: string; readonly open: RecoveryOpenEvidence; terminal: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDENTIFIER = /^[A-Za-z0-9:._-]{1,128}$/, MAX_PATH = 4096;

function hash(value: string): string { return createHash("sha256").update(value).digest("hex"); }

function identifier(value: unknown): string | null { return typeof value === "string" && IDENTIFIER.test(value) ? value : null; }

function uuid(value: unknown): string | null { return typeof value === "string" && UUID.test(value) ? value : null; }

function pathHash(value: unknown): string | null { return typeof value === "string" && value.length > 0 && value.length <= MAX_PATH ? hash(value) : null; }

function field(value: unknown, name: string): unknown {
	return typeof value === "object" && value !== null && name in value
		? Reflect.get(value, name)
		: undefined;
}

/** Receipt-only telemetry. It never sends RPC or changes command resolution. */
export class RecoveryReceiptLog {
	private readonly gatewayId = crypto.randomUUID();
	private readonly requester: RequesterEvidence;
	private connectionGeneration = 0;
	private seq = 0;
	private bridgeEpoch: string | null = null;
	private nativeInstanceId: string | null = null;
	private nativeGeneration: number | null = null;
	private previousFailure: PreviousFailureEvidence = { state: "missing", sha256: null };
	private lastOpenTerminalId: string | null = null;

	constructor(
		connectionId: string | undefined,
		private readonly emit: (record: RecoveryReceiptRecord) => void,
	) {
		const requesterId = uuid(connectionId);
		this.requester = requesterId
			? { state: "identified", uuidSha256: hash(requesterId) }
			: { state: connectionId === undefined ? "missing" : "malformed", uuidSha256: null };
	}

	connecting(): void {
		this.connectionGeneration++;
		this.bridgeEpoch = null;
		this.nativeInstanceId = null;
		this.nativeGeneration = null;
		this.previousFailure = { state: "missing", sha256: null };
	}

	transport(info: unknown): void {
		this.bridgeEpoch = identifier(field(info, "epoch"));
		if (typeof info !== "object" || info === null || !Object.hasOwn(info, "previousFailure")) {
			this.previousFailure = { state: "missing", sha256: null };
			return;
		}
		const value = Reflect.get(info, "previousFailure");
		if (value === null) this.previousFailure = { state: "null", sha256: null };
		else if (typeof value === "string") this.previousFailure = { state: "value", sha256: hash(value) };
		else this.previousFailure = { state: "malformed", sha256: null };
	}

	protocol(info: unknown): void {
		this.nativeInstanceId = identifier(field(info, "instanceId"));
		const generation = field(info, "generation");
		this.nativeGeneration = typeof generation === "number" && Number.isSafeInteger(generation) && generation >= 0
			? generation
			: null;
	}

	handshake(): void {
		const reason = this.identityReason();
		this.write("handshake", reason ? "invalid" : "acknowledged", reason, null, null, null);
	}

	handshakeFailed(error: unknown): void {
		const message = error instanceof Error ? error.message : String(error);
		this.write("handshake", "failed", "handshake_failed", null, null, hash(message));
	}

	openRequested(
		command: string,
		generatedRequestId: string,
		wire: Readonly<Record<string, unknown>>,
	): RecoveryOpenContext | undefined {
		const wireCommand = wire.type;
		if (command !== "open_session" && wireCommand !== "open_session") return undefined;
		const requestId = identifier(wire.id);
		const requestedPathSha256 = pathHash(wire.sessionPath);
		const requestedDurableValue = wire.sessionId;
		const requestedDurableId = requestedDurableValue === undefined ? null : identifier(requestedDurableValue);
		const open: RecoveryOpenEvidence = {
			requestedPathSha256,
			requestedDurableId,
			attached: null,
			returnedPathSha256: null,
			returnedRoutingId: null,
			returnedDurableId: null,
		};
		const context: RecoveryOpenContext = {
			connectionGeneration: this.connectionGeneration, requestId, generatedRequestId, open, terminal: false,
		};
		this.write("open_session", "requested", null, requestId, open, null);
		const reason = command !== "open_session" || wireCommand !== command || wire.id !== generatedRequestId || requestId === null
			? "wire_request_ambiguous"
			: wire.sessionPath === undefined
				? "requested_path_missing"
				: requestedPathSha256 === null
					? "requested_path_malformed"
					: requestedDurableValue !== undefined && requestedDurableId === null
						? "requested_durable_id_malformed"
						: null;
		if (reason) this.finish(context, "invalid", reason, open, null);
		return context;
	}

	openResponse(context: RecoveryOpenContext, response: OmoResponse): void {
		if (context.terminal) return;
		const preconditionFailure = this.identityReason() ??
			(context.connectionGeneration !== this.connectionGeneration ? "stale_open_ack" :
				response.command !== "open_session" ? "response_command_mismatch" :
					typeof response.success !== "boolean" ? "response_success_malformed" : null);
		if (preconditionFailure) {
			this.finish(context, "invalid", preconditionFailure, context.open, null);
			return;
		}
		if (!response.success) {
			this.finish(context, "failed", "remote_error", context.open, hash(typeof response.error === "string" ? response.error : "unknown_error"));
			return;
		}
		const returnedRoutingValue = field(response.data, "sessionId");
		const attachedValue = field(response.data, "attached");
		const state = field(response.data, "state");
		const returnedDurableValue = field(state, "sessionId");
		const returnedPathValue = field(state, "sessionFile");
		const open: RecoveryOpenEvidence = {
			...context.open,
			attached: typeof attachedValue === "boolean" ? attachedValue : null,
			returnedPathSha256: pathHash(returnedPathValue),
			returnedRoutingId: identifier(returnedRoutingValue),
			returnedDurableId: uuid(returnedDurableValue),
		};
		const reason = returnedRoutingValue === undefined
			? "returned_routing_id_missing"
			: open.returnedRoutingId === null
				? "returned_routing_id_malformed"
				: returnedDurableValue === undefined
					? "returned_durable_id_missing"
					: open.returnedDurableId === null
						? "returned_durable_id_malformed"
						: returnedPathValue === undefined
							? "returned_path_missing"
							: open.returnedPathSha256 === null
								? "returned_path_malformed"
								: attachedValue !== undefined && typeof attachedValue !== "boolean"
									? "attached_malformed"
									: null;
		this.finish(context, reason ? "invalid" : "acknowledged", reason, open, null);
	}

	openDisconnected(context: RecoveryOpenContext): void {
		if (!context.terminal) this.finish(context, "disconnected", "connection_closed", context.open, null);
	}

	unmatchedOpenResponse(response: OmoResponse, stale: boolean): void {
		const requestId = identifier(response.id);
		if (response.command !== "open_session" && (requestId === null || requestId !== this.lastOpenTerminalId)) return;
		const reason = stale
			? "stale_open_ack"
			: requestId !== null && requestId === this.lastOpenTerminalId
				? "duplicate_open_ack"
				: "unmatched_open_ack";
		this.write("open_session", "invalid", reason, requestId, null, null);
	}

	private identityReason(): RecoveryReceiptReason | null {
		if (this.requester.state === "missing") return "requester_missing";
		if (this.requester.state === "malformed") return "requester_malformed";
		if (this.previousFailure.state === "missing") return "transport_previous_failure_missing";
		if (this.previousFailure.state === "malformed") return "transport_previous_failure_malformed";
		if (this.bridgeEpoch === null) return "bridge_epoch_missing";
		if (this.nativeInstanceId === null) return "native_instance_missing";
		if (this.nativeGeneration === null) return "native_generation_missing";
		return null;
	}

	private finish(
		context: RecoveryOpenContext,
		outcome: RecoveryReceiptRecord["outcome"],
		reason: RecoveryReceiptReason | null,
		open: RecoveryOpenEvidence,
		failureSha256: string | null,
	): void {
		context.terminal = true;
		this.lastOpenTerminalId = context.requestId;
		this.write("open_session", outcome, reason, context.requestId, open, failureSha256);
	}

	private write(
		event: RecoveryReceiptRecord["event"],
		outcome: RecoveryReceiptRecord["outcome"],
		reason: RecoveryReceiptReason | null,
		requestId: string | null,
		open: RecoveryOpenEvidence | null,
		failureSha256: string | null,
	): void {
		try {
			this.emit({
				v: 1,
				gatewayId: this.gatewayId,
				pid: process.pid,
				connectionGeneration: this.connectionGeneration,
				seq: ++this.seq,
				at: Date.now(),
				event,
				outcome,
				reason,
				requestId,
				requester: this.requester,
				bridgeEpoch: this.bridgeEpoch,
				nativeInstanceId: this.nativeInstanceId,
				nativeGeneration: this.nativeGeneration,
				transport: { previousFailure: this.previousFailure },
				open,
				failureSha256,
			});
		} catch {
			console.warn("zgw recovery receipt sink failed");
		}
	}
}
