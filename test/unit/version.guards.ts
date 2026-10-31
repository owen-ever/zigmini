import { ok } from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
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
		ok(report.includes("저장소 고정 버전 읽기 실패"), report);
	} },
	{ name: "equal-latest-version-does-not-report-an-update", run: ({ version, compat }) => {
		const report = version.formatVersionReport({
			gateway: { version: "0.7.0-beta.14", build: null },
			omo: null,
			omoStatus: "disconnected",
			pin: compat,
			latest: { version: compat.omo },
		});
		ok(!report.includes("업데이트 가능"), report);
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
		ok(text.includes("빌드 커밋 guard-commit"), text);
		ok(text.includes("업데이트 가능: 5.1.30-zgw → 5.1.31"), text);
	} },
	{ name: "npm-install-reports-the-packaged-commit", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			buildUrl: buildFile({ commit: "0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("빌드 커밋 0123456789abcdef0123456789abcdef01234567"), text);
	} },
	{ name: "the env build commit wins over the packaged one", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			build: "envcommit", buildUrl: buildFile({ commit: "0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("빌드 커밋 envcommit") && !text.includes("0123456789abcdef0123456789abcdef01234567"), text);
	} },
	{ name: "a packaged value that is not a commit SHA is not shown", run: async ({ version }) => {
		const text = await version.createVersionReport({
			omoStatus: () => "disconnected", protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
			buildUrl: buildFile({ commit: "/Users/someone/0123456789abcdef0123456789abcdef01234567" }),
		})();
		ok(text.includes("빌드 커밋 알 수 없음"), text);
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
