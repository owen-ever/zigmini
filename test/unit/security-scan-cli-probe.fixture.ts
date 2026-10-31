import { strictEqual } from "node:assert/strict";
import type { Server } from "node:http";
import type { RevisionClock, RevisionEvents, RevisionTransport } from "../../src/security/revision-probe.ts";

export const BASELINE = { file: { baselineId: "fixture-installation", revision: 7 } };
export const ENV = { HOME: "/fixture", ZIGMINI_HOME: "/fixture", ZGW_PORT: "18659" };
export const BODY = JSON.stringify(BASELINE.file);

/** Use only an available isolated QA port; bind errors are events, never timed retries. */
export async function listenForProbe(server: Server): Promise<number> {
	for (let port = 18640; port <= 18660; port++) {
		const bound = await new Promise<boolean>((resolve, reject) => {
			const error = (cause: NodeJS.ErrnoException) => {
				server.off("listening", listening);
				if (cause.code === "EADDRINUSE") resolve(false); else reject(cause);
			};
			const listening = () => { server.off("error", error); resolve(true); };
			server.once("error", error);
			server.once("listening", listening);
			server.listen(port, "127.0.0.1");
		});
		if (bound) return port;
	}
	throw new Error("fixture_probe_ports_unavailable");
}

/** Events and monotonic time advance only when the test drives them. */
export function probeHarness() {
	let time = 0;
	let alarm: (() => void) | undefined;
	let events: RevisionEvents | undefined;
	let reads: (() => number) | undefined;
	let destroyed = 0, started = 0, requests = 0, cancelled = 0;
	const delays: number[] = [];
	const clock: RevisionClock = {
		now: () => reads ? reads() : time,
		schedule: (callback, delay) => {
			alarm = callback;
			delays.push(delay);
			return () => { cancelled++; alarm = undefined; };
		},
	};
	const transport: RevisionTransport = (port, callbacks) => {
		strictEqual(port, 18659);
		requests++;
		events = callbacks;
		return { start: () => { started++; }, destroy: () => { destroyed++; } };
	};
	return {
		deps: { env: ENV, clock, transport }, delays,
		at: (value: number) => { time = value; },
		onRead: (reader: () => number) => { reads = reader; },
		fire: () => { const callback = alarm; alarm = undefined; callback?.(); },
		get events(): RevisionEvents {
			if (!events) throw new Error("fixture_probe_not_started");
			return events;
		},
		reply: (body = BODY, status = 200, type = "application/json") => {
			if (!events) throw new Error("fixture_probe_not_started");
			events.connect();
			events.response(status, type);
			events.data(Buffer.from(body));
			events.end();
		},
		checkCleanup: () => {
			strictEqual(requests, 1); strictEqual(started, 1);
			strictEqual(destroyed, 1); strictEqual(cancelled, 1);
			strictEqual(alarm, undefined);
		},
	};
}
