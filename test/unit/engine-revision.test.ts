import { expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as build from "../../src/engine/build-id.ts";
import * as request from "../../src/update/request.ts";
import { buildPatched, manifestOf } from "../../src/engine/install.ts";
import { parseTarget, resolveTarget } from "../../src/update/target.ts";
import { installFixture } from "../fixtures/engine-install.ts";
import * as numbers from "../fixtures/engine-number.ts";
import { PUBLISHED_ENGINES, publishedEngineChanged, releaseOf } from "../fixtures/published-update.ts";
import { GUARDS } from "./engine-revision.guards.ts";

for (const guard of GUARDS) test(`engine revision mutation watch: ${guard.name}`, () => guard.run({ build, numbers, request }));

const ROOT = join(import.meta.dir, "../..");

test("revision two builds beside revision one and verifies its own cached hashes", () => {
	const f = installFixture();
	try {
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw");
		writeFileSync(f.manifestPath, JSON.stringify({ ...f.manifest, revision: 2 }));
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw.2");
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw.2");
		expect(readFileSync(join(f.candidate, f.file), "utf8")).toBe("new\n");
		expect(existsSync(join(f.omo, "1.0.0-zgw.2", f.file))).toBe(true);
		writeFileSync(f.manifestPath, JSON.stringify({ ...f.manifest, revision: 0 }));
		expect(() => manifestOf("1.0.0", f.patches)).toThrow("engine_revision_invalid");
	} finally { f.clean(); }
});

/**
 * Every engine a revision was given to, by OMO version. Gateways up to 3.2.0-beta know a new engine only by a revision they have not seen
 * (src/engine/build-id.ts EngineBuild), so a new engine takes the next free number here before it reaches dev. 0.0.1-beta and 0.0.2-beta
 * were never published, but installations of trial packages have them. Revision 8 was a first file of 0.0.7-beta that was never published either.
 */
const REVISIONS: Readonly<Record<string, Readonly<Record<number, string>>>> = { "5.1.188": { 1: "5.1.188-zgw", 2: "0.0.1-beta", 3: "0.0.2-beta", 4: "0.0.3-beta", 5: "0.0.4-beta", 6: "0.0.5-beta", 7: "0.0.6-beta", 8: "0.0.7-beta", 9: "0.0.7-beta", 10: "0.0.8-beta" } };

/** Why gateways up to 3.2.0-beta would leave out the engine of a manifest that names a version, or null. */
function revisionProblem({ upstream, version, revision }: { upstream: { omo: string }; version?: string; revision?: number }): string | null {
	if (version === undefined) return null;
	if (revision === undefined) return "revision missing";
	const owner = REVISIONS[upstream.omo]?.[revision];
	return owner === version ? null : `revision ${revision} belongs to ${owner ?? "no engine in REVISIONS"}`;
}

test("a manifest with a version carries a revision that no other engine of its OMO version has", () => {
	const upstream = { omo: "5.1.188" };
	expect(revisionProblem({ upstream, version: "0.0.1-beta", revision: 2 })).toBeNull();
	expect(revisionProblem({ upstream, version: "0.0.1-beta" })).toBe("revision missing");
	expect(revisionProblem({ upstream, version: "0.0.1-beta", revision: 1 })).toBe("revision 1 belongs to 5.1.188-zgw");
	expect(revisionProblem({ upstream, version: "0.0.2-beta", revision: 2 })).toBe("revision 2 belongs to 0.0.1-beta");
	expect(revisionProblem({ upstream, version: "0.0.3-beta", revision: 99 })).toBe("revision 99 belongs to no engine in REVISIONS");
	const manifests = Object.entries(numbers.treeManifests(ROOT));
	expect(manifests.map(([name]) => name)).toContain("omo-5.1.188-gateway-port.manifest.json");
	for (const [name, manifest] of manifests) expect(revisionProblem(manifest), name).toBeNull();
});

test("bug 839: no engine of this tree has the number of an engine in dev with other content", () => {
	expect(numbers.reusedNumbers(numbers.devManifests(ROOT), numbers.treeManifests(ROOT))).toEqual([]);
});

test("the published gateways and the trial installations see the pinned 0.0.8-beta as another engine", () => {
	const pinned = { version: "0.0.8-beta", revision: 10 };
	const versioned = { "3.3.0-beta": { engineOmo: "5.1.188", engineVersion: "0.0.3-beta", engineRevision: 4 }, "3.3.2-beta": { engineOmo: "5.1.188", engineVersion: "0.0.4-beta", engineRevision: 5 }, "4.0.0-beta": { engineOmo: "5.1.188", engineVersion: "0.0.5-beta", engineRevision: 6 }, "4.2.0-beta": { engineOmo: "5.1.188", engineVersion: "0.0.6-beta", engineRevision: 7 }, "4.2.1-beta": { engineOmo: "5.1.188", engineVersion: "0.0.7-beta", engineRevision: 9 }, "trial 0.0.1-beta": { engineOmo: "5.1.188", engineVersion: "0.0.1-beta", engineRevision: 2 }, "trial 0.0.2-beta": { engineOmo: "5.1.188", engineVersion: "0.0.2-beta", engineRevision: 3 } };
	expect(numbers.treeManifests(ROOT)["omo-5.1.188-gateway-port.manifest.json"]).toMatchObject(pinned);
	const release = releaseOf(pinned);
	const target = parseTarget(release.pkg, release.compat, "fixture", release.manifest);
	expect(target.engine).toEqual({ omo: "5.1.188", ...pinned, threadSchema: 22 });
	for (const [version, engine] of Object.entries(PUBLISHED_ENGINES)) expect(publishedEngineChanged(release.compat, release.manifest, engine), version).toBe(true);
	for (const [version, engine] of Object.entries({ ...PUBLISHED_ENGINES, ...versioned })) {
		expect(request.precheck({ kind: "npm", origin: "cli", current: { version, ...engine }, target,
			consent: { noticeVersion: 1, noticeSha256: "", acceptedAt: "", zigminiVersion: version }, pending: null, licenses: [], busy: false, force: false, confirmSchema: true,
			running: false, store: { state: "missing" }, globalEngine: null }), version).toEqual({ ok: true, noticeChanged: false, engineChanged: true });
	}
	// What the revision beside the version is for: without a new one 3.2.0-beta keeps its engine, and anything but a number stops the update.
	for (const revision of [undefined, 1]) {
		expect(publishedEngineChanged(release.compat, releaseOf({ ...pinned, revision }).manifest, PUBLISHED_ENGINES["3.2.0-beta"])).toBe(false);
	}
	expect(() => publishedEngineChanged(release.compat, releaseOf({ revision: "0.0.2-beta" }).manifest, PUBLISHED_ENGINES["3.2.0-beta"])).toThrow("engine_revision_invalid");
});

test("target reads revision from its own packaged manifest, including old packages", async () => {
	const pkg = JSON.stringify({ name: "zigmini", version: "1.0.1", zigmini: { permissionNotice: { version: 1, text: "fixture" } } });
	const compat = '{"omo":"5.1.30","threadSchema":7}';
	for (const [manifest, revision] of [[null, undefined], ["{}", 1], ['{"revision":1}', 1], ['{"revision":2}', 2]] as const) {
		const paths: string[] = [];
		const target = await resolveTarget("1.0.1", { env: { ZIGMINI_UPDATE_SOURCE: "/fixture.tgz" }, fetch,
			dir: "/unused", readEntry: (_file, path) => {
				paths.push(path);
				if (path === "package/package.json") return pkg;
				if (path === "package/src/engine/compat.json") return compat;
				if (path === "package/host/omo-check/patches/omo-5.1.30-gateway-port.manifest.json") return manifest;
				if (path === "package/src/engine/omo-ai-LICENSE.md") return null;
				throw new Error(`unexpected_tar_entry:${path}`);
			},
		});
		expect(target.engine?.revision).toBe(revision);
		expect(paths).toContain("package/host/omo-check/patches/omo-5.1.30-gateway-port.manifest.json");
	}
	expect(() => parseTarget(pkg, compat, "fixture", '{"revision":0}')).toThrow("engine revision");
	expect(() => parseTarget(pkg, compat, "fixture", '{"version":"0.0.1-beta.1","revision":2}')).toThrow("engine revision");
});
