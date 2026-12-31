import { deepStrictEqual, match, strictEqual, throws } from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type * as Build from "../../src/engine/build-id.ts";
import type * as Request from "../../src/update/request.ts";
import type * as Numbers from "../fixtures/engine-number.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { join } from "node:path";

export interface Modules {
	readonly build: typeof Build;
	readonly numbers: typeof Numbers;
	readonly request: typeof Request;
}

const UPSTREAM = { omo: "5.1.188", senpi: "2026.12.23-4" };
const OWN = { version: "0.0.1-beta", revision: 2 };

const MANIFEST = "omo-5.1.188-gateway-port.manifest.json";
const engine = (version: string | undefined, revision: number | undefined, sha256?: string, omo = "5.1.188"): Numbers.EngineManifest =>
	({ upstream: { omo }, ...(version && { version }), ...(revision && { revision }), ...(sha256 && { artifact: { sha256 } }) });
// Bug 839: what the manifest said in dev at c25676d6e and at 837fc98ac, two engines with one number.
const FIRST = engine("0.0.1-beta", 2, "47db5ff7053ac15aae222e70905f984b95508cdad56f098c83e7dec723f71620");
const SECOND = engine("0.0.1-beta", 2, "ff94bf8b18d9fae7b7aca608d0f2afb49db4ef0aa34f3979c3581e641fc69a1c");
const REUSED = /has a number of another engine that is already in dev .* Raise the version and the revision, and build it again/;

/** A repository with one manifest, and a way to change that manifest and to commit. */
function inEngineRepo(run: (repo: { readonly root: string; readonly git: (...args: string[]) => void; readonly write: (manifest: Numbers.EngineManifest, name?: string) => void; readonly commit: () => void }) => void): void {
	const root = mkdtempSync(join(tmpdir(), "zgw-engine-number-")), patches = join(root, "host/omo-check/patches");
	const git = (...args: string[]): void => {
		const out = Bun.spawnSync(["git", "-C", root, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
			{ env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } });
		if (out.exitCode !== 0) throw new Error(out.stderr.toString());
	};
	const write = (manifest: Numbers.EngineManifest, name = MANIFEST): void => writeFileSync(join(patches, name), JSON.stringify(manifest));
	try {
		mkdirSync(patches, { recursive: true });
		writeFileSync(join(patches, "engine.patch"), "no manifest\n");
		run({ root, git, write, commit: () => { git("add", "."); git("commit", "-q", "-m", "c"); } });
	} finally {
		rmSync(root, { recursive: true });
	}
}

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
			pending: null, licenses: [], busy: false, force: false, confirmSchema: true, running: false, store: { state: "missing" }, globalEngine: null,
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
	{ name: "bug 839: an engine that is in dev keeps its number for its content alone", run: ({ numbers }) => {
		const reused = (before: Numbers.EngineManifest, now: Numbers.EngineManifest) => numbers.reusedNumbers({ [MANIFEST]: before }, { "now.json": now });
		const found = reused(FIRST, SECOND);
		strictEqual(found.length, 1);
		match(found[0]!, REUSED);
		for (const part of ["now.json: the engine (version 0.0.1-beta, revision 2, sha256 ff94bf8b", "(version 0.0.1-beta, revision 2, sha256 47db5ff7"]) strictEqual(found[0]!.includes(part), true, part);
		for (const [now, count] of [
			[FIRST, 0],
			[engine("0.0.2-beta", 3, "b"), 0],
			// Only one of the two numbers raised.
			[engine("0.0.1-beta", 3, "b"), 1],
			[engine("0.0.2-beta", 2, "b"), 1],
			[engine("0.0.2-beta", 2, FIRST.artifact!.sha256), 1],
			// The same file under a raised revision is no other content.
			[engine("0.0.1-beta", 3, FIRST.artifact!.sha256), 0],
			// Another OMO version counts its revisions anew, but the version names the folder of every engine.
			[engine("0.0.2-beta", 2, "b", "5.2.0"), 0],
			[engine("0.0.1-beta", 7, "b", "5.2.0"), 1],
			[engine(undefined, 2, FIRST.artifact!.sha256), 1],
			[engine(undefined, 3, "b"), 0],
		] as const) strictEqual(reused(FIRST, now).length, count, JSON.stringify(now));
		// Engines without a version: a missing revision is the first one, and a missing version is no name two engines share.
		const old = engine(undefined, undefined, "a");
		for (const [now, count] of [[old, 0], [engine(undefined, 1, "b"), 1], [engine("0.0.1-beta", 1, "b"), 1], [engine(undefined, 2, "b"), 0]] as const) {
			strictEqual(reused(old, now).length, count, JSON.stringify(now));
		}
		deepStrictEqual(reused(engine(undefined, 24), engine(undefined, 24)), []);
		// Every manifest counts, not only the one of the same name.
		strictEqual(numbers.reusedNumbers({ a: old, b: FIRST }, { a: old, b: engine("0.0.2-beta", 3, "b"), c: SECOND }).length, 1);
	} },
	{ name: "bug 839: the engine in dev is the one where the branch left it, or HEAD without origin/dev", run: ({ numbers }) => inEngineRepo(({ root, git, write, commit }) => {
		const found = () => numbers.reusedNumbers(numbers.devManifests(root), numbers.treeManifests(root)).length;
		git("init", "-q", "-b", "work");
		write(FIRST);
		commit();
		deepStrictEqual(numbers.devManifests(root), { [MANIFEST]: FIRST });
		write(SECOND);
		strictEqual(found(), 1);
		commit();
		strictEqual(found(), 0);
		// With origin/dev the commits of the branch count, too, and a new number may be built again until dev has it.
		git("update-ref", "refs/remotes/origin/dev", "HEAD~1");
		strictEqual(found(), 1);
		write(engine("0.0.2-beta", 3, "b"));
		commit();
		write(engine("0.0.2-beta", 3, "c"));
		strictEqual(found(), 0);
		// dev went on without the branch: what it has now is compared once the branch takes it in.
		commit();
		git("checkout", "-q", "-b", "other", "origin/dev");
		write(engine("0.0.2-beta", 3, "d"));
		commit();
		git("update-ref", "refs/remotes/origin/dev", "HEAD");
		git("checkout", "-q", "work");
		deepStrictEqual(numbers.devManifests(root), { [MANIFEST]: FIRST });
		git("merge", "-q", "-s", "ours", "-m", "m", "origin/dev");
		strictEqual(found(), 1);
		// A new manifest with an old number.
		write(engine("0.0.3-beta", 4, "e"));
		strictEqual(found(), 0);
		write(engine("0.0.2-beta", 1, "f", "5.2.0"), "omo-5.2.0-gateway-port.manifest.json");
		strictEqual(found(), 1);
	}) },
	{ name: "bug 839: git that gives no answer is an error, not an engine without a number", run: ({ numbers }) => inEngineRepo(({ root, git, write, commit }) => {
		throws(() => numbers.devManifests(root), /^Error: engine_number_git_failed:rev-parse:128:/);
		git("init", "-q", "-b", "work");
		throws(() => numbers.devManifests(root), /^Error: engine_number_git_failed:ls-tree:128:/);
		write(FIRST);
		commit();
		git("update-ref", "refs/remotes/origin/dev", "HEAD");
		git("checkout", "-q", "--orphan", "alone");
		// Other content: the same commit made in the same second would be the commit of origin/dev itself.
		write(SECOND);
		commit();
		throws(() => numbers.devManifests(root), /^Error: engine_number_git_failed:merge-base:1:/);
	}) },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "src/engine/build-id.ts", anchor: "export function engineRevision(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineBuild(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineBuildId(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineVersions(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineRelease(" },
	{ file: "src/engine/build-id.ts", anchor: "export function engineOmo(" },
	{ file: "src/update/request.ts", anchor: "const engineChanged =", lines: 2 },
	{ file: "test/fixtures/engine-number.ts", anchor: "export function reusedNumbers(" },
	{ file: "test/fixtures/engine-number.ts", anchor: "function git(" },
	{ file: "test/fixtures/engine-number.ts", anchor: "export function devManifests(" },
];

/** Imports the modules the guards test from a mutant tree's src/ (runMutant runs it in the child process). */
export const load = async (src: string, root: string): Promise<Modules> => ({
	build: await import(join(src, "engine/build-id.ts")), request: await import(join(src, "update/request.ts")),
	numbers: await import(join(root, "test/fixtures/engine-number.ts")),
});
