import { test } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as publish from "../../scripts/release-publish.ts";
import { importClosure } from "../fixtures/mutation.ts";
import { GUARDS, INSTALL_GUARDS, load } from "./release-publish.guards.ts";

for (const guard of GUARDS) test(`bug 222: ${guard.name}`, () => guard.run(publish), 30_000);

for (const guard of INSTALL_GUARDS) test(`bug 409: ${guard.name}`, async () => {
	const source = join(import.meta.dir, "../..");
	const root = mkdtempSync(join(tmpdir(), "zgw-release-gate-tree-"));
	try {
		const files = ["scripts/release-publish.ts", "scripts/fresh-install-check.ts"];
		for (const file of [...files, ...importClosure(source, files)]) {
			mkdirSync(dirname(join(root, file)), { recursive: true });
			copyFileSync(join(source, file), join(root, file));
		}
		await guard.run(await load(join(root, "src"), root));
	} finally { rmSync(root, { recursive: true, force: true }); }
}, 30_000);
