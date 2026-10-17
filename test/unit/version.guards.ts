import { ok } from "node:assert/strict";
import type * as VersionModule from "../../src/version.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

export interface Modules {
	readonly version: typeof VersionModule;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "default-compat-pin-is-reported", run: async ({ version }) => {
		const report = version.createVersionReport({
			omoStatus: () => "disconnected",
			protocolInfo: () => null,
			latest: { get: async () => ({ version: "5.1.30" }) } as never,
		});
		const text = await report();
		ok(text.includes("저장소 고정 omo 5.1.30 / senpi 2026.10.11"), text);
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
	{ name: "equal-latest-version-does-not-report-an-update", run: ({ version }) => {
		const report = version.formatVersionReport({
			gateway: { version: "0.7.0-beta.14", build: null },
			omo: null,
			omoStatus: "disconnected",
			pin: { omo: "5.1.30", senpi: "2026.10.11" },
			latest: { version: "5.1.30" },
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
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/version.ts", anchor: "export function createVersionReport" },
	{ file: "src/version.ts", anchor: "export function formatVersionReport" },
];
