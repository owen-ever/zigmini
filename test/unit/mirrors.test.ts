import { expect, test } from "bun:test";
import { join } from "node:path";
import { PROGRAMS } from "../../scripts/mirror-release.ts";
import { GUARDS, load } from "./mirrors.guards.ts";

const ROOT = join(import.meta.dir, "../..");
const modules = load(join(ROOT, "src"), ROOT);

for (const guard of GUARDS) test(`mirrors: ${guard.name}`, async () => guard.run(await modules), 30_000);

test("mirrors: this repository pins the releases that its engine asks for, and the notices are made from the same release", async () => {
	const { default: inputs } = await import("../../host/omo-check/source/inputs.json"), { default: compat } = await import("../../src/engine/compat.json");
	const { mirrors } = await modules, tags = Object.fromEntries(mirrors.MIRROR_NAMES.map((name) => [name, inputs.downloads[name].url.split("/").at(-2)!]));
	expect(tags.desktop).toBe(`v${compat.omo}`);
	for (const name of mirrors.MIRROR_NAMES) {
		expect(PROGRAMS[name].source(ROOT).tag).toBe(tags[name]!);
		expect(mirrors.ourAddress(name, inputs.downloads[name].url)).toStartWith(`https://github.com/${mirrors.MIRRORS[name].ours}/`);
	}
});
