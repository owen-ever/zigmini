import { deepStrictEqual, strictEqual } from "node:assert/strict";
import { createServer } from "node:http";
import type { Guard } from "../fixtures/mutation.ts";
import { BASELINE, BODY, ENV, listenForProbe, probeHarness } from "./security-scan-cli-probe.fixture.ts";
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
	{ name: "revision-classifier-rejects-arrays-even-with-valid-named-fields", run: ({ probe }) => {
		// Given: the unknown-input boundary must distinguish a record from an array with record properties.
		const input = Object.assign([], BASELINE.file);
		// When / Then: valid field values do not turn an array into an accepted revision record.
		strictEqual(probe.classifyRevision(BASELINE.file, input), "probe_failed");
	} },
	{ name: "revision-classification-matrix", run: async ({ probe, scan }) => {
		for (const entry of REVISIONS) {
			// Given: a validated local snapshot and a reachable service.
			const h = probeHarness(), cli = harness(scan);
			const pending = probe.probeRevision({ file: entry.file }, h.deps);
			// When: a complete response arrives within the budget.
			h.reply(entry.body);
			const freshness = await pending;
			// Then: classification reaches the CLI report and gates scanning.
			strictEqual(freshness, entry.expected, entry.name);
			strictEqual(await scan.runScan(options(scan), { ...cli.deps, revision: async () => freshness }),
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
				strictEqual(await pending, offline ? "unchecked_offline" : "probe_failed", `${connected}:${code}`);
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
			strictEqual(await pending, "probe_failed", JSON.stringify(entry));
			h.checkCleanup();
		}
	} },
	{ name: "revision-strict-monotonic-completion-boundary", run: async ({ probe }) => {
		for (const elapsed of [999.999, 1000, 1000.001]) {
			const h = probeHarness();
			h.at(40_000);
			const pending = probe.probeRevision(BASELINE, h.deps);
			h.events.connect();
			h.at(40_000 + elapsed);
			h.reply();
			strictEqual(await pending, elapsed < 1000 ? "verified" : "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-budget-includes-body-json-and-validation", run: async ({ probe }) => {
		const h = probeHarness();
		const pending = probe.probeRevision(BASELINE, h.deps);
		h.events.connect(); h.events.response(200, "application/json"); h.events.data(Buffer.from(BODY));
		let reads = 0;
		h.onRead(() => reads++ === 0 ? 999.999 : 1000);
		h.events.end();
		strictEqual(await pending, "probe_failed");
		h.checkCleanup();
	} },
	{ name: "revision-budget-covers-connect-headers-and-streaming", run: async ({ probe }) => {
		for (const phase of ["connect", "headers", "body", "idle"] as const) {
			const h = probeHarness();
			const pending = probe.probeRevision(BASELINE, h.deps);
			if (phase !== "connect") h.events.connect();
			if (phase === "body") h.events.response(200, "application/json");
			h.at(1000);
			switch (phase) {
				case "connect": h.events.connect(); break;
				case "headers": h.events.response(200, "application/json"); break;
				case "body": h.events.data(Buffer.from(BODY)); break;
				case "idle": h.fire(); break;
			}
			strictEqual(await pending, phase === "connect" ? "unchecked_offline" : "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-offline-deadline-and-late-events-are-final", run: async ({ probe }) => {
		for (const file of [BASELINE.file, null]) {
			const h = probeHarness();
			const pending = probe.probeRevision({ file }, h.deps);
			h.at(1000); h.fire();
			strictEqual(await pending, "unchecked_offline");
			h.reply(); h.events.error("ECONNRESET"); h.fire();
			strictEqual(await pending, "unchecked_offline");
			h.checkCleanup();
		}
	} },
	{ name: "revision-early-alarm-rearms-only-the-remaining-budget", run: async ({ probe }) => {
		const h = probeHarness();
		const pending = probe.probeRevision(BASELINE, h.deps);
		h.at(999.5); h.fire();
		deepStrictEqual(h.delays, [1000, 0.5]);
		h.reply();
		strictEqual(await pending, "verified");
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
			strictEqual(await pending, size === 4096 ? "verified" : "probe_failed");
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
			strictEqual(await pending, "probe_failed");
			h.checkCleanup();
		}
	} },
	{ name: "revision-zero-and-safe-integer-revisions-remain-valid", run: async ({ probe }) => {
		for (const revision of [0, Number.MAX_SAFE_INTEGER]) {
			const h = probeHarness(), file = { ...BASELINE.file, revision };
			const pending = probe.probeRevision({ file }, h.deps);
			h.reply(JSON.stringify(file), 200, "Application/JSON");
			strictEqual(await pending, "verified");
			h.events.error("ECONNRESET"); h.reply("", 500);
			strictEqual(await pending, "verified"); h.checkCleanup();
		}
	} },
	{ name: "revision-transport-setup-consumes-the-same-budget", run: async ({ probe }) => {
		const h = probeHarness();
		let destroyed = 0, starts = 0;
		const result = await probe.probeRevision(BASELINE, { ...h.deps, transport: () => {
			h.at(1000);
			return { destroy: () => { destroyed++; }, start: () => { starts++; } };
		} });
		strictEqual(result, "unchecked_offline");
		strictEqual(starts, 0);
		strictEqual(destroyed, 1);
	} },
	{ name: "revision-transport-throws-remain-sanitized-failures", run: async ({ probe }) => {
		for (const error of [new Error("fixture-setup"), { code: "ECONNREFUSED" }]) {
			const h = probeHarness();
			strictEqual(await probe.probeRevision(BASELINE, { ...h.deps, transport: () => { throw error; } }), "probe_failed");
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
				strictEqual(await probe.probeRevision(BASELINE, {
					env: { ...ENV, ZGW_PORT: String(port) }, clock: h.deps.clock,
				}), entry.expected);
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
];
