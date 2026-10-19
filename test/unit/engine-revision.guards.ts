import { deepStrictEqual, strictEqual, throws } from "node:assert/strict";
import type * as Build from "../../src/engine/build-id.ts";
import type * as Request from "../../src/update/request.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

export interface Modules {
	readonly build: typeof Build;
	readonly request: typeof Request;
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "absent revision keeps the published folder", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30"), "5.1.30-zgw");
	} },
	{ name: "revision one keeps the published folder", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30", 1), "5.1.30-zgw");
	} },
	{ name: "later revisions get separate folders", run: ({ build }) => {
		strictEqual(build.engineBuildId("5.1.30", 2), "5.1.30-zgw.2");
		strictEqual(build.engineBuildId("5.1.30", 12), "5.1.30-zgw.12");
	} },
	{ name: "revision boundary rejects invalid manifest values", run: ({ build }) => {
		for (const value of [null, "2", 0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
			throws(() => build.engineRevision(value), /engine_revision_invalid/);
		}
		strictEqual(build.engineRevision(), 1);
		strictEqual(build.engineRevision(1), 1);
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
		deepStrictEqual(request.precheck({ ...input, target: { ...input.target, engine: null } }), { ok: true, noticeChanged: false, engineChanged: false });
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/build-id.ts", anchor: "export function engineRevision(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineBuildId(" },
	{ file: "src/update/request.ts", anchor: "const engineChanged =", lines: 2 },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, _root: string): Promise<Modules> => ({
	build: await import(join(src, "engine/build-id.ts")), request: await import(join(src, "update/request.ts")),
});
