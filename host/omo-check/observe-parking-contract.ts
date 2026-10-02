const MAX_SESSIONS = 256;
const MAX_TIMEOUT_MS = 60 * 60_000;
const IDENTIFIER = /^[\x21-\x7e]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[0-9a-f]{64}$/;
const EVENTS = ["connecting", "ready", "disconnected", "session_parked", "observation_invalid"] as const;

export type SessionPin = {
	readonly sessionId: string;
	readonly sessionPathSha256: string;
};

export type Plan = {
	readonly gatewayId: string;
	readonly pid: number;
	readonly connectionGeneration: number;
	readonly bridgeEpoch: string;
	readonly nativeInstanceId: string;
	readonly nativeGeneration: number;
	readonly afterSeq: number;
	readonly timeoutMs: number;
	readonly sessions: readonly SessionPin[];
};

export type LifecycleRecord = {
	readonly v: 1;
	readonly gatewayId: string;
	readonly pid: number;
	readonly connectionGeneration: number;
	readonly seq: number;
	readonly at: number;
	readonly event: (typeof EVENTS)[number];
	readonly bridgeEpoch: string | null;
	readonly nativeInstanceId: string | null;
	readonly nativeGeneration: number | null;
	readonly sessionId?: string;
	readonly sessionPathSha256?: string;
};

type ParseResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false };

function object(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
	return Object.keys(value).every((key) => allowed.includes(key));
}

function positiveInteger(value: unknown): value is number {
	return Number.isSafeInteger(value) && typeof value === "number" && value > 0;
}

function nonnegativeInteger(value: unknown): value is number {
	return Number.isSafeInteger(value) && typeof value === "number" && value >= 0;
}

function identifier(value: unknown): value is string {
	return typeof value === "string" && IDENTIFIER.test(value);
}

function lifecycleEvent(value: unknown): value is LifecycleRecord["event"] {
	return typeof value === "string" && EVENTS.some((event) => event === value);
}

export function parsePlan(value: unknown): ParseResult<Plan> {
	if (!object(value) || !exactKeys(value, [
		"gatewayId", "pid", "connectionGeneration", "bridgeEpoch", "nativeInstanceId",
		"nativeGeneration", "afterSeq", "timeoutMs", "sessions",
	]) || typeof value.gatewayId !== "string" || !UUID.test(value.gatewayId) || !positiveInteger(value.pid) ||
		!positiveInteger(value.connectionGeneration) || !identifier(value.bridgeEpoch) ||
		!identifier(value.nativeInstanceId) || !nonnegativeInteger(value.nativeGeneration) ||
		!nonnegativeInteger(value.afterSeq) || value.afterSeq >= Number.MAX_SAFE_INTEGER ||
		!positiveInteger(value.timeoutMs) || value.timeoutMs > MAX_TIMEOUT_MS ||
		!Array.isArray(value.sessions) || value.sessions.length === 0 || value.sessions.length > MAX_SESSIONS) {
		return { ok: false };
	}
	const sessions: SessionPin[] = [];
	const ids = new Set<string>();
	const hashes = new Set<string>();
	for (const item of value.sessions) {
		if (!object(item) || !exactKeys(item, ["sessionId", "sessionPathSha256"]) ||
			!identifier(item.sessionId) || typeof item.sessionPathSha256 !== "string" ||
			!SHA256.test(item.sessionPathSha256) || ids.has(item.sessionId) ||
			hashes.has(item.sessionPathSha256)) {
			return { ok: false };
		}
		ids.add(item.sessionId);
		hashes.add(item.sessionPathSha256);
		sessions.push({ sessionId: item.sessionId, sessionPathSha256: item.sessionPathSha256 });
	}
	return {
		ok: true,
		value: {
			gatewayId: value.gatewayId,
			pid: value.pid,
			connectionGeneration: value.connectionGeneration,
			bridgeEpoch: value.bridgeEpoch,
			nativeInstanceId: value.nativeInstanceId,
			nativeGeneration: value.nativeGeneration,
			afterSeq: value.afterSeq,
			timeoutMs: value.timeoutMs,
			sessions,
		},
	};
}

export function parseRecord(line: string): ParseResult<LifecycleRecord> {
	let value: unknown;
	try {
		value = JSON.parse(line);
	} catch (error) {
		if (error instanceof SyntaxError) return { ok: false };
		throw error;
	}
	if (!object(value) || !exactKeys(value, [
		"v", "gatewayId", "pid", "connectionGeneration", "seq", "at", "event",
		"bridgeEpoch", "nativeInstanceId", "nativeGeneration", "sessionId", "sessionPathSha256",
	]) || value.v !== 1 || typeof value.gatewayId !== "string" || !UUID.test(value.gatewayId) || !positiveInteger(value.pid) ||
		!positiveInteger(value.connectionGeneration) || !positiveInteger(value.seq) ||
		!positiveInteger(value.at) || !lifecycleEvent(value.event) ||
		!(value.bridgeEpoch === null || identifier(value.bridgeEpoch)) ||
		!(value.nativeInstanceId === null || identifier(value.nativeInstanceId)) ||
		!(value.nativeGeneration === null || nonnegativeInteger(value.nativeGeneration)) ||
		!(value.sessionId === undefined || identifier(value.sessionId)) ||
		!(value.sessionPathSha256 === undefined ||
			(typeof value.sessionPathSha256 === "string" && SHA256.test(value.sessionPathSha256)))) {
		return { ok: false };
	}
	return {
		ok: true,
		value: {
			v: 1,
			gatewayId: value.gatewayId,
			pid: value.pid,
			connectionGeneration: value.connectionGeneration,
			seq: value.seq,
			at: value.at,
			event: value.event,
			bridgeEpoch: value.bridgeEpoch,
			nativeInstanceId: value.nativeInstanceId,
			nativeGeneration: value.nativeGeneration,
			sessionId: value.sessionId,
			sessionPathSha256: value.sessionPathSha256,
		},
	};
}
