import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GUARDS, load } from "./temp-folders-left.guards.ts";

// Bug 537: test:all removes the temp folder of a whole run, so only a file that is run directly shows what its tests leave behind.
const ROOT = join(import.meta.dir, "../..");
const modules = await load("", ROOT);
for (const guard of GUARDS) test(`bug 537: ${guard.name}`, () => guard.run(modules));

const FILES = ["update-text", "engine-image-replay", "engine-phantom-attach", "engine-question-capability"];

/** Makes each file fail after its folder exists: the engine loaders copy a fixture into it, and the update text test asks for a health text. */
const BREAK = `import { mock } from "bun:test";
import * as fs from "node:fs";
import * as system from ${JSON.stringify(join(ROOT, "src/update/handoff-system.ts"))};
const real = { ...fs }, handoff = { ...system };
mock.module("node:fs", () => ({ ...real, copyFileSync: () => { throw new Error("broken_copy"); } }));
mock.module(${JSON.stringify(join(ROOT, "src/update/handoff-system.ts"))}, () => ({ ...handoff, generationHealth: async () => { throw new Error("broken_health"); } }));
`;

async function leftBy(dir: string, name: string, broken: boolean): Promise<{ failed: boolean; left: string[] }> {
	const tmp = join(dir, `${name}-${broken}`);
	mkdirSync(tmp);
	const child = Bun.spawn([process.execPath, "test", ...(broken ? ["--preload", join(dir, "break.ts")] : []), `./test/unit/${name}.test.ts`],
		{ cwd: ROOT, env: { ...process.env, TMPDIR: tmp }, stdout: "ignore", stderr: "pipe" });
	const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited]);
	// The run must fail for the reason this test made, not because the file could not start.
	if (broken) expect(err).toMatch(/error: broken_(?:copy|health)/);
	else expect(code, err).toBe(0);
	return { failed: code !== 0, left: readdirSync(tmp).map((entry) => entry.replace(/[^-]+$/, "*")) };
}

for (const broken of [false, true]) {
	test(`bug 537: a ${broken ? "failing" : "passing"} run of a file leaves nothing in the temp folder`, async () => {
		const dir = mkdtempSync(join(tmpdir(), "zgw-temp-left-"));
		try {
			writeFileSync(join(dir, "break.ts"), BREAK);
			const runs = await Promise.all(FILES.map(async (name) => [name, await leftBy(dir, name, broken)] as const));
			expect(Object.fromEntries(runs)).toEqual(Object.fromEntries(FILES.map((name) => [name, { failed: broken, left: [] }])));
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}, 60_000);
}
