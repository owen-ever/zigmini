import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const hash = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");
export const fixtureLicense = "MIT License\n\nCopyright (c) fixture authors\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files.\n";
export const fixturePatch = "--- a/pkg/a.js\n+++ b/pkg/a.js\n@@ -1 +1 @@\n-old\n+new\n";

export function installFixture() {
	const home = mkdtempSync(join(tmpdir(), "zgw-engine-install-"));
	const omo = join(home, "omo");
	const stock = join(omo, "1.0.0");
	const candidate = join(omo, "1.0.0-zgw");
	const patches = join(home, "patches");
	const file = "node_modules/pkg/a.js";
	const manifest = { patchRoot: "node_modules", patches: ["fix.patch"],
		files: [{ path: file, originalSha256: hash("old\n"), patchedSha256: hash("new\n") }] };
	mkdirSync(join(stock, "node_modules/pkg"), { recursive: true });
	mkdirSync(join(stock, "node_modules/omo-ai/plugin"), { recursive: true });
	mkdirSync(join(stock, "node_modules/omo-ai/bin"), { recursive: true });
	mkdirSync(join(stock, "node_modules/.bin"), { recursive: true });
	mkdirSync(patches);
	writeFileSync(join(stock, file), "old\n");
	writeFileSync(join(stock, "node_modules/omo-ai/plugin/LICENSE"), fixtureLicense);
	// Bug 724: every installed engine must state its schema support (one migration here).
	mkdirSync(join(stock, "node_modules/omo-ai/plugin/extensions"));
	writeFileSync(join(stock, "node_modules/omo-ai/plugin/extensions/gateway-store-worker.mjs"), "var Le=[1];if(t>Le.length)throw new Ne(t,Le.length);\n");
	writeFileSync(join(stock, "node_modules/omo-ai/bin/omo.js"), 'console.log("omo 1.0.0 (engine: senpi 1.0.0)");\n');
	symlinkSync(join(stock, "node_modules/omo-ai/bin/omo.js"), join(stock, "node_modules/.bin/omo"));
	writeFileSync(join(patches, "fix.patch"), fixturePatch);
	const manifestPath = join(patches, "omo-1.0.0-gateway-port.manifest.json");
	writeFileSync(manifestPath, JSON.stringify(manifest));
	return { home, omo, stock, candidate, patches, file, manifest, manifestPath, clean: () => rmSync(home, { recursive: true, force: true }) };
}
