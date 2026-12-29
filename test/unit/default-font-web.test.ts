import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as server from "../../src/cli/onboarding-server.ts";
import { GUARDS } from "./default-font-web.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const WEB = join(ROOT, "web");
const own = (pattern: string) => [...new Bun.Glob(pattern).scanSync(WEB)].filter((file) => !file.startsWith("vendor/")).sort();
const read = (file: string) => readFileSync(join(WEB, file), "utf8");

for (const guard of GUARDS) test(`default font guard: ${guard.name}`, () => guard.run({ server, root: ROOT }));

test("no page or style sheet of the web asks an outside server for a style or a font", () => {
	const files = [...new Bun.Glob("**/*.{html,css}").scanSync(WEB)];
	expect(files).toContain("vendor/pretendard-1.3.9/pretendardvariable.css");
	for (const file of files) {
		expect(read(file), file).not.toMatch(/(?:url\(|@import\s+|<link[^>]*href=)\s*["']?(?:https?:)?\/\//i);
	}
});

test("every woff2 of the web lies in a folder named with the version VERSIONS.txt lists, so a new version gets a new address", () => {
	const versioned = [...read("vendor/VERSIONS.txt").matchAll(/^(\S+) (\d+\.\d+\.\d+) /gm)].map((line) => `${line[1]}-${line[2]}`);
	const fonts = [...new Bun.Glob("**/*.woff2").scanSync(WEB)];
	expect(fonts.length).toBeGreaterThan(0);
	for (const file of fonts) expect(file.split("/").slice(0, -1).some((folder) => versioned.includes(folder)), file).toBe(true);
});

test("font.css is the only style sheet of the web that names Pretendard", () => {
	expect(own("**/*.css").filter((file) => read(file).includes("Pretendard"))).toEqual(["font.css"]);
});
