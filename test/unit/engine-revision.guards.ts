import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type * as Build from "../../src/engine/build-id.ts";
import type * as Request from "../../src/update/request.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

export interface Modules {
	readonly build: typeof Build;
	readonly request: typeof Request;
}

const UPSTREAM = { omo: "5.1.188", senpi: "2026.12.23-4" };
const OWN = { version: "0.0.1-beta", revision: 2 };

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "absent revision keeps the published folder", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30"), "5.1.30-zgw");
		strictEqual(build.engineBuildId("5.1.30", null), "5.1.30-zgw");
	} },
	{ name: "revision one keeps the published folder", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30", { revision: 1 }), "5.1.30-zgw");
	} },
	{ name: "later revisions get separate folders", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30", { revision: 2 }), "5.1.30-zgw.2");
		strictEqual(build.engineBuildId("5.1.30", { revision: 12 }), "5.1.30-zgw.12");
	} },
	{ name: "revision boundary rejects invalid manifest values", run: ({ build }) => {
		for (const value of [null, "2", 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
			throws(() => build.engineRevision(value), /engine_revision_invalid/);
			throws(() => build.engineBuild({ ...OWN, revision: value }), /engine_revision_invalid/);
		}
		strictEqual(build.engineRevision(), 1);
		strictEqual(build.engineRevision(1), 1);
	} },
	{ name: "an engine with a version of its own is named by it alone, whatever OMO and revision it has", run: ({ build }) => {
		for (const omo of ["5.1.188", "5.2.0"]) for (const revision of [undefined, 1, 2]) strictEqual(build.engineBuildId(omo, { version: "0.0.1-beta", revision }), "0.0.1-beta");
		strictEqual(build.engineFile("0.0.1-beta"), "zigmini-engine-0.0.1-beta.tar.gz");
		strictEqual(build.engineFile(build.engineBuildId("5.1.188", { revision: 1 })), "zigmini-engine-5.1.188-zgw.tar.gz");
		strictEqual(build.engineRelease(UPSTREAM, OWN), "0.0.1-beta");
		strictEqual(build.engineRelease(UPSTREAM, { revision: 1 }), "5.1.188-zgw.1");
	} },
	{ name: "a version is three numbers, with at most a beta that has no number", run: ({ build }) => {
		for (const version of ["0.0.1-beta", "0.1.0-beta", "10.20.30-beta", "1.0.0"]) deepStrictEqual(build.engineBuild({ version, revision: 2 }), { version, revision: 2 });
		for (const version of ["0.0.1-beta.1", "0.0.1-beta1", "0.0.1-rc", "0.0", "0.0.0.0", "01.0.0", "0.0.01-beta", "v0.0.1", "", "../0.0.1", "0.0.1-beta\n", "5.1.188-zgw", "5.1.188-zgw.2", null, 1]) {
			throws(() => build.engineBuild({ version, revision: 2 }), /^Error: engine_own_version_invalid$/, String(version));
		}
		deepStrictEqual(build.engineBuild({ revision: 3 }), { revision: 3 });
	} },
	{ name: "the packages inside keep the upstream number in front and carry ours behind it", run: ({ build }) => {
		deepStrictEqual(build.engineVersions(UPSTREAM, OWN), { omo: "5.1.188-zigmini.0.0.1-beta", senpi: "2026.12.23-4.zigmini.0.0.1-beta" });
		deepStrictEqual(build.engineVersions(UPSTREAM, { revision: 1 }), { omo: "5.1.188-zgw.1", senpi: "2026.12.23-4.zgw.1" });
		deepStrictEqual(build.engineVersions({ omo: "5.2.0-beta.1", senpi: "2026.12.24" }, { version: "0.1.0-beta" }),
			{ omo: "5.2.0-beta.1.zigmini.0.1.0-beta", senpi: "2026.12.24-1.zigmini.0.1.0-beta" });
		throws(() => build.engineVersions(UPSTREAM, { revision: 0 }), /engine_revision_invalid/);
		for (const kind of [OWN, { revision: 3 }]) {
			const { omo, senpi } = build.engineVersions(UPSTREAM, kind);
			// Both sort between the neighbouring upstream releases; an x.y.z-name sorts before x.y.z itself.
			for (const [older, newer] of [["5.1.187", omo], [omo, "5.1.189"], ["2026.12.23-4", senpi], [senpi, "2026.12.23-5"], [senpi, "2026.12.24-2"]] as const) {
				strictEqual(Bun.semver.order(older, newer), -1, `${older} < ${newer}`);
			}
			const line = /^omo\s+(\S+)\s+\(engine:\s*senpi\s+([^\s)]+)\)\s*$/.exec(`omo ${omo} (engine: senpi ${senpi})`); // src/engine/install.ts
			deepStrictEqual([line?.[1], line?.[2]], [omo, senpi]);
			// senpi engine-build-identity.ts CALVER orders hosts in a handover; omo engine-minimum.ts reads the same four numbers.
			deepStrictEqual(/^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?/.exec(senpi)?.slice(1), ["2026", "12", "23", "4"]);
		}
	} },
	{ name: "the OMO release below an engine is in its engine.json, and in the folder name of an engine without one", run: ({ build }) => {
		const omo = mkdtempSync(join(tmpdir(), "zgw-engine-omo-"));
		const engine = (name: string, info?: unknown): string => {
			mkdirSync(join(omo, name));
			if (info !== undefined) writeFileSync(join(omo, name, "engine.json"), JSON.stringify(info));
			return join(omo, name);
		};
		try {
			strictEqual(build.engineOmo(engine("0.0.1-beta", { upstream: UPSTREAM })), "5.1.188");
			strictEqual(build.engineOmo(engine("5.1.188-zgw", { upstream: UPSTREAM })), "5.1.188");
			strictEqual(build.engineOmo(engine("0.0.2-beta", { upstream: {} })), null);
			strictEqual(build.engineOmo(engine("0.0.3-beta", {})), null);
			// Without engine.json nothing says which OMO is below our version, and the version itself is no OMO release.
			strictEqual(build.engineOmo(engine("0.0.4-beta")), null);
			for (const [name, version] of [["5.1.79-zgw.24", "5.1.79"], ["5.1.79-zgw", "5.1.79"], ["5.1.79", "5.1.79"], ["5.1.79-zgw.0", null], ["5.1.79-zgw-x", null], ["x5.1.79", null]] as const) {
				strictEqual(build.engineOmo(join(omo, name)), version, name);
			}
		} finally {
			rmSync(omo, { recursive: true });
		}
	} },
	{ name: "engine change compares version and normalized revision", run: ({ request }) => {
		const input: Request.PrecheckInput = {
			kind: "npm", origin: "cli", current: { version: "1.0.0", engineOmo: "5.1.30" },
			target: { version: "1.0.1", source: "fixture", notice: { version: 1, text: "fixture" }, engine: { omo: "5.1.30", threadSchema: 7 } },
			consent: { noticeVersion: 1, noticeSha256: "", acceptedAt: "", zigminiVersion: "1.0.0" },
			pending: null, busy: false, force: false, confirmSchema: true, running: false, store: { state: "missing" }, globalEngine: null,
		};
		for (const [currentOmo, currentRevision, targetOmo, targetRevision, changed] of [
			["5.1.30", undefined, "5.1.30", undefined, false],
			["5.1.30", undefined, "5.1.30", 1, false],
			["5.1.30", undefined, "5.1.30", 2, true],
			["5.1.30", 2, "5.1.30", 2, false],
			["5.1.30", 2, "5.1.30", undefined, true],
			["5.1.19", 2, "5.1.30", 2, true],
			[null, undefined, "5.1.30", 1, true],
		] as const) {
			deepStrictEqual(request.precheck({ ...input,
				current: { ...input.current, engineOmo: currentOmo, engineRevision: currentRevision },
				target: { ...input.target, engine: { omo: targetOmo, revision: targetRevision, threadSchema: 7 } },
			}), { ok: true, noticeChanged: false, engineChanged: changed });
		}
		// Our own versions: another name is another engine, also a lower one, and the revision beside a version says nothing.
		const own = (engineVersion: string, engineRevision: number) => ({ engineOmo: "5.1.188", engineVersion, engineRevision });
		for (const [current, target, changed] of [
			[{ engineOmo: "5.1.188", engineRevision: 1 }, OWN, true],
			[{ engineOmo: "5.1.79", engineRevision: 24 }, OWN, true],
			[own("0.0.1-beta", 2), OWN, false],
			[own("0.0.1-beta", 7), OWN, false],
			[own("0.0.2-beta", 2), OWN, true],
			[own("0.0.1-beta", 2), { revision: 1 }, true],
		] as const) {
			deepStrictEqual(request.precheck({ ...input, current: { version: "1.0.0", ...current },
				target: { ...input.target, engine: { omo: "5.1.188", ...target, threadSchema: 22 } } }), { ok: true, noticeChanged: false, engineChanged: changed });
		}
		deepStrictEqual(request.precheck({ ...input, target: { ...input.target, engine: null } }), { ok: true, noticeChanged: false, engineChanged: false });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/build-id.ts", anchor: "export function engineRevision(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineBuild(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineBuildId(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineVersions(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineRelease(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineOmo(" },
	{ file: "src/update/request.ts", anchor: "const engineChanged =", lines: 2 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	build: await import(join(src, "engine/build-id.ts")), request: await import(join(src, "update/request.ts")),
});
