import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildPatched, candidateExecutable, manifestOf } from "../../../../src/engine/install.ts";

const repository = new URL("../../../../", import.meta.url).pathname;
const patches = join(repository, "host/omo-check/patches");
const candidateSources = join(patches, "attachments-293");
const manifestName = "omo-5.1.51-gateway-port.manifest.json";
const manifestText = readFileSync(join(candidateSources, manifestName), "utf8");
export const manifestSha256 = new Bun.CryptoHasher("sha256").update(manifestText).digest("hex");
// Existing stock and released-baseline candidate are read-only inputs from the failed prior attempt.
export const baselineRoot = join(repository, ".omo/evidence/attachments-293/task-5/attempt-2/omo");
export const candidateRoot = join(repository, ".omo/evidence/attachments-293/task-5/attempt-4", manifestSha256);
export const engineRoot = join(candidateRoot, "omo", "5.1.51-zgw.4");

export function buildCandidate(): string {
	const manifest = manifestOf("5.1.51", candidateSources);
	if (!manifest) throw new Error("candidate_manifest_missing");
	const omo = join(candidateRoot, "omo");
	const stage = join(candidateRoot, "patches");
	mkdirSync(stage, { recursive: true });
	mkdirSync(omo, { recursive: true });
	if (!existsSync(join(omo, "5.1.51"))) {
		cpSync(join(baselineRoot, "5.1.51"), join(omo, "5.1.51"),
			{ recursive: true, dereference: false, verbatimSymlinks: true });
	}
	cpSync(join(candidateSources, manifestName), join(stage, manifestName));
	for (const patch of manifest.patches) {
		cpSync(join(patch === "omo-5.1.51-documents.patch" ? candidateSources : patches, patch), join(stage, patch));
	}
	buildPatched("5.1.51", omo, stage);
	candidateExecutable(engineRoot);
	return engineRoot;
}

if (import.meta.main) {
	const built = buildCandidate();
	console.log("T5_CANDIDATE_READY", JSON.stringify({
		root: built.replace(process.env.HOME ?? "\u0000", "~"), manifestSha256,
	}));
}
