import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as ps from "../../scripts/private-strings.ts";
import { makeDex } from "../fixtures/private-dex.ts";
import { makeZip } from "./private-strings.guards.ts";
import { GUARDS } from "./private-dex.guards.ts";

for (const guard of GUARDS) test(`private-dex guard: ${guard.name}`, () => guard.run({ ps }));

const email = ["fixture", "mail.invalidmail.org"].join("@");
const pkg = ["fixture", "code", "internal"].join(".");
const metadata = { packageName: pkg, file: "Source.common.kt", getter: "getValue" };
const cases = [
	{ name: "declared source metadata", data: makeDex({ strings: [`${pkg}.<get-value> (${metadata.file}:42)`], metadata }), code: 0 },
	{ name: "real sensitive string", data: makeDex({ strings: [email] }), code: 1 },
	{ name: "truncated DEX", data: makeDex({ strings: [email] }).slice(0, -1), code: 2 },
] as const;

for (const fixture of cases) test(`secret-scan CLI returns ${fixture.code} for APK with ${fixture.name}`, async () => {
	// Given: a real ZIP and the existing scanner's pack-list input.
	const dir = mkdtempSync(join(tmpdir(), "zgw-dex-cli-"));
	try {
		writeFileSync(join(dir, "fixture.apk"), makeZip([{ name: "classes.dex", data: fixture.data, deflate: true }]));
		writeFileSync(join(dir, "pack.txt"), "fixture.apk\n");
		// When: invoke the actual committed CLI surface, not a mocked scanner.
		const child = Bun.spawn([process.execPath, join(import.meta.dir, "../../scripts/secret-scan.ts"), "--pack", "pack.txt"], {
			cwd: dir, stdout: "pipe", stderr: "pipe",
		});
		const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
		// Then: clean, sensitive and malformed inputs have distinct exit contracts.
		expect(code).toBe(fixture.code);
		expect(stdout + stderr).not.toContain(email);
		if (fixture.code === 2) expect(stderr).toContain("private_scan_dex_");
		else {
			const report: unknown = JSON.parse(stdout);
			expect(report).toMatchObject({ counts: { total: fixture.code, failing: fixture.code } });
		}
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
