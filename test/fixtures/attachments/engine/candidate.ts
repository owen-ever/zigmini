import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildPatched, candidateExecutable, installStock, manifestOf } from "../../../../src/engine/install.ts";
import { candidateLocation, engineComplete, once } from "./candidate-paths.ts";
import { defaultCacheRoot } from "../../contract-engine.ts";

const repository = new URL("../../../../", import.meta.url).pathname;
const patches = join(repository, "host/omo-check/patches");
const candidateSources = join(patches, "attachments-293");
const manifestName = "omo-5.1.51-gateway-port.manifest.json";
const manifestText = readFileSync(join(candidateSources, manifestName), "utf8");
export const manifestSha256 = new Bun.CryptoHasher("sha256").update(manifestText).digest("hex");
// Bug 304: inputs come only from tracked patches plus the stock omo-ai@5.1.51 npm package.
// ATTACHMENT_ENGINE_ROOT may name an already built candidate; otherwise it is built under a
// manifest-hashed cache outside the repository (ATTACHMENT_ENGINE_CACHE, else the contract engine's cache folder).
// Bug 469: not the OS temp dir; test:all gives every run its own TMPDIR and removes it, so a cache there would be
// rebuilt by every run (about 1.1 GiB). The cache folder is also the one bug 449 chose for the contract engine.
const location = candidateLocation(process.env, defaultCacheRoot(), manifestSha256);
const override = location.override;
export const candidateRoot = location.candidateRoot;
export const engineRoot = location.engineRoot;

let built: Promise<string> | undefined;

// Importing this module has no side effect; callers that need the engine await this (see candidate-ready.ts).
export function buildCandidate(): Promise<string> {
	built ??= override === undefined ? build() : Promise.resolve().then(() => { candidateExecutable(override); return override; });
	return built;
}

async function build(): Promise<string> {
	const manifest = manifestOf("5.1.51", candidateSources);
	if (!manifest) throw new Error("candidate_manifest_missing");
	const omo = join(candidateRoot, "omo");
	const stage = join(candidateRoot, "patches");
	mkdirSync(stage, { recursive: true });
	mkdirSync(omo, { recursive: true });
	// Bug 323: a cached tree that lost the platform SDK executable is rebuilt, not reused.
	const complete = (dir: string) => engineComplete(join(omo, dir), process.platform, process.arch, existsSync);
	const broken = (dir: string) => existsSync(join(omo, dir)) && !complete(dir);
	if (broken("5.1.51") || broken("5.1.51-zgw.4")) {
		for (const dir of ["5.1.51-zgw.4", "5.1.51"]) rmSync(join(omo, dir), { recursive: true, force: true });
	}
	await once(() => installStock("5.1.51", omo), () => complete("5.1.51"));
	cpSync(join(candidateSources, manifestName), join(stage, manifestName));
	// A patch this candidate keeps its own copy of (the document patch, and the agent tool authority patch rebased onto it
	// for improvement 474) comes from candidateSources; the others are the shared baseline patches.
	for (const patch of manifest.patches) {
		cpSync(join(existsSync(join(candidateSources, patch)) ? candidateSources : patches, patch), join(stage, patch));
	}
	await once(() => buildPatched("5.1.51", omo, stage), () => complete("5.1.51-zgw.4"));
	candidateExecutable(engineRoot);
	return engineRoot;
}

if (import.meta.main) {
	const root = await buildCandidate();
	console.log("T5_CANDIDATE_READY", JSON.stringify({
		root: root.replace(process.env.HOME ?? "\u0000", "~"), manifestSha256,
	}));
}
