import { request, type IncomingMessage } from "node:http";
import type { ScanFreshness } from "../cli/scan.ts";
import { runtimePaths, type Env } from "../runtime/paths.ts";
import type { BaselineFile } from "./baseline.ts";

type Revision = Pick<BaselineFile, "baselineId" | "revision">;
export interface RevisionClock {
	readonly now: () => number;
	/** Schedule asynchronously and return cancellation for that alarm. */
	readonly schedule: (callback: () => void, delayMs: number) => () => void;
}
export interface RevisionEvents {
	readonly connect: () => void;
	readonly response: (status: number | undefined, contentType: string | undefined) => void;
	readonly data: (chunk: Buffer) => void;
	readonly end: () => void;
	readonly error: (code: string | undefined) => void;
}
export interface RevisionConnection {
	readonly start: () => void;
	readonly destroy: () => void;
}
/** Construct first; callbacks may run only after start(), as with node:http. */
export type RevisionTransport = (port: number, events: RevisionEvents) => RevisionConnection;
export interface RevisionProbeDeps {
	readonly env?: Env;
	readonly clock?: RevisionClock;
	readonly transport?: RevisionTransport;
}
const CLOCK: RevisionClock = {
	now: () => performance.now(),
	schedule: (callback, delay) => {
		const timer = setTimeout(callback, delay);
		return () => clearTimeout(timer);
	},
};

/** One fresh connection, no authentication, proxy, redirect or retry machinery. */
export function nodeRevisionTransport(port: number, events: RevisionEvents): RevisionConnection {
	let response: IncomingMessage | undefined;
	const req = request({ hostname: "127.0.0.1", port, method: "GET", agent: false,
		path: "/api/settings/security-check/baseline/revision", headers: { accept: "application/json" } });
	req.once("socket", (socket) => { socket.once("connect", events.connect); });
	req.once("response", (message) => {
		response = message;
		message.on("data", (chunk: Buffer) => events.data(chunk));
		message.once("end", events.end);
		message.once("error", () => events.error(undefined));
		message.once("aborted", () => events.error(undefined));
		events.response(message.statusCode, message.headers["content-type"]);
	});
	req.once("error", (error: NodeJS.ErrnoException) => events.error(error.code));
	req.once("close", () => events.error(undefined));
	req.once("upgrade", (_message, socket) => { socket.destroy(); events.error(undefined); });
	return { start: () => { req.end(); }, destroy: () => { response?.destroy(); req.destroy(); } };
}

/** Parse only the two revision fields. Identity mismatch takes precedence over revision ordering. */
export function classifyRevision(file: Revision | null, input: unknown): ScanFreshness {
	if (typeof input !== "object" || input === null || Array.isArray(input)
		|| !("baselineId" in input) || typeof input.baselineId !== "string" || input.baselineId.trim().length === 0
		|| !("revision" in input) || typeof input.revision !== "number"
		|| !Number.isSafeInteger(input.revision) || input.revision < 0) return "probe_failed";
	if (file === null) return "legacy_unverifiable";
	if (input.baselineId !== file.baselineId) return "mismatch";
	if (input.revision > file.revision) return "stale";
	if (input.revision < file.revision) return "mismatch";
	return "verified";
}

/** Bug 381: how a revision check ended, as codes and monotonic milliseconds only (never a body, header value or path). */
export type RevisionReason = "answered" | "timeout" | "http_status" | "content_type" | "body_too_large" | "body_invalid"
	| "connection_error";
export interface RevisionTrace {
	readonly reason: RevisionReason;
	readonly status: number | null;
	readonly code: string | null;
	/** The clock reading when the check started: with the real clock, how long the process ran before it. */
	readonly startMs: number;
	readonly connectMs: number | null;
	readonly responseMs: number | null;
	readonly elapsedMs: number;
}
export interface RevisionResult {
	readonly freshness: ScanFreshness;
	readonly trace: RevisionTrace;
}
/**
 * Bug 381: a gateway that took the connection is running; under load its event loop can stop for seconds and then
 * answer correctly. Only reaching it has the short limit (no connection means offline); the answer gets the longer one,
 * which stays well below the git guard's 60 s stall limit for a scan child.
 */
export const CONNECT_MS = 1000;
export const ANSWER_MS = 30_000;
const tenth = (ms: number) => Math.round(ms * 10) / 10;
const errorCode = (code: string | undefined) => code !== undefined && /^[A-Z][A-Z0-9_]{0,31}$/.test(code) ? code : null;

/** Monotonic budgets from the start: CONNECT_MS to connect, then ANSWER_MS for headers, body, decoding and validation. */
export function probeRevision(baseline: { readonly file: Revision | null }, deps: RevisionProbeDeps = {}): Promise<RevisionResult> {
	const clock = deps.clock ?? CLOCK;
	const started = clock.now();
	return new Promise((resolve) => {
		let connected = false, settled = false, bytes = 0;
		let connectMs: number | null = null, responseMs: number | null = null, status: number | null = null;
		let connection: RevisionConnection | undefined;
		let cancel: (() => void) | undefined;
		const chunks: Buffer[] = [];
		const finish = (freshness: ScanFreshness, reason: RevisionReason, code: string | null = null) => {
			if (settled) return;
			settled = true;
			cancel?.();
			connection?.destroy();
			chunks.length = 0;
			resolve({ freshness, trace: { reason, status, code, startMs: tenth(started), connectMs, responseMs,
				elapsedMs: tenth(clock.now() - started) } });
		};
		const expired = () => finish(connected ? "probe_failed" : "unchecked_offline", "timeout");
		const budget = () => connected ? ANSWER_MS : CONNECT_MS;
		const active = () => {
			if (settled) return false;
			if (clock.now() - started < budget()) return true;
			expired();
			return false;
		};
		const alarm = () => {
			if (settled) return;
			const remaining = budget() - (clock.now() - started);
			if (remaining > 0) cancel = clock.schedule(alarm, remaining);
			else expired();
		};
		const events: RevisionEvents = {
			connect: () => {
				if (!active()) return;
				connected = true;
				connectMs = tenth(clock.now() - started);
			},
			response: (answer, contentType) => {
				if (!active()) return;
				responseMs = tenth(clock.now() - started);
				status = answer ?? null;
				if (answer !== 200) finish("probe_failed", "http_status");
				else if (!/^application\/json(?:\s*;|$)/i.test(contentType ?? "")) finish("probe_failed", "content_type");
			},
			data: (chunk) => {
				if (!active()) return;
				bytes += chunk.byteLength;
				if (bytes > 4096) { finish("probe_failed", "body_too_large"); return; }
				chunks.push(chunk);
			},
			end: () => {
				if (!active()) return;
				let freshness: ScanFreshness;
				try {
					const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, bytes));
					const input: unknown = JSON.parse(text);
					freshness = classifyRevision(baseline.file, input);
				} catch (error) {
					if (!(error instanceof SyntaxError) && !(error instanceof TypeError)) throw error;
					freshness = "probe_failed";
				}
				if (active()) finish(freshness, freshness === "probe_failed" ? "body_invalid" : "answered");
			},
			error: (code) => {
				if (!active()) return;
				const offline = !connected && (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH");
				finish(offline ? "unchecked_offline" : "probe_failed", "connection_error", errorCode(code));
			},
		};
		try {
			const port = runtimePaths(deps.env ?? process.env).ports.web;
			alarm();
			if (!active()) return;
			connection = (deps.transport ?? nodeRevisionTransport)(port, events);
			if (!active()) return;
			connection.start();
		} catch (error) {
			// Request construction is an I/O boundary; never expose private error text.
			events.error(error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : undefined);
		}
	});
}
