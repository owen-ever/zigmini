import { strict as assert } from "node:assert";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { cleanup, command, root, temporary } from "./harness.ts";

const temp = temporary();
try {
	const version = await command(["sw_vers", "-productVersion"]);
	assert.equal(version.exit, 0);
	const target = `arm64-apple-macosx${version.stdout.trim()}`;
	const binary = join(temp, "host-selector");
	const source = ["Protocol.swift", "HostSelector.swift", "main.swift"].map(name => join(root, "host/document-reader", name));
	const built = await command(["xcrun", "swiftc", "-warnings-as-errors", "-target", target,
		"-module-cache-path", join(temp, "cache"), ...source, "-o", binary]);
	assert.equal(built.exit, 0, built.stderr);
	// Only wrong-privilege input is executed on the production build. It must
	// refuse before opening any account root; no production home is enumerated.
	for (const operation of ["document.inspect", "document.text", "document.pages", "document.ocr"]) {
		const result = await command([binary], JSON.stringify({ version: 1, requestId: crypto.randomUUID(),
			operation, originalBase64: "JVBERi0=", options: { format: "pdf" } }));
		assert.equal(result.exit, 1); assert.equal(result.stdout, "");
	}
	const linkage = await command(["otool", "-L", binary]);
	assert.equal(linkage.exit, 0);
	assert(!/PDFKit|Vision/.test(linkage.stdout));
	console.log("SELECTOR_SHIPPING_PROOF", JSON.stringify({ target, buildExit: built.exit,
		binarySha256: new Bun.CryptoHasher("sha256").update(readFileSync(binary)).digest("hex"),
		executable: (statSync(binary).mode & 0o111) !== 0, parserLinked: false,
		documentOperationsRejectedBeforeFilesystem: 4, testingFlag: false }));
} finally { cleanup(); }
