import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startAtLogin } from "../../src/supervisor/login.ts";
import { GUARDS, load } from "./windows-services.guards.ts";

const modules = await load(join(import.meta.dir, "../../src"));
for (const guard of GUARDS) test(`windows services: ${guard.name}`, () => guard.run(modules));

test("windows services: the sign-in program runs the saved command with its settings and writes to its log", async () => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "zgw-login-")));
	try {
		const bin = join(root, "bin");
		mkdirSync(bin);
		writeFileSync(join(bin, "zigmini-login.json"), JSON.stringify({ version: 1, args: [process.execPath, "-e", "console.log(process.cwd(), process.env.A, process.env.B)"], cwd: root,
			env: { A: "saved" }, log: join(root, "login.log") }));
		expect(await startAtLogin(join(bin, "zigmini-login.exe"), { PATH: process.env.PATH, A: "old", B: "kept" }, "darwin").exited).toBe(0);
		expect(readFileSync(join(root, "login.log"), "utf8")).toBe(`${root} saved kept\n`);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
