import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { candidateExecutable, manifestOf, verifyHashes } from "../../src/engine/install.ts";
import { launcherIdentity, sha256, treeIdentity } from "./engine-compaction-package-provenance.ts";
import { requireLive } from "./compaction-live.ts";

export const MANIFEST_SHA = "0d5edba12fd9db942eff4d1b3dc7f0aee587e2c18447201efa25eae0dc60c949";
export const AS_BUILT_SHA = "bda5d536432ccecccdf5c44205932f70daf9685f4cfecd896cd2a0835c50510d";
export const CANDIDATE_SHA = "4bdfdbd56d6869a38555941baadda336120e19920d5b14797f23a2a6722a2792";
export const PREPARED_GRAPH_SHA = "5f968bc0cae2824f4fcdbbfb0bcb43c9d6f403ff6b25122dcd6920d380c432eb";
export const REPOSITORY = join(import.meta.dir, "../..");
const UTILITY_FILES = ["test/runtime/compaction-provider.live.ts", "test/fixtures/compaction-live.ts",
	"test/fixtures/compaction-live-native.ts", "test/fixtures/compaction-live-boundaries.ts",
	"test/fixtures/compaction-live-candidate.ts", "test/fixtures/compaction-live-original.ts"];
/**
 * original357 binds a candidate built from the pinned engine (src/engine/compat.json) and its build receipt (candidate.json):
 * the receipt names the current manifest by hash and revision, the manifest carries both 357 patches, every manifest file has
 * its patched hash, and the receipt's patch hashes and file and link counts match.
 */
export async function bindOriginalCandidate(bin: string,
	receiptPath = process.env.COMPACTION_LIVE_CANDIDATE_RECEIPT ?? join(REPOSITORY, ".omo/evidence/compaction-intent357/candidate.json")) {
	const executable = realpathSync(bin);
	const candidate = dirname(dirname(dirname(dirname(executable))));
	requireLive(relative(candidate, executable) === "node_modules/omo-ai/bin/omo.js", "candidate_layout");
	requireLive(candidateExecutable(candidate) === executable, "candidate_executable");
	const patchDir = join(REPOSITORY, "host/omo-check/patches");
	const version: string = JSON.parse(readFileSync(join(REPOSITORY, "src/engine/compat.json"), "utf8")).omo;
	const manifestSha256 = sha256(readFileSync(join(patchDir, `omo-${version}-gateway-port.manifest.json`)));
	const manifest = manifestOf(version, patchDir);
	requireLive(manifest !== null && ["compaction-original", "compaction-original-payload"]
		.every((name) => manifest.patches.includes(`omo-${version}-${name}.patch`)), "manifest_original_patches");
	verifyHashes(candidate, manifest, "patchedSha256");
	const receiptBytes = readFileSync(receiptPath);
	const build = JSON.parse(receiptBytes.toString("utf8"));
	requireLive(build.manifestSha256 === manifestSha256, "manifest_binding");
	requireLive(build.target === `${version}-zgw.${manifest.revision}` && build.revision === manifest.revision &&
		build.manifestFilesMatchBuiltTree === true, "candidate_receipt_binding");
	const patches: { patch: string; sha256: string }[] = build.patches;
	requireLive(Array.isArray(patches) && patches.length === manifest.patches.length &&
		patches.every((row, index) => row.patch === manifest.patches[index] &&
			sha256(readFileSync(join(patchDir, row.patch))) === row.sha256), "candidate_receipt_patches");
	const tree = treeIdentity(candidate);
	requireLive(tree.files === build.builtTree?.files && tree.links === build.builtTree?.symlinks, "candidate_tree_binding");
	const launcher = await launcherIdentity(candidate);
	return { candidate, dist: join(candidate, "node_modules/@code-yeongyu/senpi/dist"),
		receipt: { target: build.target, revision: manifest.revision, manifestSha256, manifestFiles: manifest.files.length,
			buildReceiptSha256: sha256(receiptBytes), patches: patches.length, tree, launcherGraphSha256: launcher.sha256, cli: launcher.cli,
			utilityFiles: UTILITY_FILES.map((path) => ({ path, sha256: sha256(readFileSync(join(REPOSITORY, path))) })) } };
}
export async function bindCandidate(bin: string) {
	const executable = realpathSync(bin);
	const candidate = dirname(dirname(dirname(dirname(executable))));
	requireLive(relative(candidate, executable) === "node_modules/omo-ai/bin/omo.js", "candidate_layout");
	requireLive(candidateExecutable(candidate) === executable, "candidate_executable");
	const patchDir = join(REPOSITORY, "host/omo-check/patches");
	requireLive(sha256(readFileSync(join(patchDir, "omo-5.1.35-gateway-port.manifest.json"))) === MANIFEST_SHA, "manifest_binding");
	const manifest = manifestOf("5.1.35", patchDir);
	requireLive(manifest?.revision === 6, "manifest_revision");
	verifyHashes(candidate, manifest, "patchedSha256");
	const tree = treeIdentity(candidate);
	requireLive(tree.sha256 === CANDIDATE_SHA, "candidate_tree_binding");
	const launcher = await launcherIdentity(candidate);
	requireLive(launcher.sha256 === PREPARED_GRAPH_SHA, "candidate_graph_binding");
	const utilityFiles = ["test/runtime/compaction-provider.live.ts", "test/fixtures/compaction-live.ts",
		"test/fixtures/compaction-live-native.ts", "test/fixtures/compaction-live-boundaries.ts",
		"test/fixtures/compaction-live-candidate.ts"].map((path) => ({
		path, sha256: sha256(readFileSync(join(REPOSITORY, path))),
	}));
	return { candidate, dist: join(candidate, "node_modules/@code-yeongyu/senpi/dist"),
		receipt: { manifestSha256: MANIFEST_SHA, tree, launcherGraphSha256: launcher.sha256,
			cli: launcher.cli, manifestFiles: manifest.files.length, sourceCommit: "0ed126c20c7b107367f8db2e2f997d6e70d64109",
			asBuiltTreeSha256: AS_BUILT_SHA,
			asBuiltGraphSha256: "9f1e259c4e6a2118dedca3c1f9a6729f627b1e5896aee3b5385e1279f9490df6",
			preparationProof: "attempt-07-preparation/proof.json (parent evidence; exact upstream preparation, repeat unchanged)",
			utilityFiles } };
}
