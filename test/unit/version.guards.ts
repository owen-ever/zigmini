import { deepStrictEqual, ok } from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type * as VersionModule from "../../src/version.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly version: typeof VersionModule;
	readonly compat: { omo: string; senpi: string };
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "default-compat-pin-is-reported", run: async ({ version, compat }) => {
		const report = version.createVersionReport({
			omoStatus: () => "disconnected",
			protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
		});
		const text = await report();
		ok(text.includes(`${compat.omo} / senpi ${compat.senpi}`), text);
	} },
	{ name: "only-ready-omo-uses-protocol-info", run: async ({ version }) => {
		let calls = 0;
		const report = version.createVersionReport({
			omoStatus: () => "disconnected",
			protocolInfo: () => { calls++; return null; },
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
		});
		await report();
		ok(calls === 0, "a disconnected OMO must not query protocol info");
	} },
	{ name: "missing-pin-is-reported", run: async ({ version }) => {
		const report = version.formatVersionReport({
			gateway: { version: "0.7.0-beta.14", build: null },
			omo: null,
			omoStatus: "disconnected",
			pin: null,
			latest: { error: "offline" },
		});
		ok(report.includes("Failed to read repository-pinned version"), report);
	} },
	{ name: "equal-latest-version-does-not-report-an-update", run: ({ version, compat }) => {
		const report = version.formatVersionReport({
			gateway: { version: "0.7.0-beta.14", build: null },
			omo: null,
			omoStatus: "disconnected",
			pin: compat,
			latest: { version: compat.omo },
		});
		ok(!report.includes("Update available"), report);
	} },
	{ name: "generated-report-keeps-build-and-update-details", run: async ({ version }) => {
		const report = version.createVersionReport({
			omoStatus: () => "ready",
			protocolInfo: () => ({
				engineVersion: "2026.10.11",
				launch_profile: { core: { extensions: ["/opt/omo/5.1.30-zgw/node_modules/omo-ai/plugin"] } },
			}),
			latest: { get: async () => ({ version: "5.1.31" }) } as never,
			build: "guard-commit",
		});
		const text = await report();
		ok(text.includes("Build commit guard-commit"), text);
		ok(text.includes("Update available: 5.1.30-zgw → 5.1.31"), text);
	} },
	{ name: "an-engine-with-a-version-of-its-own-is-compared-by-the-omo-release-below-it", run: ({ version }) => {
		const omo = mkdtempSync(join(tmpdir(), "zgw-version-engine-"));
		try {
			const running = (folder: string) => version.omoRuntime({ engineVersion: "2026.12.23-4.zigmini.0.0.1-beta",
				launch_profile: { core: { extensions: [`${join(omo, folder)}/node_modules/omo-ai/plugin`] } } });
			const report = (folder: string, latest: string) => version.formatVersionReport({ gateway: { version: "3.3.0-beta", build: null }, omo: running(folder), omoStatus: "ready",
				pin: { version: "0.0.1-beta", omo: "5.1.188", senpi: "2026.12.23-4" }, latest: { version: latest } }).split("\n").slice(2);
			mkdirSync(join(omo, "0.0.1-beta"));
			writeFileSync(join(omo, "0.0.1-beta/engine.json"), JSON.stringify({ upstream: { omo: "5.1.188" } }));
			const engine = "· Engine: 0.0.1-beta, based on OMO 5.1.188 (senpi 2026.12.23-4.zigmini.0.0.1-beta) · Repository-pinned engine 0.0.1-beta / OMO 5.1.188 / senpi 2026.12.23-4";
			deepStrictEqual(report("0.0.1-beta", "5.1.188"), [engine, "· Latest engine: 5.1.188 (npm omo-ai)"]);
			deepStrictEqual(report("0.0.1-beta", "5.1.189").slice(1), ["· Latest engine: 5.1.189 (npm omo-ai)", "Update available: 5.1.188 → 5.1.189 (will not update automatically)"]);
			// An engine that does not tell its OMO release gives no notice, and neither does the pin in its place.
			deepStrictEqual(report("0.0.2-beta", "5.1.189").slice(1), ["· Latest engine: 5.1.189 (npm omo-ai)"]);
		} finally {
			rmSync(omo, { recursive: true });
		}
	} },
	{ name: "npm-install-reports-the-packaged-commit", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			buildUrl: buildFile({ commit: "0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("Build commit 0123456789abcdef0123456789abcdef01234567"), text);
	} },
	{ name: "the env build commit wins over the packaged one", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			build: "envcommit", buildUrl: buildFile({ commit: "0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("Build commit envcommit") && !text.includes("0123456789abcdef0123456789abcdef01234567"), text);
	} },
	{ name: "a packaged value that is not a commit SHA is not shown", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			buildUrl: buildFile({ commit: "/Users/someone/0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("Build commit unknown"), text);
	} },
];

/** A throwaway assets/build.json (bug 111). */
function buildFile(value: unknown): URL {
	const dir = mkdtempSync(join(tmpdir(), "zgw-build-info-"));
	const file = join(dir, "build.json");
	writeFileSync(file, JSON.stringify(value));
	return pathToFileURL(file);
}

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/version.ts", anchor: "export function createVersionReport" },
	{ file: "src/version.ts", anchor: "export function formatVersionReport" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	version: await import(join(src, "version.ts")),
	compat: JSON.parse(readFileSync(join(src, "engine/compat.json"), "utf8")) as Modules["compat"],
});
