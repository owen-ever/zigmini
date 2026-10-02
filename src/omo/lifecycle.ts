import { createHash } from "node:crypto";
import type { OmoEvent, OmoStatus } from "./client.ts";

export const NATIVE_LIFECYCLE_PREFIX = "zgw.native_lifecycle ";

export type NativeLifecycleRecord = {
	readonly v: 1;
	readonly gatewayId: string;
	readonly pid: number;
	readonly connectionGeneration: number;
	readonly seq: number;
	readonly at: number;
	readonly event: OmoStatus | "session_parked" | "observation_invalid";
	readonly bridgeEpoch: string | null;
	readonly nativeInstanceId: string | null;
	readonly nativeGeneration: number | null;
	readonly sessionId?: string;
	readonly sessionPathSha256?: string;
};

function identifier(value: unknown): string | null {
	return typeof value === "string" && /^[A-Za-z0-9:_-]{1,128}$/.test(value) ? value : null;
}

/** Receipt-only telemetry. Never sends RPC, reads session state, or changes fanout. */
export class NativeLifecycleLog {
	private readonly gatewayId = crypto.randomUUID();
	private connectionGeneration = 0;
	private seq = 0;
	private bridgeEpoch: string | null = null;
	private nativeInstanceId: string | null = null;
	private nativeGeneration: number | null = null;

	constructor(private readonly emit: (record: NativeLifecycleRecord) => void) {}

	transport(info: { readonly epoch?: unknown }): void {
		this.bridgeEpoch = identifier(info.epoch);
	}

	protocol(info: unknown): void {
		if (typeof info !== "object" || info === null) return;
		this.nativeInstanceId = identifier("instanceId" in info ? info.instanceId : null);
		const generation = "generation" in info ? info.generation : null;
		this.nativeGeneration = typeof generation === "number" && Number.isSafeInteger(generation) && generation >= 0
			? generation : null;
	}

	status(status: OmoStatus, continuityLost = false): void {
		if (status === "connecting") {
			this.connectionGeneration++;
			this.bridgeEpoch = null;
			this.nativeInstanceId = null;
			this.nativeGeneration = null;
		}
		this.write(status === "ready" && (continuityLost || !this.identified()) ? "observation_invalid" : status);
	}

	received(event: OmoEvent): void {
		if (event.type !== "session_parked") return;
		const sessionId = identifier(event.sessionId);
		if (!this.identified() || !sessionId || typeof event.sessionPath !== "string" ||
			event.sessionPath.length === 0 || event.sessionPath.length > 4096) {
			this.write("observation_invalid");
			return;
		}
		this.write("session_parked", {
			sessionId,
			sessionPathSha256: createHash("sha256").update(event.sessionPath).digest("hex"),
		});
	}

	private identified(): boolean {
		return this.bridgeEpoch !== null && this.nativeInstanceId !== null && this.nativeGeneration !== null;
	}

	private write(event: NativeLifecycleRecord["event"], session: {
		readonly sessionId?: string; readonly sessionPathSha256?: string;
	} = {}): void {
		this.emit({
			v: 1, gatewayId: this.gatewayId, pid: process.pid,
			connectionGeneration: this.connectionGeneration, seq: ++this.seq, at: Date.now(), event,
			bridgeEpoch: this.bridgeEpoch, nativeInstanceId: this.nativeInstanceId, nativeGeneration: this.nativeGeneration,
			...session,
		});
	}
}
