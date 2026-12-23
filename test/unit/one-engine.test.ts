import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as oneEngine from "../fixtures/one-engine.ts";
import { removeOwnedTemp } from "../fixtures/owned-temp.ts";
import { GUARDS, PACKAGE } from "./one-engine.guards.ts";

for (const guard of GUARDS) test(`bug 715: ${guard.name}`, () => guard.run(oneEngine));

/** Runs three tests with this repository's preload: one registers the engine under test, one another engine, one nothing. */
async function registrations(env: Record<string, string>): Promise<string[]> {
	const dir = mkdtempSync(join(tmpdir(), "zgw-one-engine-run-"));
	try {
		for (const engine of ["5.1.51-zgw.4", "5.1.79-zgw.23"]) {
			const file = join(dir, engine, "node_modules", PACKAGE, "dist/index.js");
			mkdirSync(dirname(file), { recursive: true });
			writeFileSync(file, `export const Agent = () => "${engine}";\n`);
		}
		symlinkSync(join(dir, "5.1.79-zgw.23"), join(dir, "current"));
		const registers = (engine: string) => `	const exports = await import("${join(dir, engine, "node_modules", PACKAGE, "dist/index.js")}");
	Bun.plugin({ name: "senpi-extension", setup(builder) { builder.module("${PACKAGE}", () => ({ exports, loader: "object" })); } });`;
		writeFileSync(join(dir, "run.test.ts"), `import { test } from "bun:test";
test("engine under test", async () => {
${registers("current")}
});
test("another engine", async () => {
${registers("5.1.51-zgw.4")}
});
test("no engine", () => {});
`);
		const child = Bun.spawn([process.execPath, "test", join(dir, "run.test.ts")], { cwd: join(import.meta.dir, "../.."),
			env: { ...process.env, ZGW_ISOLATED_CONTRACT: "", ZGW_OMO_BIN: join(dir, "current/node_modules/.bin/omo"), ...env }, stdout: "pipe", stderr: "pipe" });
		const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
		return `${out}\n${err}`.split("\n").flatMap((line) => /^\((pass|fail)\) ([a-z ]+)/.exec(line)?.slice(1, 3).join(": ").trim() ?? []);
	} finally {
		removeOwnedTemp(dir);
	}
}

test("bug 715: the preload fails the test that registers another engine, except in a process of isolatedContract", async () => {
	expect(await registrations({})).toEqual(["pass: engine under test", "fail: another engine", "pass: no engine"]);
	expect(await registrations({ ZGW_ISOLATED_CONTRACT: "1" })).toEqual(["pass: engine under test", "pass: another engine", "pass: no engine"]);
}, 60_000);
