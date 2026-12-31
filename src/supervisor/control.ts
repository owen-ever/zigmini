import { timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { KILL_WAIT_MS, STOP_WAIT_MS } from "../cli/launchd.ts";
import { localRequest } from "../local-request.ts";
import { parseSpec, type ServiceSpec, type Supervisor, SupervisorError, type SupervisorErrorCode } from "./core.ts";

/**
 * Improvement 700: how `zigmini`, the gateway and the updater reach the Windows supervisor (S12). Windows has no signal for a
 * normal end, so the supervisor listens on 127.0.0.1 with a random token; both are in <home>/run/supervisor.json. Every request
 * names the protocol version (S13), so a supervisor and its replacement of another version refuse each other instead of guessing.
 */

export const SUPERVISOR_PROTOCOL = 1;

export interface ControlRecord {
	readonly pid: number;
	readonly port: number;
	readonly token: string;
	readonly protocol: number;
	/** The package version the supervisor runs; supervisors up to 4.0.0-beta do not write it. */
	readonly version?: string;
}

export type ControlRequest =
	| { readonly action: "status" | "stopAll" | "handover" }
	| { readonly action: "start" | "runOnce"; readonly spec: ServiceSpec }
	| { readonly action: "stop" | "remove"; readonly name: string }
	| { readonly action: "restart"; readonly name: string; readonly spec?: ServiceSpec };

/** A stop of one service, or of all at once, is its normal-end wait and its forced-end wait; the gateway goes first. */
export const STOP_REQUEST_MS = 2 * (STOP_WAIT_MS + KILL_WAIT_MS) + 10_000;

const HTTP: Readonly<Record<SupervisorErrorCode, number>> = { bad_request: 400, bad_spec: 400, not_found: 404, already_running: 409, not_started: 500 };

/** Checks a request body; a service spec in it must name the zigmini home as its working folder. */
export function parseRequest(body: unknown, home: string): ControlRequest {
	const request = body as Record<string, unknown> | null;
	if (typeof request !== "object" || request === null) throw new SupervisorError("bad_request", "not an object");
	const { action, name } = request;
	switch (action) {
		case "status": case "stopAll": case "handover": return { action };
		case "start": case "runOnce": return { action, spec: parseSpec(request.spec, home) };
		case "stop": case "remove":
			if (typeof name !== "string") throw new SupervisorError("bad_request", "name");
			return { action, name };
		case "restart":
			if (typeof name !== "string") throw new SupervisorError("bad_request", "name");
			if (request.spec === undefined) return { action, name };
			{
				const spec = parseSpec(request.spec, home);
				if (spec.name !== name) throw new SupervisorError("bad_request", "spec.name");
				return { action, name, spec };
			}
		default: throw new SupervisorError("bad_request", "action");
	}
}

/** The requests that change one service; status, stopAll and handover belong to the supervisor process itself. */
export async function applyRequest(supervisor: Supervisor, request: ControlRequest): Promise<void> {
	switch (request.action) {
		case "start": return await supervisor.start(request.spec);
		case "runOnce": return await supervisor.runOnce(request.spec);
		case "stop": return await supervisor.stop(request.name);
		case "remove": return await supervisor.remove(request.name);
		case "restart": return await supervisor.restart(request.name, request.spec);
		default: throw new SupervisorError("bad_request", request.action);
	}
}

export function authorized(request: Request, token: string): boolean {
	const given = Buffer.from(request.headers.get("authorization") ?? "");
	const expected = Buffer.from(`Bearer ${token}`);
	return given.length === expected.length && timingSafeEqual(given, expected);
}

/** POST /request on 127.0.0.1 at a free port, nothing else. The answer is `{ok: true, result}` or `{ok: false, error}`. */
export function serveControl(token: string, home: string, handle: (request: ControlRequest) => Promise<unknown>): Bun.Server<undefined> {
	return Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		idleTimeout: 0,
		fetch: async (request) => {
			if (!authorized(request, token)) return new Response(null, { status: 401 });
			if (request.method !== "POST" || new URL(request.url).pathname !== "/request") return new Response(null, { status: 404 });
			const body = await request.json().catch(() => null) as { version?: unknown } | null;
			if (body?.version !== SUPERVISOR_PROTOCOL) return Response.json({ ok: false, error: "protocol_version", version: SUPERVISOR_PROTOCOL }, { status: 409 });
			try {
				return Response.json({ ok: true, result: await handle(parseRequest(body, home)) ?? null });
			} catch (error) {
				if (error instanceof SupervisorError) return Response.json({ ok: false, error: error.code, detail: error.message }, { status: HTTP[error.code] });
				console.error("zigmini supervisor:", error);
				return Response.json({ ok: false, error: "internal_error", detail: String(error) }, { status: 500 });
			}
		},
	});
}

/** The record of the supervisor of a home, or null when none wrote one. */
export function readControl(file: string): ControlRecord | null {
	if (!existsSync(file)) return null;
	const record = JSON.parse(readFileSync(file, "utf8")) as Partial<ControlRecord>;
	return typeof record.pid === "number" && typeof record.port === "number" && typeof record.token === "string" && typeof record.protocol === "number"
		? { pid: record.pid, port: record.port, token: record.token, protocol: record.protocol,
			...typeof record.version === "string" ? { version: record.version } : {} } : null;
}

export class SupervisorRequestError extends Error {
	constructor(readonly status: number, readonly code: string) {
		super(`supervisor_request_${status}_${code}`);
	}
}

export async function supervisorRequest(record: ControlRecord, request: ControlRequest): Promise<unknown> {
	const slow = request.action === "stop" || request.action === "remove" || request.action === "restart" || request.action === "stopAll";
	const response = await localRequest(`http://127.0.0.1:${record.port}/request`, {
		method: "POST",
		headers: { authorization: `Bearer ${record.token}`, "content-type": "application/json" },
		body: JSON.stringify({ version: SUPERVISOR_PROTOCOL, ...request }),
		signal: AbortSignal.timeout(slow ? STOP_REQUEST_MS : 10_000),
	});
	const answer = await response.json().catch(() => null) as { ok?: boolean; result?: unknown; error?: string } | null;
	if (response.status !== 200 || answer?.ok !== true) throw new SupervisorRequestError(response.status, answer?.error ?? "no_answer");
	return answer.result;
}
