#!/usr/bin/env bun
// The way of the engine file to its two addresses: an npm package first, a GitHub release as the spare (the operator's decision, 2026-12-24).
// The engine file itself never changes here. npm takes only its own kind of package, so the package holds that one file and the license texts;
// the GitHub release gets the file as it is. The installer accepts either only with the size and sha256 of the pin.
//   bun scripts/engine-pack.ts <engine file>       checks the file against the pin, writes dist/release/<package>.tgz and its pack.json
//   bun scripts/engine-pack.ts --check-addresses   downloads the engine file from each address of the pin alone (release-pack runs this)
// Nothing is published here: the commands are printed, and a person runs them after the operator allowed the release.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, join, relative } from "node:path";
import { ARTIFACT_LICENSES, checkArtifact, MODIFIED_NOTICE, sha256, unpackArtifact } from "../src/engine/artifact.ts";
import { type ArtifactSource, download } from "../src/engine/artifact-install.ts";
import { ENGINE_NAME } from "../src/engine/build-id.ts";
import { type EnginePin, enginePin } from "./package-shape.ts";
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
	const root = join(import.meta.dir, ".."), [argument, ...rest] = process.argv.slice(2);
	if (argument === undefined || rest.length > 0) {
		console.error("usage: bun scripts/engine-pack.ts <engine file> | --check-addresses");
		process.exit(2);
	}
	const check = argument === "--check-addresses", pin = enginePin(root);
	const problems = !check ? await enginePack(root, argument) : pin === null ? [] : [...addressProblems(pin), ...await unreachable(pin.source, process.env.ZIGMINI_REGISTRY_URL || undefined)];
	for (const problem of problems) console.error(`engine-pack: ${problem}`);
	if (problems.length > 0) process.exit(1);
	if (check) console.log("engine-pack: every address gives the pinned engine");
	else if (pin !== null) {
		console.log("engine-pack: checked. Publish the engine before the gateway, npm first:");
		console.log("  bun scripts/release-publish.ts --engine --publish --otp <코드>");
		console.log(`  gh release create ${ENGINE_NAME}-${pin.version} <engine file> --prerelease --title "${ENGINE_NAME} ${pin.version}" --notes-file <notes>`);
		console.log("  bun scripts/engine-pack.ts --check-addresses");
	}
}
