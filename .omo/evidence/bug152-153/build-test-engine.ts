import { constants, cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPatched, candidateExecutable, manifestOf, verifyHashes } from "../../../src/engine/install.ts";

const version = "5.1.35";
const home = mkdtempSync("/tmp/zgw-152-153-engine-");
try {
	// Production's pristine input is read only. All patching and generated files stay under this private /tmp root.
	cpSync(`/Users/janos/.zigmini/omo/${version}`, join(home, version), {
		recursive: true, dereference: false, verbatimSymlinks: true, mode: constants.COPYFILE_FICLONE,
	});
	const target = buildPatched(version, home);
	const candidate = join(home, target);
	const manifest = manifestOf(version);
	if (!manifest) throw new Error("pinned_engine_manifest_missing");
	verifyHashes(candidate, manifest, "patchedSha256");
	const bin = candidateExecutable(candidate);
	const evidence = { home, target, bin, revision: manifest.revision, hashes: "all manifest patched hashes verified" };
	writeFileSync("/tmp/zgw-152-153-engine.json", `${JSON.stringify(evidence, null, 2)}\n`);
	console.log(JSON.stringify(evidence));
} catch (error) {
	rmSync(home, { recursive: true, force: true });
	throw error;
}
