import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as EnginePack from "../../scripts/engine-pack.ts";
import type * as Shape from "../../scripts/package-shape.ts";
import { ARTIFACT_LICENSES, MODIFIED_NOTICE, readPack, sha256 } from "../../src/engine/artifact.ts";
import { type EngineArtifact, engineArtifact } from "../fixtures/engine-artifact-install.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// The way of the engine file to npm and GitHub (scripts/engine-pack.ts). npm pack runs for real and offline; the addresses are a local server.

export type Modules = typeof EnginePack & Pick<typeof Shape, "enginePin">;
const NPM = "npm:zigmini-engine@1.0.0-zgw.1", FILE = "zigmini-engine-1.0.0-zgw.tar.gz", SPARE = `https://example.com/${FILE}`;

/** A repository that pins the engine file with the given addresses; "patched" pins an engine that is patched after its download. */
async function repo(artifact: EngineArtifact, urls: readonly string[] | "patched", body: (root: string, file: string) => Promise<void> | void): Promise<void> {
	const root = mkdtempSync(join(tmpdir(), "zgw-engine-pack-guard-"));
	try {
		mkdirSync(join(root, "src/engine"), { recursive: true });
		mkdirSync(join(root, "host/omo-check/patches"), { recursive: true });
		writeFileSync(join(root, "src/engine/compat.json"), JSON.stringify({ omo: "1.0.0" }));
		writeFileSync(join(root, "host/omo-check/patches/omo-1.0.0-gateway-port.manifest.json"), JSON.stringify({ version: artifact.info.version, revision: artifact.info.revision ?? 2, upstream: artifact.info.upstream,
			...(urls === "patched" ? {} : { artifact: artifact.source(...urls) }) }));
		const file = join(root, "engine-from-the-build.tar.gz");
		writeFileSync(file, artifact.bytes);
		await body(root, file);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "the-pin-names-the-package-version-and-the-engine-file", run: async (m) => {
		const artifact = engineArtifact();
		await repo(artifact, [NPM, SPARE], (root) => {
			deepStrictEqual(m.enginePin(root), { version: "1.0.0-zgw.1", file: FILE, source: artifact.source(NPM, SPARE) });
		});
		await repo(artifact, "patched", async (root, file) => {
			strictEqual(m.enginePin(root), null);
			deepStrictEqual(await m.enginePack(root, file), ["engine_not_built_by_zigmini"]);
		});
	} },
	{ name: "an-engine-with-a-version-of-its-own-names-the-package-the-file-and-the-record-by-it", run: async (m) => {
		const artifact = engineArtifact({ version: "0.0.1-beta" }), file = "zigmini-engine-0.0.1-beta.tar.gz";
		const urls = ["npm:zigmini-engine@0.0.1-beta", `https://example.com/zigmini-engine-0.0.1-beta/${file}`];
		await repo(artifact, urls, async (root, built) => {
			const pin = m.enginePin(root)!;
			deepStrictEqual(pin, { version: "0.0.1-beta", file, source: artifact.source(...urls) });
			deepStrictEqual(m.addressProblems(pin), []);
			deepStrictEqual(await m.enginePack(root, built), []);
			const files = await readPack(readFileSync(join(root, "dist/release/zigmini-engine-0.0.1-beta.tgz")));
			ok(Buffer.from(files.get(file)!).equals(artifact.bytes));
			const { name, version } = JSON.parse(Buffer.from(files.get("package.json")!).toString()) as Record<string, unknown>;
			deepStrictEqual([name, version], ["zigmini-engine", "0.0.1-beta"]);
			strictEqual(existsSync(join(root, ".omo/evidence/release/zigmini-engine-0.0.1-beta/pack.json")), true);
		});
	} },
	{ name: "a-release-needs-the-npm-package-first-and-an-https-address-of-the-file-as-the-spare", run: (m) => {
		const problems = (...urls: string[]) => m.addressProblems({ version: "1.0.0-zgw.1", file: FILE, source: engineArtifact().source(...urls) }).map((problem) => problem.split(":")[0]);
		deepStrictEqual(problems(NPM, SPARE), []);
		deepStrictEqual(problems(NPM, "https://example.com/other", SPARE), []);
		deepStrictEqual(problems(), ["engine_address_missing"]);
		deepStrictEqual(problems(NPM), ["engine_address_spare"]);
		deepStrictEqual(problems(NPM, "https://example.com/other"), ["engine_address_spare"]);
		deepStrictEqual(problems(NPM, `http://example.com/${FILE}`), ["engine_address_spare"]);
		deepStrictEqual(problems(SPARE, NPM), ["engine_address_first", "engine_address_spare"]);
		deepStrictEqual(problems("npm:zigmini-engine@1.0.0-zgw.2", SPARE), ["engine_address_first"]);
	} },
	{ name: "the-package-holds-the-engine-file-unchanged-with-its-licenses-and-the-installer-takes-it-out-again", run: async (m) => {
		const artifact = engineArtifact();
		await repo(artifact, [NPM, SPARE], async (root, file) => {
			deepStrictEqual(await m.enginePack(root, file, undefined, () => new Date("2026-12-24T00:00:00Z")), []);
			const tarball = readFileSync(join(root, "dist/release/zigmini-engine-1.0.0-zgw.1.tgz")), files = await readPack(tarball);
			deepStrictEqual([...files.keys()].sort(), ["README.md", "package.json", FILE, ...ARTIFACT_LICENSES].sort());
			ok(Buffer.from(files.get(FILE)!).equals(artifact.bytes));
			const { name, version, license, files: listed } = JSON.parse(Buffer.from(files.get("package.json")!).toString()) as Record<string, unknown>;
			deepStrictEqual([name, version, license, listed], ["zigmini-engine", "1.0.0-zgw.1", "SEE LICENSE IN licenses", [FILE, "licenses", MODIFIED_NOTICE]]);
			deepStrictEqual(JSON.parse(readFileSync(join(root, ".omo/evidence/release/zigmini-engine-1.0.0-zgw.1/pack.json"), "utf8")), {
				ok: true, package: "zigmini-engine", version: "1.0.0-zgw.1", createdAt: "2026-12-24T00:00:00.000Z",
				tarball: { file: "dist/release/zigmini-engine-1.0.0-zgw.1.tgz", sha256: sha256(tarball), size: tarball.length },
				engine: { file: FILE, sha256: sha256(artifact.bytes), size: artifact.bytes.length } });
			// Both addresses serve what a release puts there: the package on npm, the bare file as the spare.
			const hits: string[] = [];
			const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (req) => {
				const { pathname } = new URL(req.url);
				hits.push(pathname);
				return pathname === "/zigmini-engine/-/zigmini-engine-1.0.0-zgw.1.tgz" ? new Response(tarball) : pathname === `/${FILE}` ? new Response(artifact.bytes) : new Response("", { status: 404 });
			} });
			const at = `http://127.0.0.1:${server.port}`;
			try {
				deepStrictEqual(await m.unreachable(artifact.source(NPM, `${at}/${FILE}`), at), []);
				deepStrictEqual(hits, ["/zigmini-engine/-/zigmini-engine-1.0.0-zgw.1.tgz", `/${FILE}`]);
				// Each address is judged alone: a good first one does not hide a missing spare, nor the other way round.
				deepStrictEqual(await m.unreachable(artifact.source(NPM, `${at}/gone`), at), [`engine_download_failed: 127.0.0.1:${server.port}: http_404 (address 2)`]);
				deepStrictEqual(await m.unreachable(artifact.source("npm:gone@1.0.0", `${at}/${FILE}`), at), [`engine_download_failed: 127.0.0.1:${server.port}: http_404 (address 1)`]);
			} finally {
				await server.stop(true);
			}
		});
	} },
	{ name: "another-file-wrong-addresses-or-a-failed-npm-pack-write-no-record", run: async (m) => {
		const artifact = engineArtifact();
		const changed = Buffer.concat([artifact.bytes.subarray(0, -1), Buffer.from([artifact.bytes.at(-1)! ^ 1])]);
		await repo(artifact, [NPM, SPARE], async (root, file) => {
			for (const bytes of [changed, artifact.bytes.subarray(1)]) {
				writeFileSync(file, bytes);
				deepStrictEqual(await m.enginePack(root, file), ["engine_file_mismatch: engine-from-the-build.tar.gz is not the file of the pin"]);
			}
			writeFileSync(file, artifact.bytes);
			const calls: string[] = [];
			deepStrictEqual(await m.enginePack(root, file, (cmd, cwd) => {
				calls.push(`${cmd.slice(0, 3).join(" ")} ${existsSync(join(cwd, FILE))}`);
				return { code: 1, stdout: "", stderr: "first line\nnpm error code ENOSPC\n" };
			}), ["npm_pack_failed: npm error code ENOSPC"]);
			deepStrictEqual(calls, ["npm pack --ignore-scripts true"]);
			strictEqual(existsSync(join(root, ".omo")), false);
		});
		await repo(artifact, [NPM], async (root, file) => {
			deepStrictEqual(await m.enginePack(root, file), [`engine_address_spare: no https address of ${FILE}`]);
			strictEqual(existsSync(join(root, "dist")), false);
		});
	} },
];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	...["export function addressProblems(", "export async function unreachable(", "export async function enginePack("].map((anchor) => ({ file: "scripts/engine-pack.ts", anchor })),
	{ file: "scripts/package-shape.ts", anchor: "export function enginePin(" },
];

export const load = async (_src: string, root: string): Promise<Modules> => ({
	...await import(join(root, "scripts/engine-pack.ts")),
	enginePin: (await import(join(root, "scripts/package-shape.ts"))).enginePin,
});
