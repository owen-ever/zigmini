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
