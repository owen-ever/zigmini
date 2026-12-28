import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createVersionReport, formatVersionReport, isNewer, isVersionCommand, LatestOmoLookup, omoRuntime, type VersionFacts } from "../../src/version.ts";
import compat from "../../src/engine/compat.json";
import { manifestOf } from "../../src/engine/install.ts";
import * as versionModule from "../../src/version.ts";
import { GUARDS } from "./version.guards.ts";

const PROTOCOL = {
	mode: "multi",
	engineVersion: "2026.10.1-3",
	launch_profile: {
		core: {
			extensions: [
				"redacted/.zigmini-gateway/omo/5.1.10-zgw/node_modules/omo-ai/plugin",
				"redacted/Developer/zigmini-gateway/host/omo-bridge/model-control.ts",
			],
		},
	},
};

function registry(responses: (Response | Error)[]) {
	const calls: string[] = [];
	const fetcher = (async (url: string | URL | Request) => {
		calls.push(String(url));
		const next = responses.shift();
		if (!next) throw new Error("unexpected fetch");
		if (next instanceof Error) throw next;
		return next;
	}) as unknown as typeof fetch;
	return { fetcher, calls };
}

describe("/version command", () => {
	test("matches only the bare command", () => {
		expect(isVersionCommand("/version")).toBe(true);
		expect(isVersionCommand("  /VERSION ")).toBe(true);
		expect(isVersionCommand("/version now")).toBe(false);
		expect(isVersionCommand("/versions")).toBe(false);
		expect(isVersionCommand("version")).toBe(false);
	});

	test("reads the running omo install and engine from get_protocol_info", () => {
		expect(omoRuntime(PROTOCOL)).toEqual({ install: "5.1.10-zgw", omo: "5.1.10", engine: "2026.10.1-3" });
		expect(omoRuntime({ serverVersion: "2026.9.27", launch_profile: { core: { extensions: ["/x/model-control.ts"] } } }))
			.toEqual({ install: null, omo: null, engine: "2026.9.27" });
		expect(omoRuntime(null)).toEqual({ install: null, omo: null, engine: null });
	});

	test("compares major.minor.patch, ignoring install suffixes", () => {
		expect(isNewer("5.1.13", "5.1.10-zgw")).toBe(true);
		expect(isNewer("5.1.10", "5.1.10-zgw")).toBe(false);
		expect(isNewer("5.2.0", "5.10.0")).toBe(false);
		expect(isNewer("garbage", "5.1.10")).toBe(false);
	});
});

describe("version report", () => {
	const facts: VersionFacts = {
		gateway: { version: "0.7.0-beta.5", build: "9db5e86ca184" },
		omo: { install: "5.1.10-zgw", omo: "5.1.10", engine: "2026.10.1-3" },
		omoStatus: "ready",
		pin: { omo: "5.1.10", senpi: "2026.10.1-3" },
		latest: { version: "5.1.13" },
	};

	test("shows all three versions and an update line when npm is newer", () => {
		expect(formatVersionReport(facts)).toBe([
			"Version information",
			"· Gateway: 0.7.0-beta.5 (Build commit 9db5e86ca184)",
			"· Engine: 5.1.10-zgw (senpi 2026.10.1-3) · Repository-pinned engine 5.1.10 / senpi 2026.10.1-3",
			"· Latest engine: 5.1.13 (npm omo-ai)",
			"Update available: 5.1.10-zgw → 5.1.13 (will not update automatically)",
		].join("\n"));
	});

	test("omits the update line when the running omo is current", () => {
		expect(formatVersionReport({ ...facts, latest: { version: "5.1.10" } })).not.toContain("Update available");
	});

	test("a registry failure or a disconnected omo keeps the other values", () => {
		const text = formatVersionReport({ ...facts, gateway: { version: "0.7.0-beta.5", build: null }, omo: null, omoStatus: "disconnected", latest: { error: "Timed out (3 seconds)" } });
		expect(text.split("\n")).toEqual([
			"Version information",
			"· Gateway: 0.7.0-beta.5 (Build commit unknown)",
			"· Engine: check failed (engine connection status disconnected) · Repository-pinned engine 5.1.10 / senpi 2026.10.1-3",
			"· Latest engine: check failed (Timed out (3 seconds))",
		]);
	});

	test("reads package.json and compat.json and uses the handshake only while omo is ready", async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-version-"));
		try {
			writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "9.9.9" }));
			writeFileSync(join(dir, "compat.json"), JSON.stringify({ omo: "5.1.10", senpi: "2026.10.1-3" }));
			let status = "ready";
			const { fetcher } = registry([Response.json({ version: "5.1.10" }), Response.json({ version: "5.1.10" })]);
			const report = createVersionReport({
				omoStatus: () => status,
				protocolInfo: () => PROTOCOL,
				latest: new LatestOmoLookup({ fetch: fetcher, ttlMs: 0 }),
				build: "abc123",
				packageUrl: pathToFileURL(join(dir, "package.json")),
				compatUrl: pathToFileURL(join(dir, "compat.json")),
			});
			expect(await report()).toContain("· Engine: 5.1.10-zgw (senpi 2026.10.1-3) · Repository-pinned engine 5.1.10");
			status = "connecting";
			const text = await report();
			expect(text).toContain("· Gateway: 9.9.9 (Build commit abc123)");
			expect(text).toContain("· Engine: check failed (engine connection status connecting)");
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	test("loads the repository pin from src/engine/compat.json by default", async () => {
		const report = createVersionReport({
			omoStatus: () => "disconnected",
			protocolInfo: () => null,
			latest: { get: async () => ({ version: compat.omo }) } as LatestOmoLookup,
		});
		const own = manifestOf(compat.omo)?.version;
		expect(await report()).toContain(`Repository-pinned engine ${own === undefined ? "" : `${own} / OMO `}${compat.omo} / senpi ${compat.senpi}`);
	});

	test("reports an unavailable pin without throwing", async () => {
		const report = createVersionReport({
			omoStatus: () => "disconnected",
			protocolInfo: () => null,
			latest: { get: async () => ({ error: "offline" }) } as LatestOmoLookup,
			compatUrl: new URL("file:///missing-engine-compat.json"),
		});
		expect(await report()).toContain("Failed to read repository-pinned version");
	});
});

describe("latest omo lookup", () => {
	test("caches a success for the TTL and asks again after it", async () => {
		let now = 0;
		const { fetcher, calls } = registry([Response.json({ version: "5.1.13" }), Response.json({ version: "5.1.14" })]);
		const lookup = new LatestOmoLookup({ fetch: fetcher, now: () => now, ttlMs: 600_000 });
		expect(await lookup.get()).toEqual({ version: "5.1.13" });
		now = 599_999;
		expect(await lookup.get()).toEqual({ version: "5.1.13" });
		expect(calls).toEqual(["https://registry.npmjs.org/omo-ai/latest"]);
		now = 600_000;
		expect(await lookup.get()).toEqual({ version: "5.1.14" });
		expect(calls).toHaveLength(2);
	});

	test("concurrent requests share one fetch", async () => {
		const { fetcher, calls } = registry([Response.json({ version: "5.1.13" })]);
		const lookup = new LatestOmoLookup({ fetch: fetcher });
		expect(await Promise.all([lookup.get(), lookup.get()])).toEqual([{ version: "5.1.13" }, { version: "5.1.13" }]);
		expect(calls).toHaveLength(1);
	});

	test("reports HTTP, body and network failures without caching them", async () => {
		const { fetcher, calls } = registry([
			new Response("nope", { status: 503 }),
			Response.json({ name: "omo-ai" }),
			new TypeError("fetch failed"),
			Response.json({ version: "5.1.13" }),
		]);
		const lookup = new LatestOmoLookup({ fetch: fetcher });
		expect(await lookup.get()).toEqual({ error: "npm registry HTTP 503" });
		expect(await lookup.get()).toEqual({ error: "Version missing from npm registry response" });
		expect(await lookup.get()).toEqual({ error: "Registry request failed" });
		expect(await lookup.get()).toEqual({ version: "5.1.13" });
		expect(calls).toHaveLength(4);
	});

	test("a registry that does not answer times out", async () => {
		const hanging = ((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
			init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
		})) as unknown as typeof fetch;
		const lookup = new LatestOmoLookup({ fetch: hanging, timeoutMs: 20 });
		expect(await lookup.get()).toEqual({ error: "Timed out (0.02 seconds)" });
	});
});

// Bug 111: an npm install shows the packaged build commit; the guards double as mutation guards (test/mutation/version.test.ts).
for (const guard of GUARDS.filter((g) => ["npm-install-reports-the-packaged-commit", "the env build commit wins over the packaged one", "a packaged value that is not a commit SHA is not shown",
	"an-engine-with-a-version-of-its-own-is-compared-by-the-omo-release-below-it"].includes(g.name))) {
	test(`guard (unmutated): ${guard.name}`, async () => {
		await guard.run({ version: versionModule, compat: JSON.parse(await Bun.file(new URL("../../src/engine/compat.json", import.meta.url)).text()) });
	});
}
