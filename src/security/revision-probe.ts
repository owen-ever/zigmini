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

/** The one-second monotonic budget includes connection, headers, body, decoding and validation. */
export function probeRevision(baseline: { readonly file: Revision | null }, deps: RevisionProbeDeps = {}): Promise<ScanFreshness> {
	const clock = deps.clock ?? CLOCK;
	const started = clock.now();
	return new Promise((resolve) => {
		let connected = false, settled = false, bytes = 0;
		let connection: RevisionConnection | undefined;
		let cancel: (() => void) | undefined;
		const chunks: Buffer[] = [];
		const finish = (freshness: ScanFreshness) => {
			if (settled) return;
			settled = true;
			cancel?.();
			connection?.destroy();
			chunks.length = 0;
			resolve(freshness);
		};
		const expired = () => finish(connected ? "probe_failed" : "unchecked_offline");
		const active = () => {
			if (settled) return false;
			if (clock.now() - started < 1000) return true;
			expired();
			return false;
		};
		const alarm = () => {
			if (settled) return;
			const remaining = 1000 - (clock.now() - started);
			if (remaining > 0) cancel = clock.schedule(alarm, remaining);
			else expired();
		};
		const events: RevisionEvents = {
			connect: () => { if (active()) connected = true; },
			response: (status, contentType) => {
				if (!active()) return;
				if (status !== 200 || !/^application\/json(?:\s*;|$)/i.test(contentType ?? "")) finish("probe_failed");
			},
			data: (chunk) => {
				if (!active()) return;
				bytes += chunk.byteLength;
				if (bytes > 4096) { finish("probe_failed"); return; }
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
				if (active()) finish(freshness);
			},
			error: (code) => {
				if (!active()) return;
				const offline = !connected && (code === "ECONNREFUSED" || code === "EHOSTUNREACH" || code === "ENETUNREACH");
				finish(offline ? "unchecked_offline" : "probe_failed");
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
