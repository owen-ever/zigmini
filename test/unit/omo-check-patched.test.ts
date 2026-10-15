import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildPatched, servicePath } from "../../host/omo-check/check.ts";

const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

function fixture(stockText: string) {
	const dir = mkdtempSync(join(tmpdir(), "zgw-omo-patched-"));
	const omo = join(dir, "omo");
	const patches = join(dir, "patches");
	mkdirSync(join(omo, "1.0.0", "node_modules", "pkg"), { recursive: true });
	mkdirSync(patches);
	mkdirSync(join(omo, "1.0.0", "node_modules/omo-ai/plugin"), { recursive: true });
	writeFileSync(join(omo, "1.0.0", "node_modules/omo-ai/plugin/LICENSE"), "fixture-license\n");
	mkdirSync(join(omo, "1.0.0/node_modules/.bin"), { recursive: true });
	mkdirSync(join(omo, "1.0.0/node_modules/omo-ai/bin"), { recursive: true });
	writeFileSync(join(omo, "1.0.0/node_modules/omo-ai/bin/omo.js"), "");
	symlinkSync("../omo-ai/bin/omo.js", join(omo, "1.0.0/node_modules/.bin/omo"));
	writeFileSync(join(omo, "1.0.0", "node_modules", "pkg", "a.js"), stockText);
	writeFileSync(join(patches, "omo-1.0.0-fix.patch"), "--- a/pkg/a.js\n+++ b/pkg/a.js\n@@ -1 +1 @@\n-old\n+new\n");
	writeFileSync(
		join(patches, "omo-1.0.0-gateway-port.manifest.json"),
		JSON.stringify({
			patchRoot: "node_modules",
			patches: ["omo-1.0.0-fix.patch"],
			files: [{ path: "node_modules/pkg/a.js", originalSha256: sha("old\n"), patchedSha256: sha("new\n") }],
		}),
	);
	return { dir, omo, patches };
}

test("builds <version>-zgw from the stock install and leaves the stock copy untouched", () => {
	const f = fixture("old\n");
	try {
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw");
		expect(readFileSync(join(f.omo, "1.0.0-zgw", "node_modules", "pkg", "a.js"), "utf8")).toBe("new\n");
		expect(readFileSync(join(f.omo, "1.0.0", "node_modules", "pkg", "a.js"), "utf8")).toBe("old\n");
		expect(buildPatched("1.0.0", f.omo, f.patches)).toBe("1.0.0-zgw");
	} finally {
		rmSync(f.dir, { recursive: true, force: true });
	}
});

test("refuses a stock install that differs from the manifest and leaves no partial build", () => {
	const f = fixture("tampered\n");
	try {
		expect(() => buildPatched("1.0.0", f.omo, f.patches)).toThrow("node_modules/pkg/a.js");
		expect(existsSync(join(f.omo, "1.0.0-zgw"))).toBe(false);
		expect(existsSync(join(f.omo, "1.0.0-zgw.partial"))).toBe(false);
	} finally {
		rmSync(f.dir, { recursive: true, force: true });
	}
});

test("launchd PATH drops missing dirs and agent-injected omo dirs from the registering shell PATH", () => {
	const home = mkdtempSync(join(tmpdir(), "zgw-service-path-"));
	try {
		const keep = join(home, "bin");
		const omoBin = join(home, ".zigmini-gateway/omo/current/node_modules/.bin");
		const agentBin = join(home, ".omo/agent/bin");
		for (const dir of [keep, omoBin, agentBin]) mkdirSync(dir, { recursive: true });
		const shell = [agentBin, omoBin, join(home, "gone"), keep, "", keep, "/usr/bin"].join(":");
		expect(servicePath(shell, home)).toBe(`${keep}:/usr/bin`);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});
