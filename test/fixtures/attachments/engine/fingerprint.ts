import { createReadStream, readdirSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { join, relative, resolve, isAbsolute } from "node:path";
import { candidateExecutable } from "../../../../src/engine/install.ts";
import { engineRoot, manifestSha256 } from "./candidate-ready.ts";

const tree = new Bun.CryptoHasher("sha256");
let files = 0, links = 0, bytes = 0;
const root = realpathSync(engineRoot);
async function visit(directory: string): Promise<void> {
	const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, "en"));
	for (const entry of entries) {
		const path = join(directory, entry.name);
		const name = relative(root, path);
		if (entry.isSymbolicLink()) {
			const target = readlinkSync(path);
			const resolved = realpathSync(resolve(directory, target));
			const scoped = relative(root, resolved);
			if (scoped.startsWith("..") || isAbsolute(scoped)) throw new Error(`candidate_link_escape:${name}`);
			tree.update(`L\0${name}\0${target}\0`);
			links++;
		} else if (entry.isDirectory()) {
			tree.update(`D\0${name}\0`);
			await visit(path);
		} else if (entry.isFile()) {
			const hash = new Bun.CryptoHasher("sha256");
			for await (const chunk of createReadStream(path)) {
				hash.update(chunk);
				bytes += chunk.length;
			}
			tree.update(`F\0${name}\0${hash.digest("hex")}\0`);
			files++;
		} else throw new Error(`candidate_file_kind:${name}`);
	}
}
await visit(root);
const executable = candidateExecutable(root);
console.log("T5_FINGERPRINT", JSON.stringify({
	manifestSha256, treeSha256: tree.digest("hex"), files, links, bytes,
	executable: relative(root, executable),
	executableSha256: new Bun.CryptoHasher("sha256").update(readFileSync(executable)).digest("hex"),
	root: root.replace(process.env.HOME ?? "\u0000", "~"),
}));
