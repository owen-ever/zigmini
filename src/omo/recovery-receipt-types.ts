export type RecoveryReceiptReason =
	| "requester_missing" | "requester_malformed"
	| "transport_previous_failure_missing" | "transport_previous_failure_malformed"
	| "bridge_epoch_missing" | "native_instance_missing" | "native_generation_missing" | "handshake_failed"
	| "handshake_ack_invalid" | "handshake_ack_missing"
	| "wire_request_ambiguous" | "requested_path_missing" | "requested_path_malformed"
	| "requested_durable_id_malformed" | "response_command_mismatch" | "response_success_malformed"
	| "returned_routing_id_missing" | "returned_routing_id_malformed"
	| "returned_durable_id_missing" | "returned_durable_id_malformed"
	| "returned_path_missing" | "returned_path_malformed" | "attached_malformed"
	| "remote_error" | "connection_closed" | "stale_open_ack" | "duplicate_open_ack" | "unmatched_open_ack"
	| "open_correlation_limit";

export type RequesterEvidence = Readonly<{
	state: "identified" | "missing" | "malformed"; uuidSha256: string | null;
}>;
export type PreviousFailureEvidence = Readonly<{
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
	readonly event: "handshake" | "open_session" | "observation_invalid";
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
