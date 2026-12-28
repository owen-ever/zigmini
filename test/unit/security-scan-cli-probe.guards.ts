import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { createServer } from "node:http";
import type { Guard } from "../fixtures/mutation.ts";
import { BASELINE, BODY, listenForProbe, probeHarness } from "./security-scan-cli-probe.fixture.ts";
import { harness, options } from "./security-scan-cli.guards.ts";

interface Modules {
	readonly probe: typeof import("../../src/security/revision-probe.ts");
	readonly scan: typeof import("../../src/cli/scan.ts");
}
const REVISIONS = [
	{ name: "equal", file: BASELINE.file, body: BODY, expected: "verified" },
	{ name: "service-newer", file: BASELINE.file, body: JSON.stringify({ ...BASELINE.file, revision: 8 }), expected: "stale" },
	{ name: "file-newer", file: BASELINE.file, body: JSON.stringify({ ...BASELINE.file, revision: 6 }), expected: "mismatch" },
	{ name: "identity-mismatch", file: BASELINE.file, body: JSON.stringify({ baselineId: "other-installation", revision: 7 }), expected: "mismatch" },
	{ name: "identity-before-revision", file: BASELINE.file, body: JSON.stringify({ baselineId: "other-installation", revision: 8 }), expected: "mismatch" },
	{ name: "legacy-online", file: null, body: BODY, expected: "legacy_unverifiable" },
] as const;

export const PROBE_GUARDS: readonly Guard<Modules>[] = [
	{ name: "revision-classifier-returns-failure-for-nonstring-identities", run: ({ probe }) => {
		// Given / When / Then: the parser boundary rejects wrong field types without throwing.
		for (const baselineId of [7, null, [], {}]) {
			strictEqual(probe.classifyRevision(BASELINE.file, { baselineId, revision: 7 }), "probe_failed");
		}
	} },
	{ name: "revision-classifier-rejects-non-record-bodies-without-throwing", run: ({ probe }) => {
		// Given / When / Then: a JSON body that is not a record (null, text, number, boolean) is a failed check, not an exception.
		for (const input of [null, "text", 7, true]) strictEqual(probe.classifyRevision(BASELINE.file, input), "probe_failed", String(input));
	} },
	{ name: "revision-classifier-rejects-arrays-even-with-valid-named-fields", run: ({ probe }) => {
		// Given: the unknown-input boundary must distinguish a record from an array with record properties.
		const input = Object.assign([], BASELINE.file);
		// When / Then: valid field values do not turn an array into an accepted revision record.
		strictEqual(probe.classifyRevision(BASELINE.file, input), "probe_failed");
	} },
	{ name: "revision-connection-that-failed-while-it-was-made-is-not-started", run: async ({ probe }) => {
		// Given / When: the transport reports the refusal before the probe holds its connection.
		let started = 0;
		const result = await probe.probeRevision(BASELINE, { ...probeHarness().deps, transport: (_port, events) => {
			events.error("ECONNREFUSED");
			return { start: () => { started++; }, destroy: () => {} };
		} });
		// Then: the probe is over, so nothing goes out any more.
		strictEqual(result.freshness, "unchecked_offline");
		strictEqual(started, 0);
	} },
	{ name: "revision-fault-of-the-program-is-not-reported-as-a-bad-body", run: async ({ probe }) => {
		// Given: no answer body can raise this; only a defect in the gateway's own code can, here a baseline that fails when read.
		const h = probeHarness(), file = { ...BASELINE.file, get baselineId(): string { throw new RangeError("fixture fault"); } };
		const pending = probe.probeRevision({ file }, h.deps);
		// When / Then: the fault surfaces instead of ending the probe as body_invalid.
		throws(() => h.reply(JSON.stringify(BASELINE.file)), RangeError);
		h.events.error("ECONNRESET");
		strictEqual((await pending).trace.reason, "connection_error");
		h.checkCleanup();
	} },
	{ name: "revision-classification-matrix", run: async ({ probe, scan }) => {
		for (const entry of REVISIONS) {
			// Given: a validated local snapshot and a reachable service.
			const h = probeHarness(), cli = harness(scan);
			const pending = probe.probeRevision({ file: entry.file }, h.deps);
			// When: a complete response arrives within the budget.
			h.reply(entry.body);
			const { freshness, trace } = await pending;
			// Then: classification reaches the CLI report and gates scanning.
			strictEqual(freshness, entry.expected, entry.name);
			strictEqual(await scan.runScan(options(scan), { ...cli.deps, revision: async () => ({ freshness, trace }) }),
				entry.expected === "verified" ? 0 : 3);
			strictEqual(cli.reports[0]?.freshness, entry.expected);
			strictEqual(cli.reports[0]?.didScan, entry.expected === "verified");
			h.checkCleanup();
		}
	} },
	{ name: "revision-offline-errors-only-before-connect", run: async ({ probe }) => {
		for (const file of [BASELINE.file, null]) for (const connected of [false, true]) {
			for (const code of ["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "ECONNRESET", "ETIMEDOUT", "EACCES", undefined]) {
				const h = probeHarness();
				const pending = probe.probeRevision({ file }, h.deps);
				if (connected) h.events.connect();
				h.events.error(code);
				const offline = !connected && ["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"].includes(code ?? "");
				strictEqual((await pending).freshness, offline ? "unchecked_offline" : "probe_failed", `${connected}:${code}`);
				h.checkCleanup();
			}
		}
	} },
	{ name: "revision-http-and-json-failures-never-downgrade", run: async ({ probe }) => {
		const cases = [
			{ status: 500 }, { status: 404 }, { status: 302 }, { status: 204 }, { status: 201 },
			{ body: "" }, { body: "{" }, { body: "null" }, { body: "[]" }, { body: "7" }, { body: "{}" },
			...[-1, 1.5, Number.MAX_SAFE_INTEGER + 1, "7", null].map((revision) => ({
				body: JSON.stringify({ ...BASELINE.file, revision }),
			})),
			...["", " ", 7, null].map((baselineId) => ({ body: JSON.stringify({ baselineId, revision: 7 }) })),
			{ type: "" }, { type: "text/html" }, { type: "application/json-invalid" },
		];
		for (const entry of cases) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.reply("body" in entry ? entry.body : BODY, "status" in entry ? entry.status : 200,
				"type" in entry ? entry.type : "application/json");
			strictEqual((await pending).freshness, "probe_failed", JSON.stringify(entry));
			h.checkCleanup();
		}
	} },
	{ name: "revision-strict-monotonic-completion-boundary", run: async ({ probe }) => {
		for (const elapsed of [probe.ANSWER_MS - 0.001, probe.ANSWER_MS, probe.ANSWER_MS + 0.001]) {
			const h = probeHarness();
			h.at(40_000);
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.events.connect();
			h.at(40_000 + elapsed);
			h.reply();
			strictEqual((await pending).freshness, elapsed < probe.ANSWER_MS ? "verified" : "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-budget-includes-body-json-and-validation", run: async ({ probe }) => {
		const h = probeHarness();
		const pending = probe.probeRevision(BASELINE, h.deps);
		h.events.connect(); h.events.response(200, "application/json"); h.events.data(Buffer.from(BODY));
		let reads = 0;
		h.onRead(() => reads++ === 0 ? probe.ANSWER_MS - 0.001 : probe.ANSWER_MS);
		h.events.end();
		strictEqual((await pending).freshness, "probe_failed");
		h.checkCleanup();
	} },
	{ name: "revision-budget-covers-connect-headers-and-streaming", run: async ({ probe }) => {
		for (const phase of ["connect", "headers", "body", "idle"] as const) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			if (phase !== "connect") h.events.connect();
			if (phase === "body") h.events.response(200, "application/json");
			h.at(phase === "connect" ? probe.CONNECT_MS : probe.ANSWER_MS);
			switch (phase) {
				case "connect": h.events.connect(); break;
				case "headers": h.events.response(200, "application/json"); break;
				case "body": h.events.data(Buffer.from(BODY)); break;
				case "idle": h.fire(); break;
			}
			strictEqual((await pending).freshness, phase === "connect" ? "unchecked_offline" : "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-offline-deadline-and-late-events-are-final", run: async ({ probe }) => {
		for (const file of [BASELINE.file, null]) {
			const h = probeHarness();
			const pending = probe.probeRevision({ file }, h.deps);
			h.at(1000); h.fire();
			strictEqual((await pending).freshness, "unchecked_offline");
			let reads = 0;
			const late = Buffer.from("x");
			Object.defineProperty(late, "byteLength", { get: () => { reads++; return 1; } });
			h.events.data(late);
			strictEqual(reads, 0, "the finished probe discards a late body chunk without consuming it");
			h.reply(); h.events.error("ECONNRESET"); h.fire();
			strictEqual((await pending).freshness, "unchecked_offline");
			h.checkCleanup();
		}
	} },
	{ name: "revision-early-alarm-rearms-only-the-remaining-budget", run: async ({ probe }) => {
		const h = probeHarness();
		const pending = probe.probeRevision(BASELINE, h.deps);
		h.at(999.5); h.fire();
		deepStrictEqual(h.delays, [1000, 0.5]);
		h.reply();
		strictEqual((await pending).freshness, "verified");
		h.checkCleanup();
	} },
	{ name: "revision-body-limit-is-bytes-and-inclusive", run: async ({ probe }) => {
		for (const size of [4096, 4097]) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.events.connect(); h.events.response(200, "application/json; charset=utf-8");
			const prefix = Buffer.from(JSON.stringify({ ...BASELINE.file, extra: "\u00e9" }));
			const body = Buffer.concat([prefix, Buffer.alloc(size - prefix.byteLength, " ")]);
			h.events.data(body.subarray(0, 17)); h.events.data(body.subarray(17)); h.events.end();
			strictEqual((await pending).freshness, size === 4096 ? "verified" : "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-invalid-utf8-and-interrupted-body-fail", run: async ({ probe }) => {
		for (const interrupted of [false, true]) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.events.connect(); h.events.response(200, "application/json");
			h.events.data(interrupted ? Buffer.from(BODY) : Buffer.from([0xff]));
			if (interrupted) h.events.error("ECONNRESET"); else h.events.end();
			strictEqual((await pending).freshness, "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-zero-and-safe-integer-revisions-remain-valid", run: async ({ probe }) => {
		for (const revision of [0, Number.MAX_SAFE_INTEGER]) {
			const h = probeHarness(), file = { ...BASELINE.file, revision };
			const pending = probe.probeRevision({ file }, h.deps);
			h.reply(JSON.stringify(file), 200, "Application/JSON");
			strictEqual((await pending).freshness, "verified");
			h.events.error("ECONNRESET"); h.reply("", 500);
			strictEqual((await pending).freshness, "verified"); h.checkCleanup();
		}
	} },
	{ name: "revision-transport-setup-consumes-the-same-budget", run: async ({ probe }) => {
		const h = probeHarness();
		let destroyed = 0, starts = 0;
		const result = await probe.probeRevision(BASELINE, { ...h.deps, transport: () => {
			h.at(1000);
			return { destroy: () => { destroyed++; }, start: () => { starts++; } };
		} });
		strictEqual(result.freshness, "unchecked_offline");
		strictEqual(starts, 0);
		strictEqual(destroyed, 1);
	} },
	{ name: "revision-transport-throws-remain-sanitized-failures", run: async ({ probe }) => {
		for (const error of [new Error("fixture-setup"), { code: "ECONNREFUSED" }]) {
			const h = probeHarness();
			strictEqual((await probe.probeRevision(BASELINE, { ...h.deps, transport: () => { throw error; } })).freshness, "probe_failed");
		}
	} },
	{ name: "revision-node-http-sends-one-unauthenticated-request", run: async ({ probe }) => {
		// Given: an owned HTTP peer on an isolated port, with a captured request per probe.
		const seen: { method: string | undefined; url: string | undefined; headers: Record<string, unknown> }[] = [];
		let status = 200, body = BODY, type = "application/json", truncate = false;
		const server = createServer((req, res) => {
			seen.push({ method: req.method, url: req.url, headers: req.headers });
			if (truncate) { req.socket.destroy(); return; }
			res.writeHead(status, { "content-type": type, location: "/must-not-follow" });
			res.end(body);
		});
		try {
			const port = await listenForProbe(server);
			const cases = [
				{ status: 200, body: BODY, type: "application/json", expected: "verified" },
				{ status: 500, body: BODY, type: "application/json", expected: "probe_failed" },
				{ status: 302, body: BODY, type: "application/json", expected: "probe_failed" },
				{ status: 200, body: "", type: "application/json", expected: "probe_failed" },
				{ status: 200, body: BODY, type: "text/html", expected: "probe_failed" },
				{ status: 200, body: BODY, type: "application/json", expected: "probe_failed", truncate: true },
			] as const;
			for (const entry of cases) {
				status = entry.status; body = entry.body; type = entry.type; truncate = "truncate" in entry;
				const before = seen.length;
				// When: the production node:http adapter performs the probe, with a deterministic clock.
				const h = probeHarness();
				strictEqual((await probe.probeRevision(BASELINE, {
					port, clock: h.deps.clock,
				})).freshness, entry.expected);
				// Then: one request, no redirects, retries, credentials or connection pooling.
				strictEqual(seen.length, before + 1);
				const received = seen[before];
				strictEqual(received?.method, "GET");
				strictEqual(received?.url, "/api/settings/security-check/baseline/revision");
				strictEqual(received?.headers.host, `127.0.0.1:${port}`);
				strictEqual(received?.headers.accept, "application/json");
				strictEqual(received?.headers.connection, "close");
				strictEqual(received?.headers.authorization, undefined);
				strictEqual(received?.headers.cookie, undefined);
			}
		} finally {
			await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
		}
	} },
	{ name: "bug-381-a-live-gateway-that-answers-late-is-still-checked", run: async ({ probe }) => {
		// Given: the gateway took the connection at once, then its event loop stopped (2,227 ms measured on 2026-11-25).
		const late = [{ at: 2227, body: BODY, expected: "verified" },
			{ at: probe.ANSWER_MS - 1, body: JSON.stringify({ ...BASELINE.file, revision: 8 }), expected: "stale" },
			{ at: probe.ANSWER_MS - 1, body: JSON.stringify({ ...BASELINE.file, baselineId: "other-installation" }), expected: "mismatch" }];
		for (const entry of late) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.at(0.4); h.events.connect();
			// When: the one-second alarm fires while the answer is still on its way, then the answer comes.
			h.at(probe.CONNECT_MS); h.fire();
			deepStrictEqual(h.delays, [probe.CONNECT_MS, probe.ANSWER_MS - probe.CONNECT_MS]);
			h.at(entry.at);
			h.events.response(200, "application/json"); h.events.data(Buffer.from(entry.body)); h.events.end();
			// Then: the answer decides; a late stale or mismatched baseline still stops the scan.
			const { freshness, trace } = await pending;
			strictEqual(freshness, entry.expected);
			deepStrictEqual(trace, { reason: "answered", status: 200, code: null, startMs: 0, connectMs: 0.4, responseMs: entry.at, elapsedMs: entry.at });
			h.checkCleanup();
		}
	} },
	{ name: "bug-381-trace-names-the-reason-and-the-times", run: async ({ probe }) => {
		const cases = [
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.at(3); h.events.connect(); h.at(probe.ANSWER_MS); h.fire(); },
				freshness: "probe_failed", trace: { reason: "timeout", status: null, code: null, connectMs: 3, responseMs: null, elapsedMs: probe.ANSWER_MS } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.at(probe.CONNECT_MS); h.fire(); },
				freshness: "unchecked_offline", trace: { reason: "timeout", status: null, code: null, connectMs: null, responseMs: null, elapsedMs: probe.CONNECT_MS } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.at(2); h.events.connect(); h.at(5); h.events.response(500, "application/json"); },
				freshness: "probe_failed", trace: { reason: "http_status", status: 500, code: null, connectMs: 2, responseMs: 5, elapsedMs: 5 } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.events.connect(); h.at(7); h.events.response(200, "text/html"); },
				freshness: "probe_failed", trace: { reason: "content_type", status: 200, code: null, connectMs: 0, responseMs: 7, elapsedMs: 7 } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.events.connect(); h.events.response(200, "application/json"); h.events.data(Buffer.alloc(4097)); },
				freshness: "probe_failed", trace: { reason: "body_too_large", status: 200, code: null, connectMs: 0, responseMs: 0, elapsedMs: 0 } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.reply("{"); },
				freshness: "probe_failed", trace: { reason: "body_invalid", status: 200, code: null, connectMs: 0, responseMs: 0, elapsedMs: 0 } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.events.connect(); h.at(9.96); h.events.error("ECONNRESET"); },
				freshness: "probe_failed", trace: { reason: "connection_error", status: null, code: "ECONNRESET", connectMs: 0, responseMs: null, elapsedMs: 10 } },
			{ drive: (h: ReturnType<typeof probeHarness>) => { h.events.error("ECONNREFUSED"); },
				freshness: "unchecked_offline", trace: { reason: "connection_error", status: null, code: "ECONNREFUSED", connectMs: null, responseMs: null, elapsedMs: 0 } },
		] as const;
		for (const entry of cases) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			entry.drive(h);
			deepStrictEqual(await pending, { freshness: entry.freshness, trace: { ...entry.trace, startMs: 0 } }, JSON.stringify(entry.trace));
			h.checkCleanup();
		}
		// Only plain error codes reach the report: no paths, values or free text.
		for (const code of ["econnreset", "/fixture/path", "E".repeat(33), "E CONN"]) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.events.connect(); h.events.error(code);
			strictEqual((await pending).trace.code, null, code);
		}
		const h = probeHarness();
		h.at(81.26);
		const pending = probe.probeRevision(BASELINE, h.deps);
		h.reply();
		strictEqual((await pending).trace.startMs, 81.3);
	} },
	{ name: "bug-381-node-http-waits-for-a-gateway-that-answers-late", run: async ({ probe }) => {
		// Given: an owned HTTP peer that accepts at once and answers only when the test releases it.
		let seen: () => void = () => {};
		let release: () => void = () => {};
		const server = createServer((_req, res) => {
			new Promise<void>((resolve) => { release = resolve; }).then(() => {
				res.writeHead(200, { "content-type": "application/json" });
				res.end(BODY);
			});
			seen();
		});
		try {
			const port = await listenForProbe(server);
			const h = probeHarness();
			const arrived = new Promise<void>((resolve) => { seen = resolve; });
			let connected: () => void = () => {};
			const connect = new Promise<void>((resolve) => { connected = resolve; });
			const pending = probe.probeRevision(BASELINE, { port, clock: h.deps.clock,
				transport: (to, events) => probe.nodeRevisionTransport(to, { ...events, connect: () => { events.connect(); connected(); } }) });
			await Promise.all([arrived, connect]);
			// When: the request waited past the connect limit (the stalled gateway), then the answer arrives.
			h.at(2227); h.fire();
			release();
			// Then: the real HTTP path keeps the connection and checks the answer.
			const { freshness, trace } = await pending;
			strictEqual(freshness, "verified");
			strictEqual(trace.reason, "answered");
			strictEqual(trace.status, 200);
			strictEqual(trace.responseMs, 2227);
		} finally {
			await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
		}
	} },
];
