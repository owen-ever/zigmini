#!/usr/bin/env bun
// The way of the engine file to its two addresses: an npm package first, a GitHub release as the spare (the operator's decision, 2026-12-24).
// The engine file itself never changes here. npm takes only its own kind of package, so the package holds that one file and the license texts;
// the GitHub release gets the file as it is. The installer accepts either only with the size and sha256 of the pin.
//   bun scripts/engine-pack.ts <engine file>       checks the file against the pin, writes dist/release/<package>.tgz and its pack.json
//   bun scripts/engine-pack.ts --check-addresses   downloads the engine file from each address of the pin alone, and every program the engine gets
//                                                  from our mirrors when it is first used (bug 1002); release-pack runs this
//   bun scripts/engine-pack.ts --packages <engine file>   writes what each package from npm holds into the manifest, once per engine (bug 998)
// Nothing is published here: the commands are printed, and a person runs them after the operator allowed the release.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, join, relative } from "node:path";
import { ARTIFACT_LICENSES, checkArtifact, MODIFIED_NOTICE, sha256, unpackArtifact } from "../src/engine/artifact.ts";
import { type ArtifactSource, download } from "../src/engine/artifact-install.ts";
import { ENGINE_NAME } from "../src/engine/build-id.ts";
import { addressProblems as upstreamAddresses, type Checksums, type Fetch, MIRROR_NAMES, type MirrorName, mirrorProblems } from "../host/omo-check/source/mirrors.ts";
import { belongsOn, npmPackages, packageContent, type PackageContents } from "../src/engine/npm-packages.ts";
import { SUPPORTED_PLATFORMS } from "../src/runtime/platform.ts";
import { ENGINE_PATCH_DIR, type EnginePin, enginePin } from "./package-shape.ts";
import { defaultExec, EVIDENCE_DIR, type Exec, PACK_DIR } from "./release-publish.ts";

/** Why the addresses of a pin cannot be used for a release. */
export function addressProblems({ version, file, source }: EnginePin): string[] {
	const [first, ...spare] = source.urls;
	if (first === undefined) return ["engine_address_missing"];
	const problems: string[] = [];
	if (first !== `npm:${ENGINE_NAME}@${version}`) problems.push(`engine_address_first: ${first} instead of npm:${ENGINE_NAME}@${version}`);
	if (!spare.some((url) => url.startsWith("https://") && url.endsWith(`/${file}`))) problems.push(`engine_address_spare: no https address of ${file}`);
	return problems;
}

/** Downloads the engine from every address on its own, so a spare that does not work is seen before the first one fails for a user. */
export async function unreachable(source: ArtifactSource, registry?: string): Promise<string[]> {
	const folder = mkdtempSync(join(tmpdir(), "zgw-engine-address-"));
	const problems: string[] = [];
	try {
		for (const [index, url] of source.urls.entries()) {
			await download(join(folder, String(index)), { source: { ...source, urls: [url] }, override: "", ...(registry === undefined ? {} : { registry }) })
				.catch((error: Error) => { problems.push(`${error.message} (address ${index + 1})`); });
		}
	} finally {
		rmSync(folder, { recursive: true });
	}
	return problems;
}

/** Everything a new installation downloads for its engine: the engine from each address, and the programs of the mirrors for every platform. */
export async function checkAddresses(root: string, pin: EnginePin, registry?: string, get?: Fetch): Promise<string[]> {
	const { downloads } = JSON.parse(readFileSync(join(root, "host/omo-check/source/inputs.json"), "utf8")) as { readonly downloads: Readonly<Record<MirrorName, Checksums>> };
	const mirrors: string[] = [];
	for (const name of MIRROR_NAMES) mirrors.push(...await mirrorProblems(name, downloads[name], get));
	return [...addressProblems(pin), ...await unreachable(pin.source, registry), ...mirrors];
}

/** Why the contents in a manifest are not those of its engine: every package that a computer zigmini runs on gets, and no other engine's. */
export function contentProblems(lock: string, contents: PackageContents): string[] {
	const locked = npmPackages(lock), ids = new Set(locked.map(({ id }) => id));
	const wanted = new Set(locked.filter((one) => SUPPORTED_PLATFORMS.some(({ platform, arch }) => belongsOn(one, platform, arch))).map(({ id }) => id));
	return [...[...wanted].filter((id) => !Object.hasOwn(contents, id)).map((id) => `engine_content_missing: ${id}`),
		...Object.keys(contents).filter((id) => !ids.has(id)).map((id) => `engine_content_of_another_engine: ${id}`)];
}

/** Writes what each package from npm holds into the manifest that pins `file`. Bun compares every download with the lock file, so an empty cache gives the right content. */
export async function writeContents(root: string, file: string, exec: Exec = defaultExec): Promise<string[]> {
	const { omo } = JSON.parse(readFileSync(join(root, "src/engine/compat.json"), "utf8")) as { readonly omo: string };
	const path = join(root, ENGINE_PATCH_DIR, `omo-${omo}-gateway-port.manifest.json`), manifest = JSON.parse(readFileSync(path, "utf8")) as { readonly artifact?: Partial<ArtifactSource> };
	if (manifest.artifact === undefined) return ["engine_not_built_by_zigmini"];
	if (sha256(readFileSync(file)) !== manifest.artifact.sha256) return [`engine_file_mismatch: ${basename(file)} is not the file of the pin`];
	const scratch = mkdtempSync(join(tmpdir(), "zgw-engine-contents-")), engine = join(scratch, "engine");
	try {
		await unpackArtifact(file, manifest.artifact.sha256, engine);
		const install = await exec([process.execPath, "install", "--cwd", engine, "--frozen-lockfile", "--ignore-scripts", "--linker", "hoisted", "--os=*", "--cpu=*"], engine,
			{ BUN_INSTALL_CACHE_DIR: join(scratch, "cache") });
		if (install.code !== 0) return [`bun_install_failed: ${install.stderr.trim().split("\n").at(-1) ?? ""}`];
		const lock = readFileSync(join(engine, "bun.lock"), "utf8");
		// Bun installs no package for a system it does not know, "none" in the lock file.
		const packages = Object.fromEntries(npmPackages(lock).filter(({ folder }) => existsSync(join(engine, folder)))
			.map(({ id, folder }) => [id, packageContent(join(engine, folder))] as const).sort());
		writeFileSync(path, `${JSON.stringify({ ...manifest, artifact: { ...manifest.artifact, packages } }, null, 2)}\n`);
		return contentProblems(lock, packages);
	} finally {
		rmSync(scratch, { recursive: true });
	}
}

const README = (pin: EnginePin) => `# ${ENGINE_NAME}

The engine of [zigmini](https://github.com/owen-ever/zigmini), as one file: \`${pin.file}\`. The zigmini gateway downloads it by itself and checks its size and
SHA-256. There is nothing to run or import here, and the package isn't meant to be installed by hand.

zigmini builds this file from the source of oh-my-openagent (omo-ai) and senpi with its own changes. \`${MODIFIED_NOTICE}\` says what was changed, and
\`licenses/\` holds the license texts of both projects. Those licenses apply to this file.
`;

/** Writes the npm package of a checked engine file. Returns the problems; none means pack.json is written. */
export async function enginePack(root: string, file: string, exec: Exec = defaultExec, now: () => Date = () => new Date()): Promise<string[]> {
	const pin = enginePin(root);
	if (pin === null) return ["engine_not_built_by_zigmini"];
	const bytes = readFileSync(file);
	if (bytes.length !== pin.source.size || sha256(bytes) !== pin.source.sha256) return [`engine_file_mismatch: ${basename(file)} is not the file of the pin`];
	const problems = addressProblems(pin);
	if (problems.length > 0) return problems;
	const scratch = mkdtempSync(join(tmpdir(), "zgw-engine-pack-"));
	try {
		const content = join(scratch, "content"), folder = join(scratch, "package"), out = join(root, PACK_DIR);
		await unpackArtifact(file, pin.source.sha256, content);
		// Not one byte that names this Mac or its user leaves it.
		await checkArtifact(content, { home: homedir(), user: userInfo().username });
		const addresses = await upstreamAddresses(content);
		if (addresses.length > 0) return addresses;
		const other = contentProblems(readFileSync(join(content, "bun.lock"), "utf8"), pin.source.packages);
		if (other.length > 0) return other;
		mkdirSync(join(folder, "licenses"), { recursive: true });
		for (const path of ARTIFACT_LICENSES) writeFileSync(join(folder, path), readFileSync(join(content, path)));
		writeFileSync(join(folder, pin.file), bytes);
		writeFileSync(join(folder, "README.md"), README(pin));
		writeFileSync(join(folder, "package.json"), `${JSON.stringify({ name: ENGINE_NAME, version: pin.version, description: "The engine of the zigmini gateway, as one checked file",
			license: "SEE LICENSE IN licenses", repository: { type: "git", url: "git+https://github.com/owen-ever/zigmini.git" }, files: [pin.file, "licenses", MODIFIED_NOTICE] }, null, 2)}\n`);
		mkdirSync(out, { recursive: true });
		const pack = await exec(["npm", "pack", "--ignore-scripts", "--pack-destination", out], folder);
		if (pack.code !== 0) return [`npm_pack_failed: ${pack.stderr.trim().split("\n").at(-1) ?? ""}`];
		const tarball = join(out, `${ENGINE_NAME}-${pin.version}.tgz`), packed = readFileSync(tarball);
		const evidence = join(root, EVIDENCE_DIR, `${ENGINE_NAME}-${pin.version}`);
		mkdirSync(evidence, { recursive: true });
		writeFileSync(join(evidence, "pack.json"), `${JSON.stringify({ ok: true, package: ENGINE_NAME, version: pin.version, createdAt: now().toISOString(),
			tarball: { file: relative(root, tarball), sha256: sha256(packed), size: packed.length }, engine: { file: pin.file, sha256: pin.source.sha256, size: pin.source.size } }, null, 2)}\n`);
		return [];
	} finally {
		rmSync(scratch, { recursive: true });
	}
}

if (import.meta.main) {
	const root = join(import.meta.dir, ".."), [argument, ...rest] = process.argv.slice(2), contents = argument === "--packages";
	if (argument === undefined || rest.length !== (contents ? 1 : 0)) {
		console.error("usage: bun scripts/engine-pack.ts <engine file> | --packages <engine file> | --check-addresses");
		process.exit(2);
	}
	if (contents) {
		const problems = await writeContents(root, rest[0]!);
		for (const problem of problems) console.error(`engine-pack: ${problem}`);
		if (problems.length === 0) console.log("engine-pack: the manifest says what each package from npm holds");
		process.exit(problems.length === 0 ? 0 : 1);
	}
	const check = argument === "--check-addresses", pin = enginePin(root);
	const problems = !check ? await enginePack(root, argument) : pin === null ? [] : await checkAddresses(root, pin, process.env.ZIGMINI_REGISTRY_URL || undefined);
	for (const problem of problems) console.error(`engine-pack: ${problem}`);
	if (problems.length > 0) process.exit(1);
	if (check) console.log("engine-pack: every address gives the pinned engine, and the mirrors have upstream's files");
	else if (pin !== null) {
		console.log("engine-pack: checked. Publish the engine before the gateway, npm first:");
		console.log("  bun scripts/release-publish.ts --engine --publish --otp <코드>");
		console.log(`  gh release create ${ENGINE_NAME}-${pin.version} <engine file> --prerelease --title "${ENGINE_NAME} ${pin.version}" --notes-file <notes>`);
		console.log("  bun scripts/engine-pack.ts --check-addresses");
	}
}
