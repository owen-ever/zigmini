import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPatched, candidateExecutable, installStock, manifestOf } from "../../../../src/engine/install.ts";
import { candidateLocation, once } from "./candidate-paths.ts";

const repository = new URL("../../../../", import.meta.url).pathname;
const patches = join(repository, "host/omo-check/patches");
const candidateSources = join(patches, "attachments-293");
const manifestName = "omo-5.1.51-gateway-port.manifest.json";
const manifestText = readFileSync(join(candidateSources, manifestName), "utf8");
export const manifestSha256 = new Bun.CryptoHasher("sha256").update(manifestText).digest("hex");
// Bug 304: inputs come only from tracked patches plus the stock omo-ai@5.1.51 npm package.
// ATTACHMENT_ENGINE_ROOT may name an already built candidate; otherwise it is built under a
// manifest-hashed cache outside the repository (ATTACHMENT_ENGINE_CACHE or the OS temp dir).
const location = candidateLocation(process.env, tmpdir(), manifestSha256);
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
	await once(() => installStock("5.1.51", omo), () => existsSync(join(omo, "5.1.51/node_modules/omo-ai/bin/omo.js")));
	cpSync(join(candidateSources, manifestName), join(stage, manifestName));
	for (const patch of manifest.patches) {
		cpSync(join(patch === "omo-5.1.51-documents.patch" ? candidateSources : patches, patch), join(stage, patch));
	}
	await once(() => buildPatched("5.1.51", omo, stage), () => existsSync(join(omo, "5.1.51-zgw.4")));
	candidateExecutable(engineRoot);
	return engineRoot;
}

if (import.meta.main) {
	const root = await buildCandidate();
	console.log("T5_CANDIDATE_READY", JSON.stringify({
		root: root.replace(process.env.HOME ?? "\u0000", "~"), manifestSha256,
	}));
}
