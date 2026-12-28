import { timingSafeEqual } from "node:crypto";
import { platformPath } from "./runtime/platform.ts";
import { localRequest } from "./local-request.ts";

export type MaintenancePhase = "checking" | "held" | "mutating" | "released";

export interface MaintenanceLease {
	readonly version: 1;
	readonly id: string;
	readonly epoch: string;
	readonly generation: string;
	readonly phase: MaintenancePhase;
	readonly binary: string;
	readonly step: string | null;
	readonly failure: string | null;
}

export class MaintenanceError extends Error {
	constructor(
		readonly code: string,
		readonly status = 409,
	) {
		super(code);
	}
}

export function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function maintenanceLease(value: unknown): MaintenanceLease {
	if (
		!record(value) ||
		value.version !== 1 ||
		typeof value.id !== "string" ||
		!value.id ||
		typeof value.epoch !== "string" ||
		!value.epoch ||
		typeof value.generation !== "string" ||
		!value.generation ||
		typeof value.binary !== "string" ||
		!value.binary ||
		(value.phase !== "checking" && value.phase !== "held" && value.phase !== "mutating" && value.phase !== "released") ||
		(value.step !== null && typeof value.step !== "string") ||
		(value.failure !== null && typeof value.failure !== "string")
	) {
		throw new MaintenanceError("maintenance_capability_invalid", 503);
	}
	return {
		version: 1,
		id: value.id,
		epoch: value.epoch,
		generation: value.generation,
		binary: value.binary,
		phase: value.phase,
		step: value.step,
		failure: value.failure,
	};
}

export function maintenanceAuth(req: Request, trusted: boolean, token: string): Response | null {
	if (!trusted) return Response.json({ error: "not_found" }, { status: 404 });
	if (req.headers.has("origin")) return Response.json({ error: "forbidden_origin" }, { status: 403 });
	const actual = Buffer.from(req.headers.get("authorization") ?? "");
	const expected = Buffer.from(`Bearer ${token}`);
	if (!token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
		return Response.json({ error: "unauthorized" }, { status: 401 });
	}
	return null;
}

export async function maintenanceRequest(
	base: string,
	token: string,
	body: Record<string, unknown>,
	signal = AbortSignal.timeout(15_000),
): Promise<MaintenanceLease> {
	const url = new URL("/internal/maintenance", base.replace(/^ws/, "http"));
	if (
		!["127.0.0.1", "localhost", "[::1]", "host.docker.internal"].includes(url.hostname) ||
		!["http:", "https:"].includes(url.protocol) ||
		url.username ||
		url.password
	) {
		throw new MaintenanceError("maintenance_listener_not_local", 503);
	}
	const response = await localRequest(url, {
		method: "POST",
		redirect: "error",
		signal,
		headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
		body: JSON.stringify(body),
	});
	const value: unknown = await response.json();
	if (!response.ok) {
		throw new MaintenanceError(
			record(value) && typeof value.error === "string" ? value.error : `maintenance_http_${response.status}`,
			response.status,
		);
	}
	const lease = maintenanceLease(value);
	if (
		lease.id !== body.id ||
		(body.epoch !== undefined && lease.epoch !== body.epoch) ||
		(body.operation !== "restart" && body.generation !== undefined && lease.generation !== body.generation)
	) {
		throw new MaintenanceError("maintenance_reply_mismatch", 503);
	}
	return lease;
}

export async function bounded<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
	signal.throwIfAborted();
	let abort: (() => void) | undefined;
	try {
		return await Promise.race([
			operation,
			new Promise<never>((_, reject) => {
				abort = () => reject(new MaintenanceError("maintenance_timeout", 503));
				signal.addEventListener("abort", abort, { once: true });
			}),
		]);
	} finally {
		if (abort) signal.removeEventListener("abort", abort);
	}
}

type Rpc = (type: string, params?: Record<string, unknown>) => Promise<unknown>;

function quiet(state: unknown): boolean {
	return (
		record(state) &&
		state.isStreaming === false &&
		state.isCompacting === false &&
		state.isBashRunning === false &&
		state.pendingMessageCount === 0 &&
		state.retryAttempt === 0 &&
		Array.isArray(state.pendingQuestions) &&
		state.pendingQuestions.length === 0
	);
}

/** Called only after all normal bridge writers have been fenced. No opens or closes. */
export async function nativeMaintenanceBlocker(
	rpc: Rpc,
	owners: ReadonlyMap<string, string>,
	signal: AbortSignal,
	platform: string = process.platform,
): Promise<string | null> {
	const call = (type: string, params?: Record<string, unknown>) => bounded(rpc(type, params), signal);
	const protocol = await call("get_protocol_info");
	if (!record(protocol) || protocol.mode !== "multi" || !Array.isArray(protocol.capabilities)) {
		return "native_registry_capability_missing";
	}
	const capabilities = protocol.capabilities;
	if (!["session_kind", "session_context", "durable_session_id"].every((capability) => capabilities.includes(capability))) {
		return "native_registry_capability_missing";
	}
	const listed = await call("list_sessions", { include_workers: true });
	if (!record(listed) || !Array.isArray(listed.sessions)) return "native_registry_invalid";
	const paths = new Set<string>();
	const handles = new Set<string>();
	for (const row of listed.sessions) {
		if (
			!record(row) ||
			typeof row.sessionId !== "string" ||
			!row.sessionId ||
			typeof row.durableSessionId !== "string" ||
			!row.durableSessionId ||
			typeof row.sessionPath !== "string" ||
			// Improvement 700: a Windows session path starts with a drive (C:\...), not with "/".
			!platformPath(platform).isAbsolute(row.sessionPath) ||
			(row.kind !== "interactive" && row.kind !== "worker") ||
			!Number.isSafeInteger(row.attachments) ||
			Number(row.attachments) < 0 ||
			paths.has(row.sessionPath) ||
			handles.has(row.sessionId)
		) {
			return "native_registry_invalid";
		}
		paths.add(row.sessionPath);
		handles.add(row.sessionId);
		if (row.status !== "open") return "native_lifecycle_unknown";
		// Retained work sessions stay open between commands; only in-memory activity blocks a restart.
		if (row.kind === "worker" && record(row.context) && row.context.zgw_role === "work") {
			if (!quiet(await call("get_state", { sessionId: row.sessionId }))) return "native_worker_not_idle";
			continue;
		}
		if (
			row.kind !== "interactive" ||
			owners.get(row.sessionId) !== row.sessionPath ||
			!record(row.context) ||
			(row.context.zgw_role !== "main" && row.context.zgw_role !== "agent")
		) {
			return "native_owner_unverified";
		}
		const ready = await call("extension_request", {
			sessionId: row.sessionId,
			name: "zgw.continuity_readiness",
		});
		if (
			!record(ready) ||
			ready.version !== 1 ||
			ready.sessionPath !== row.sessionPath ||
			ready.sessionId !== row.durableSessionId ||
			ready.status !== "ready" ||
			ready.reason !== null
		) {
			return record(ready) && typeof ready.reason === "string"
				? `native_${ready.reason}`
				: "native_readiness_unproved";
		}
		if (!quiet(await call("get_state", { sessionId: row.sessionId }))) return "native_state_not_idle";
	}
	if ([...owners].some(([id, path]) => !handles.has(id) || !paths.has(path))) return "native_owner_missing";
	return null;
}

export interface MaintenanceOwner {
	holdMaintenance(id: string): string | null;
	releaseMaintenance(id: string): void;
	maintenanceOwner(): string | null;
	checkMaintenance(signal: AbortSignal): Promise<string | null>;
}

/** Coordinates admission and the bridge fence; it never executes user work. */
export class MaintenanceController {
	private flight = false;

	constructor(
		private readonly owner: MaintenanceOwner,
		private readonly bridge: string | (() => string),
		private readonly token: string,
		private readonly recovered: () => Promise<void>,
	) {}

	async handle(req: Request, trusted: boolean): Promise<Response> {
		const denied = maintenanceAuth(req, trusted, this.token);
		if (denied) return denied;
		if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const body: unknown = await req.json().catch(() => null);
		if (
			!record(body) ||
			typeof body.operation !== "string" ||
			typeof body.id !== "string" ||
			!/^[0-9a-f-]{36}$/.test(body.id)
		) {
			return Response.json({ error: "invalid_maintenance_request" }, { status: 400 });
		}
		if (this.flight) return Response.json({ error: "maintenance_operation_in_progress" }, { status: 409 });
		this.flight = true;
		const signal = AbortSignal.timeout(body.operation === "restart" ? 90_000 : 15_000);
		const call = (data: Record<string, unknown>) => maintenanceRequest(typeof this.bridge === "string" ? this.bridge : this.bridge(), this.token, data, signal);
		try {
			if (body.operation === "acquire") {
				const blocked = this.owner.holdMaintenance(body.id);
				if (blocked) throw new MaintenanceError(blocked);
				let lease: MaintenanceLease;
				try {
					lease = await call(body);
				} catch (error) {
					if (error instanceof MaintenanceError && error.code === "maintenance_transport_pending") {
						this.owner.releaseMaintenance(body.id);
						await this.recovered();
					}
					throw error;
				}
				if (lease.phase !== "checking") throw new MaintenanceError("maintenance_acquisition_unknown");
				const reason = await this.owner.checkMaintenance(signal);
				if (reason) {
					lease = await call({ ...lease, operation: "cancel" });
					if (lease.phase !== "released") throw new MaintenanceError("maintenance_release_unproved");
					this.owner.releaseMaintenance(lease.id);
					await this.recovered();
					throw new MaintenanceError(reason);
				}
				lease = await call({ ...lease, operation: "authorize" });
				if (lease.phase !== "held") throw new MaintenanceError("maintenance_acquisition_unknown");
				return Response.json(lease);
			}
			if (this.owner.maintenanceOwner() !== body.id) throw new MaintenanceError("maintenance_owner_mismatch");
			if (!["status", "begin", "restart", "release", "cancel"].includes(body.operation)) {
				throw new MaintenanceError("invalid_maintenance_operation", 400);
			}
			if (body.operation === "release") {
				const blocked = await this.owner.checkMaintenance(signal);
				if (blocked) throw new MaintenanceError(blocked);
			}
			const lease = await call(body);
			if ((body.operation === "release" || body.operation === "cancel") && lease.phase === "released") {
				this.owner.releaseMaintenance(lease.id);
				await this.recovered();
			}
			return Response.json(lease);
		} catch (error) {
			return Response.json(
				{
					error: error instanceof MaintenanceError ? error.code : "maintenance_unavailable",
					held: this.owner.maintenanceOwner() !== null,
				},
				{ status: error instanceof MaintenanceError ? error.status : 503 },
			);
		} finally {
			this.flight = false;
		}
	}
}
